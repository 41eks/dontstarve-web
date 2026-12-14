import { PrefabDisplayGroup, prefabDisplay, SpriteState } from '@dontstarve-web/display';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { POND_MOS_ID, pondPrefabs, PondInstance } from '../src/pond';
import { PrefabEntityManager, PrefabInstance } from '../src/prefabInstance';
import type { EntitySaveRecord } from '../src/saveRecord';
import initialWorld from '../../../public/saves/initial-world.json' with { type: 'json' };
import { executeDebugCommand } from '../../../src/debugCommands';
import { EntityRegistry } from '../../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../../src/prefabDefinitions';
import { SAVE_CATALOG } from '../../../src/save/catalog';
import { deserializeSave } from '../../../src/save/deserialize';
import { serializeSave } from '../../../src/save/serialize';
import { createWorldState } from '../../../src/worldState';
import { testMap } from '../../../tests/fixtures/tileMapFixture';
import { createPickupInventory } from '../../../tests/fixtures/pickupFixture';

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
function setup(playerPosition = new THREE.Vector3()) {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
  const worldState = createWorldState({ map: testMap(), elapsedSeconds: 0, systems: {} });
  const scene = new THREE.Scene(),
    scheduler = new GameTimeScheduler(),
    awake = createSignal(true);
  const displays = new PrefabDisplayGroup(scene);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: () => createMemo(() => awake.get()),
    scheduler,
  });
  const plants: PrefabInstance[] = [];
  const definitions = pondPrefabs({
    scheduler,
    getWatchWorldContent: worldState.getWatchWorldContent,
    // marsh_plant is another prefab family; the pond test only checks the child offsets and parenting.
    spawnPrefab: (prefab: string, position: THREE.Vector3) => {
      const plant = new PrefabInstance(prefab, new SpriteState({ name: 'idle', billboard: true }));
      plant.setPosition(position.x, position.y, position.z);
      plants.push(plant);
      return plant;
    },
  });
  prefabs.register(definitions);
  const registry = new EntityRegistry([], prefabs, () => playerPosition);
  registry.registerPrefabs(PREFAB_DEFINITIONS.ponds);
  const spawn = (record: EntitySaveRecord) => prefabs.restore(POND_MOS_ID, record) as PondInstance;
  const records = () => registry.exportRecords().pond_mos ?? [];
  const snow = {
    set: (snowlevel: number) => worldState.weather.OnLoad({ ...worldState.weather.OnSave(), snowlevel }),
  };
  const dispose = () => {
    registry.dispose();
    prefabs.dispose();
    displays.dispose();
    scheduler.dispose();
    worldState.dispose();
  };
  return { scene, awake, prefabs, registry, definitions, spawn, records, scheduler, plants, snow, dispose };
}
/** The imported default save's mosquito ponds, as the game's save reader parses them. */
async function importedPonds(): Promise<EntitySaveRecord[]> {
  const cluster = new URL('../../../public/saves/Cluster_1/', import.meta.url);
  const json = await readFile(new URL('Master.json', cluster), 'utf8');
  const { session } = JSON.parse(json) as { session: { playerFile: string } };
  const { player } = JSON.parse(await readFile(new URL(session.playerFile, cluster), 'utf8')) as { player: unknown };
  return deserializeSave(json, SAVE_CATALOG, player).world.entities.pond_mos! as EntitySaveRecord[];
}
const clip = (inst: PrefabInstance) => inst.sprite.sprite.value.clip;
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('loads the imported pond records with the mosquito spawner, timers and plants restored', async () => {
  const ponds = await importedPonds();
  expect(ponds).toHaveLength(15);
  const children = ponds.map(record => record.components.childspawner?.childreninside);
  expect(new Set(children)).toEqual(new Set([3, 4]));
  const { spawn, definitions, plants, scheduler, dispose } = setup();
  try {
    const inst = spawn(ponds[0]!);
    expect(clip(inst)).toMatchObject({ name: 'idle_mos', loop: true });
    expect(inst.listTags()).toEqual(
      expect.arrayContaining(['watersource', 'pond', 'antlion_sinkhole_blocker', 'birdblocker', 'fishable']),
    );
    expect(definitions[POND_MOS_ID]).toMatchObject({
      assets: { animationArchive: 'marsh_tile.zip', buildArchives: ['marsh_tile.zip'], bank: 'marsh_tile' },
      minimapIcon: 'pond_mos.png',
    });
    expect(inst.minimap.icon).toBe('pond_mos.png');
    // The saved 3 or 4 is clamped by the max children drawn at construction, as childspawner.lua does.
    expect([3, 4]).toContain(inst.components.childspawner?.childreninside);
    expect(inst.components.inspectable?.nameoverride).toBe('pond');
    expect(inst.components.fishable?.fish.get('pondfish')).toEqual({ prefab: 'pondfish', build: 'fish01' });
    expect(inst.components.watersource?.available).toBe(true);
    expect(inst.components.worldsettingstimer?.ActiveTimerExists('ChildSpawner_SpawnPeriod')).toBe(true);
    // OnLoad restored the saved offsets, then OnInit's first snowlevel call parented the plants.
    scheduler.advance(0);
    expect(inst.plant_ents).toHaveLength(ponds[0]!.components.plants!.length);
    expect(plants.every(plant => plant.entityParent === inst && plant.persists === false)).toBe(true);
    expect(inst.frozen).toBe(false);
  } finally {
    dispose();
  }
});

it('rebuilds the idle_mos clip after tile sleep', async () => {
  const { scene, awake, spawn, dispose } = setup();
  try {
    const saved: EntitySaveRecord = {
      id: 'sleeping-pond',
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
    expect(inst.sprite.currentAnimation).toBe('idle_mos');
    expect(inst.sprite.sprite.value.appearance).toEqual(before.appearance);
  } finally {
    dispose();
  }
});

it('freezes on snow and thaws back to idle_mos', async () => {
  const { spawn, scheduler, snow, dispose } = setup();
  try {
    const inst = spawn({ id: 'frozen-pond', transform: { position: [0, 0, 0], rotationY: 0 }, components: {} });
    scheduler.advance(0);
    expect(inst.frozen).toBe(false);
    snow.set(0.5);
    await settle();
    expect(inst.frozen).toBe(true);
    expect(clip(inst)).toMatchObject({ name: 'frozen', loop: false });
    expect(inst.hasTag('slipperyfeettarget')).toBe(true);
    expect(inst.components.fishable?.IsFrozenOver()).toBe(true);
    snow.set(0);
    await settle();
    expect(inst.frozen).toBe(false);
    expect(clip(inst)).toMatchObject({ name: 'idle_mos', loop: true });
    expect(inst.hasTag('slipperyfeettarget')).toBe(false);
    expect(inst.components.fishable?.IsFrozenOver()).toBe(false);
  } finally {
    dispose();
  }
});

it('keeps a c_spawn pond through c_save and a reload, and rejects c_give', async () => {
  const first = setup(new THREE.Vector3(3, 0, -6)),
    second = setup(),
    inventory = createPickupInventory();
  try {
    expect(
      (await executeDebugCommand('c_spawn("pond_mos")', inventory, prefab => first.registry.spawn(prefab))).ok,
    ).toBe(true);
    expect((await executeDebugCommand('c_give("pond_mos")', inventory)).ok).toBe(false);
    first.scheduler.advance(0);
    const before = first.registry.exportRecords();
    expect(before.pond_mos).toHaveLength(1);
    expect(before.pond_mos![0]!.components).toMatchObject({
      childspawner: expect.objectContaining({ childreninside: expect.any(Number) }),
      worldsettingstimer: { timers: expect.any(Object) },
    });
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
    const saved = deserializeSave(json, SAVE_CATALOG).world.entities.pond_mos!;
    expect(saved).toEqual(before.pond_mos);
    await second.registry.restoreAll({ pond_mos: saved });
    const loaded = second.prefabs.get(saved[0]!.id);
    if (!(loaded instanceof PondInstance)) {
      throw new Error('The saved pond did not load');
    }
    expect(loaded.position.toArray()).toEqual([3, 0, -6]);
    expect(clip(loaded)).toMatchObject({ name: 'idle_mos', loop: true });
    expect([3, 4]).toContain(loaded.components.childspawner?.childreninside);
    // childspawner.lua does not save maxchildren, so the redrawn maximum may clamp the inside count on load.
    const [exported] = second.records();
    expect(exported).toMatchObject({ id: saved[0]!.id, transform: saved[0]!.transform });
    expect(exported!.components.childspawner!.childreninside!).toBeLessThanOrEqual(
      saved[0]!.components.childspawner!.childreninside!,
    );
  } finally {
    first.dispose();
    second.dispose();
    inventory.dispose();
  }
});
