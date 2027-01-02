import { bindTestCamera } from '../../../tests/fixtures/worldContentFixture';
import { FACING } from '@dontstarve-web/animation/facing';
import { testPicker } from '../../../tests/fixtures/pickerFixture';
import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { scheduler } from '../../componets/src/gameTimeScheduler';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import {
  WORMLIGHT_PLANT_ID,
  WORMLIGHT_PLANT_REGROW_TIME,
  WormlightPlantInstance,
  wormlightPlantPrefabs,
} from '../src/wormlight_plant';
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
    awake = createSignal(true);
  const displays = new PrefabDisplayGroup(scene);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: () => createMemo(() => awake.get()),
  });
  const definitions = wormlightPlantPrefabs({});
  prefabs.register(definitions);
  const registry = new EntityRegistry([], prefabs, () => playerPosition);
  registry.registerPrefabs(PREFAB_DEFINITIONS.wormlightPlants);
  const spawn = (record: EntitySaveRecord) => prefabs.restore(WORMLIGHT_PLANT_ID, record) as WormlightPlantInstance;
  const records = () => registry.exportRecords().wormlight_plant ?? [];
  const requested = (archive: string) =>
    (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.some(([url]) =>
      String(url).endsWith(`/dst/data/anim/${archive}`),
    );
  const dispose = () => {
    registry.dispose();
    prefabs.dispose();
    displays.dispose();
  };
  return { scene, awake, prefabs, registry, definitions, spawn, records, requested, dispose };
}
/** The imported default save's wormlight plants, as the game's save reader parses them. */
async function importedPlants(): Promise<EntitySaveRecord[]> {
  const cluster = new URL('../../../public/saves/Cluster_1/', import.meta.url);
  const json = await readFile(new URL('Caves.json', cluster), 'utf8');
  const { session } = JSON.parse(json) as { session: { playerFile: string } };
  const { player } = JSON.parse(await readFile(new URL(session.playerFile, cluster), 'utf8')) as { player: unknown };
  return deserializeSave(json, SAVE_CATALOG, player).world.entities.wormlight_plant! as EntitySaveRecord[];
}
const clip = (inst: PrefabInstance) => inst.sprite.sprite.value.clip;
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('loads the imported save records with the clip, tags, bank, light and component values wormlight_plant.lua fn declares', async () => {
  const plants = await importedPlants();
  expect(plants).toHaveLength(74);
  // Every imported plant saved only pickable's default caninteractwith, which the project omits.
  expect(plants.every(record => Object.keys(record.components).length === 0)).toBe(true);
  const [record] = plants as [EntitySaveRecord];
  const { spawn, definitions, requested, dispose } = setup();
  try {
    const inst = spawn(record);
    expect(inst.listTags()).toEqual(expect.arrayContaining(['plant', 'pickable', 'inspectable']));
    expect(clip(inst)).toMatchObject({ name: 'berry_idle', loop: true });
    expect(inst.sprite.sprite.value.billboard).toBe(true);
    expect(definitions.wormlight_plant).toMatchObject({
      assets: { animationArchive: 'worm.zip', buildArchives: ['worm.zip'], bank: 'worm' },
    });
    expect(inst.light.peek()).toEqual({
      radius: dstUnitsToWorld(1.5),
      intensity: 0.8,
      falloff: 0.5,
      colour: [1, 1, 1],
    });
    const { pickable, burnable } = inst.components;
    expect([pickable.product, pickable.picksound, pickable.regentime, pickable.canbepicked]).toEqual([
      'wormlight_lesser',
      'dontstarve/wilson/pickup_reeds',
      WORMLIGHT_PLANT_REGROW_TIME,
      true,
    ]);
    expect(burnable.burntime).toBe(20);
    expect(Object.keys(inst.components)).toEqual(
      expect.arrayContaining(['pickable', 'lootdropper', 'inspectable', 'burnable', 'propagator', 'hauntable']),
    );
    await prefabDisplay(inst.transform.model)!.artLoaded();
    expect(requested('worm.zip')).toBe(true);
  } finally {
    dispose();
  }
});

it('turns the light off when picked and back on with the regrown berry idle', () => {
  const { spawn, dispose } = setup();
  try {
    const inst = spawn({ id: 'pick-wormlight', transform: { position: [0, 0, 0], rotationY: 0 }, components: {} });
    expect(inst.light.peek()).toBeDefined();
    expect(inst.components.pickable.Pick(testPicker())).toBe(true);
    expect(clip(inst)).toMatchObject({ name: 'picked', loop: false });
    expect(inst.light.peek()).toBeUndefined();
    scheduler.advance(WORMLIGHT_PLANT_REGROW_TIME);
    expect(inst.components.pickable.canbepicked).toBe(true);
    expect(clip(inst)).toMatchObject({ name: 'berry_idle', loop: true });
    // onregenfn re-enables the light after 8 frames.
    expect(inst.light.peek()).toBeUndefined();
    scheduler.advance(8 / 30);
    expect(inst.light.peek()).toBeDefined();
  } finally {
    dispose();
  }
});

it('gives the two-facing art its random rotation', () => {
  // Transform:SetRotation(math.random()*360): 90 degrees.
  vi.spyOn(Math, 'random').mockReturnValue(0.25);
  const camera = bindTestCamera();
  const { spawn, dispose } = setup();
  try {
    const inst = spawn({ id: 'facing-wormlight', transform: { position: [0, 0, 0], rotationY: 0 }, components: {} });
    expect(inst.rotation).toBeCloseTo(90);
    expect(inst.transform.facing.peek()).toEqual({ faces: 2, rotation: inst.rotation });
    // The manager's display picks the side from the camera alone.
    const { drawnFacing } = prefabDisplay(inst.transform.model)!;
    camera.turn(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2));
    expect(drawnFacing.value).toBe(FACING.RIGHT);
    camera.turn(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2));
    expect(drawnFacing.value).toBe(FACING.LEFT);
  } finally {
    dispose();
    camera.unbind();
  }
});

it('rebuilds the declared clip and appearance after tile sleep', async () => {
  const { scene, awake, spawn, dispose } = setup();
  try {
    const saved: EntitySaveRecord = {
      id: 'sleeping-wormlight',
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
    expect(clip(inst)).toMatchObject({ name: 'berry_idle', loop: true });
    expect(inst.sprite.sprite.value.appearance).toEqual(before.appearance);
    expect(inst.light.peek()).toBeDefined();
  } finally {
    dispose();
  }
});

it('keeps a c_spawn plant through c_save and a reload, and rejects c_give', async () => {
  const first = setup(new THREE.Vector3(3, 0, -6)),
    second = setup(),
    inventory = createPickupInventory();
  try {
    expect(
      (await executeDebugCommand('c_spawn("wormlight_plant")', inventory, prefab => first.registry.spawn(prefab))).ok,
    ).toBe(true);
    expect((await executeDebugCommand('c_give("wormlight_plant")', inventory)).ok).toBe(false);
    const spawned = [...first.prefabs.instances(WORMLIGHT_PLANT_ID)][0] as WormlightPlantInstance;
    let json = '';
    expect(
      (
        await executeDebugCommand('c_save()', inventory, undefined, () => {
          json = serializeSave(
            deserializeSave(JSON.stringify(initialWorld), SAVE_CATALOG),
            {
              entities: first.registry.exportRecords(),
              inventory: inventory.exportSaved(),
              elapsedSeconds: 1,
              playerTransform: { position: [3, 0, -6], rotationY: 0 },
            },
            SAVE_CATALOG,
          );
        })
      ).ok,
    ).toBe(true);
    const saved = deserializeSave(json, SAVE_CATALOG).world.entities.wormlight_plant!;
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ id: spawned.entityId, transform: { position: [3, 0, -6] } });
    await second.registry.restoreAll({ wormlight_plant: saved });
    const loaded = second.prefabs.get(saved[0]!.id);
    if (!(loaded instanceof WormlightPlantInstance)) {
      throw new Error('The saved wormlight plant did not load');
    }
    expect(loaded.position.toArray()).toEqual([3, 0, -6]);
    expect(clip(loaded)).toMatchObject({ name: 'berry_idle', loop: true });
    expect(loaded.light.peek()).toBeDefined();
    expect(second.records()).toEqual(saved);
  } finally {
    first.dispose();
    second.dispose();
    inventory.dispose();
  }
});
