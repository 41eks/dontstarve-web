import type { PrefabInstance } from './prefabInstance';
import { WORLD_SCALE } from './tile';
import type { TurfMap } from './turfMap';
import type { ReadonlyVector3 } from './transform';
import { TheSim } from './TheSim';

/** DEPLOYSPACING_RADIUS[DEPLOYSPACING.LARGE]. */
const DEPLOYSPACING_LARGE = 4 * WORLD_SCALE;

/** map.lua DEPLOY_IGNORE_TAGS. */
export const DEPLOY_IGNORE_TAGS: readonly string[] = [
  'NOBLOCK',
  'player',
  'FX',
  'INLIMBO',
  'DECOR',
  'walkableplatform',
  'walkableperipheral',
  'isdead',
];
/** map.lua TILLSOIL_IGNORE_TAGS. */
export const TILLSOIL_IGNORE_TAGS: readonly string[] = [...DEPLOY_IGNORE_TAGS, 'soil', 'merm'];
/** map.lua CAST_DEPLOY_IGNORE_TAGS. */
export const CAST_DEPLOY_IGNORE_TAGS: readonly string[] = [
  ...DEPLOY_IGNORE_TAGS,
  'locomotor',
  '_inventoryitem',
  'allow_casting',
];
/** map.lua GetFarmTillSpacing: TUNING.FARM_TILL_SPACING, in world units. */
export const FARM_TILL_SPACING = 1.25 * WORLD_SCALE;
const BLOCKED_ONEOF_TAGS = ['groundtargetblocker', 'groundhole'];

/**
 * Map:GetEntitiesOnTileAtPoint, answered by the world's PrefabEntityManager from the spatial index of its Ents that
 * TheSim searches.
 */
export interface MapEntities {
  GetEntitiesOnTileAtPoint(position: ReadonlyVector3): PrefabInstance[];
}

// map.lua's file locals: the largest registered spacing widens every placement query, as in the source.
let DEPLOY_EXTRA_SPACING = 0;
let MAX_GROUND_TARGET_BLOCKER_RADIUS = 0;

/** Map:RegisterDeploySmartRadius, from EntityScript:SetDeploySmartRadius; world units. */
export function RegisterDeploySmartRadius(radius: number): void {
  DEPLOY_EXTRA_SPACING = Math.max(radius + DEPLOYSPACING_LARGE / 2, DEPLOY_EXTRA_SPACING);
}

/** Map:RegisterDeployExtraSpacing, from EntityScript:SetDeployExtraSpacing; world units. */
export function RegisterDeployExtraSpacing(spacing: number): void {
  DEPLOY_EXTRA_SPACING = Math.max(spacing, DEPLOY_EXTRA_SPACING);
}

/** Map:RegisterGroundTargetBlocker, from EntityScript:SetGroundTargetBlockerRadius; world units. */
export function RegisterGroundTargetBlocker(radius: number): void {
  MAX_GROUND_TARGET_BLOCKER_RADIUS = Math.max(radius, MAX_GROUND_TARGET_BLOCKER_RADIUS);
}

/** Map:IsGroundTargetBlocked: only groundtargetblocker/groundhole entities block a ground target such as BLINK. */
export function IsGroundTargetBlocked(pt: ReadonlyVector3, range = 0.5 * WORLD_SCALE): boolean {
  const radius = Math.max(DEPLOY_EXTRA_SPACING, MAX_GROUND_TARGET_BLOCKER_RADIUS) + range;
  for (const blocker of TheSim.FindEntities(pt.x, pt.y, pt.z, radius, [], [], BLOCKED_ONEOF_TAGS)) {
    const reach =
      (blocker.ground_target_blocker_radius ?? blocker._groundhole_outerradius ?? blocker.getPhysicsRadius(0)) +
      (blocker._groundhole_rangeoverride ?? range);
    const distsq = blocker.getPosition().distanceToSquared(pt);
    if (distsq < reach * reach) {
      const inner = blocker._groundhole_innerradius;
      return inner === undefined || distsq >= inner * inner;
    }
  }
  return false;
}

/** map.lua 206: HOLE_TAGS. */
const HOLE_TAGS = ['groundhole'];

/** map.lua 214-225: Map:IsPointNearHole(pt, range); world units. */
export function IsPointNearHole(pt: ReadonlyVector3, range = 0.5 * WORLD_SCALE): boolean {
  for (const hole of TheSim.FindEntities(pt.x, pt.y, pt.z, DEPLOY_EXTRA_SPACING + range, HOLE_TAGS)) {
    const radius =
      (hole._groundhole_outerradius ?? hole.getPhysicsRadius(0)) + (hole._groundhole_rangeoverride ?? range);
    const distsq = hole.GetDistanceSqToPoint(pt);
    if (distsq < radius * radius) {
      const hole_innerradius = hole._groundhole_innerradius;
      return hole_innerradius === undefined || distsq >= hole_innerradius * hole_innerradius;
    }
  }
  return false;
}

/** TUNING.BOAT.NO_BUILD_BORDER_RADIUS, in DST units: the boat search is narrowed, keeping builds off the rim. */
export const BOAT_NO_BUILD_BORDER_RADIUS = -0.2;

/**
 * Map:CanDeployRecipeAtPoint for the ported BUILDMODE.LAND recipes (no testfn or overridecandeployrecipeatpointfn):
 * a land tile, the land overhang excluded, or a walkable platform such as a boat; then IsDeployPointClear, which
 * ignores the platform itself. Recipe min_spacing is in DST units.
 */
export function CanDeployRecipeAtPoint(
  turf: Pick<TurfMap, 'IsPassableAtPointWithPlatformRadiusBias'>,
  point: ReadonlyVector3,
  minSpacing = 3.2,
): boolean {
  return (
    turf.IsPassableAtPointWithPlatformRadiusBias(
      point.x,
      point.y,
      point.z,
      false,
      false,
      BOAT_NO_BUILD_BORDER_RADIUS,
      true,
    ) && IsDeployPointClear(point, undefined, minSpacing * WORLD_SCALE)
  );
}

export type NearOther = (other: PrefabInstance, pt: ReadonlyVector3, minSpacing: number) => boolean;

/**
 * map.lua IsNearOther with deploy_smart_radius, deploy_extra_spacing and an inventoryitem's physics radius. Its
 * DEPLOYSPACING.NONE case near a structure is not ported: nothing deploys with it.
 */
export const IsNearOther: NearOther = (other, pt, minSpacing) => {
  let spacing = minSpacing;
  if (other.deploySmartRadius !== undefined) {
    spacing = other.deploySmartRadius + minSpacing / 2;
  } else if (other.deployExtraSpacing !== undefined) {
    spacing = Math.max(other.deployExtraSpacing, minSpacing);
  } else if ((other.components as { inventoryitem?: unknown }).inventoryitem) {
    spacing = Math.min(other.getPhysicsRadius(0.5 * WORLD_SCALE) + minSpacing / 2, minSpacing);
  }
  return other.getPosition().distanceToSquared(pt) < spacing * spacing;
};

/**
 * Map:IsDeployPointClear(pt, inst, min_spacing, nil, near_other_fn, nil, custom_ignore_tags): nothing visible, not a
 * placer and not parented (unless a childdeployblocker) is near the point, apart from the inst being deployed.
 */
export function IsDeployPointClear(
  pt: ReadonlyVector3,
  inst: object | undefined,
  minSpacing: number,
  nearOther: NearOther = IsNearOther,
  ignoreTags: readonly string[] = DEPLOY_IGNORE_TAGS,
): boolean {
  for (const v of TheSim.FindEntities(pt.x, pt.y, pt.z, Math.max(DEPLOY_EXTRA_SPACING, minSpacing), [], ignoreTags)) {
    if (
      v !== inst &&
      v.IsVisible() &&
      !v.hasTag('placer') &&
      (v.entityParent === undefined || v.hasTag('childdeployblocker')) &&
      nearOther(v, pt, minSpacing)
    ) {
      return false;
    }
  }
  return true;
}

/** map.lua IsNearOther2: within the object's size plus the other's deploy radius or an item's physics radius. */
const IsNearOther2 = (other: PrefabInstance, pt: ReadonlyVector3, object_size: number): boolean => {
  // FindEntities range check is <=, but we want <.
  const size =
    object_size +
    (other.deploySmartRadius ??
      other.deployExtraSpacing ??
      ((other.components as { inventoryitem?: unknown }).inventoryitem
        ? other.getPhysicsRadius(0.5 * WORLD_SCALE)
        : 0));
  return other.getPosition().distanceToSquared(pt) < size * size;
};

/**
 * Map:IsDeployPointClear2(pt, inst, object_size, nil, nil, nil, custom_ignore_tags): as IsDeployPointClear, with each
 * entity's own radius added to the object's size. The WagPunk arena barrier is not ported.
 */
export function IsDeployPointClear2(
  pt: ReadonlyVector3,
  inst: object | undefined,
  object_size: number,
  ignoreTags: readonly string[] = DEPLOY_IGNORE_TAGS,
): boolean {
  for (const v of TheSim.FindEntities(pt.x, pt.y, pt.z, object_size + DEPLOY_EXTRA_SPACING, [], ignoreTags)) {
    if (
      v !== inst &&
      v.IsVisible() &&
      !v.hasTag('placer') &&
      (v.entityParent === undefined || v.hasTag('childdeployblocker')) &&
      IsNearOther2(v, pt, object_size)
    ) {
      return false;
    }
  }
  return true;
}
