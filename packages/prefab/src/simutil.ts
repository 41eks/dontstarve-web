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
  const v = prefabInstance(world?.player);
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
