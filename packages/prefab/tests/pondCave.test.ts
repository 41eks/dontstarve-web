import { PrefabDisplayGroup, SpriteState } from '@dontstarve-web/display';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { POND_CAVE_ID, pondPrefabs, PondInstance } from '../src/pond';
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
  const spawnGroundItem = vi.fn((_definition: { itemId: string }) => undefined);
  const definitions = pondPrefabs({
    scheduler,
    getWatchWorldContent: worldState.getWatchWorldContent,
    spawnGroundItem,
    // marsh_plant / pond_algae are another prefab family; this test only checks the child offsets and parenting.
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
  const spawn = (record: EntitySaveRecord) => prefabs.restore(POND_CAVE_ID, record) as PondInstance;
  const records = () => registry.exportRecords().pond_cave ?? [];
  const dispose = () => {
    registry.dispose();
    prefabs.dispose();
    displays.dispose();
    scheduler.dispose();
    worldState.dispose();
  };
  return { scene, awake, prefabs, registry, definitions, spawn, records, scheduler, plants, spawnGroundItem, dispose };
}
/** The imported default save's cave ponds, as the game's save reader parses them. */
async function importedPonds(): Promise<EntitySaveRecord[]> {
  const cluster = new URL('../../../public/saves/Cluster_1/', import.meta.url);
  const json = await readFile(new URL('Caves.json', cluster), 'utf8');
  const { session } = JSON.parse(json) as { session: { playerFile: string } };
  const { player } = JSON.parse(await readFile(new URL(session.playerFile, cluster), 'utf8')) as { player: unknown };
  return deserializeSave(json, SAVE_CATALOG, player).world.entities.pond_cave! as EntitySaveRecord[];
}
const clip = (inst: PrefabInstance) => inst.sprite.sprite.value.clip;
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('imports the cave ponds and rebuilds the acidic state from the saved acid level and nitre layout', async () => {
  const ponds = await importedPonds();
  expect(ponds).toHaveLength(50);
  const acidic = ponds.find(record => record.components.acidlevel?.current === 100)!;
  expect(acidic.components.nitreformations!.length).toBeGreaterThanOrEqual(3);
  const { spawn, definitions, scheduler, dispose } = setup();
  try {
    const inst = spawn(acidic);
    // The bank spells the acidic clip Idle_Nitre; the source asks for idle_nitre.
    expect(clip(inst)).toMatchObject({ name: 'Idle_Nitre', loop: true });
    expect(definitions[POND_CAVE_ID]).toMatchObject({
      assets: { animationArchive: 'marsh_tile.zip', buildArchives: ['marsh_tile.zip'], bank: 'marsh_tile' },
      minimapIcon: 'pond_cave.png',
    });
    expect(inst.minimap.icon).toBe('pond_cave.png');
    expect(inst.components.inspectable?.nameoverride).toBe('nitre_formation');
    expect(inst.components.workable?.GetWorkAction()).toBe('MINE');
    expect(inst.components.workable?.GetWorkLeft()).toBe(3);
    expect(inst.components.fishable?.IsFrozenOver()).toBe(true);
    expect(inst.components.watersource?.available).toBe(false);
    expect(inst.nitreformation_ents).toHaveLength(acidic.components.nitreformations!.length);
    expect(inst.highlightchildren).toBe(inst.nitreformation_ents);
    // nitre_formation.lua scales its art alone, not the child transform.
    const [nitre] = inst.nitreformation_ents!;
    expect(nitre.sprite.sprite.value.animScale).toEqual([0.75, 0.75]);
    expect(nitre.scale.toArray()).toEqual([1, 1, 1]);
    // The time-0 task spawns the algae plants.
    scheduler.advance(0);
    expect(inst.plant_ents!.length).toBeGreaterThanOrEqual(2);
  } finally {
    dispose();
  }
});

it('grows and dissolves the nitre with the acid level, and bubbles in between', async () => {
  const { spawn, scheduler, dispose } = setup();
  try {
    const inst = spawn({ id: 'cave-pond', transform: { position: [0, 0, 0], rotationY: 0 }, components: {} });
    scheduler.advance(0);
    expect(clip(inst)).toMatchObject({ name: 'idle_cave', loop: true });
    expect(inst.components.inspectable?.nameoverride).toBe('pond');
    inst.components.acidlevel!.SetPercent(1);
    expect(clip(inst)).toMatchObject({ name: 'Idle_Nitre', loop: true });
    expect(inst.components.workable?.GetWorkLeft()).toBe(3);
    expect(inst.nitreformation_ents!.length).toBeGreaterThanOrEqual(3);
    // A level between 0 and the work threshold only bubbles.
    inst.components.acidlevel!.SetPercent(0.05);
    expect(clip(inst)).toMatchObject({ name: 'bubble_cave', loop: true });
    inst.components.acidlevel!.SetPercent(0);
    expect(clip(inst)).toMatchObject({ name: 'idle_cave', loop: true });
    expect(inst.nitreformation_ents).toBeUndefined();
    expect(inst.components.inspectable?.nameoverride).toBe('pond');
  } finally {
    dispose();
  }
});

it('drops nitre and resets the work and acid when a miner finishes', async () => {
  const { spawn, scheduler, spawnGroundItem, dispose } = setup();
  try {
    const inst = spawn({ id: 'mined-pond', transform: { position: [0, 0, 0], rotationY: 0 }, components: {} });
    scheduler.advance(0);
    inst.components.acidlevel!.SetPercent(1);
    expect(inst.components.workable!.WorkedBy({}, 3)).toBe(true);
    // The acid reset to 0 returns the pond to normal, which disables the workable again.
    expect(inst.components.workable!.CanBeWorked()).toBe(false);
    expect(inst.components.acidlevel!.GetPercent()).toBe(0);
    expect(spawnGroundItem.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(spawnGroundItem.mock.calls.length).toBeLessThanOrEqual(4);
    expect(spawnGroundItem.mock.calls.every(([definition]) => definition.itemId === 'nitre')).toBe(true);
  } finally {
    dispose();
  }
});

it('keeps a c_spawn cave pond through c_save and a reload, and rejects c_give', async () => {
  const first = setup(new THREE.Vector3(3, 0, -6)),
    second = setup(),
    inventory = createPickupInventory();
  try {
    expect(
      (await executeDebugCommand('c_spawn("pond_cave")', inventory, prefab => first.registry.spawn(prefab))).ok,
    ).toBe(true);
    expect((await executeDebugCommand('c_give("pond_cave")', inventory)).ok).toBe(false);
    first.scheduler.advance(0);
    const before = first.registry.exportRecords();
    expect(before.pond_cave).toHaveLength(1);
    expect(before.pond_cave![0]!.components).toMatchObject({
      workable: { maxwork: 3, workleft: 3 },
      acidlevel: { current: 0 },
      childspawner: expect.objectContaining({ childreninside: expect.any(Number) }),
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
    const saved = deserializeSave(json, SAVE_CATALOG).world.entities.pond_cave!;
    expect(saved).toEqual(before.pond_cave);
    await second.registry.restoreAll({ pond_cave: saved });
    const loaded = second.prefabs.get(saved[0]!.id);
    if (!(loaded instanceof PondInstance)) {
      throw new Error('The saved cave pond did not load');
    }
    expect(loaded.position.toArray()).toEqual([3, 0, -6]);
    expect(clip(loaded)).toMatchObject({ name: 'idle_cave', loop: true });
    expect(loaded.components.workable?.GetWorkAction()).toBe('MINE');
    expect(loaded.components.workable?.CanBeWorked()).toBe(false);
    expect(second.records()).toEqual(saved);
  } finally {
    first.dispose();
    second.dispose();
    inventory.dispose();
  }
});
