import { stalagmiteRegistration } from '@dontstarve-web/prefab/stalagmite';
import { RopeBridgeManager } from '../../packages/componets/src/ropebridgemanager';
import * as THREE from 'three';
import { WORLD_TILES } from '@dontstarve-web/prefab/turfMap';
import { GROUND_ART_DEFINITIONS } from '@dontstarve-web/prefab/groundItems';
import { moonglassRockRegistration, petrifiedTreeRegistration, rockRegistration } from '@dontstarve-web/prefab/rocks';
import { caveinBoulderRegistration } from '@dontstarve-web/prefab/cavein_boulder';
import { moonrockseedRegistration } from '@dontstarve-web/prefab/moonrockseed';
import { SPECIFIC_BLUEPRINT_IDS } from '@dontstarve-web/prefab/blueprint';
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
import type { WorldMigratorShard } from '../../packages/componets/src/worldmigrator';
import { ShardPortals, type PlayerMigration } from '../migration';
import { grottoPoolRegistration } from '@dontstarve-web/prefab/grotto_pool';
import { pondRegistration } from '@dontstarve-web/prefab/pond';
import { supportPillarRegistration } from '@dontstarve-web/prefab/support_pillar';
import { hotspringRegistration } from '@dontstarve-web/prefab/hotspring';
import { lavaPondRegistration } from '@dontstarve-web/prefab/lava_pond';
import { wormholeRegistration } from '@dontstarve-web/prefab/wormhole';
import { portalRegistration } from '@dontstarve-web/prefab/portal';
import { resurrectionStoneRegistration } from '@dontstarve-web/prefab/resurrectionstone';
import { klausSackRegistration } from '@dontstarve-web/prefab/klaus_sack';
import { rockIceRegistration } from '@dontstarve-web/prefab/rock_ice';
import { rockIceTemperatureRegistration } from '@dontstarve-web/prefab/rock_ice_temperature';
import { sharkboiIceHazardRegistration } from '@dontstarve-web/prefab/sharkboi_ice_hazard';
import { GetTemperatureAtXZ } from '../../packages/componets/src/temperatureoverrider';
import { TUNING } from '../tuning';
import { daywalkerPillarRegistration } from '@dontstarve-web/prefab/daywalker_pillar';
import { nightmareGrowthRegistration, NightmareGrowthCrackInstance } from '@dontstarve-web/prefab/nightmaregrowth';
import { nightmareRockRegistration } from '@dontstarve-web/prefab/nightmarerock';
import { TILE_SIZE } from '../../packages/prefab/src/tile';
import { registerPrefabFamily, type ScenePrefabTarget } from './registry';
import type { ScenePrefabInputs } from './services';
import { SAVE_CATALOG } from '../save/catalog';
import { catalogLootSpawner } from './services';

export function registerStalagmites(
  target: ScenePrefabTarget,
  { groundItems }: ScenePrefabInputs<'worldState' | 'groundItems'>,
) {
  registerPrefabFamily(target, stalagmiteRegistration, {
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
    groundItems,
    worldFx,
  }: {
    groundItems: Pick<ScenePrefabInputs<'groundItems'>['groundItems'], 'spawnGroundItem'>;
    worldFx: Pick<ScenePrefabInputs<'worldFx'>['worldFx'], 'collapse'>;
  },
) {
  registerPrefabFamily(target, fossilStalkerRegistration, {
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
    worldState: Pick<ScenePrefabInputs<'worldState'>['worldState'], 'getWatchWorldContent'>;
    groundItems: Pick<ScenePrefabInputs<'groundItems'>['groundItems'], 'spawnGroundItem'>;
    turfMap: Pick<ScenePrefabInputs<'turfMap'>['turfMap'], 'getTileAtWorld'>;
  },
) {
  const { prefabs } = target;
  const spawnLoot: LootSpawn = (id, position) =>
    GROUND_ART_DEFINITIONS[id] ? groundLootSpawner(groundItems)(id, position) : undefined;
  registerPrefabFamily(target, statueMarbleRegistration, { spawnLoot });
  registerPrefabFamily(target, statueMaxwellRegistration, { spawnLoot });
  registerPrefabFamily(target, sculptureRegistration, {
    spawnLoot,
    getWatchWorldContent: worldState.getWatchWorldContent,
    spawnPrefab: (id, position) => (prefabs.has(id) ? prefabs.spawn(id, position) : undefined),
    isAboveGroundAtPoint: point => turfMap.getTileAtWorld(point) !== WORLD_TILES.INVALID,
  });
}

export function registerRocks(
  target: ScenePrefabTarget,
  { groundItems }: ScenePrefabInputs<'worldState' | 'groundItems'>,
) {
  const { prefabs } = target;
  const spawnGroundItem: SpawnGroundItem = (definition, position, options) =>
    groundItems.spawnGroundItem(definition, position, options);
  registerPrefabFamily(target, rockRegistration, {
    spawnGroundItem,
    spawnPrefab: (id, position) => prefabs.spawn(id, position),
  });
  registerPrefabFamily(target, petrifiedTreeRegistration, {
    spawnGroundItem,
    spawnPrefab: (id, position) => prefabs.spawn(id, position),
  });
  registerPrefabFamily(target, caveinBoulderRegistration, { spawnGroundItem });
  registerPrefabFamily(target, moonrockseedRegistration);
}

/** rock_ice.lua, rock_ice_temperature.lua and sharkboi_ice_hazard.lua; the first brings the ice_splash of all three. */
export function registerRockIces(
  target: ScenePrefabTarget,
  {
    worldState,
    groundItems,
    worldEvents,
    worldFx,
    turfMap,
  }: ScenePrefabInputs<'worldState' | 'groundItems' | 'worldEvents' | 'worldFx' | 'turfMap'>,
) {
  const { prefabs } = target;
  const world = {
    spawnGroundItem: groundItems.spawnGroundItem,
    spawnPrefab: (prefab: string, position: THREE.Vector3) => prefabs.spawn(prefab, position),
  };
  registerPrefabFamily(target, rockIceRegistration, {
    ...world,
    secondsUntilNextDay: now => TUNING.TOTAL_DAY_TIME - (now % TUNING.TOTAL_DAY_TIME),
  });
  registerPrefabFamily(target, rockIceTemperatureRegistration, {
    ...world,
    getLocalTemperature: (x, z) => GetTemperatureAtXZ(() => worldState.temperature.value, x, z),
  });
  registerPrefabFamily(target, sharkboiIceHazardRegistration, {
    ...world,
    worldEvents,
    fx: worldFx,
    isOcean: position => turfMap.isOceanAtWorld(position),
  });
}

export function registerMoonglassRocks(
  target: ScenePrefabTarget,
  { groundItems }: ScenePrefabInputs<'worldState' | 'groundItems'>,
) {
  registerPrefabFamily(target, moonglassRockRegistration, {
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
    registerWaterfallPool: (position, radius, large) =>
      worldState.soundPresentation.registerWaterfallPool(position, radius, large),
    getWatchWorldContent: worldState.getWatchWorldContent,
    fx: worldFx,
    spawnGroundItem: groundItems.spawnGroundItem,
    spawnPrefab: (id, position) => prefabs.spawn(id, position),
  });
}

export function registerLavaPonds(target: ScenePrefabTarget) {
  const { prefabs } = target;
  registerPrefabFamily(target, lavaPondRegistration, {
    spawnPrefab: (prefab, position) => prefabs.spawn(prefab, position),
  });
}

export function registerHotsprings(
  target: ScenePrefabTarget,
  { worldState, worldFx, groundItems }: ScenePrefabInputs<'worldState' | 'worldFx' | 'groundItems'>,
) {
  registerPrefabFamily(target, hotspringRegistration, {
    fx: worldFx,
    spawnGroundItem: groundItems.spawnGroundItem,
    getWatchWorldContent: worldState.getWatchWorldContent,
  });
}

export function registerWormholes(target: ScenePrefabTarget, { worldState }: ScenePrefabInputs<'worldState'>) {
  registerPrefabFamily(target, wormholeRegistration, {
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
    tickingarea: worldState.tickingarea,
    spawnGroundItem: groundItems.spawnGroundItem,
    spawnPrefab: (id, position) => target.prefabs.spawn(id, position),
  });
}

/** seasons.lua is not ported: TheWorld.state.winterlength is TUNING.WINTER_LENGTH, the default world's. */
const WINTER_LENGTH = 15;

export function registerKlausSacks(
  target: ScenePrefabTarget,
  {
    worldState,
    klaussackloot,
    inventory,
    groundItems,
  }: ScenePrefabInputs<'worldState' | 'klaussackloot' | 'inventory' | 'groundItems'>,
) {
  registerPrefabFamily(target, klausSackRegistration, {
    cycles: () => worldState.clock.value.cycles ?? 0,
    winterlength: () => WINTER_LENGTH,
    klaussackloot,
    spawnItem(prefab) {
      if (!SAVE_CATALOG.items[prefab] && !SPECIFIC_BLUEPRINT_IDS.includes(prefab)) {
        return undefined;
      }
      const item = inventory.entities.create({ itemId: prefab, count: 1 });
      inventory.configureItem(item);
      return item;
    },
    spawnLoot: catalogLootSpawner(groundItems),
  });
}

export function registerResurrectionStones(
  target: ScenePrefabTarget,
  { worldState, worldEvents, groundItems }: ScenePrefabInputs<'worldState' | 'worldEvents' | 'groundItems'>,
) {
  registerPrefabFamily(target, resurrectionStoneRegistration, {
    tickingarea: worldState.tickingarea,
    worldEvents,
    spawnGroundItem: groundItems.spawnGroundItem,
  });
}

export function registerNightmareGrowths(
  target: ScenePrefabTarget,
  { worldFx }: ScenePrefabInputs<'worldState' | 'worldFx'>,
) {
  const { prefabs } = target;
  registerPrefabFamily(target, nightmareGrowthRegistration, {
    fx: worldFx,
    spawnPrefab: (prefab, position) => prefabs.spawnAs(NightmareGrowthCrackInstance, prefab, position),
  });
}

export function registerMoonFissures(target: ScenePrefabTarget, { worldState }: ScenePrefabInputs<'worldState'>) {
  const { prefabs } = target;
  registerPrefabFamily(target, moonFissureRegistration, {
    getWatchWorldContent: worldState.getWatchWorldContent,
    spawnPrefab: (id, position) => prefabs.spawn(id, position),
  });
}

export function registerMoonAltars(
  target: ScenePrefabTarget,
  { worldEvents, groundItems }: ScenePrefabInputs<'worldState' | 'worldEvents' | 'groundItems'>,
) {
  registerPrefabFamily(target, moonAltarRegistration, {
    worldEvents,
    spawnPrefab: (id, position) => target.prefabs.spawn(id, position),
    spawnLoot: groundLootSpawner(groundItems),
  });
}

export function registerWatertreePillars(target: ScenePrefabTarget, { worldState }: ScenePrefabInputs<'worldState'>) {
  registerPrefabFamily(target, watertreePillarRegistration, {
    getWatchWorldContent: worldState.getWatchWorldContent,
  });
}

export function registerOceanTreePillars(
  target: ScenePrefabTarget,
  { worldState, groundItems }: ScenePrefabInputs<'worldState' | 'groundItems'>,
) {
  const { prefabs } = target;
  registerPrefabFamily(target, oceanTreePillarRegistration, {
    getWatchWorldContent: worldState.getWatchWorldContent,
    spawnLoot: catalogLootSpawner(groundItems),
    spawnPrefab: (id, position) => prefabs.spawn(id, position),
  });
}

export function registerMastMalbatross(target: ScenePrefabTarget, { worldState }: ScenePrefabInputs<'worldState'>) {
  registerPrefabFamily(target, mastMalbatrossRegistration, {
    getWatchWorldContent: worldState.getWatchWorldContent,
  });
}

export function registerSupportPillars(
  target: ScenePrefabTarget,
  { worldFx, groundItems, pathfinder, isCave }: ScenePrefabInputs<'worldFx' | 'groundItems' | 'pathfinder' | 'isCave'>,
) {
  const { prefabs } = target;
  registerPrefabFamily(target, supportPillarRegistration, {
    isCave,
    fx: worldFx,
    pathfinder,
    spawnGroundItem: groundItems.spawnGroundItem,
    spawnPrefab: (prefab, position) => prefabs.spawn(prefab, position),
  });
}

export function registerNightmareRocks(
  target: ScenePrefabTarget,
  { playerInstance, pathfinder }: ScenePrefabInputs<'worldState' | 'playerInstance' | 'pathfinder'>,
) {
  const { prefabs } = target;
  registerPrefabFamily(target, nightmareRockRegistration, {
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
    tickingarea: worldState.tickingarea,
    getWatchWorldContent: worldState.getWatchWorldContent,
    physics: world,
    spawnGroundItem: groundItems.spawnGroundItem,
    spawnPrefab: (prefab, position) => registry.SpawnPrefab(prefab, position),
  });
}

export function registerCaveEntrances(
  target: ScenePrefabTarget,
  { groundItems, shardLink, turfMap }: ScenePrefabInputs<'groundItems' | 'shardLink' | 'turfMap'>,
) {
  const { prefabs } = target;
  registerPrefabFamily(target, caveEntranceRegistration, {
    spawnGroundItem: groundItems.spawnGroundItem,
    spawnPrefab: (prefab, position) => prefabs.spawnAs(CaveEntranceInstance, prefab, position),
    shard: shardLink,
    // GetMigrationPortalLocation's TheWorld.Map.
    groundMap: turfMap,
  });
}

export function registerCaveExits(
  target: ScenePrefabTarget,
  { shardLink, turfMap }: ScenePrefabInputs<'shardLink' | 'turfMap'>,
) {
  registerPrefabFamily(target, caveExitRegistration, { shard: shardLink, groundMap: turfMap });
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

/** The world's shard link: it registers portals in ShardPortals and carries the player's migration out. */
export type ShardLink = WorldMigratorShard;

/**
 * ms_playerdespawnandmigrate reloads the destination shard's save, carrying player.migration: this world (`worldid`) and
 * the portal the player went through.
 */
export function createShardLink(
  worldid: string,
  migrateTo: (shard: string, migration: PlayerMigration | undefined) => void,
): ShardLink {
  return {
    isWorldAvailable: shard => shard === CAVES_SHARD || shard === MASTER_SHARD,
    isWorldFull: () => false,
    migratePlayer: (_player, portalid, shard) =>
      migrateTo(shard, portalid === undefined ? undefined : { worldid, portalid }),
    // playerspawner.lua OnRegisterMigrationPortal: table.insert(ShardPortals, portal).
    registerPortal: portal => {
      ShardPortals.push(portal);
      // OnUnregisterMigrationPortal: RemoveByValue(ShardPortals, portal).
      return () => {
        const index = ShardPortals.indexOf(portal);
        if (index >= 0) {
          ShardPortals.splice(index, 1);
        }
      };
    },
  };
}
