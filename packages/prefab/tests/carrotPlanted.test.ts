import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import {
  CARROT_PLANTED_ID,
  CARROT_PLANTED_REGROW_TIME,
  carrotPlantedPrefabs,
  CarrotPlantedInstance,
} from '../src/carrot_planted';
import { FireFxHost } from '../src/treeFire';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';

import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
function setup(playerPosition = new THREE.Vector3()) {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
  const scene = new THREE.Scene(),
    scheduler = new GameTimeScheduler(),
    awake = createSignal(true);
  const displays = new PrefabDisplayGroup(scene);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: () => createMemo(() => awake.get()),
    scheduler,
  });
  const fire = FireFxHost.create('/dst/data/anim');
  const definitions = carrotPlantedPrefabs({ scheduler, fire, spawnGroundItem: () => undefined });
  prefabs.register(definitions);
  const registry = new EntityRegistry([], prefabs, () => playerPosition);
  registry.registerPrefabs(PREFAB_DEFINITIONS.carrotPlants);
  const spawn = (record: EntitySaveRecord) => prefabs.restore(CARROT_PLANTED_ID, record) as CarrotPlantedInstance;
  const records = () => registry.exportRecords().carrot_planted ?? [];
  const requested = (archive: string) =>
    (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.some(([url]) =>
      String(url).endsWith(`/dst/data/anim/${archive}`),
    );
  const dispose = () => {
    registry.dispose();
    prefabs.dispose();
    displays.dispose();
    fire.dispose();
    scheduler.dispose();
  };
  return { scene, awake, prefabs, registry, definitions, spawn, records, requested, scheduler, dispose };
}
/** The imported default save's planted carrots, as the game's save reader parses them. */
async function importedCarrots(): Promise<EntitySaveRecord[]> {
  const cluster = new URL('../../../public/saves/Cluster_1/', import.meta.url);
  const json = await readFile(new URL('Master.json', cluster), 'utf8');
  const { session } = JSON.parse(json) as { session: { playerFile: string } };
  const { player } = JSON.parse(await readFile(new URL(session.playerFile, cluster), 'utf8')) as { player: unknown };
  return deserializeSave(json, SAVE_CATALOG, player).world.entities.carrot_planted! as EntitySaveRecord[];
}
const clip = (inst: PrefabInstance) => inst.sprite.sprite.value.clip;
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('loads the imported save records with the clip, tags, bank and component values carrot.lua fn declares', async () => {
  const carrots = await importedCarrots();
  expect(carrots).toHaveLength(45);
  expect(carrots.every(record => Object.keys(record.components).length === 0)).toBe(true);
  const { spawn, definitions, requested, dispose } = setup();
  try {
    const inst = spawn(carrots[0]!);
    expect(clip(inst)).toMatchObject({ name: 'planted', loop: false });
    expect(inst.sprite.sprite.value.billboard).toBe(true);
    expect(inst.listTags()).toEqual(expect.arrayContaining(['pickable', 'inspectable']));
    expect(definitions[CARROT_PLANTED_ID]).toMatchObject({
      assets: { animationArchive: 'carrot.zip', buildArchives: ['carrot.zip'], bank: 'carrot' },
      rayTestOnBB: true,
    });
    const { pickable, burnable } = inst.components;
    expect([pickable.product, pickable.regrowTime, pickable.picksound, pickable.quickpick]).toEqual([
      'carrot',
      CARROT_PLANTED_REGROW_TIME,
      'dontstarve/wilson/pickup_plants',
      true,
    ]);
    expect(pickable.remove_when_picked).toBe(true);
    expect(burnable.burntime).toBe(10);
    expect(Object.keys(inst.components)).toEqual(
      expect.arrayContaining(['pickable', 'inspectable', 'burnable', 'propagator', 'hauntable']),
    );
    await prefabDisplay(inst.transform.model)!.artLoaded();
    expect(requested('carrot.zip')).toBe(true);
  } finally {
    dispose();
  }
});

it('rebuilds the declared clip and appearance after tile sleep', async () => {
  const { scene, awake, spawn, records, dispose } = setup();
  try {
    const saved: EntitySaveRecord = {
      id: 'sleeping-carrot',
      transform: { position: [1, 0, 3], rotationY: 0 },
      components: {},
    };
    const inst = spawn(saved);
    const model = inst.transform.model,
      before = inst.sprite.sprite.value;
    await prefabDisplay(model)!.artLoaded();
    awake.set(false);
    await settle();
    expect(inst.status.value).toBe('asleep');
    expect(inst.sprite.loaded).toBe(false);
    expect(model.parent).toBeNull();
    awake.set(true);
    await settle();
    await prefabDisplay(model)!.artLoaded();
    expect(model.parent).toBe(scene);
    expect(inst.sprite.currentAnimation).toBe('planted');
    expect(inst.sprite.sprite.value.appearance).toEqual(before.appearance);
    expect(records()).toEqual([saved]);
  } finally {
    dispose();
  }
});

it('removes the plant after it is picked', () => {
  const { spawn, dispose } = setup();
  try {
    const inst = spawn({ id: 'pick-carrot', transform: { position: [0, 0, 0], rotationY: 0 }, components: {} });
    expect(inst.components.pickable.pick({ giveItem: () => true })).toBe(true);
    expect(inst.isRemoved).toBe(true);
  } finally {
    dispose();
  }
});

it('keeps a c_spawn planted carrot through c_save and a reload, and rejects c_give', async () => {
  const first = setup(new THREE.Vector3(3, 0, -6)),
    second = setup(),
    inventory = createPickupInventory();
  try {
    expect(
      (await executeDebugCommand('c_spawn("carrot_planted")', inventory, prefab => first.registry.spawn(prefab))).ok,
    ).toBe(true);
    expect((await executeDebugCommand('c_give("carrot_planted")', inventory)).ok).toBe(false);
    const spawned = [...first.prefabs.instances(CARROT_PLANTED_ID)][0] as CarrotPlantedInstance;
    expect(first.records()[0]!.components).toEqual({});
    const before = first.registry.exportRecords();
    let json = '';
    expect(
      (
        await executeDebugCommand('c_save()', inventory, undefined, () => {
          json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: before,
              inventory: inventory.exportSaved(),
              elapsedSeconds: 1,
              playerTransform: { position: [3, 0, -6], rotationY: 0 },
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    const saved = deserializeSave(json, SAVE_CATALOG).world.entities.carrot_planted!;
    expect(saved).toEqual(before.carrot_planted);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ id: spawned.entityId, transform: { position: [3, 0, -6] } });
    await second.registry.restoreAll({ carrot_planted: saved });
    const loaded = second.prefabs.get(saved[0]!.id);
    if (!(loaded instanceof CarrotPlantedInstance)) {
      throw new Error('The saved planted carrot did not load');
    }
    expect(loaded.position.toArray()).toEqual([3, 0, -6]);
    expect(clip(loaded)).toMatchObject({ name: 'planted', loop: false });
    expect(loaded.components.pickable.canBePicked).toBe(true);
    expect(second.records()).toEqual(saved);
  } finally {
    first.dispose();
    second.dispose();
    inventory.dispose();
  }
});
