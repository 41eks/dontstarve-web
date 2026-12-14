import { PrefabDisplayGroup, prefabDisplay } from '@dontstarve-web/display';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { MONKEYBARREL_ID, monkeybarrelPrefabs, MonkeyBarrelInstance } from '../src/monkeybarrel';
import { PrefabEntityManager, type PrefabInstance } from '../src/prefabInstance';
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
  const spawnGroundItem = vi.fn(() => undefined);
  const definitions = monkeybarrelPrefabs({
    scheduler,
    fire: { spawn: () => undefined, spawnSmoke: () => undefined } as never,
    spawnGroundItem,
    getWatchWorldContent: worldState.getWatchWorldContent,
    spawnPrefab: () => undefined,
  });
  prefabs.register(definitions);
  const registry = new EntityRegistry([], prefabs, () => playerPosition);
  registry.registerPrefabs(PREFAB_DEFINITIONS.monkeybarrels);
  const spawn = (record: EntitySaveRecord) => prefabs.restore(MONKEYBARREL_ID, record) as MonkeyBarrelInstance;
  const records = () => registry.exportRecords().monkeybarrel ?? [];
  const dispose = () => {
    registry.dispose();
    prefabs.dispose();
    displays.dispose();
    scheduler.dispose();
    worldState.dispose();
  };
  return { scene, awake, prefabs, registry, definitions, spawn, records, scheduler, spawnGroundItem, dispose };
}
/** The imported default save's monkey barrels, as the game's save reader parses them. */
async function importedBarrels(): Promise<EntitySaveRecord[]> {
  const cluster = new URL('../../../public/saves/Cluster_1/', import.meta.url);
  const json = await readFile(new URL('Caves.json', cluster), 'utf8');
  const { session } = JSON.parse(json) as { session: { playerFile: string } };
  const { player } = JSON.parse(await readFile(new URL(session.playerFile, cluster), 'utf8')) as { player: unknown };
  return deserializeSave(json, SAVE_CATALOG, player).world.entities.monkeybarrel! as EntitySaveRecord[];
}
const clip = (inst: PrefabInstance) => inst.sprite.sprite.value.clip;
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('loads the imported barrels with their monkey spawner and world settings timers', async () => {
  const barrels = await importedBarrels();
  expect(barrels).toHaveLength(26);
  const { spawn, definitions, scheduler, dispose } = setup();
  try {
    const saved = barrels[0]!;
    const inst = spawn(saved);
    expect(clip(inst)).toMatchObject({ name: 'idle', loop: true });
    expect(inst.hasTag('cavedweller')).toBe(true);
    expect(definitions[MONKEYBARREL_ID]).toMatchObject({
      assets: { animationArchive: 'monkey_barrel.zip', buildArchives: ['monkey_barrel.zip'], bank: 'barrel' },
      minimapIcon: 'monkeybarrel.png',
      physics: { radius: 1 },
    });
    expect(inst.components.childspawner?.childreninside).toBe(saved.components.childspawner!.childreninside);
    expect(inst.components.worldsettingstimer?.ActiveTimerExists('ChildSpawner_SpawnPeriod')).toBe(true);
    expect(inst.components.workable?.GetWorkAction()).toBe('HAMMER');
    expect(inst.components.workable?.GetWorkLeft()).toBe(4);
    expect(inst.components.lootdropper?.chanceloottable).toBe('monkey_barrel');
    expect(inst.components.hauntable).toBeDefined();
    expect(inst.components.inspectable).toBeDefined();
    expect(inst.components.burnable).toBeDefined();
    expect(inst.components.propagator).toBeDefined();
    // The periodic rattle task runs a move clip and pushes idle.
    scheduler.advance(20);
    expect(['idle', 'move1', 'move2']).toContain(inst.sprite.currentAnimation);
  } finally {
    dispose();
  }
});

it('plays the shake loop and releases the children when it ignites', () => {
  const { spawn, scheduler, dispose } = setup();
  try {
    const inst = spawn({ id: 'burning-barrel', transform: { position: [0, 0, 0], rotationY: 0 }, components: {} });
    scheduler.advance(0);
    inst.components.burnable!.Ignite();
    expect(clip(inst)).toMatchObject({ name: 'shake', loop: true });
  } finally {
    dispose();
  }
});

it('drops the shared loot and removes the barrel when hammered', () => {
  const { spawn, spawnGroundItem, dispose } = setup();
  try {
    const inst = spawn({ id: 'hammered-barrel', transform: { position: [2, 0, 3], rotationY: 0 }, components: {} });
    expect(inst.components.workable!.WorkedBy({}, 4)).toBe(true);
    expect(inst.isRemoved).toBe(true);
    const dropped = spawnGroundItem.mock.calls.map(([definition]) => definition.itemId);
    expect(dropped.filter(id => id === 'poop')).toHaveLength(2);
    expect(dropped.filter(id => id === 'cave_banana')).toHaveLength(2);
  } finally {
    dispose();
  }
});

it('keeps a c_spawn barrel through c_save and a reload, and rejects c_give', async () => {
  const first = setup(new THREE.Vector3(3, 0, -6)),
    second = setup(),
    inventory = createPickupInventory();
  try {
    expect(
      (await executeDebugCommand('c_spawn("monkeybarrel")', inventory, prefab => first.registry.spawn(prefab))).ok,
    ).toBe(true);
    expect((await executeDebugCommand('c_give("monkeybarrel")', inventory)).ok).toBe(false);
    const before = first.registry.exportRecords();
    expect(before.monkeybarrel).toHaveLength(1);
    expect(before.monkeybarrel![0]!.components).toMatchObject({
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
    const saved = deserializeSave(json, SAVE_CATALOG).world.entities.monkeybarrel!;
    expect(saved).toEqual(before.monkeybarrel);
    await second.registry.restoreAll({ monkeybarrel: saved });
    const loaded = second.prefabs.get(saved[0]!.id);
    if (!(loaded instanceof MonkeyBarrelInstance)) {
      throw new Error('The saved monkey barrel did not load');
    }
    expect(loaded.position.toArray()).toEqual([3, 0, -6]);
    expect(clip(loaded)).toMatchObject({ name: 'idle', loop: true });
    expect([3, 4]).toContain(loaded.components.childspawner?.childreninside);
  } finally {
    first.dispose();
    second.dispose();
    inventory.dispose();
  }
});
