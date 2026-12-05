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
  withMigration,
  type PlayerMigration,
} from '../../src/migration';
import { testPlayer } from '../fixtures/testPlayer';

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
});

const record = (id: string, x: number, portal: number): EntitySaveRecord => ({
  id,
  transform: { position: [x, 0, 0], rotationY: 0 },
  components: { worldmigrator: { id: portal, receivedPortal: portal } },
});

/** One shard's world: its cave portals in a registry, linked through the application's shard link. */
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
  return {
    shardLink,
    migrateTo,
    prefabs,
    registry,
    dispose: () => {
      registry.dispose();
      prefabs.dispose();
      displays.dispose();
    },
  };
}

it('sends a player through a cave entrance to the cave exit that receives its portal id', async () => {
  const master = shard('Master'),
    caves = shard('Caves');
  try {
    await master.registry.restoreAll({ cave_entrance_open: [record('entrance4', 0, 4)] });
    await caves.registry.restoreAll({
      cave_exit: [record('exit5', 0, 5), record('exit4', 40 * WORLD_SCALE, 4)],
    });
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

    // The cave's ShardPortals hold its exits; the one linked to Master's portal 4 receives the player.
    const portal = GetMigrationPortalFromMigrationData(caves.shardLink.portals, readMigration(search)!);
    expect(portal).toBeInstanceOf(CaveExitInstance);
    expect(portal?.entityId).toBe('exit4');
    const activated = vi.fn();
    portal!.ListenForEvent('migration_activate_other', activated);
    const location = GetMigrationPortalLocation(
      portal!,
      () => true,
      () => 0,
    );
    // Just outside the exit's MakeObstaclePhysics(2), on the ground.
    expect(location.y).toBe(0);
    expect(location.distanceTo(portal!.position)).toBeCloseTo(2.5 * WORLD_SCALE);
    expect(activated).toHaveBeenCalledOnce();
    expect(GetMigrationPortalFromMigrationData(caves.shardLink.portals, { worldid: 'Caves', portalid: 4 })).toBe(
      undefined,
    );

    // c_save keeps the portal ids that pair the shards.
    expect(caves.registry.exportRecords().cave_exit.map(saved => saved.components)).toEqual([
      { worldmigrator: { id: 5, receivedPortal: 5 } },
      { worldmigrator: { id: 4, receivedPortal: 4 } },
    ]);
    // A removed portal leaves ShardPortals.
    portal!.remove();
    expect(GetMigrationPortalFromMigrationData(caves.shardLink.portals, migration!)).toBeUndefined();
  } finally {
    master.dispose();
    caves.dispose();
  }
});

it('returns a player through a cave exit to its surface entrance, opening a sealed one', async () => {
  const caves = shard('Caves'),
    master = shard('Master');
  try {
    await caves.registry.restoreAll({ cave_exit: [record('exit7', 0, 7)] });
    await master.registry.restoreAll({
      cave_entrance: [record('entrance7', 0, 7)],
      cave_entrance_open: [record('entrance4', 40 * WORLD_SCALE, 4)],
    });
    const [exit] = caves.prefabs.instances('cave_exit') as IterableIterator<CaveExitInstance>;
    expect(exit.hasTag('migrator')).toBe(true);

    // ACTIONS.MIGRATE.fn on cave_exit: shard_name "Master" with the exit's portal id.
    expect(createBufferedAction('MIGRATE', { doer: testPlayer(), target: exit }).do()).toBe(true);
    expect(caves.migrateTo).toHaveBeenCalledWith('Master', { worldid: 'Caves', portalid: 7 });
    const [[, migration]] = caves.migrateTo.mock.calls;

    const [closed] = master.prefabs.instances('cave_entrance') as IterableIterator<CaveEntranceInstance>;
    expect(closed.hasTag('migrator')).toBe(false);
    const portal = GetMigrationPortalFromMigrationData(master.shardLink.portals, migration!);
    expect(portal).toBe(closed);
    const location = GetMigrationPortalLocation(
      portal!,
      () => true,
      () => 0,
    );
    // Beside the entrance's MakeObstaclePhysics(1).
    expect(location.distanceTo(closed.position)).toBeCloseTo(1.5 * WORLD_SCALE);
    // activatebyother: OnWork(inst, nil, 0) replaces it with cave_entrance_open, which takes over its ids.
    expect(closed.isRemoved).toBe(true);
    const opened = [...master.prefabs.instances('cave_entrance_open')].find(
      inst => inst.position.distanceTo(location) < 2 * WORLD_SCALE,
    ) as CaveEntranceInstance;
    expect(opened.components.worldmigrator).toMatchObject({ id: 7, receivedPortal: 7, linkedWorld: 'Caves' });
    expect(opened.hasTag('migrator')).toBe(true);
    expect(GetMigrationPortalFromMigrationData(master.shardLink.portals, migration!)).toBe(opened);
  } finally {
    caves.dispose();
    master.dispose();
  }
});
