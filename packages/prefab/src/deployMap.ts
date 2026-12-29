import type * as THREE from 'three';
import { ItemEntity } from '@dontstarve-web/inventory';
import type { DeployMap } from '../../componets/src/deployable';
import { createDockWorld } from './dock_kit';
import {
  BOAT_NO_BUILD_BORDER_RADIUS,
  DEPLOY_IGNORE_TAGS,
  IsDeployPointClear,
  IsDeployPointClear2,
  IsNearOther,
  type MapEntities,
} from './mapEntities';
import type { EntityQuery } from './prefabInstance';
import type { ReadonlyVector3 } from './transform';
import { isLandTile, isOceanTile, type TurfMap } from './turfMap';
import type { WorldContext } from './worldContext';
import { snapWallPoint, WALL_SLOT_SIZE, WORLD_SCALE } from './tile';

/** TUNING.MAX_WALKABLE_PLATFORM_RADIUS, in DST units. */
const MAX_WALKABLE_PLATFORM_RADIUS = 4;
/** map.lua BOAT_IGNORE_TAGS: DEPLOY_IGNORE_TAGS and _inventoryitem. */
const BOAT_IGNORE_TAGS = [...DEPLOY_IGNORE_TAGS, '_inventoryitem'];

/** Map:IsSurroundedByWater(x, y, z, radius), with the radius in DST units: ocean at the corners, edges and inside. */
export function IsSurroundedByWater(
  turf: Pick<TurfMap, 'IsOceanTileAtPoint'>,
  x: number,
  z: number,
  radius: number,
): boolean {
  radius = radius + 1; //add 1 to radius for map overhang, way cheaper than doing an IsVisualGround test
  const num_edge_points = Math.ceil((radius * 2) / 4) - 1;
  const ocean = (dx: number, dz: number) => turf.IsOceanTileAtPoint(x + dx * WORLD_SCALE, 0, z + dz * WORLD_SCALE);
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

/** map.lua's boat check of the water placements: a walkable platform within `spacing` of its rim, in DST units. */
function isPlatformNear(ents: EntityQuery, point: ReadonlyVector3, spacing: number): boolean {
  return ents
    .FindEntities(point, (MAX_WALKABLE_PLATFORM_RADIUS + spacing) * WORLD_SCALE, ['walkableplatform'])
    .some(v => {
      const platform = (v.components as { walkableplatform?: { platform_radius: number } }).walkableplatform;
      const reach = platform && (platform.platform_radius + spacing) * WORLD_SCALE;
      return reach !== undefined && v.getPosition().distanceToSquared(point) <= reach * reach;
    });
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
    isPassableAtPoint: point => turf.IsPassableAtPoint(point.x, point.y, point.z),
    isOceanTileAtPoint: point => turf.IsOceanTileAtPoint(point.x, point.y, point.z),
    canPlaceTurf: point => turf.canPlaceTurf(point),
    GetTileAtPoint: point => turf.GetTileAtPoint(point.x, point.y, point.z),
    setTile: (col, row, tileId) => turf.SetTile(col, row, tileId as Parameters<TurfMap['SetTile']>[2]),
    tileCenter: point => {
      const [x, , z] = turf.GetTileCenterPoint(point.x, point.y, point.z);
      return { x, z };
    },
    // map.lua CanDeployAtPoint.
    canDeployAtPoint: (point, inst, spacing) =>
      turf.IsPassableAtPointWithPlatformRadiusBias(
        point.x,
        point.y,
        point.z,
        false,
        false,
        BOAT_NO_BUILD_BORDER_RADIUS,
        true,
      ) && IsDeployPointClear(ents, point, inst, spacing),
    // map.lua CanDeployBoatAtPointInWater, without a mouseover.
    canDeployBoatAtPointInWater: (point, _inst, { boat_radius, boat_extra_spacing, min_distance_from_land }) => {
      const tile = turf.GetTileAtPoint(point.x, point.y, point.z);
      if (!isLandTile(tile) && !isOceanTile(tile)) {
        return false;
      }
      return (
        !isPlatformNear(ents, point, boat_radius + boat_extra_spacing) &&
        IsDeployPointClear2(
          ents,
          point,
          undefined,
          (boat_radius + boat_extra_spacing) * WORLD_SCALE,
          BOAT_IGNORE_TAGS,
        ) &&
        IsSurroundedByWater(turf, point.x, point.z, boat_radius + min_distance_from_land)
      );
    },
    // map.lua CanDeployAtPointInWater, without a mouseover.
    canDeployAtPointInWater: (point, _inst, { land, boat, radius }) => {
      const tile = turf.GetTileAtPoint(point.x, point.y, point.z);
      return (
        (isLandTile(tile) || isOceanTile(tile)) &&
        !isPlatformNear(ents, point, radius + boat) &&
        IsDeployPointClear(ents, point, undefined, (boat + radius) * WORLD_SCALE) &&
        IsSurroundedByWater(turf, point.x, point.z, land + radius)
      );
    },
    // map.lua CanDeployPlantAtPoint.
    canDeployPlant: (point, inst, spacing) =>
      turf.canDeployPlantAtPoint(point) && IsDeployPointClear(ents, point, inst, spacing),
    canDeployWall: (point, inst) => {
      const slot = snapWallPoint(point);
      return (
        turf.IsPassableAtPointWithPlatformRadiusBias(
          slot.x,
          slot.y,
          slot.z,
          false,
          false,
          BOAT_NO_BUILD_BORDER_RADIUS,
          false,
        ) &&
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
