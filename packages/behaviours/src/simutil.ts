import { TheSim } from '../../prefab/src/TheSim';
import { TheWorld } from '../../prefab/src/TheWorld';
import { GetPlatformAtPoint } from '../../prefab/src/walkablePlatformMap';
import type { BrainEntity, Vec3 } from './types';

export const DEGREES = Math.PI / 180;
export const RADIANS = 180 / Math.PI;
export const PI2 = Math.PI * 2;

export interface FanResult {
  offset: Vec3;
  angle: number;
  deflected: boolean;
}

/** simutil.lua FindValidPositionByFan: candidate angles fan out from the start angle (radians). */
export function FindValidPositionByFan(
  startAngle: number,
  radius: number,
  attempts: number | undefined,
  test: (offset: Vec3) => boolean,
): FanResult | undefined {
  attempts ??= 8;
  const attemptAngle = PI2 / attempts;
  const tmp: number[] = [];
  for (let i = 0; i < attempts; i++) {
    const a = i * attemptAngle;
    tmp.push(a > Math.PI ? a - PI2 : a);
  }
  const angles: number[] = [];
  const iend = Math.floor(attempts / 2);
  for (let i = 1; i <= iend; i++) {
    angles.push(tmp[i - 1]);
    angles.push(tmp[attempts - i]);
  }
  if (iend * 2 < attempts) {
    angles.push(tmp[iend]);
  }
  for (const [index, deflection] of angles.entries()) {
    let angle = startAngle + deflection;
    if (angle > PI2) {
      angle -= PI2;
    }
    const offset = { x: radius * Math.cos(angle), y: 0, z: -radius * Math.sin(angle) };
    if (test(offset)) {
      return { offset, angle, deflected: index > 0 };
    }
  }
  return undefined;
}

/**
 * simutil.lua FindWalkableOffset. Line-of-sight against walls (check_los) and teleport permission are not modelled.
 */
export function FindWalkableOffset(
  position: Vec3,
  startAngle: number,
  radius: number,
  attempts?: number,
  customCheck?: (point: Vec3) => boolean,
  allow_water?: boolean,
  allow_boats?: boolean,
): FanResult | undefined {
  return FindValidPositionByFan(startAngle, radius, attempts, offset => {
    const point = { x: position.x + offset.x, y: position.y + offset.y, z: position.z + offset.z };
    return (
      (TheWorld.Map.IsAboveGroundAtPoint(point.x, point.y, point.z, allow_water) ||
        (allow_boats === true && GetPlatformAtPoint(point.x, point.z) !== undefined)) &&
      (customCheck === undefined || customCheck(point))
    );
  });
}

export const distsq = (a: Vec3, b: Vec3) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
export const FunctionOrValue = <T, A extends unknown[]>(value: T | ((...args: A) => T), ...args: A): T =>
  typeof value === 'function' ? (value as (...args: A) => T)(...args) : value;

/** simutil.lua 31-42 FindEntity: the nearest visible entity other than `inst` that passes `fn`. `radius` is in world units. */
export function FindEntity(
  inst: BrainEntity,
  radius: number,
  fn?: (guy: BrainEntity, inst: BrainEntity) => boolean,
  musttags?: readonly string[],
  canttags?: readonly string[],
  mustoneoftags?: readonly string[],
): BrainEntity | undefined {
  // Lua 32
  if (!inst.isValid()) {
    return undefined;
  }
  // Lua 33
  const { x, y, z } = inst.getPosition();
  // Lua 35
  const ents = TheSim.FindEntities(x, y, z, radius, musttags, canttags, mustoneoftags);
  // Lua 36-40: RemoveFromScene hides an entity in limbo, which IsVisible() does not tell here.
  return ents.find(v => v !== inst && v.IsVisible() && !v.inlimbo && (fn === undefined || fn(v, inst)));
}

/** simutil.lua 233-237 GetClosestInstWithTag: `radius` is in world units. */
export function GetClosestInstWithTag(
  tag: string | readonly string[],
  inst: BrainEntity,
  radius: number,
): BrainEntity | undefined {
  // Lua 234
  const { x, y, z } = inst.getPosition();
  // Lua 235
  const ents = TheSim.FindEntities(x, y, z, radius, typeof tag === 'string' ? [tag] : tag);
  // Lua 236
  return ents[0] !== inst ? ents[0] : ents[1];
}
