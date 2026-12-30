import { stalagmiteRegistration } from '@dontstarve-web/prefab/stalagmite';
import { RopeBridgeManager } from '../../packages/componets/src/ropebridgemanager';
import * as THREE from 'three';
import { WORLD_TILES } from '@dontstarve-web/prefab/turfMap';
import { moonglassRockRegistration, petrifiedTreeRegistration, rockRegistration } from '@dontstarve-web/prefab/rocks';
import { caveinBoulderRegistration } from '@dontstarve-web/prefab/cavein_boulder';
import { moonrockseedRegistration } from '@dontstarve-web/prefab/moonrockseed';
import { fossilStalkerRegistration } from '@dontstarve-web/prefab/fossil_stalker';
import { statueMarbleRegistration } from '@dontstarve-web/prefab/statue_marble';
import { statueMaxwellRegistration } from '@dontstarve-web/prefab/statuemaxwell';
import { sculptureRegistration } from '@dontstarve-web/prefab/sculptures';
import { caveHoleRegistration } from '@dontstarve-web/prefab/cave_hole';
import { moonFissureRegistration } from '@dontstarve-web/prefab/moon_fissure';
import { moonAltarRegistration } from '@dontstarve-web/prefab/moon_altar';
import { watertreePillarRegistration } from '@dontstarve-web/prefab/watertree_pillar';
import { oceanTreePillarRegistration } from '@dontstarve-web/prefab/oceantree_pillar';
import { ROPE_BRIDGE_FX_ID, RopeBridgeFxInstance, ropeBridgePrefabs } from '@dontstarve-web/prefab/rope_bridge';
import { mastMalbatrossRegistration } from '@dontstarve-web/prefab/mast_malbatross';
import { vaultPillarRegistration } from '@dontstarve-web/prefab/vault_pillar';
import { caveEntranceRegistration, CAVES_SHARD } from '@dontstarve-web/prefab/cave_entrance';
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
import { nightmareGrowthRegistration } from '@dontstarve-web/prefab/nightmaregrowth';
import { nightmareRockRegistration } from '@dontstarve-web/prefab/nightmarerock';
import { TILE_SIZE } from '../../packages/prefab/src/tile';
import { registerPrefabFamily, type ScenePrefabTarget } from './registry';
import type { ScenePrefabInputs } from './services';

export function registerStalagmites(target: ScenePrefabTarget) {
  registerPrefabFamily(target, stalagmiteRegistration);
}

export function registerFossilStalkers(target: ScenePrefabTarget) {
  registerPrefabFamily(target, fossilStalkerRegistration);
}

/**
 * statue_marble.lua, statuemaxwell.lua and sculptures.lua sculpture_knightbody. SpawnPrefab finds no
 * sculpture_knighthead, knight or shadow_knight yet.
 */
export function registerStatues(target: ScenePrefabTarget) {
  registerPrefabFamily(target, statueMarbleRegistration);
  registerPrefabFamily(target, statueMaxwellRegistration);
  registerPrefabFamily(target, sculptureRegistration);
}

export function registerRocks(target: ScenePrefabTarget) {
  registerPrefabFamily(target, rockRegistration);
  registerPrefabFamily(target, petrifiedTreeRegistration);
  registerPrefabFamily(target, caveinBoulderRegistration);
  registerPrefabFamily(target, moonrockseedRegistration);
}

/** rock_ice.lua, rock_ice_temperature.lua and sharkboi_ice_hazard.lua; the first brings the ice_splash of all three. */
export function registerRockIces(
  target: ScenePrefabTarget,
  { worldState, turfMap }: ScenePrefabInputs<'worldState' | 'turfMap'>,
) {
  const world = {};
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
    isOcean: position => turfMap.IsOceanTileAtPoint(position.x, position.y, position.z),
  });
}

export function registerMoonglassRocks(target: ScenePrefabTarget) {
  registerPrefabFamily(target, moonglassRockRegistration);
}

export function registerCaveHoles(target: ScenePrefabTarget, { view }: ScenePrefabInputs<'view'>) {
  registerPrefabFamily(target, caveHoleRegistration, {
    cameraFacing: view.cameraFacing,
  });
}

export function registerVaultPillars(target: ScenePrefabTarget) {
  registerPrefabFamily(target, vaultPillarRegistration);
}

export function registerGrottoPools(target: ScenePrefabTarget, { worldState }: ScenePrefabInputs<'worldState'>) {
  registerPrefabFamily(target, grottoPoolRegistration, {
    registerWaterfallPool: (position, radius, large) =>
      worldState.soundPresentation.registerWaterfallPool(position, radius, large),
  });
}

export function registerLavaPonds(target: ScenePrefabTarget) {
  registerPrefabFamily(target, lavaPondRegistration, {});
}

export function registerHotsprings(target: ScenePrefabTarget) {
  registerPrefabFamily(target, hotspringRegistration, {});
}

export function registerWormholes(target: ScenePrefabTarget) {
  registerPrefabFamily(target, wormholeRegistration);
}

export function registerPortals(target: ScenePrefabTarget, { worldState }: ScenePrefabInputs<'worldState'>) {
  registerPrefabFamily(target, portalRegistration, {
    portalRez: worldState.portalRez,
  });
}

export function registerDaywalkerPillars(target: ScenePrefabTarget, { worldState }: ScenePrefabInputs<'worldState'>) {
  registerPrefabFamily(target, daywalkerPillarRegistration, {
    tickingarea: worldState.tickingarea,
  });
}

/** seasons.lua is not ported: TheWorld.state.winterlength is TUNING.WINTER_LENGTH, the default world's. */
const WINTER_LENGTH = 15;

export function registerKlausSacks(
  target: ScenePrefabTarget,
  { worldState, klaussackloot }: ScenePrefabInputs<'worldState' | 'klaussackloot'>,
) {
  registerPrefabFamily(target, klausSackRegistration, {
    cycles: () => worldState.clock.value.cycles ?? 0,
    winterlength: () => WINTER_LENGTH,
    klaussackloot,
  });
}

export function registerResurrectionStones(target: ScenePrefabTarget, { worldState }: ScenePrefabInputs<'worldState'>) {
  registerPrefabFamily(target, resurrectionStoneRegistration, {
    tickingarea: worldState.tickingarea,
  });
}

export function registerNightmareGrowths(target: ScenePrefabTarget) {
  registerPrefabFamily(target, nightmareGrowthRegistration, {});
}

export function registerMoonFissures(target: ScenePrefabTarget) {
  registerPrefabFamily(target, moonFissureRegistration);
}

export function registerMoonAltars(target: ScenePrefabTarget) {
  registerPrefabFamily(target, moonAltarRegistration, {});
}

export function registerWatertreePillars(target: ScenePrefabTarget) {
  registerPrefabFamily(target, watertreePillarRegistration);
}

export function registerOceanTreePillars(target: ScenePrefabTarget) {
  registerPrefabFamily(target, oceanTreePillarRegistration);
}

export function registerMastMalbatross(target: ScenePrefabTarget) {
  registerPrefabFamily(target, mastMalbatrossRegistration);
}

export function registerSupportPillars(target: ScenePrefabTarget) {
  registerPrefabFamily(target, supportPillarRegistration);
}

export function registerNightmareRocks(target: ScenePrefabTarget) {
  registerPrefabFamily(target, nightmareRockRegistration);
}

export function registerPonds(
  target: ScenePrefabTarget,
  { worldState, world }: ScenePrefabInputs<'worldState' | 'world'>,
) {
  registerPrefabFamily(target, pondRegistration, {
    tickingarea: worldState.tickingarea,
    physics: world,
  });
}

export function registerCaveEntrances(target: ScenePrefabTarget, { shardLink }: ScenePrefabInputs<'shardLink'>) {
  registerPrefabFamily(target, caveEntranceRegistration, {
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
export type ShardLink = WorldMigratorShard & { readonly worldid: string };

/**
 * ms_playerdespawnandmigrate reloads the destination shard's save, carrying player.migration: this world (`worldid`) and
 * the portal the player went through.
 */
export function createShardLink(
  worldid: string,
  migrateTo: (shard: string, migration: PlayerMigration | undefined) => void,
): ShardLink {
  return {
    worldid,
    isWorldAvailable: shard => shard === CAVES_SHARD || shard === MASTER_SHARD,
    isWorldFull: () => false,
    migratePlayer: (_player, portalid, shard, dest) =>
      migrateTo(
        shard,
        portalid !== undefined
          ? { worldid, portalid }
          : dest && { worldid, dest_x: dest.x, dest_y: dest.y, dest_z: dest.z },
      ),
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
