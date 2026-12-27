import * as THREE from 'three';

/**
 * TheCamera as gameplay reads it: followcamera.lua's GetDownVec / GetRightVec, both from the heading target, so a turn
 * in progress already steers by where the camera is turning to.
 */
/** camerashake.lua's shake types (CAMERASHAKE), of which only FULL is drawn. */
export type CameraShakeMode = 'FULL';

export interface TheCamera {
  /**
   * FollowCamera:Shake(type, duration, speed, scale), with player_common.lua ShakeCamera's normalised values; the
   * headings of tools and tests have no view to shake.
   */
  Shake?(mode: CameraShakeMode, duration: number, speed: number, scale: number): void;
  /** FollowCamera:ZoomIn(step) and ZoomOut(step), in DST units, for a camera that has a distance. */
  ZoomIn?(step?: number): void;
  ZoomOut?(step?: number): void;
  /** FollowCamera:GetDownVec: the ground direction toward the bottom of the screen. */
  GetDownVec(out?: THREE.Vector3): THREE.Vector3;
  /** FollowCamera:GetRightVec: the ground direction toward the right of the screen. */
  GetRightVec(out?: THREE.Vector3): THREE.Vector3;
}

/** FollowCamera:SetDefaultOffset: the camera looks this far above what it follows. */
export const DEFAULT_CAMERA_OFFSET_Y = 1.5;

/** TheCamera as focalpoint.lua and its focus sources move it. */
export interface FocusCamera {
  /** FollowCamera:SetDefault: the default offset, gains and distance, and no shake. */
  SetDefault(): void;
  /** FollowCamera:Snap: the camera jumps to its targets. */
  Snap(): void;
  /** FollowCamera:SetOffset, in world units from the followed point. */
  SetOffset(offset: THREE.Vector3): void;
  SetGains(pan: number, heading: number, distance: number): void;
  GetGains(): readonly [pan: number, heading: number, distance: number];
}

/** GetDownVec for a heading in degrees: Vector3(cos(heading), 0, sin(heading)). */
export function DownVecForHeading(heading: number, out = new THREE.Vector3()): THREE.Vector3 {
  const radians = THREE.MathUtils.degToRad(heading);
  return out.set(Math.cos(radians), 0, Math.sin(radians));
}

/**
 * GetRightVec for a heading in degrees. Lua turns the heading by +90 in DST's left-handed world; saves are imported with
 * z negated into this right-handed scene, where the same screen-right is the heading turned by -90. Down runs along
 * the view axis, so it needs no such change.
 */
export function RightVecForHeading(heading: number, out = new THREE.Vector3()): THREE.Vector3 {
  const radians = THREE.MathUtils.degToRad(heading - 90);
  return out.set(Math.cos(radians), 0, Math.sin(radians));
}

/** A camera whose heading target is `heading()`, for worlds without a follow camera (tests, tools). */
export function headingCamera(heading: () => number): TheCamera {
  return {
    GetDownVec: out => DownVecForHeading(heading(), out),
    GetRightVec: out => RightVecForHeading(heading(), out),
  };
}

/** A camera fixed at one heading. */
export function fixedCamera(heading: number): TheCamera {
  return headingCamera(() => heading);
}
