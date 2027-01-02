import { IsEntityDeadOrGhost } from '../../componets/src/componentutil';
import { ErodeAway as Erosion } from '../../componets/src/erodeaway';
import { GetTickTime, WorldContentKey } from '@dontstarve-web/signals';
import type { CameraShakeMode } from './followcamera';
import type { PlayerInstance } from './player_common';
import type { PrefabInstance } from './prefabInstance';
import { AllPlayers } from './AllPlayers';
import { TheWorld } from './TheWorld';
import type { ReadonlyVector3 } from './transform';

/** simutil.lua SpringGrowthMod: a growth task set in spring takes TUNING.SPRING_GROWTH_MODIFIER (.75) of its time. */
export function SpringGrowthMod(inst: Pick<PrefabInstance, 'onRemove'>): (seconds: number) => number {
  const season = TheWorld.state.watch(WorldContentKey.Season, stop => inst.onRemove(stop));
  return seconds => (season.value.season === 'spring' ? seconds * 0.75 : seconds);
}

/** What these functions read of a player. */
export interface SimPlayer {
  hasTag(tag: string): boolean;
  IsVisible(): boolean;
  getPosition(): ReadonlyVector3;
  readonly components: { health?: { IsDead(): boolean } };
}

/** simutil.lua 143-153. `isalive` true finds living players, false dead ones and ghosts, and undefined both. */
export function FindPlayersInRangeSq<Player extends SimPlayer = PrefabInstance>(
  position: ReadonlyVector3,
  rangesq: number,
  isalive?: boolean,
): Player[] {
  // Lua 145-151
  return (AllPlayers as readonly SimPlayer[] as readonly Player[]).filter(
    v =>
      (isalive === undefined || isalive !== IsEntityDeadOrGhost(v)) &&
      v.IsVisible() &&
      v.getPosition().distanceToSquared(position) < rangesq,
  );
}

/** simutil.lua 155-157. */
export function FindPlayersInRange<Player extends SimPlayer = PrefabInstance>(
  position: ReadonlyVector3,
  range: number,
  isalive?: boolean,
): Player[] {
  return FindPlayersInRangeSq<Player>(position, range * range, isalive);
}

/** simutil.lua 139-141, over 119-137: the players in range, nearest first. */
export function FindPlayersInRangeSortedByDistance<Player extends SimPlayer = PrefabInstance>(
  position: ReadonlyVector3,
  range: number,
  isalive?: boolean,
): Player[] {
  const distsq = (v: Player) => v.getPosition().distanceToSquared(position);
  return FindPlayersInRange<Player>(position, range, isalive).sort((a, b) => distsq(a) - distsq(b));
}

/** simutil.lua 159-168. */
export function IsAnyPlayerInRangeSq(position: ReadonlyVector3, rangesq: number, isalive?: boolean): boolean {
  return FindPlayersInRangeSq(position, rangesq, isalive).length > 0;
}

/** simutil.lua 170-172. */
export function IsAnyPlayerInRange(position: ReadonlyVector3, range: number, isalive?: boolean): boolean {
  return IsAnyPlayerInRangeSq(position, range * range, isalive);
}

/**
 * simutil.lua 79-81: FindClosestPlayerInRange, the nearest player within `range` world units of `position`. Only the
 * player is returned: the Lua's second return, its squared distance, is not used by the ported callers.
 */
export function FindClosestPlayerInRange<Player extends SimPlayer = PrefabInstance>(
  position: ReadonlyVector3,
  range: number,
  isalive?: boolean,
): Player | undefined {
  return FindPlayersInRangeSortedByDistance<Player>(position, range, isalive)[0];
}

/** simutil.lua 83-85: FindClosestPlayer, the nearest player at any distance. */
export function FindClosestPlayer(position: ReadonlyVector3, isalive?: boolean): PrefabInstance | undefined {
  return FindClosestPlayerInRange(position, Infinity, isalive);
}

/** simutil.lua 87-90: FindClosestPlayerToInst, the nearest player within `range` world units of the inst. */
export function FindClosestPlayerToInst(
  inst: Pick<PrefabInstance, 'getPosition'>,
  range: number,
  isalive?: boolean,
): PrefabInstance | undefined {
  return FindClosestPlayerInRange(inst.getPosition(), range, isalive);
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

/** simutil.lua 268-272: every player's camera shakes, less the further it is from the source. maxDist is in DST units. */
export function ShakeAllCameras(
  mode: CameraShakeMode,
  duration: number,
  speed: number,
  scale: number,
  source_or_pt?: PrefabInstance | ReadonlyVector3,
  maxDist?: number,
): void {
  // Lua 269-271
  for (const v of AllPlayers as unknown as readonly Pick<PlayerInstance, 'ShakeCamera'>[]) {
    v.ShakeCamera(mode, duration, speed, scale, source_or_pt, maxDist);
  }
}

/** simutil.lua ErodeAway(inst): it erodes for a second, without its shadow, and is removed. */
export function ErodeAway(inst: PrefabInstance): void {
  inst._eroding_away = true;
  inst.DynamicShadow?.Enable(false);
  const erosion = new Erosion(
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    GetTickTime(),
    inst,
  );
  inst.onRemove(() => erosion.dispose());
  erosion.start();
}
