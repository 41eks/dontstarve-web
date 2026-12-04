import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import {
  createMemo,
  createSignal,
  getWatchWorldContent,
  type GetWatchWorldContent,
  type WorldContentEnvironment,
  type WorldNightmarePhase,
} from '@dontstarve-web/signals';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { FissureInstance, fissurePrefabs } from '../src/nightmarefissure';
import { NightmareLightInstance, nightmareLightPrefabs } from '../src/nightmarelight';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import { WORLD_SCALE } from '../src/standardcomponents';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { createInventoryStore } from '../../../tests/fixtures/testInventory';

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup(initial: WorldNightmarePhase) {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const scheduler = new GameTimeScheduler(),
    awake = createSignal(true),
    phase = createSignal<WorldNightmarePhase>(initial),
    physics = new CANNON.World(),
    position = new THREE.Vector3(3, 0, 6),
    displays = new PrefabDisplayGroup(new THREE.Scene()),
    prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
      physics,
      tickingarea: () => createMemo(() => awake.get()),
    });
  const sources = { scheduler, nightmarephase: phase } as unknown as WorldContentEnvironment;
  const watch: GetWatchWorldContent = (key, stop, options) => getWatchWorldContent(key, stop, sources, options);
  const world = { scheduler, getWatchWorldContent: watch };
  prefabs.register(nightmareLightPrefabs(world));
  prefabs.register(fissurePrefabs(world));
  const registry = new EntityRegistry([], prefabs, () => position);
  registry.registerPrefabs(PREFAB_DEFINITIONS.nightmareLights);
  registry.registerPrefabs(PREFAB_DEFINITIONS.fissures);
  return {
    scheduler,
    awake,
    phase,
    physics,
    prefabs,
    registry,
    lamp: () => prefabs.spawnAs(NightmareLightInstance, 'nightmarelight', position),
    fissure: () => prefabs.spawnAs(FissureInstance, 'fissure', position),
    dispose: () => {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
      scheduler.dispose();
    },
  };
}
const clip = (inst: PrefabInstance) => inst.sprite.sprite.value.clip.name;
const queue = (inst: PrefabInstance) => inst.sprite.sprite.value.queue.map(({ name }) => name);
const radius = (inst: PrefabInstance) => (inst.light.peek()?.radius ?? 0) / WORLD_SCALE;

it('opens and closes with the phase: clips on both parts, light, aura, collider and the spawner', async () => {
  const s = setup('calm');
  try {
    const lamp = s.lamp(),
      fissure = s.fissure();
    for (const inst of [lamp, lamp.fx, fissure, fissure.fx]) {
      await prefabDisplay(inst.transform.model)!.artLoaded();
    }
    expect(lamp.components.sanityaura.aura).toBe(0);
    expect(fissure.physics.json.value?.mask).toBe(0);
    expect(lamp.physics.json.value?.mask).not.toBe(0);
    s.phase.set('warn');
    await settle();
    expect(clip(lamp)).toBe('idle_closed');
    s.scheduler.advance(1);
    for (const inst of [lamp, lamp.fx, fissure, fissure.fx]) {
      expect(clip(inst)).toBe('open_1');
    }
    expect(lamp.components.sanityaura.aura).toBe(-10);
    s.scheduler.advance(1);
    expect([radius(lamp), radius(fissure)]).toEqual([3, 2]);
    expect(fissure.physics.json.value?.mask).not.toBe(0);
    s.phase.set('wild');
    await settle();
    s.scheduler.advance(1);
    for (const inst of [lamp, lamp.fx, fissure, fissure.fx]) {
      expect([clip(inst), queue(inst)]).toEqual(['open_2', ['idle_open']]);
    }
    expect(lamp.components.sanityaura.aura).toBe(-15);
    s.scheduler.advance(2);
    expect([radius(lamp), radius(fissure)]).toEqual([6, 5]);
    s.phase.set('calm');
    await settle();
    s.scheduler.advance(4);
    expect([clip(fissure), queue(fissure)]).toEqual(['close_2', ['idle_closed']]);
    expect([lamp.light.peek(), fissure.light.peek()]).toEqual([undefined, undefined]);
    expect(fissure.physics.json.value?.mask).toBe(0);
    // The dreadstone is shadowthrallmanager's to grow, so the fissure cannot be mined.
    expect(fissure.components.workable.CanBeWorked()).toBe(false);
  } finally {
    s.dispose();
  }
});

it('releases the art while asleep, follows the phase there and wakes in it', async () => {
  const s = setup('calm');
  try {
    const fissure = s.fissure();
    await prefabDisplay(fissure.transform.model)!.artLoaded();
    s.awake.set(false);
    await settle();
    expect(fissure.sprite.loaded).toBe(false);
    expect(fissure.fx.IsAsleep()).toBe(true);
    s.phase.set('wild');
    expect([clip(fissure), clip(fissure.fx), radius(fissure)]).toEqual(['idle_open', 'idle_open', 5]);
    s.awake.set(true);
    await settle();
    await prefabDisplay(fissure.transform.model)!.artLoaded();
    expect(fissure.sprite.currentAnimation).toBe('idle_open');
    expect(fissure.fx.IsAsleep()).toBe(false);
    fissure.remove();
    expect(fissure.fx.isRemoved).toBe(true);
  } finally {
    s.dispose();
  }
});

it('keeps c_spawn entities and imported state through c_save and a reload', async () => {
  const first = setup('wild'),
    inventory = createInventoryStore([]);
  let json = '';
  try {
    for (const id of ['nightmarelight', 'fissure', 'fissure_lower']) {
      expect((await executeDebugCommand(`c_spawn("${id}")`, inventory, spawn => first.registry.spawn(spawn))).ok).toBe(
        true,
      );
      expect((await executeDebugCommand(`c_give("${id}")`, inventory)).ok).toBe(false);
    }
    const save = () => {
      json = serializeSave(
        deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
        {
          entities: first.registry.exportRecords(),
          inventory: inventory.exportSaved(),
          elapsedSeconds: 1,
          playerTransform: { position: [0, 0, 0], rotationY: 0 },
        },
        SAVE_CATALOG,
      );
    };
    expect((await executeDebugCommand('c_save()', inventory, undefined, save)).ok).toBe(true);
  } finally {
    first.dispose();
    inventory.dispose();
  }
  const { entities } = deserializeSave(json, SAVE_CATALOG).world;
  // The records of a mined fissure and an emptied lamp, as the importer writes them.
  entities.fissure_lower![0].components = {
    childspawner: { childreninside: 0, childrenoutside: [] },
    workable: { workleft: 0, maxwork: 6 },
  };
  const records = {
    nightmarelight: entities.nightmarelight!,
    fissure: entities.fissure!,
    fissure_lower: entities.fissure_lower!,
  };
  const second = setup('wild');
  try {
    await second.registry.restoreAll(records);
    expect(second.registry.exportRecords()).toEqual(records);
    const fissure = second.prefabs.get(records.fissure[0].id)!;
    expect(clip(fissure)).toBe('idle_open');
    expect(fissure.physics.json.value?.mask).not.toBe(0);
  } finally {
    second.dispose();
  }
});
