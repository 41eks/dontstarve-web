import * as THREE from 'three';
import { backTasks } from './animate';
import { playerInstance } from './player';
import type { ReadonlyVector3 } from '../packages/animation/src/transformRoot';
import { focalpoint } from '../packages/prefab/src/focalpoint';
import { WORLD_SCALE } from '../packages/prefab/src/standardcomponents';
import { renderer } from './universal';
import { createSignal, readonlySignal } from '@dontstarve-web/signals';
import { facingFromHeading } from '@dontstarve-web/animation/facing';
import { initialSave } from './save/initialSave';
import {
  DownVecForHeading,
  RightVecForHeading,
  DEFAULT_CAMERA_OFFSET_Y,
  type CameraShakeMode,
  type FocusCamera,
  type TheCamera,
} from '../packages/prefab/src/followcamera';

const DEFAULT_HEADING = 45;
const DEFAULT_PAN_GAIN = 4;
const DEFAULT_HEADING_GAIN = 20;
const DEFAULT_DISTANCE_GAIN = 1;

// camerashake.lua's normalized full-screen offsets, in source order.
const FULL_SHAKE_DELTAS = [
  [0, -1],
  [1, 1],
  [-1, 0],
  [1, -1],
  [0, 1],
  [-1, -1],
  [1, 0],
  [-1, 1],
].map(([x, y]) => new THREE.Vector2(x, y).normalize());
const NO_SHAKE_OFFSET = new THREE.Vector2();

/** followcamera.lua SetDefault's distances (DST units) and the pitches lerped across them. */
interface FollowCameraDefaults {
  distanceTarget: number;
  minDist: number;
  maxDist: number;
  minDistPitch: number;
  maxDistPitch: number;
}

const FOREST_CAMERA: FollowCameraDefaults = {
  distanceTarget: 30,
  minDist: 15,
  maxDist: 50,
  minDistPitch: 30,
  maxDistPitch: 60,
};
/** SetDefault's TheWorld:HasTag("cave") branch: a closer, flatter camera. */
const CAVE_CAMERA: FollowCameraDefaults = {
  distanceTarget: 25,
  minDist: 15,
  maxDist: 35,
  minDistPitch: 25,
  maxDistPitch: 40,
};
const ROTATION_STEP = 45;
const EPSILON = 0.01;
const ORIGIN = new THREE.Vector3();

/**
 * What the camera follows: an entity's logical transform (Transform:GetWorldPosition), not its display object. The
 * player is not parented, so its position is its world position.
 */
export interface FollowCameraTarget {
  readonly position: ReadonlyVector3;
  /** The focalpoint component of TheFocalPoint, which moves the camera's offset. */
  readonly focalpoint?: { CameraUpdate(dt: number): void };
}

function normalizeDegrees(angle: number): number {
  return THREE.MathUtils.euclideanModulo(angle, 360);
}

function clampedLerp(from: number, to: number, amount: number): number {
  return THREE.MathUtils.lerp(from, to, THREE.MathUtils.clamp(amount, 0, 1));
}

function shortestAngleDelta(from: number, to: number): number {
  return THREE.MathUtils.euclideanModulo(to - from + 180, 360) - 180;
}

/**
 * Three.js adaptation of DST's cameras/followcamera.lua.
 *
 * The controller deliberately keeps the followed point, heading and distance as
 * separate current/target values. This gives player movement, 45-degree turns,
 * and wheel zoom the same independently smoothed behaviour as the game camera.
 */
/** A screen that shifts the world aside while it is valid. */
export interface ScreenOffsetRef {
  IsValid(): boolean;
}

export class FollowCameraController implements TheCamera, FocusCamera {
  readonly camera: THREE.PerspectiveCamera;

  private target: FollowCameraTarget | null;
  private readonly targetOffset = new THREE.Vector3(0, DEFAULT_CAMERA_OFFSET_Y, 0);
  private readonly targetPosition = new THREE.Vector3();
  private readonly currentPosition = new THREE.Vector3();
  private readonly cameraDirection = new THREE.Vector3();
  private readonly cameraRight = new THREE.Vector3();
  private readonly cameraUp = new THREE.Vector3();
  private readonly orientationMatrix = new THREE.Matrix4();
  private readonly orientation = new THREE.Quaternion();
  private readonly shakeRight = new THREE.Vector3();
  private shake?: { elapsed: number; duration: number; speed: number; scale: number };
  /** followcamera.lua onupdatefn: the HUD's per-frame hook, called after the camera moves and before it applies. */
  private onupdatefn?: (camera: FollowCameraController, dt: number) => void;
  private orientedHeading = Number.NaN;
  private orientedPitch = Number.NaN;

  private heading = DEFAULT_HEADING;
  /** Eight-faced FACING_* bit of the current heading; written only when the heading crosses a 45-degree sector. */
  private readonly facingState = createSignal(facingFromHeading(DEFAULT_HEADING));
  readonly facing = readonlySignal(this.facingState);
  /** TheCamera:GetHeading(), in degrees; placers rotate against it. */
  private readonly headingState = createSignal(DEFAULT_HEADING);
  readonly headingAngle = readonlySignal(this.headingState);
  private headingTarget = DEFAULT_HEADING;
  private distance: number;
  private distanceTarget: number;
  private paused = false;
  /** followcamera.lua screenoffsetstack: the screens' horizontal offsets, the latest first. */
  private readonly screenoffsetstack: { ref: ScreenOffsetRef; xoffset: number }[] = [];
  private currentscreenxoffset = 0;

  // Distances in DST units, scaled by TILE_SIZE / TILE_SCALE.
  readonly minDistance: number;
  readonly maxDistance: number;
  readonly minDistancePitch: number;
  readonly maxDistancePitch: number;
  private panGain = DEFAULT_PAN_GAIN;
  private headingGain = DEFAULT_HEADING_GAIN;
  private distanceGain = DEFAULT_DISTANCE_GAIN;
  private readonly defaultDistance: number;
  readonly zoomStep = 4 * WORLD_SCALE;

  constructor(target: FollowCameraTarget, defaults: FollowCameraDefaults = FOREST_CAMERA) {
    this.target = target;
    this.distance = this.distanceTarget = this.defaultDistance = defaults.distanceTarget * WORLD_SCALE;
    this.minDistance = defaults.minDist * WORLD_SCALE;
    this.maxDistance = defaults.maxDist * WORLD_SCALE;
    this.minDistancePitch = defaults.minDistPitch;
    this.maxDistancePitch = defaults.maxDistPitch;
    this.camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.1, 5000);
    this.Snap();
  }

  setTarget(target: FollowCameraTarget | null): void {
    this.target = target;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  getHeading(): number {
    return this.heading;
  }

  getHeadingTarget(): number {
    return this.headingTarget;
  }

  setHeadingTarget(heading: number): void {
    this.headingTarget = normalizeDegrees(heading);
  }

  /** followcamera.lua GetDownVec: from headingtarget, not the heading still turning toward it. */
  GetDownVec(out?: THREE.Vector3): THREE.Vector3 {
    return DownVecForHeading(this.headingTarget, out);
  }

  /** followcamera.lua GetRightVec, in this scene's right-handed axes. */
  GetRightVec(out?: THREE.Vector3): THREE.Vector3 {
    return RightVecForHeading(this.headingTarget, out);
  }

  rotateLeft(): void {
    this.setHeadingTarget(this.headingTarget - ROTATION_STEP);
  }

  rotateRight(): void {
    this.setHeadingTarget(this.headingTarget + ROTATION_STEP);
  }

  getDistance(): number {
    return this.distanceTarget;
  }

  setDistance(distance: number): void {
    this.distanceTarget = THREE.MathUtils.clamp(distance, this.minDistance, this.maxDistance);
  }

  zoomIn(step = this.zoomStep): void {
    this.setDistance(this.distanceTarget - step);
  }

  zoomOut(step = this.zoomStep): void {
    this.setDistance(this.distanceTarget + step);
  }

  /** followcamera.lua ZoomIn and ZoomOut, whose step is in DST units. */
  ZoomIn(step?: number): void {
    this.zoomIn(step === undefined ? undefined : step * WORLD_SCALE);
  }

  ZoomOut(step?: number): void {
    this.zoomOut(step === undefined ? undefined : step * WORLD_SCALE);
  }

  /** followcamera.lua 62-108: what changes after the constructor. */
  SetDefault(): void {
    this.targetOffset.set(0, DEFAULT_CAMERA_OFFSET_Y, 0);
    this.SetGains(DEFAULT_PAN_GAIN, DEFAULT_HEADING_GAIN, DEFAULT_DISTANCE_GAIN);
    this.distanceTarget = this.defaultDistance;
    this.shake = undefined;
  }

  SetGains(pan: number, heading: number, distance: number): void {
    this.panGain = pan;
    this.headingGain = heading;
    this.distanceGain = distance;
  }

  GetGains(): readonly [pan: number, heading: number, distance: number] {
    return [this.panGain, this.headingGain, this.distanceGain];
  }

  SetOffset(offset: THREE.Vector3): void {
    this.targetOffset.copy(offset);
  }

  maximizeDistance(): void {
    this.setDistance((this.maxDistance - this.minDistance) * 0.7 + this.minDistance);
  }

  /** followcamera.lua 185-188: `xoffset` is in UI units of the 1280x720 screen. */
  PushScreenHOffset(ref: ScreenOffsetRef, xoffset: number): void {
    this.PopScreenHOffset(ref);
    this.screenoffsetstack.unshift({ ref, xoffset });
  }

  /** followcamera.lua 190-197 */
  PopScreenHOffset(ref: ScreenOffsetRef): void {
    const index = this.screenoffsetstack.findIndex(v => v.ref === ref);
    if (index >= 0) {
      this.screenoffsetstack.splice(index, 1);
    }
  }

  Snap(): void {
    this.updateTargetPosition();
    this.currentPosition.copy(this.targetPosition);
    // followcamera.lua 386
    this.currentscreenxoffset = this.screenoffsetstack[0]?.xoffset ?? 0;
    this.heading = this.headingTarget;
    this.distance = this.distanceTarget;
    this.apply();
  }

  /** player_common ShakeCamera followed by camerashake.lua's FULL pattern. */
  shakeFullAt(source: ReadonlyVector3, duration: number, speed: number, scale: number, maxDistance: number): void {
    if (!this.target) {
      return;
    }
    const distanceFraction = Math.min(1, source.distanceToSquared(this.target.position) / maxDistance ** 2);
    const height = scale * (1 - distanceFraction) ** 2;
    const ticks = Math.round(Math.min(duration, 16) * 16);
    const period = Math.round(Math.min(speed, 1) * 256);
    const amplitude = Math.round(Math.min(height, 8) * 32);
    if (ticks > 1 && period > 1 && amplitude > 1) {
      this.Shake('FULL', ticks / 16, period / 256, amplitude / 32);
    }
  }

  /** FollowCamera:Shake(type, duration, speed, scale): a new shake replaces the one in progress. */
  Shake(mode: CameraShakeMode, duration: number, speed: number, scale: number): void {
    void mode;
    this.shake = { elapsed: 0, duration, speed, scale };
  }

  private updateShake(dt: number): void {
    const shake = this.shake;
    if (!shake) {
      return;
    }
    const { duration, speed, scale } = shake;
    const time = (shake.elapsed += dt);
    if (time > duration + 2 * speed) {
      this.shake = undefined;
      return;
    }
    const count = FULL_SHAKE_DELTAS.length;
    const step = Math.floor(time / speed);
    const [from, to] =
      time < speed
        ? [NO_SHAKE_OFFSET, FULL_SHAKE_DELTAS[0]]
        : time >= duration + speed
          ? [FULL_SHAKE_DELTAS[Math.floor(duration / speed) % count], NO_SHAKE_OFFSET]
          : [FULL_SHAKE_DELTAS[(step - 1) % count], FULL_SHAKE_DELTAS[step % count]];
    const fraction = time / speed - step;
    const strength = scale * (1 - time / duration) * WORLD_SCALE;
    const x = THREE.MathUtils.lerp(from.x, to.x, fraction) * strength;
    const y = THREE.MathUtils.lerp(from.y, to.y, fraction) * strength;
    this.currentPosition.addScaledVector(this.GetRightVec(this.shakeRight), x);
    this.currentPosition.y += y;
  }

  update(dt: number): void {
    if (this.paused) {
      return;
    }

    // followcamera.lua 416: the pan gain is read before the focal point changes it.
    const panAmount = dt * this.panGain;
    this.target?.focalpoint?.CameraUpdate(dt);
    this.updateTargetPosition();
    this.currentPosition.set(
      clampedLerp(this.currentPosition.x, this.targetPosition.x, panAmount),
      clampedLerp(this.currentPosition.y, this.targetPosition.y, panAmount),
      clampedLerp(this.currentPosition.z, this.targetPosition.z, panAmount),
    );

    // followcamera.lua 448-463: the first valid screen's offset, eased in and out like the pan.
    let screenxoffset = 0;
    while (this.screenoffsetstack.length > 0) {
      if (this.screenoffsetstack[0].ref.IsValid()) {
        screenxoffset = this.screenoffsetstack[0].xoffset;
        break;
      }
      this.screenoffsetstack.shift();
    }
    if (screenxoffset !== 0) {
      this.currentscreenxoffset = clampedLerp(this.currentscreenxoffset, screenxoffset, panAmount);
    } else if (this.currentscreenxoffset !== 0) {
      this.currentscreenxoffset = clampedLerp(this.currentscreenxoffset, 0, panAmount);
      if (Math.abs(this.currentscreenxoffset) < 0.01) {
        this.currentscreenxoffset = 0;
      }
    }

    this.updateShake(dt);

    const headingDelta = shortestAngleDelta(this.heading, this.headingTarget);
    if (Math.abs(headingDelta) <= EPSILON) {
      this.heading = this.headingTarget;
    } else {
      this.heading = normalizeDegrees(this.heading + headingDelta * THREE.MathUtils.clamp(dt * this.headingGain, 0, 1));
    }

    if (Math.abs(this.distance - this.distanceTarget) <= EPSILON) {
      this.distance = this.distanceTarget;
    } else {
      this.distance = clampedLerp(this.distance, this.distanceTarget, dt * this.distanceGain);
    }

    // followcamera.lua 527
    this.onupdatefn?.(this, dt);
    this.apply();
  }

  /** FollowCamera:SetOnUpdateFn(fn): undefined clears it. */
  SetOnUpdateFn(fn: ((camera: FollowCameraController, dt: number) => void) | undefined): void {
    this.onupdatefn = fn;
  }

  private updateTargetPosition(): void {
    if (this.target) {
      const { x, y, z } = this.target.position;
      this.targetPosition.set(x, y, z);
    } else {
      this.targetPosition.set(0, 0, 0);
    }
    this.targetPosition.add(this.targetOffset);
  }

  private apply(): void {
    const pitch = THREE.MathUtils.lerp(
      this.minDistancePitch,
      this.maxDistancePitch,
      (this.distance - this.minDistance) / (this.maxDistance - this.minDistance),
    );
    const pitchRadians = THREE.MathUtils.degToRad(pitch);
    this.headingState.set(this.heading);
    this.facingState.set(facingFromHeading(this.heading));
    const headingRadians = THREE.MathUtils.degToRad(this.heading);
    const cosPitch = Math.cos(pitchRadians);

    // Same direction convention used by followcamera.lua's Apply().
    this.cameraDirection.set(
      -cosPitch * Math.cos(headingRadians),
      -Math.sin(pitchRadians),
      -cosPitch * Math.sin(headingRadians),
    );
    this.camera.position.copy(this.currentPosition).addScaledVector(this.cameraDirection, -this.distance);
    // followcamera.lua 242-253: the screen offset, in screen heights, moves the camera sideways in the world.
    if (this.currentscreenxoffset !== 0) {
      const hoffs = (2 * this.currentscreenxoffset) / 720;
      const magic_number = 1.03;
      const screen_heights = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5)) * this.distance * magic_number;
      this.camera.position.x += -hoffs * Math.sin(headingRadians) * screen_heights;
      this.camera.position.z += hoffs * Math.cos(headingRadians) * screen_heights;
    }

    const rightRadians = THREE.MathUtils.degToRad(this.heading + 90);
    this.cameraRight.set(Math.cos(rightRadians), 0, Math.sin(rightRadians));
    this.cameraUp.crossVectors(this.cameraDirection, this.cameraRight).normalize();
    this.camera.up.copy(this.cameraUp);
    // The orientation depends only on heading and pitch. Recomputing it from the
    // eye/target difference (camera.lookAt) adds position-dependent rounding, which
    // makes every camera-facing billboard look rotated while the player walks.
    if (this.heading !== this.orientedHeading || pitch !== this.orientedPitch) {
      this.orientationMatrix.lookAt(ORIGIN, this.cameraDirection, this.cameraUp);
      this.orientation.setFromRotationMatrix(this.orientationMatrix);
      this.orientedHeading = this.heading;
      this.orientedPitch = pitch;
    }
    this.camera.quaternion.copy(this.orientation);
    this.camera.updateMatrixWorld();
  }
}

export const followCamera = new FollowCameraController(
  playerInstance,
  initialSave.world.prefab === 'cave' ? CAVE_CAMERA : FOREST_CAMERA,
);
export const camera = followCamera.camera;
/** TheFocalPoint, the camera's target: at the player, with the sources that pull the camera away. */
export const TheFocalPoint = focalpoint(playerInstance, followCamera);
followCamera.setTarget({
  get position() {
    return playerInstance.position;
  },
  focalpoint: TheFocalPoint.components.focalpoint,
});

// followcamera.lua keeps updating under SetAutopaused (e.g. the open map), so use the unpaused frame time.
backTasks.push((dt, unpausedDt = dt) => followCamera.update(unpausedDt));

window.addEventListener('game:camera-turn', event => {
  const direction = event.detail.direction;
  if (direction === 'left') {
    followCamera.rotateRight();
  } else if (direction === 'right') {
    followCamera.rotateLeft();
  }
});

window.addEventListener('keydown', event => {
  const target = event.target;
  const isTextInput =
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLElement && target.isContentEditable);
  if (isTextInput || event.repeat || event.ctrlKey || event.metaKey || event.altKey) {
    return;
  }

  if (event.code === 'KeyQ') {
    followCamera.rotateRight();
  } else if (event.code === 'KeyE') {
    followCamera.rotateLeft();
  }
});

renderer.domElement.addEventListener(
  'wheel',
  event => {
    if (event.deltaY === 0) {
      return;
    }
    event.preventDefault();
    if (event.deltaY < 0) {
      followCamera.zoomIn();
    } else {
      followCamera.zoomOut();
    }
  },
  { passive: false },
);
