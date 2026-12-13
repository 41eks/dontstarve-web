import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import { createMemo, createSignal, EventEmitter } from '@dontstarve-web/signals';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { CHILD_REGEN_TIMER, CHILD_SPAWN_TIMER } from '../../componets/src/childspawner';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import {
  slurtleholePrefabs,
  SLURTLEHOLE_ID,
  SLURTLEHOLE_MAX_CHILDREN,
  type SlurtleholeInstance,
  type SlurtleholeWorld,
} from '../src/slurtlehole';
import type { WorldEvents } from '../src/worldContext';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';
import { useTestTileMap } from '../../../tests/fixtures/tileMapFixture';

useTestTileMap();

function setup(random: () => number = () => 0.5) {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
  const scene = new THREE.Scene();
  const scheduler = new GameTimeScheduler();
  const awake = createSignal(true);
  const displays = new PrefabDisplayGroup(scene);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: () => createMemo(() => awake.get()),
    scheduler,
  });
  const worldEvents = new EventEmitter<WorldEvents>();
  const world: SlurtleholeWorld = { scheduler, worldEvents, random };
  const definitions = slurtleholePrefabs(world);
  prefabs.register(definitions);
  const registry = new EntityRegistry([], prefabs, () => new THREE.Vector3());
  registry.registerPrefabs(PREFAB_DEFINITIONS.slurtleholes);
  const hole = (record: EntitySaveRecord) => prefabs.restore(SLURTLEHOLE_ID, record) as SlurtleholeInstance;
  const requested = (archive: string) =>
    (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.some(([url]) =>
      String(url).endsWith(`/dst/data/anim/${archive}`),
    );
  const dispose = () => {
    registry.dispose();
    prefabs.dispose();
    displays.dispose();
    scheduler.dispose();
  };
  return { scene, awake, prefabs, registry, definitions, hole, requested, dispose, scheduler, worldEvents };
}

const importedRecord = (
  id: string,
  position: [number, number, number],
  health = 104,
  maximum = 350,
  childreninside = 2,
): EntitySaveRecord => ({
  id,
  transform: { position, rotationY: 0 },
  components: {
    health: { current: health, maximum },
    childspawner: {
      childreninside,
      childrenoutside: [],
      spawning: true,
      regening: true,
      queued_spawn: false,
      timetonextspawn: 2,
      timetonextregen: 60,
      emergencychildreninside: 0,
    },
    worldsettingstimer: {
      timers: {
        [CHILD_SPAWN_TIMER]: { timeleft: 0.5, paused: false, initial_time: 0 },
        [CHILD_REGEN_TIMER]: { timeleft: 0.7, paused: true, initial_time: 0 },
      },
    },
  },
});
const clip = (inst: PrefabInstance) => inst.sprite.sprite.value.clip;
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('loads a saved slurtle hole with the clip, tags, bank and component values slurtlehole.lua declares', async () => {
  const { hole, definitions, requested, registry, dispose } = setup();
  try {
    const record = importedRecord('dst_slurtlehole_id_1', [4, 0, -8]);
    const inst = hole(record);
    // MakeObstaclePhysics's blocker, fn's AddTag calls, then the component constructors' tags.
    expect(inst.listTags()).toEqual([
      'blocker',
      'cavedweller',
      'hostile',
      'explosive',
      'structure',
      '_health',
      '_combat',
      'inspectable',
      'canlight',
    ]);
    expect(clip(inst)).toMatchObject({ name: 'idle', loop: true });
    expect(definitions.slurtlehole).toMatchObject({
      assets: {
        animationArchive: 'slurtle_mound.zip',
        buildArchives: ['slurtle_mound.zip'],
        bank: 'slurtle_mound',
      },
      physics: { radius: 2, height: 2 },
      minimapIcon: 'slurtle_den.png',
    });
    expect(Object.keys(inst.components)).toEqual([
      'health',
      'childspawner',
      'worldsettingstimer',
      'lootdropper',
      'combat',
      'inspectable',
      'burnable',
      'explosive',
      'hauntable',
    ]);
    const { health, childspawner, worldsettingstimer } = inst.components;
    expect([health.currenthealth, health.maxhealth]).toEqual([104, 350]);
    expect([
      childspawner.childname,
      childspawner.rarechild,
      childspawner.rarechildchance,
      childspawner.childreninside,
      childspawner.maxchildren,
    ]).toEqual(['slurtle', 'snurtle', 0.1, 2, SLURTLEHOLE_MAX_CHILDREN]);
    expect(worldsettingstimer.OnSave()).toEqual(record.components.worldsettingstimer);
    expect(registry.exportRecords().slurtlehole).toEqual([record]);
    await prefabDisplay(inst.transform.model)!.artLoaded();
    expect(requested('slurtle_mound.zip')).toBe(true);
  } finally {
    dispose();
  }
});

it('rebuilds the declared clip and appearance after tile sleep', async () => {
  const { scene, awake, hole, dispose } = setup();
  try {
    const inst = hole(importedRecord('sleeping-slurtlehole', [1, 0, 3]));
    const model = inst.transform.model;
    await prefabDisplay(model)!.artLoaded();
    const before = inst.sprite.sprite.value;
    awake.set(false);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(inst.status.value).toBe('asleep');
    expect(inst.sprite.loaded).toBe(false);
    expect(model.parent).toBeNull();
    awake.set(true);
    await new Promise(resolve => setTimeout(resolve, 0));
    await prefabDisplay(model)!.artLoaded();
    expect(model.parent).toBe(scene);
    expect(inst.sprite.currentAnimation).toBe('idle');
    expect(clip(inst)).toMatchObject({ name: 'idle', loop: true });
    expect(inst.sprite.sprite.value.appearance).toEqual(before.appearance);
  } finally {
    dispose();
  }
});

it('keeps c_spawn slurtle holes through c_save and a reload, and rejects c_give', async () => {
  const first = setup(),
    second = setup(),
    inventory = createPickupInventory();
  try {
    expect(
      (await executeDebugCommand(`c_spawn("${SLURTLEHOLE_ID}")`, inventory, prefab => first.registry.spawn(prefab))).ok,
    ).toBe(true);
    expect((await executeDebugCommand(`c_give("${SLURTLEHOLE_ID}")`, inventory)).ok).toBe(false);
    const spawned = [...first.prefabs.instances(SLURTLEHOLE_ID)][0] as SlurtleholeInstance;
    expect(clip(spawned)).toMatchObject({ name: 'idle', loop: true });
    expect(first.registry.exportRecords().slurtlehole![0]!.components).toMatchObject({
      health: { current: 350, maximum: 350 },
      childspawner: { childreninside: SLURTLEHOLE_MAX_CHILDREN },
    });
    let json = '';
    const before = first.registry.exportRecords();
    expect(
      (
        await executeDebugCommand('c_save()', inventory, undefined, () => {
          json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: before,
              inventory: inventory.exportSaved(),
              elapsedSeconds: 1,
              playerTransform: { position: [0, 0, 0], rotationY: 0 },
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    const saved = deserializeSave(json, SAVE_CATALOG).world.entities.slurtlehole;
    expect(saved).toEqual(before.slurtlehole);
    await second.registry.restoreAll({ slurtlehole: saved! });
    const loaded = second.prefabs.get(saved![0]!.id);
    expect(loaded).toBeInstanceOf(PrefabInstance);
    expect(loaded!.position.toArray()).toEqual(spawned.position.toArray());
    expect(clip(loaded!)).toMatchObject({ name: 'idle', loop: true });
    expect(second.registry.exportRecords().slurtlehole).toEqual(saved);
  } finally {
    first.dispose();
    second.dispose();
    inventory.dispose();
  }
});

it('runs the wake, quake, hit, ignite and death callbacks in Lua order', async () => {
  const { prefabs, scheduler, worldEvents, dispose } = setup();
  try {
    const inst = prefabs.spawn(SLURTLEHOLE_ID, new THREE.Vector3());
    if (!(inst instanceof PrefabInstance)) {
      throw new Error('The slurtle hole did not spawn');
    }
    const hole = inst as SlurtleholeInstance;
    const sound = vi.spyOn(hole.SoundEmitter!, 'PlaySound').mockImplementation(() => {});
    const kill = vi.spyOn(hole.SoundEmitter!, 'KillSound').mockImplementation(() => {});
    hole.OnEntityWake?.(hole);
    hole.OnEntitySleep?.(hole);
    expect(sound).toHaveBeenCalledWith('dontstarve/creatures/slurtle/mound_LP', 'loop');
    expect(kill).toHaveBeenCalledWith('loop');

    const startSpawning = vi.spyOn(hole.components.childspawner, 'StartSpawning');
    const stopSpawning = vi.spyOn(hole.components.childspawner, 'StopSpawning');
    worldEvents.emit('endquake', undefined);
    expect(startSpawning).toHaveBeenCalledOnce();
    scheduler.advance(15);
    expect(stopSpawning).toHaveBeenCalledOnce();

    hole.components.burnable.onignite?.(hole);
    expect(clip(hole)).toMatchObject({ name: 'shake', loop: true });
    expect(sound).toHaveBeenCalledWith('dontstarve/common/blackpowder_fuse_LP', 'hiss');
    hole.components.burnable.onextinguish?.(hole);
    expect(kill).toHaveBeenCalledWith('hiss');

    hole.components.combat.onhitfn?.(hole, hole, 10);
    expect(hole.sprite.currentAnimation).toBe('idle');

    const drop = vi.spyOn(hole.components.lootdropper, 'DropLoot');
    hole.components.health.Kill();
    expect(hole.components.childspawner).toBeUndefined();
    expect(hole.sprite.currentAnimation).toBe('idle_broken');
    scheduler.advance(0.66);
    expect(drop).toHaveBeenCalled();
    expect(sound).toHaveBeenCalledWith('dontstarve/creatures/slurtle/mound_explode');
  } finally {
    dispose();
  }
});
