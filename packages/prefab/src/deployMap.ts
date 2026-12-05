import type * as THREE from 'three';
import { ItemEntity } from '@dontstarve-web/inventory';
import type { DeployMap } from '../../componets/src/deployable';
import { createDockWorld } from './dock_kit';
import {
  DEPLOY_IGNORE_TAGS,
  IsDeployPointClear,
  IsDeployPointClear2,
  IsNearOther,
  type MapEntities,
} from './mapEntities';
import { isLandTile, isOceanTile, type TurfMap } from './turfMap';
import type { WorldContext } from './worldContext';
import { snapWallPoint, WALL_SLOT_SIZE, WORLD_SCALE } from './tile';

/** TUNING.MAX_WALKABLE_PLATFORM_RADIUS, in DST units. */
const MAX_WALKABLE_PLATFORM_RADIUS = 4;
/** map.lua BOAT_IGNORE_TAGS: DEPLOY_IGNORE_TAGS and _inventoryitem. */
const BOAT_IGNORE_TAGS = [...DEPLOY_IGNORE_TAGS, '_inventoryitem'];

/** Map:IsSurroundedByWater(x, y, z, radius), with the radius in DST units: ocean at the corners, edges and inside. */
function IsSurroundedByWater(turf: TurfMap, x: number, z: number, radius: number): boolean {
  radius = radius + 1; //add 1 to radius for map overhang, way cheaper than doing an IsVisualGround test
  const num_edge_points = Math.ceil((radius * 2) / 4) - 1;
  const ocean = (dx: number, dz: number) => turf.isOceanAtWorld({ x: x + dx * WORLD_SCALE, z: z + dz * WORLD_SCALE });
  //test the corners first
  if (!ocean(radius, radius) || !ocean(-radius, radius) || !ocean(radius, -radius) || !ocean(-radius, -radius)) {
    return false;
  }
  //if the radius is less than 1(2 after the +1), it won't have any edges to test and we can end the testing here.
  if (num_edge_points === 0) {
    return true;
  }
  const dist = (radius * 2) / (num_edge_points + 1);
  //test the edges next
  for (let i = 1; i <= num_edge_points; i++) {
    const idist = dist * i;
    if (
      !ocean(-radius + idist, radius) ||
      !ocean(-radius + idist, -radius) ||
      !ocean(-radius, -radius + idist) ||
      !ocean(radius, -radius + idist)
    ) {
      return false;
    }
  }
  //test interior points last
  for (let i = 1; i <= num_edge_points; i++) {
    for (let j = 1; j <= num_edge_points; j++) {
      if (!ocean(-radius + dist * i, -radius + dist * j)) {
        return false;
      }
    }
  }
  return true;
}

export interface DeployPlacerMap extends DeployMap {
  /** map.lua GetTileCenterPoint, which the grid placer snaps to. */
  tileCenter(point: THREE.Vector3): { x: number; z: number };
}

/** The Map:CanPlaceTurfAtPoint / CanDeployPlantAtPoint rules and the SpawnPrefab deployable items use. */
export function createDeployMap({
  turf,
  ents,
  spawnPrefab,
  farm,
  worldEvents,
  getCameraHeading,
}: {
  turf: TurfMap;
  /** The world's entities, which TheWorld.Map's placement checks find. */
  ents: MapEntities;
  spawnPrefab?: DeployMap['SpawnPrefab'];
  farm?: {
    canDeploy(point: THREE.Vector3, inst?: object): boolean;
    deploy(point: THREE.Vector3, item: ItemEntity): boolean;
  };
  worldEvents?: WorldContext['worldEvents'];
  getCameraHeading?: () => number;
}): DeployPlacerMap {
  const docks = createDockWorld(turf, ents);
  return {
    canDeployPlow: (point, inst) => farm?.canDeploy(point, inst) ?? false,
    deployPlow: (point, inst) => inst instanceof ItemEntity && (farm?.deploy(point, inst) ?? false),
    canDeployDock: point => docks.canDeployDock(point),
    createDock: point => docks.createDock(point),
    isPassableAtPoint: point => turf.isPassableAtPoint(point),
    isOceanTileAtPoint: point => turf.isOceanAtWorld(point),
    canPlaceTurf: point => turf.canPlaceTurf(point),
    GetTileAtPoint: point => turf.getTileAtWorld(point),
    setTile: (col, row, tileId) => turf.setTile(col, row, tileId as Parameters<TurfMap['setTile']>[2]),
    tileCenter: point => turf.tileCenter(point),
    // map.lua CanDeployAtPoint.
    canDeployAtPoint: (point, inst, spacing) =>
      turf.isPassableAtPoint(point) && IsDeployPointClear(ents, point, inst, spacing),
    // map.lua CanDeployBoatAtPointInWater, without a mouseover.
    canDeployBoatAtPointInWater: (point, _inst, { boat_radius, boat_extra_spacing, min_distance_from_land }) => {
      const tile = turf.getTileAtWorld(point);
      if (!isLandTile(tile) && !isOceanTile(tile)) {
        return false;
      }
      const reach = (MAX_WALKABLE_PLATFORM_RADIUS + boat_radius + boat_extra_spacing) * WORLD_SCALE;
      for (const v of ents.FindEntities(point, reach, ['walkableplatform'])) {
        const platform = (v.components as { walkableplatform?: { platform_radius: number } }).walkableplatform;
        if (!platform) {
          continue;
        }
        const test_distance = (platform.platform_radius + boat_radius + boat_extra_spacing) * WORLD_SCALE;
        if (v.getPosition().distanceToSquared(point) <= test_distance * test_distance) {
          return false;
        }
      }
      return (
        IsDeployPointClear2(
          ents,
          point,
          undefined,
          (boat_radius + boat_extra_spacing) * WORLD_SCALE,
          BOAT_IGNORE_TAGS,
        ) && IsSurroundedByWater(turf, point.x, point.z, boat_radius + min_distance_from_land)
      );
    },
    // map.lua CanDeployPlantAtPoint.
    canDeployPlant: (point, inst, spacing) =>
      turf.canDeployPlantAtPoint(point) && IsDeployPointClear(ents, point, inst, spacing),
    canDeployWall: (point, inst) => {
      const slot = snapWallPoint(point);
      return (
        turf.isPassableAtPoint(slot) &&
        IsDeployPointClear(ents, slot, inst, WALL_SLOT_SIZE, (other, pt, spacing) => {
          if (other.hasTag('wall') || other.hasTag('player')) {
            return snapWallPoint(other.position).equals(slot);
          }
          return IsNearOther(other, pt, spacing);
        })
      );
    },
    snapWallPoint,
    GetCameraHeading: getCameraHeading,
    SpawnPrefab: (prefab, position, skinId) => spawnPrefab?.(prefab, position, skinId),
    itemPlanted: (doer, pos) => worldEvents?.emit('itemplanted', { doer, pos }),
  };
}
