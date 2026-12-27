import * as THREE from 'three';
import type { HealthSyncer } from '../../componets/src/healthsyncer';
import type { WalkablePlatform } from '../../componets/src/walkableplatform';
import { DestroyEntity } from './destroyEntity';
import type { EntityQuery, PrefabInstance } from './prefabInstance';
import { WORLD_SCALE } from './tile';

/** TUNING.MAX_WALKABLE_PLATFORM_RADIUS, in DST units. */
export const MAX_WALKABLE_PLATFORM_RADIUS = 4;
/** map.lua REGISTERED_WALKABLE_PLATFORM_TAGS. */
const REGISTERED_WALKABLE_PLATFORM_TAGS = ['walkableplatform'] as const;

/** An entity with a walkableplatform: a boat. */
export type PlatformEntity = PrefabInstance & {
  readonly components: { readonly walkableplatform: WalkablePlatform; readonly healthsyncer?: HealthSyncer };
  /** The `dontstarve/movement/<run|walk>_<walksound>` footsteps PlayFootstep plays on the platform. */
  readonly walksound?: string;
  readonly second_walk_sound?: string;
};

function platformsNear(sim: EntityQuery, x: number, z: number, radius: number): PlatformEntity[] {
  return sim
    .FindEntities(new THREE.Vector3(x, 0, z), radius * WORLD_SCALE, REGISTERED_WALKABLE_PLATFORM_TAGS)
    .filter(
      (v): v is PlatformEntity =>
        (v.components as Partial<PlatformEntity['components']>).walkableplatform !== undefined,
    );
}

/**
 * map.lua Map:GetPlatformAtPoint(x, z, extra_radius): the first registered platform whose platform_radius covers the
 * point. Positions are world units; `extra_radius` widens only the search, in DST units, as in the source.
 */
export function GetPlatformAtPoint(
  sim: EntityQuery,
  pos_x: number,
  pos_z: number,
  extra_radius = 0,
): PlatformEntity | undefined {
  for (const v of platformsNear(sim, pos_x, pos_z, MAX_WALKABLE_PLATFORM_RADIUS + extra_radius)) {
    const r = v.components.walkableplatform.platform_radius * WORLD_SCALE;
    const { x, z } = v.position;
    if ((x - pos_x) ** 2 + (z - pos_z) ** 2 <= r * r) {
      return v;
    }
  }
  return undefined;
}

/**
 * map.lua Map:GetNearestPlatformInDirection(x, z, forward_x, forward_z, dist): the first platform in front whose disc
 * the forward ray meets within `dist` (DST units), and the point where the ray enters it (world units).
 */
export function GetNearestPlatformInDirection(
  sim: EntityQuery,
  x: number,
  z: number,
  forward_x: number,
  forward_z: number,
  dist: number,
): { platform: PlatformEntity; x: number; z: number } | undefined {
  for (const v of platformsNear(sim, x, z, dist + MAX_WALKABLE_PLATFORM_RADIUS)) {
    // In DST units, as the source measures.
    const dxA = (v.position.x - x) / WORLD_SCALE;
    const dzA = (v.position.z - z) / WORLD_SCALE;
    const dot = forward_x * dxA + forward_z * dzA;
    if (dot > 0) {
      // target is in front
      const walkableplatform = v.components.walkableplatform;
      const r = walkableplatform.platform_radius;
      let dist1 = Math.min(dist, walkableplatform.max_hop_distance ?? dist);
      let intersects = false;
      if (dot <= dist1) {
        // distance to forward vector is within platform radius
        intersects = Math.abs(forward_z * dxA - forward_x * dzA) <= r;
      } else {
        // distance to end point(x1, z1) is within platform radius
        intersects = (forward_x * dist1 - dxA) ** 2 + (forward_z * dist1 - dzA) ** 2 <= r * r;
      }
      if (intersects) {
        const Asq = dxA * dxA + dzA * dzA;
        const Bsq = Asq - dot * dot;
        dist1 = dot - Math.sqrt(r * r - Bsq);
        return {
          platform: v,
          x: x + forward_x * dist1 * WORLD_SCALE,
          z: z + forward_z * dist1 * WORLD_SCALE,
        };
      }
    }
  }
  return undefined;
}

/**
 * map.lua Map:IsPassableAtPointWithPlatformRadiusBias without allow_water: the ground (`isGround`: Map:IsAboveGroundAtPoint,
 * with its visual overhang unless the caller ignores the land overhang), else whether the first registered platform
 * found within MAX_WALKABLE_PLATFORM_RADIUS + `platform_radius_bias` (DST units) covers the point with its own
 * platform_radius: the bias only widens or narrows the search, as in the source. Positions are world units.
 */
export function IsPassableAtPointWithPlatformRadiusBias(
  sim: EntityQuery,
  isGround: (x: number, z: number) => boolean,
  x: number,
  z: number,
  platform_radius_bias: number,
): boolean {
  if (isGround(x, z)) {
    return true;
  }
  // Only the first platform found is tested, as in the source.
  const v = platformsNear(sim, x, z, MAX_WALKABLE_PLATFORM_RADIUS + platform_radius_bias)[0];
  if (v === undefined) {
    return false;
  }
  const r = v.components.walkableplatform.platform_radius * WORLD_SCALE;
  return (x - v.position.x) ** 2 + (z - v.position.z) ** 2 <= r * r;
}

/** map.lua Map:IsPassableAtPoint without allow_water: `isGround` is the ground with its visual overhang. */
export function IsPassableAtPoint(
  sim: EntityQuery,
  isGround: (x: number, z: number) => boolean,
  x: number,
  z: number,
): boolean {
  return IsPassableAtPointWithPlatformRadiusBias(sim, isGround, x, z, 0);
}

/**
 * walkableplatform.lua SpawnPlayerCollision's player_collision_prefab, by name: the radius, in DST units, of the
 * triangle-mesh wall that follows the platform and blocks characters from either side. boat.lua
 * boat_player_collision: build_boat_collision_mesh(TUNING.BOAT.RADIUS + 0.1).
 */
const PLAYER_COLLISION_RADIUS: Readonly<Record<string, number>> = { boat_player_collision: 4 + 0.1 };

function playerCollisionRadius(platform: PlatformEntity): number | undefined {
  const prefab = platform.components.walkableplatform.player_collision_prefab;
  if (prefab === undefined) {
    return undefined;
  }
  const radius = PLAYER_COLLISION_RADIUS[prefab];
  if (radius === undefined) {
    throw new Error(`Unsupported player collision prefab: ${prefab}`);
  }
  return radius * WORLD_SCALE;
}

/**
 * Whether the platforms' player collision lets a character on `my_platform` (or on no platform) reach the point: one
 * on a platform stays inside its wall, one off every platform stays outside them all. Only a hop, which collides with
 * the ground alone, crosses it.
 */
export function PlayerCollisionAllows(
  sim: EntityQuery,
  my_platform: PlatformEntity | undefined,
  x: number,
  z: number,
): boolean {
  const inside = (v: PlatformEntity, r: number) => (x - v.position.x) ** 2 + (z - v.position.z) ** 2 <= r * r;
  if (my_platform !== undefined) {
    const r = playerCollisionRadius(my_platform);
    return r === undefined || inside(my_platform, r);
  }
  return !platformsNear(sim, x, z, MAX_WALKABLE_PLATFORM_RADIUS + 0.1).some(v => {
    const r = playerCollisionRadius(v);
    return r !== undefined && inside(v, r);
  });
}

/** walkableplatform.lua IGNORE_WALKABLE_PLATFORM_TAGS_ON_REMOVE. */
const IGNORE_WALKABLE_PLATFORM_TAGS_ON_REMOVE = [
  'ignorewalkableplatforms',
  'ignorewalkableplatformdrowning',
  'activeprojectile',
  'flying',
  'FX',
  'DECOR',
  'INLIMBO',
  'player',
] as const;

/**
 * walkableplatform.lua DestroyObjectsOnPlatform, for the platform `inst`: every unparented entity within its radius
 * (or a childdeployblocker) that cannot swim or drown falls into the water if it is an item, and is otherwise destroyed
 * as the platform's DestroyEntity(v, inst, true, true).
 */
export function DestroyObjectsOnPlatform(inst: PlatformEntity, excluding?: ReadonlySet<PrefabInstance>): void {
  const radius = inst.components.walkableplatform.platform_radius * WORLD_SCALE;
  for (const v of inst.TheSim.FindEntities(inst.position, radius, undefined, IGNORE_WALKABLE_PLATFORM_TAGS_ON_REMOVE)) {
    const components = v.components as PrefabInstance['components'] & {
      readonly amphibiouscreature?: unknown;
      readonly drownable?: unknown;
      readonly inventoryitem?: { SetLanded(is_landed: boolean, should_poll_for_landing: boolean): void };
    };
    if (
      v !== inst &&
      (v.parent === undefined || v.hasTag('childdeployblocker')) &&
      components.amphibiouscreature === undefined &&
      components.drownable === undefined &&
      !excluding?.has(v)
    ) {
      if (components.inventoryitem !== undefined) {
        components.inventoryitem.SetLanded(false, true);
      } else {
        DestroyEntity(v, inst, true, true);
      }
    }
  }
}
