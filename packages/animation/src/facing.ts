/** constants.lua FACING_* as animation `facing` bits (1 << FACING). */
export const FACING = {
  RIGHT: 1 << 0,
  UP: 1 << 1,
  LEFT: 1 << 2,
  DOWN: 1 << 3,
  UPRIGHT: 1 << 4,
  UPLEFT: 1 << 5,
  DOWNRIGHT: 1 << 6,
  DOWNLEFT: 1 << 7,
} as const;
/** Animations authored for RIGHT/UP/LEFT/DOWN, e.g. the front art of `wall.zip`. */
export const FACING_CARDINAL = FACING.RIGHT | FACING.UP | FACING.LEFT | FACING.DOWN;
/** Facings drawn mirrored from their right-hand counterpart when an animation lists both. */
const LEFT_TO_RIGHT: ReadonlyMap<number, number> = new Map([
  [FACING.LEFT, FACING.RIGHT],
  [FACING.UPLEFT, FACING.UPRIGHT],
  [FACING.DOWNLEFT, FACING.DOWNRIGHT],
]);

// Steps of a = rotation + camera heading in 45-degree sectors. An inst with rotation R looks along (cos R, -sin R). The
// scene negates DST's z, so the camera's right is (sin h, -cos h) (RightVecForHeading) and the inst looks along
// (sin a, -cos a) on screen: a = 0 faces the camera (DOWN), a = 90 faces RIGHT.
const FACING_BY_STEP = [
  FACING.DOWN,
  FACING.DOWNRIGHT,
  FACING.RIGHT,
  FACING.UPRIGHT,
  FACING.UP,
  FACING.UPLEFT,
  FACING.LEFT,
  FACING.DOWNLEFT,
];

/**
 * The eight-faced facing of an inst with `rotation` seen from a camera at `heading` (both degrees), as
 * Transform:SetEightFaced does with rotation + TheCamera:GetHeading().
 */
export function facingFromRotation(rotation: number, heading: number): number {
  const steps = Math.round((rotation + heading) / 45);
  return FACING_BY_STEP[((steps % 8) + 8) % 8];
}

/**
 * The facing an eight-faced inst with `rotation` shows where a rotation-0 inst shows `facing`: facingFromRotation with
 * the camera's facing in place of its heading, exact for rotations in 45-degree steps.
 */
export function rotateFacing(facing: number, rotation: number): number {
  const step = FACING_BY_STEP.findIndex(stepFacing => stepFacing === facing);
  if (step < 0) {
    throw new RangeError(`Not an eight-faced facing: ${facing}`);
  }
  const steps = step + Math.round(rotation / 45);
  return FACING_BY_STEP[((steps % 8) + 8) % 8];
}

/**
 * The clip that art lying OnGround shows where a billboard shows `facing`. The ground quad stays put in the world while
 * the camera turns, so its eight drawings turn the other way round from a standing inst's: the opposite side's clip. The
 * left-hand ones are stored as mirror images (rope_bridge.zip, archive_portal.zip, cave_hole.zip) and drawn flipped.
 */
export function groundFacing(facing: number): { facing: number; mirrored: boolean } {
  for (const [left, right] of LEFT_TO_RIGHT) {
    if (facing === left) {
      return { facing: right, mirrored: false };
    }
    if (facing === right) {
      return { facing: left, mirrored: true };
    }
  }
  return { facing, mirrored: false };
}

/** The facing an inst with rotation 0 shows to a camera at `heading`, e.g. walls. */
export function facingFromHeading(heading: number): number {
  return facingFromRotation(0, heading);
}

/**
 * Whether `facing` is drawn from a clip authored with `mask`. A clip listing a right-hand facing together with its
 * left-hand mirror (e.g. `fence.zip` idle 5 = RIGHT | LEFT) is authored right-handed and flipped horizontally
 * for the left-hand one.
 */
export function selectsFacing(mask: number, facing: number): { matches: boolean; flipped: boolean } {
  if ((mask & facing) === 0) {
    return { matches: false, flipped: false };
  }
  const right = LEFT_TO_RIGHT.get(facing);
  return { matches: true, flipped: right !== undefined && (mask & right) !== 0 };
}

const FOUR_FACING_BY_STEP = [FACING.DOWN, FACING.LEFT, FACING.UP, FACING.RIGHT];
// The two-, four- and six-faced facings follow the same projection.
/** Transform:SetFourFaced: rotation + camera heading snapped to the nearest cardinal facing. */
export function fourFacingFromRotation(rotation: number, heading: number): number {
  const steps = -Math.round((rotation + heading) / 90);
  return FOUR_FACING_BY_STEP[((steps % 4) + 4) % 4];
}

/** Transform:SetTwoFaced: the horizontal side the inst looks to on screen; a clip listing both draws LEFT mirrored. */
export function twoFacingFromRotation(rotation: number, heading: number): number {
  return Math.sin(((rotation + heading) * Math.PI) / 180) < 0 ? FACING.LEFT : FACING.RIGHT;
}

/** Transform:SetSixFaced: horizontal sides and the up/down diagonal pairs. */
export function sixFacingFromRotation(rotation: number, heading: number): number {
  const angle = ((rotation + heading) * Math.PI) / 180;
  const side = Math.sin(angle),
    depth = -Math.cos(angle);
  return Math.abs(depth) < 0.5
    ? side < 0
      ? FACING.LEFT
      : FACING.RIGHT
    : depth > 0
      ? side < 0
        ? FACING.UPLEFT
        : FACING.UPRIGHT
      : side < 0
        ? FACING.DOWNLEFT
        : FACING.DOWNRIGHT;
}

export type PlayerFacing = 'up' | 'down' | 'side';
export const PLAYER_FACING_VALUES: Readonly<Record<PlayerFacing, number>> = { down: 8, side: 5, up: 2 };
