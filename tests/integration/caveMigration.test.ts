import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PrefabDisplayGroup } from '@dontstarve-web/display';
import { createMemo } from '@dontstarve-web/signals';
import { caveEntrancePrefabs, CaveEntranceInstance } from '../../packages/prefab/src/cave_entrance';
import { caveExitPrefabs, CaveExitInstance } from '../../packages/prefab/src/cave_exit';
import { PrefabEntityManager, type PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { WORLD_SCALE } from '../../packages/prefab/src/tile';
import type { EntitySaveRecord } from '../../packages/prefab/src/saveRecord';
import { createBufferedAction } from '../../packages/stategraphs/src/actionfns';
import { EntityRegistry } from '../../src/entityRegistry';
import { PREFAB_DEFINITIONS } from '../../src/prefabDefinitions';
import { createShardLink } from '../../src/scenePrefabs/terrain';
import {
  GetMigrationPortalFromMigrationData,
  GetMigrationPortalLocation,
  readMigration,
  ShardPortals,
  withMigration,
  type PlayerMigration,
} from '../../src/migration';
import { testPlayer } from '../fixtures/testPlayer';
import { loadInitialSave } from '../../src/save/loadSave';
import { storeMigratedPlayer } from '../../src/save/migration';
import { savePlayer } from '../../src/save/serialize';

vi.mock('../../packages/prefab/src/sound', () => ({
  PreloadSounds: vi.fn(async () => {}),
  PlaySound: vi.fn(() => ({ stop: vi.fn() })),
}));
beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  // Each test removes its portals, which leave ShardPortals.
  expect(ShardPortals).toEqual([]);
});

const record = (id: string, x: number, portal: number): EntitySaveRecord => ({
  id,
  transform: { position: [x, 0, 0], rotationY: 0 },
  components: { worldmigrator: { id: portal, receivedPortal: portal } },
});

/**
 * One shard's world: its cave portals in a registry, linked through the application's shard link. Like DST's shard
 * processes, one shard's world is disposed before the next one's portals join ShardPortals.
 */
function shard(worldid: 'Master' | 'Caves') {
  const migrateTo = vi.fn<(shard: string, migration: PlayerMigration | undefined) => void>();
  const shardLink = createShardLink(worldid, migrateTo);
  const displays = new PrefabDisplayGroup(new THREE.Scene());
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    physics: new CANNON.World(),
    tickingarea: () => createMemo(() => true),
  });
  prefabs.register(
    caveEntrancePrefabs({
      shard: shardLink,
      spawnGroundItem: () => undefined,
      spawnPrefab: (prefab, position) => prefabs.spawnAs(CaveEntranceInstance, prefab, position),
    }),
  );
  prefabs.register(caveExitPrefabs({ shard: shardLink }));
  const registry = new EntityRegistry([], prefabs, () => new THREE.Vector3());
  registry.registerPrefabs(PREFAB_DEFINITIONS.caveEntrances);
  registry.registerPrefabs(PREFAB_DEFINITIONS.caveExits);
  let disposed = false;
  return {
    shardLink,
    migrateTo,
    prefabs,
    registry,
    // Leaving a shard mid-test disposes it; the finally block then skips it.
    dispose: () => {
      if (disposed) {
        return;
      }
      disposed = true;
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
    },
  };
}

it('sends a player through a cave entrance to the cave exit that receives its portal id', async () => {
  const master = shard('Master');
  let caves: ReturnType<typeof shard> | undefined;
  try {
    await master.registry.restoreAll({ cave_entrance_open: [record('entrance4', 0, 4)] });
    const [entrance] = master.prefabs.instances('cave_entrance_open') as IterableIterator<CaveEntranceInstance>;
    expect(entrance.components.worldmigrator.id).toBe(4);
    expect(entrance.hasTag('migrator')).toBe(true);

    // ACTIONS.MIGRATE.fn: the portal's id goes with the player to the linked shard.
    expect(createBufferedAction('MIGRATE', { doer: testPlayer(), target: entrance }).do()).toBe(true);
    expect(master.migrateTo).toHaveBeenCalledWith('Caves', { worldid: 'Master', portalid: 4 });
    const [[, migration]] = master.migrateTo.mock.calls;
    const search = withMigration('?save=Cluster_1%2FCaves.json', migration);
    expect(new URLSearchParams(search).get('save')).toBe('Cluster_1/Caves.json');
    expect(readMigration(search)).toEqual({ worldid: 'Master', portalid: 4 });
    expect(readMigration(withMigration(search, undefined))).toBeUndefined();

    // The player leaves Master; the cave shard loads.
    master.dispose();
    caves = shard('Caves');
    await caves.registry.restoreAll({
      cave_exit: [record('exit5', 0, 5), record('exit4', 40 * WORLD_SCALE, 4)],
    });
    // The cave's ShardPortals hold its exits; the one linked to Master's portal 4 receives the player.
    const portal = GetMigrationPortalFromMigrationData(readMigration(search)!);
    expect(portal).toBeInstanceOf(CaveExitInstance);
    expect(portal?.entityId).toBe('exit4');
    const activated = vi.fn();
    portal!.ListenForEvent('migration_activate_other', activated);
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const location = GetMigrationPortalLocation(testPlayer(), readMigration(search)!);
    // Just outside the exit's MakeObstaclePhysics(2), on the ground.
    expect(location?.[1]).toBe(0);
    expect(new THREE.Vector3(...location!).distanceTo(portal!.position)).toBeCloseTo(2.5 * WORLD_SCALE);
    expect(activated).toHaveBeenCalledOnce();
    expect(GetMigrationPortalFromMigrationData({ worldid: 'Caves', portalid: 4 })).toBe(undefined);
    // Without a matching portal the dest and spawn-point branches are not ported: the saved position stands.
    expect(GetMigrationPortalLocation(testPlayer(), { worldid: 'Caves', portalid: 4 })).toBeUndefined();

    // c_save keeps the portal ids that pair the shards.
    expect(caves.registry.exportRecords().cave_exit.map(saved => saved.components)).toEqual([
      { worldmigrator: { id: 5, receivedPortal: 5 } },
      { worldmigrator: { id: 4, receivedPortal: 4 } },
    ]);
    // A removed portal leaves ShardPortals.
    portal!.remove();
    expect(GetMigrationPortalFromMigrationData(migration!)).toBeUndefined();
  } finally {
    master.dispose();
    caves?.dispose();
  }
});

it('returns a player through a cave exit to its surface entrance, opening a sealed one', async () => {
  const caves = shard('Caves');
  let master: ReturnType<typeof shard> | undefined;
  try {
    await caves.registry.restoreAll({ cave_exit: [record('exit7', 0, 7)] });
    const [exit] = caves.prefabs.instances('cave_exit') as IterableIterator<CaveExitInstance>;
    expect(exit.hasTag('migrator')).toBe(true);

    // ACTIONS.MIGRATE.fn on cave_exit: shard_name "Master" with the exit's portal id.
    expect(createBufferedAction('MIGRATE', { doer: testPlayer(), target: exit }).do()).toBe(true);
    expect(caves.migrateTo).toHaveBeenCalledWith('Master', { worldid: 'Caves', portalid: 7 });
    const [[, migration]] = caves.migrateTo.mock.calls;

    // The player leaves the caves; Master loads.
    caves.dispose();
    master = shard('Master');
    await master.registry.restoreAll({
      cave_entrance: [record('entrance7', 0, 7)],
      cave_entrance_open: [record('entrance4', 40 * WORLD_SCALE, 4)],
    });
    const [closed] = master.prefabs.instances('cave_entrance') as IterableIterator<CaveEntranceInstance>;
    expect(closed.hasTag('migrator')).toBe(false);
    const portal = GetMigrationPortalFromMigrationData(migration!);
    expect(portal).toBe(closed);
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const location = new THREE.Vector3(...GetMigrationPortalLocation(testPlayer(), migration!)!);
    // Beside the entrance's MakeObstaclePhysics(1).
    expect(location.distanceTo(closed.position)).toBeCloseTo(1.5 * WORLD_SCALE);
    // activatebyother: OnWork(inst, nil, 0) replaces it with cave_entrance_open, which takes over its ids.
    expect(closed.isRemoved).toBe(true);
    const opened = [...master.prefabs.instances('cave_entrance_open')].find(
      inst => inst.position.distanceTo(location) < 2 * WORLD_SCALE,
    ) as CaveEntranceInstance;
    expect(opened.components.worldmigrator).toMatchObject({ id: 7, receivedPortal: 7, linkedWorld: 'Caves' });
    expect(opened.hasTag('migrator')).toBe(true);
    expect(GetMigrationPortalFromMigrationData(migration!)).toBe(opened);
  } finally {
    caves.dispose();
    master?.dispose();
  }
});

/** A tab's sessionStorage. */
function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: key => items.get(key) ?? null,
    key: index => [...items.keys()][index] ?? null,
    removeItem: key => void items.delete(key),
    setItem: (key, value) => void items.set(key, String(value)),
  };
}

it("carries the player's inventory, builds and stats to the destination shard", async () => {
  const master = await loadInitialSave('?save=Cluster_1/Master.json', '/');
  const caves = await loadInitialSave('?save=Cluster_1/Caves.json', '/');
  // The surface player as it walks into entrance 4: a revived ghost with lowered stats and the surface inventory.
  const leaving = savePlayer(
    { ...master.players.local, ghost: true },
    {
      playerTransform: { position: [10, 0, 20], rotationY: 0 },
      inventory: { inventory: master.players.local.inventory, bufferedBuilds: [{ recipeId: 'campfire' }] },
      playerStats: { health: 42, hunger: 75.5, sanity: 120, penalty: 0.25 },
      playerData: {},
    },
  );
  expect(leaving.ghost).toBeUndefined();
  expect(leaving.inventory).not.toEqual(caves.players.local.inventory);

  const storage = memoryStorage();
  storeMigratedPlayer(storage, { worldid: 'Master', portalid: 4 }, leaving);
  const search = '?save=Cluster_1%2FCaves.json&migrationWorld=Master&migrationPortal=4';
  const arrived = await loadInitialSave(search, '/', storage);
  expect(arrived.world.shardId).toBe(caves.world.shardId);
  expect(arrived.players.local).toEqual({
    ...leaving,
    shardId: caves.players.local.shardId,
    // The cave's saved position stands until its matching exit places the player.
    transform: caves.players.local.transform,
  });
  // Taken once: reloading the cave afterwards loads its own Session player.
  expect(storage.length).toBe(0);
  expect((await loadInitialSave(search, '/', storage)).players.local).toEqual(caves.players.local);

  // A record left by another migration is not applied.
  storeMigratedPlayer(storage, { worldid: 'Master', portalid: 5 }, leaving);
  expect((await loadInitialSave(search, '/', storage)).players.local).toEqual(caves.players.local);
});
