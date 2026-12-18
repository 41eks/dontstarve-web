import { stalagmiteRegistration } from '@dontstarve-web/prefab/stalagmite';
import { RopeBridgeManager } from '../../packages/componets/src/ropebridgemanager';
import * as THREE from 'three';
import { WORLD_TILES } from '@dontstarve-web/prefab/turfMap';
import { GROUND_ART_DEFINITIONS } from '@dontstarve-web/prefab/groundItems';
import { moonglassRockRegistration, petrifiedTreeRegistration, rockRegistration } from '@dontstarve-web/prefab/rocks';
import { caveinBoulderRegistration } from '@dontstarve-web/prefab/cavein_boulder';
import { moonrockseedRegistration } from '@dontstarve-web/prefab/moonrockseed';
import { groundLootSpawner, type SpawnGroundItem } from '@dontstarve-web/prefab/groundPrefab';
import { fossilStalkerRegistration } from '@dontstarve-web/prefab/fossil_stalker';
import { statueMarbleRegistration } from '@dontstarve-web/prefab/statue_marble';
import { statueMaxwellRegistration } from '@dontstarve-web/prefab/statuemaxwell';
import { sculptureRegistration } from '@dontstarve-web/prefab/sculptures';
import type { LootSpawn } from '../../packages/componets/src/lootdropper';
import { caveHoleRegistration } from '@dontstarve-web/prefab/cave_hole';
import { moonFissureRegistration } from '@dontstarve-web/prefab/moon_fissure';
import { moonAltarRegistration } from '@dontstarve-web/prefab/moon_altar';
import { watertreePillarRegistration } from '@dontstarve-web/prefab/watertree_pillar';
import { oceanTreePillarRegistration } from '@dontstarve-web/prefab/oceantree_pillar';
import { ROPE_BRIDGE_FX_ID, RopeBridgeFxInstance, ropeBridgePrefabs } from '@dontstarve-web/prefab/rope_bridge';
import { mastMalbatrossRegistration } from '@dontstarve-web/prefab/mast_malbatross';
import { vaultPillarRegistration } from '@dontstarve-web/prefab/vault_pillar';
import { caveEntranceRegistration, CaveEntranceInstance, CAVES_SHARD } from '@dontstarve-web/prefab/cave_entrance';
import { caveExitRegistration, MASTER_SHARD } from '@dontstarve-web/prefab/cave_exit';
import type { WorldMigratorInst, WorldMigratorShard } from '../../packages/componets/src/worldmigrator';
import type { PlayerMigration } from '../migration';
import { grottoPoolRegistration } from '@dontstarve-web/prefab/grotto_pool';
import { pondRegistration } from '@dontstarve-web/prefab/pond';
import { supportPillarRegistration } from '@dontstarve-web/prefab/support_pillar';
import { hotspringRegistration } from '@dontstarve-web/prefab/hotspring';
import { lavaPondRegistration } from '@dontstarve-web/prefab/lava_pond';
import { wormholeRegistration } from '@dontstarve-web/prefab/wormhole';
import { portalRegistration } from '@dontstarve-web/prefab/portal';
import { resurrectionStoneRegistration } from '@dontstarve-web/prefab/resurrectionstone';
import { daywalkerPillarRegistration } from '@dontstarve-web/prefab/daywalker_pillar';
import { nightmareGrowthRegistration, NightmareGrowthCrackInstance } from '@dontstarve-web/prefab/nightmaregrowth';
import { nightmareRockRegistration } from '@dontstarve-web/prefab/nightmarerock';
import { TILE_SIZE } from '../../packages/prefab/src/tile';
import { registerPrefabFamily, type ScenePrefabTarget } from './registry';
import type { ScenePrefabInputs } from './services';
import { catalogLootSpawner } from './services';

export function registerStalagmites(
  target: ScenePrefabTarget,
  { worldState, groundItems }: ScenePrefabInputs<'worldState' | 'groundItems'>,
) {
  registerPrefabFamily(target, stalagmiteRegistration, {
    scheduler: worldState.scheduler,
    spawnLoot: (id, position) => {
      const definition = GROUND_ART_DEFINITIONS[id];
      return definition
        ? groundItems.spawnGroundItem({ ...definition, icon: definition.icon ?? '', itemId: id, count: 1 }, position)
        : undefined;
    },
  });
}

export function registerFossilStalkers(
  target: ScenePrefabTarget,
  {
    worldState,
    groundItems,
    worldFx,
  }: {
    worldState: Pick<ScenePrefabInputs<'worldState'>['worldState'], 'scheduler'>;
    groundItems: Pick<ScenePrefabInputs<'groundItems'>['groundItems'], 'spawnGroundItem'>;
    worldFx: Pick<ScenePrefabInputs<'worldFx'>['worldFx'], 'collapse'>;
  },
) {
  registerPrefabFamily(target, fossilStalkerRegistration, {
    scheduler: worldState.scheduler,
    spawnLoot: groundLootSpawner(groundItems),
    fx: worldFx,
  });
}

/**
 * statue_marble.lua, statuemaxwell.lua and sculptures.lua sculpture_knightbody. Their loot spawns only items with ground
 * art: the chess sketches are not ported. SpawnPrefab finds no sculpture_knighthead, knight or shadow_knight yet.
 */
export function registerStatues(
  target: ScenePrefabTarget,
  {
    worldState,
    groundItems,
    turfMap,
  }: {
    worldState: Pick<ScenePrefabInputs<'worldState'>['worldState'], 'scheduler' | 'getWatchWorldContent'>;
    groundItems: Pick<ScenePrefabInputs<'groundItems'>['groundItems'], 'spawnGroundItem'>;
    turfMap: Pick<ScenePrefabInputs<'turfMap'>['turfMap'], 'getTileAtWorld'>;
  },
) {
  const { prefabs } = target;
  const spawnLoot: LootSpawn = (id, position) =>
    GROUND_ART_DEFINITIONS[id] ? groundLootSpawner(groundItems)(id, position) : undefined;
  registerPrefabFamily(target, statueMarbleRegistration, { scheduler: worldState.scheduler, spawnLoot });
  registerPrefabFamily(target, statueMaxwellRegistration, { scheduler: worldState.scheduler, spawnLoot });
  registerPrefabFamily(target, sculptureRegistration, {
    scheduler: worldState.scheduler,
    spawnLoot,
    getWatchWorldContent: worldState.getWatchWorldContent,
    spawnPrefab: (id, position) => (prefabs.has(id) ? prefabs.spawn(id, position) : undefined),
    isAboveGroundAtPoint: point => turfMap.getTileAtWorld(point) !== WORLD_TILES.INVALID,
  });
}

export function registerRocks(
  target: ScenePrefabTarget,
  { worldState, groundItems }: ScenePrefabInputs<'worldState' | 'groundItems'>,
) {
  const { prefabs } = target;
  const spawnGroundItem: SpawnGroundItem = (definition, position, options) =>
    groundItems.spawnGroundItem(definition, position, options);
  registerPrefabFamily(target, rockRegistration, {
    scheduler: worldState.scheduler,
    spawnGroundItem,
    spawnPrefab: (id, position) => prefabs.spawn(id, position),
  });
  registerPrefabFamily(target, petrifiedTreeRegistration, {
    scheduler: worldState.scheduler,
    spawnGroundItem,
    spawnPrefab: (id, position) => prefabs.spawn(id, position),
  });
  registerPrefabFamily(target, caveinBoulderRegistration, { spawnGroundItem });
  registerPrefabFamily(target, moonrockseedRegistration);
}

export function registerMoonglassRocks(
  target: ScenePrefabTarget,
  { worldState, groundItems }: ScenePrefabInputs<'worldState' | 'groundItems'>,
) {
  registerPrefabFamily(target, moonglassRockRegistration, {
    scheduler: worldState.scheduler,
    spawnGroundItem: groundItems.spawnGroundItem,
  });
}

export function registerCaveHoles(
  target: ScenePrefabTarget,
  {
    worldState,
    view,
    groundItems,
    worldEvents,
  }: ScenePrefabInputs<'worldState' | 'view' | 'groundItems' | 'worldEvents'>,
) {
  const { prefabs } = target;
  registerPrefabFamily(target, caveHoleRegistration, {
    getWatchWorldContent: worldState.getWatchWorldContent,
    cameraFacing: view.cameraFacing,
    spawnGroundItem: groundItems.spawnGroundItem,
    worldEvents,
    spawnPrefab: (id, position) => prefabs.spawn(id, position),
  });
}

export function registerVaultPillars(target: ScenePrefabTarget) {
  const { prefabs } = target;
  registerPrefabFamily(target, vaultPillarRegistration, { spawnPrefab: (id, position) => prefabs.spawn(id, position) });
}

export function registerGrottoPools(
  target: ScenePrefabTarget,
  { worldState, worldFx, groundItems }: ScenePrefabInputs<'worldState' | 'worldFx' | 'groundItems'>,
) {
  const { prefabs } = target;
  registerPrefabFamily(target, grottoPoolRegistration, {
    scheduler: worldState.scheduler,
    registerWaterfallPool: (position, radius, large) =>
      worldState.soundPresentation.registerWaterfallPool(position, radius, large),
    getWatchWorldContent: worldState.getWatchWorldContent,
    fx: worldFx,
    spawnGroundItem: groundItems.spawnGroundItem,
    spawnPrefab: (id, position) => prefabs.spawn(id, position),
  });
}

export function registerLavaPonds(target: ScenePrefabTarget, { worldState }: ScenePrefabInputs<'worldState'>) {
  const { prefabs } = target;
  registerPrefabFamily(target, lavaPondRegistration, {
    scheduler: worldState.scheduler,
    spawnPrefab: (prefab, position) => prefabs.spawn(prefab, position),
  });
}

export function registerHotsprings(
  target: ScenePrefabTarget,
  { worldState, worldFx, groundItems }: ScenePrefabInputs<'worldState' | 'worldFx' | 'groundItems'>,
) {
  registerPrefabFamily(target, hotspringRegistration, {
    scheduler: worldState.scheduler,
    fx: worldFx,
    spawnGroundItem: groundItems.spawnGroundItem,
    getWatchWorldContent: worldState.getWatchWorldContent,
  });
}

export function registerWormholes(target: ScenePrefabTarget, { worldState }: ScenePrefabInputs<'worldState'>) {
  registerPrefabFamily(target, wormholeRegistration, {
    scheduler: worldState.scheduler,
    getWatchWorldContent: worldState.getWatchWorldContent,
  });
}

export function registerPortals(
  target: ScenePrefabTarget,
  { worldState, isCave, worldEvents }: ScenePrefabInputs<'worldState' | 'isCave' | 'worldEvents'>,
) {
  const { prefabs } = target;
  registerPrefabFamily(target, portalRegistration, {
    worldEvents,
    scheduler: worldState.scheduler,
    portalRez: worldState.portalRez,
    isCave,
    spawnPrefab: (id, position) => prefabs.spawn(id, position),
  });
}

export function registerDaywalkerPillars(
  target: ScenePrefabTarget,
  { worldState, groundItems }: ScenePrefabInputs<'worldState' | 'groundItems'>,
) {
  registerPrefabFamily(target, daywalkerPillarRegistration, {
    scheduler: worldState.scheduler,
    tickingarea: worldState.tickingarea,
    spawnGroundItem: groundItems.spawnGroundItem,
    spawnPrefab: (id, position) => target.prefabs.spawn(id, position),
  });
}

export function registerResurrectionStones(
  target: ScenePrefabTarget,
  { worldState, worldEvents, groundItems }: ScenePrefabInputs<'worldState' | 'worldEvents' | 'groundItems'>,
) {
  registerPrefabFamily(target, resurrectionStoneRegistration, {
    scheduler: worldState.scheduler,
    tickingarea: worldState.tickingarea,
    worldEvents,
    spawnGroundItem: groundItems.spawnGroundItem,
  });
}

export function registerNightmareGrowths(
  target: ScenePrefabTarget,
  { worldState, worldFx }: ScenePrefabInputs<'worldState' | 'worldFx'>,
) {
  const { prefabs } = target;
  registerPrefabFamily(target, nightmareGrowthRegistration, {
    scheduler: worldState.scheduler,
    fx: worldFx,
    spawnPrefab: (prefab, position) => prefabs.spawnAs(NightmareGrowthCrackInstance, prefab, position),
  });
}

export function registerMoonFissures(target: ScenePrefabTarget, { worldState }: ScenePrefabInputs<'worldState'>) {
  const { prefabs } = target;
  registerPrefabFamily(target, moonFissureRegistration, {
    scheduler: worldState.scheduler,
    getWatchWorldContent: worldState.getWatchWorldContent,
    spawnPrefab: (id, position) => prefabs.spawn(id, position),
  });
}

export function registerMoonAltars(
  target: ScenePrefabTarget,
  { worldState, worldEvents, groundItems }: ScenePrefabInputs<'worldState' | 'worldEvents' | 'groundItems'>,
) {
  registerPrefabFamily(target, moonAltarRegistration, {
    scheduler: worldState.scheduler,
    worldEvents,
    spawnPrefab: (id, position) => target.prefabs.spawn(id, position),
    spawnLoot: groundLootSpawner(groundItems),
  });
}

export function registerWatertreePillars(target: ScenePrefabTarget, { worldState }: ScenePrefabInputs<'worldState'>) {
  registerPrefabFamily(target, watertreePillarRegistration, {
    scheduler: worldState.scheduler,
    getWatchWorldContent: worldState.getWatchWorldContent,
  });
}

export function registerOceanTreePillars(
  target: ScenePrefabTarget,
  { worldState, groundItems }: ScenePrefabInputs<'worldState' | 'groundItems'>,
) {
  const { prefabs } = target;
  registerPrefabFamily(target, oceanTreePillarRegistration, {
    scheduler: worldState.scheduler,
    getWatchWorldContent: worldState.getWatchWorldContent,
    spawnLoot: catalogLootSpawner(groundItems),
    spawnPrefab: (id, position) => prefabs.spawn(id, position),
  });
}

export function registerMastMalbatross(target: ScenePrefabTarget, { worldState }: ScenePrefabInputs<'worldState'>) {
  registerPrefabFamily(target, mastMalbatrossRegistration, {
    scheduler: worldState.scheduler,
    getWatchWorldContent: worldState.getWatchWorldContent,
  });
}

export function registerSupportPillars(
  target: ScenePrefabTarget,
  {
    worldState,
    worldFx,
    groundItems,
    pathfinder,
  }: ScenePrefabInputs<'worldState' | 'worldFx' | 'groundItems' | 'pathfinder'>,
) {
  const { prefabs } = target;
  registerPrefabFamily(target, supportPillarRegistration, {
    scheduler: worldState.scheduler,
    fx: worldFx,
    pathfinder,
    spawnGroundItem: groundItems.spawnGroundItem,
    spawnPrefab: (prefab, position) => prefabs.spawn(prefab, position),
  });
}

export function registerNightmareRocks(
  target: ScenePrefabTarget,
  { worldState, playerInstance, pathfinder }: ScenePrefabInputs<'worldState' | 'playerInstance' | 'pathfinder'>,
) {
  const { prefabs } = target;
  registerPrefabFamily(target, nightmareRockRegistration, {
    scheduler: worldState.scheduler,
    spawnPrefab: (prefab, position) => prefabs.spawn(prefab, position),
    getPlayers: () => [playerInstance],
    pathfinder,
  });
}

export function registerPonds(
  target: ScenePrefabTarget,
  { worldState, world, groundItems }: ScenePrefabInputs<'worldState' | 'world' | 'groundItems'>,
) {
  const { registry } = target;
  registerPrefabFamily(target, pondRegistration, {
    scheduler: worldState.scheduler,
    tickingarea: worldState.tickingarea,
    getWatchWorldContent: worldState.getWatchWorldContent,
    physics: world,
    spawnGroundItem: groundItems.spawnGroundItem,
    spawnPrefab: (prefab, position) => registry.SpawnPrefab(prefab, position),
  });
}

export function registerCaveEntrances(
  target: ScenePrefabTarget,
  { groundItems, shardLink }: ScenePrefabInputs<'groundItems' | 'shardLink'>,
) {
  const { prefabs } = target;
  registerPrefabFamily(target, caveEntranceRegistration, {
    spawnGroundItem: groundItems.spawnGroundItem,
    spawnPrefab: (prefab, position) => prefabs.spawnAs(CaveEntranceInstance, prefab, position),
    shard: shardLink,
  });
}

export function registerCaveExits(target: ScenePrefabTarget, { shardLink }: ScenePrefabInputs<'shardLink'>) {
  registerPrefabFamily(target, caveExitRegistration, { shard: shardLink });
}

/** rope_bridge.lua's rope_bridge_fx (with its rope and icon entities) and the cave's ropebridgemanager. */
export function registerRopeBridges(
  target: ScenePrefabTarget,
  { turfMap, view }: ScenePrefabInputs<'turfMap' | 'view'>,
): RopeBridgeManager {
  const { prefabs } = target;
  prefabs.register(
    ropeBridgePrefabs({
      cameraFacing: view.cameraFacing,
      spawnPrefab: (id, position) => prefabs.spawn(id, position),
    }),
  );
  return new RopeBridgeManager(
    {
      *ropeBridges() {
        for (const tile of turfMap.exportTiles()) {
          if (tile.tileId === WORLD_TILES.ROPE_BRIDGE && tile.ropeBridge) {
            yield [tile.col, tile.row, tile.ropeBridge] as const;
          }
        }
      },
      tileCenter: (col, row) => ({ x: (col + 0.5) * TILE_SIZE, z: (row + 0.5) * TILE_SIZE }),
    },
    (x, z) => prefabs.spawnAs(RopeBridgeFxInstance, ROPE_BRIDGE_FX_ID, new THREE.Vector3(x, 0, z)),
  );
}

/** The world's shard link: ShardPortals, the portals that registered with it, and the player's migration out. */
export interface ShardLink extends WorldMigratorShard {
  readonly portals: ReadonlySet<WorldMigratorInst>;
}

/**
 * ms_playerdespawnandmigrate reloads the destination shard's save, carrying player.migration: this world (`worldid`) and
 * the portal the player went through.
 */
export function createShardLink(
  worldid: string,
  migrateTo: (shard: string, migration: PlayerMigration | undefined) => void,
): ShardLink {
  const portals = new Set<WorldMigratorInst>();
  return {
    isWorldAvailable: shard => shard === CAVES_SHARD || shard === MASTER_SHARD,
    isWorldFull: () => false,
    migratePlayer: (_player, portalid, shard) =>
      migrateTo(shard, portalid === undefined ? undefined : { worldid, portalid }),
    registerPortal: portal => {
      portals.add(portal);
      return () => portals.delete(portal);
    },
    portals,
  };
}
