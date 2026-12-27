import type { Vector3 } from 'three';
import { IsEntityDeadOrGhost } from '../../componets/src/componentutil';
import { WorldContentKey, type GetWatchWorldContent } from '@dontstarve-web/signals';
import { prefabInstance, type PrefabInstance } from './prefabInstance';

/** simutil.lua SpringGrowthMod: a growth task set in spring takes TUNING.SPRING_GROWTH_MODIFIER (.75) of its time. */
export function SpringGrowthMod(
  inst: Pick<PrefabInstance, 'onRemove'>,
  watch: GetWatchWorldContent | undefined,
): (seconds: number) => number {
  const season = watch?.(WorldContentKey.Season, stop => inst.onRemove(stop));
  return seconds => (season?.value.season === 'spring' ? seconds * 0.75 : seconds);
}

/** simutil.lua 143-153. The world currently has one player. */
function FindPlayersInRangeSq(
  position: Vector3,
  rangesq: number,
  isalive: boolean | undefined,
  world: PrefabInstance['worldServices'],
) {
  // Lua 144: local players = {}
  const players = [];
  // Lua 145: for i, v in ipairs(AllPlayers) do
  const v = prefabInstance<PrefabInstance>(world?.player);
  if (v) {
    // Lua 146-148: (isalive == nil or isalive ~= IsEntityDeadOrGhost(v)) and
    //   v.entity:IsVisible() and v:GetDistanceSqToPoint(x, y, z) < rangesq
    if (
      (isalive === undefined || isalive !== IsEntityDeadOrGhost(v)) &&
      v.IsVisible() &&
      v.getPosition().distanceToSquared(position) < rangesq
    ) {
      // Lua 149: table.insert(players, v)
      players.push(v);
    }
  }
  // Lua 152: return players
  return players;
}

/** simutil.lua 155-157. */
export function FindPlayersInRange(
  position: Vector3,
  range: number,
  isalive: boolean | undefined,
  world: PrefabInstance['worldServices'],
) {
  // Lua 156: return FindPlayersInRangeSq(x, y, z, range * range, isalive)
  return FindPlayersInRangeSq(position, range * range, isalive, world);
}

/** simutil.lua 117-141: FindPlayersInRangeSortedByDistance; with the world's one player there is nothing to sort. */
export const FindPlayersInRangeSortedByDistance = FindPlayersInRange;

/**
 * simutil.lua 79-81: FindClosestPlayerInRange, the nearest player within `range` world units of `position`. Only the
 * player is returned: the Lua's second return, its squared distance, is not used by the ported callers.
 */
export function FindClosestPlayerInRange(
  position: Vector3,
  range: number,
  isalive: boolean | undefined,
  world: PrefabInstance['worldServices'],
) {
  return FindPlayersInRange(position, range, isalive, world)[0];
}

/** simutil.lua 87-90: FindClosestPlayerToInst, the nearest player within `range` world units of the inst. */
export function FindClosestPlayerToInst(
  inst: Pick<PrefabInstance, 'getPosition' | 'worldServices'>,
  range: number,
  isalive?: boolean,
) {
  return FindPlayersInRange(inst.getPosition(), range, isalive, inst.worldServices)[0];
}

/** mathutil.lua 75-83: DiffAngle, the angle in degrees between two headings, 0 to 180. */
export function DiffAngle(rot1: number, rot2: number): number {
  let rot = rot2 - rot1;
  rot -= Math.floor(rot / 360) * 360;
  return Math.abs(rot > 180 ? rot - 360 : rot);
}

/** util.lua 33-49: GetClosest, the entity nearest the target. */
export function GetClosest(target: PrefabInstance, entities: Iterable<PrefabInstance>): PrefabInstance | undefined {
  let min_dsq = Infinity;
  let closest_entity: PrefabInstance | undefined;
  const target_position = target.getPosition();
  for (const entity of entities) {
    const dsq = target_position.distanceToSquared(entity.getPosition());
    if (dsq < min_dsq) {
      min_dsq = dsq;
      closest_entity = entity;
    }
  }
  return closest_entity;
}
