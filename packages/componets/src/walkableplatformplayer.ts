import { Vector3 } from 'three';
import { dstUnitsToWorld } from '../../animation/src/units';
import { DEFAULT_CAMERA_OFFSET_Y } from '../../prefab/src/followcamera';
import type { EntityTask, PrefabInstance } from '../../prefab/src/prefabInstance';
import type { PlatformEntity as Platform } from '../../prefab/src/walkablePlatformMap';
import type { FocusParams } from './focalpoint';
import type { NetBool } from './netbool';

type PlatformEntity = Platform & { readonly doplatformcamerazoom?: NetBool };
type Inst = PrefabInstance & { readonly components: { readonly walkableplatformplayer?: WalkablePlatformPlayer } };

/** Lua 1: how far, squared, the boat moves in half a second, here in world units. */
const BOAT_SPEED_MUSIC_THRESHOLD = 0.2 * dstUnitsToWorld(1) ** 2;

/** Lua 3-14. */
function TestBoatMusic(inst: Inst): void {
  // Lua 4-5
  const self = inst.components.walkableplatformplayer;
  if (self) {
    // Lua 6
    const boatpos = self.platform!.getPosition().clone();
    // Lua 7
    const boatspeed = boatpos.distanceToSquared(self.boatpos!);
    // Lua 8
    if (
      boatspeed >= BOAT_SPEED_MUSIC_THRESHOLD &&
      (self.boatspeed === undefined || self.boatspeed < BOAT_SPEED_MUSIC_THRESHOLD)
    ) {
      // Lua 9
      self.inst.PushEvent('playboatmusic');
    }
    // Lua 11-12
    self.boatspeed = boatspeed;
    self.boatpos = boatpos;
  }
}

/** StartBoatCamera's camera_settings.state. Positions and offsets are world units. */
interface BoatCamState {
  readonly target_camera_offset: Vector3;
  readonly camera_offset: Vector3;
  last_platform_x: number;
  last_platform_z: number;
  readonly target_pan_gain: number;
}

/** Lua 25: `TheCamera` is the focal point's camera. */
type BoatCamParams = FocusParams<BoatCamState>;

/** VecUtil_Lerp's and Lerp's one axis. */
function Lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Lua 16-23. */
function BoatCam_ActiveFn(params: BoatCamParams, parent: PrefabInstance): void {
  const TheCamera = parent.worldServices!.TheFocalPoint!.components.focalpoint.camera;
  // Lua 17
  const state = params.updater!.state;
  // Lua 18-19
  const tpos = params.target.getPosition();
  state.last_platform_x = tpos.x;
  state.last_platform_z = tpos.z;
  // Lua 21-22
  const [, heading_gain, distance_gain] = TheCamera.GetGains();
  TheCamera.SetGains(1.5, heading_gain, distance_gain);
}

/** Lua 25-66. */
function BoatCam_UpdateFn(dt: number, params: BoatCamParams, parent: PrefabInstance): void {
  const TheCamera = parent.worldServices!.TheFocalPoint!.components.focalpoint.camera;
  // Lua 26
  const tpos = params.target.getPosition();
  // Lua 28-29
  const state = params.updater!.state;
  const { x: platform_x, z: platform_z } = tpos;
  // Lua 31-32
  const velocity_x = dt === 0 ? 0 : (platform_x - state.last_platform_x) / dt;
  const velocity_z = dt === 0 ? 0 : (platform_z - state.last_platform_z) / dt;
  // Lua 33-36
  let velocity_normalized_x = 0;
  let velocity_normalized_z = 0;
  let velocity = 0;
  const min_velocity = dstUnitsToWorld(0.4);
  const velocity_sq = velocity_x * velocity_x + velocity_z * velocity_z;
  // Lua 38
  if (velocity_sq >= min_velocity * min_velocity) {
    // Lua 39-42
    velocity = Math.sqrt(velocity_sq);
    velocity_normalized_x = velocity_x / velocity;
    velocity_normalized_z = velocity_z / velocity;
    velocity = Math.max(velocity - min_velocity, 0);
  }
  // Lua 45-48
  const look_ahead_max_dist = dstUnitsToWorld(5);
  const look_ahead_max_velocity = dstUnitsToWorld(3);
  const look_ahead_percentage = Math.min(Math.max(velocity / look_ahead_max_velocity, 0), 1);
  const look_ahead_amount = look_ahead_max_dist * look_ahead_percentage;
  // Lua 50-52: average target_camera_offset to get rid of some of the noise.
  const { target_camera_offset, camera_offset } = state;
  target_camera_offset.x = (target_camera_offset.x + velocity_normalized_x * look_ahead_amount) / 2;
  target_camera_offset.z = (target_camera_offset.z + velocity_normalized_z * look_ahead_amount) / 2;
  // Lua 54
  state.last_platform_x = platform_x;
  state.last_platform_z = platform_z;
  // Lua 56-57
  const camera_offset_lerp_speed = 0.25;
  camera_offset.x = Lerp(camera_offset.x, target_camera_offset.x, dt * camera_offset_lerp_speed);
  camera_offset.z = Lerp(camera_offset.z, target_camera_offset.z, dt * camera_offset_lerp_speed);
  // Lua 59
  TheCamera.SetOffset(tpos.clone().sub(parent.getPosition()).add(camera_offset));
  // Lua 61-65
  const [pan_gain, heading_gain, distance_gain] = TheCamera.GetGains();
  const pan_lerp_speed = 0.75;
  TheCamera.SetGains(Lerp(pan_gain, state.target_pan_gain, dt * pan_lerp_speed), heading_gain, distance_gain);
}

/** Lua 68-82. */
function EnableBoatCamera(inst: Inst, enabled: boolean): void {
  // Lua 69-70
  const self = inst.components.walkableplatformplayer;
  if (self) {
    // Lua 71
    self.boat_camera_enabled = enabled;
    // Lua 72
    if (self.platform?.components.walkableplatform.HasPlatformCamera()) {
      // Lua 73-79
      if (enabled) {
        self.StartBoatCamera();
        self.StartBoatCameraZooms();
      } else {
        self.StopBoatCamera();
        self.StopBoatCameraZooms();
      }
    }
  }
}

// Movement prediction is a network client's.
// /** Lua 84-97. */
// function EnableMovementPrediction<InstTypeUnknown, EnabledTypeUnknown>(
//   inst: InstTypeUnknown,
//   enabled: EnabledTypeUnknown,
// ): void {
//   void [inst, enabled];
//   // Lua 85: local self = inst.components.walkableplatformplayer
//   TODO<void>(85);
//   if (
//     // Lua 86: self
//     TODO<boolean>(86)
//   ) {
//     // Lua 87: self.movement_prediction_enabled = enabled
//     TODO<void>(87);
//     if (
//       // Lua 88: self.platform
//       TODO<boolean>(88)
//     ) {
//       if (
//         // Lua 89: enabled
//         TODO<boolean>(89)
//       ) {
//         // Lua 90: self.platform:AddPlatformFollower(self.inst)
//         TODO<void>(90);
//         // Lua 91: self.platform.components.walkableplatform:SpawnPlayerCollision()
//         TODO<void>(91);
//       } else {
//         // Lua 93: self.platform.components.walkableplatform:DespawnPlayerCollision()
//         TODO<void>(93);
//       }
//     }
//   }
// }

// Lua 99-105: boat camera zoom config variables. ZOOM_STEP and ZOOM_TARGET are DST units, as "zoomcamera" takes them.
const ZOOM_STEP = 0.25;
const ZOOM_TARGET = 5;
const ZOOM_TIME = 4;
const NUM_ZOOMS = ZOOM_TARGET / ZOOM_STEP;
const ZOOM_TASK_PERIOD = ZOOM_TIME / NUM_ZOOMS;

/** Lua 107-115. */
function player_zoom(inst: PrefabInstance, self: WalkablePlatformPlayer): void {
  // Lua 108
  if (inst.isValid() && self.player_zooms <= NUM_ZOOMS) {
    // Lua 109-110
    inst.PushEvent('zoomcamera', { zoomout: self.player_zoomout, zoom: ZOOM_STEP });
    self.player_zooms += 1;
  } else {
    // Lua 112-113
    self.player_zoom_task!.Cancel();
    self.player_zoom_task = undefined;
  }
}

/** Lua 117-123. */
function OnDoPlatformCameraZoomDirty(self: WalkablePlatformPlayer, doplatformcamerazoom: boolean): void {
  // Lua 118-119
  self.player_zoomout = doplatformcamerazoom;
  self.player_zooms = NUM_ZOOMS - self.player_zooms;
  // Lua 120-122
  self.player_zoom_task ??= self.inst.DoPeriodicTask(ZOOM_TASK_PERIOD, inst => player_zoom(inst, self));
}

// Not ported (Lua 125-131): DoStartBoatCamera, on "playeractivated". It starts the camera again after TheFocalPoint
// moved to the player and dropped its sources, but here TheFocalPoint is at the player from the start.
// local function DoStartBoatCamera(inst)
//     local self = inst.components.walkableplatformplayer
//     if self and self.platform and not TheNet:IsDedicated() and self.inst == ThePlayer and self.boat_camera_enabled
//         and self.platform.components.walkableplatform:HasPlatformCamera() then
//         self:StartBoatCamera()
//     end
// end

/**
 * Lua 133-286: components/walkableplatformplayer.lua `WalkablePlatformPlayer`. It tells the player and the platform when
 * the player gets on and off, moves the camera to the boat and starts the sailing music; walkableplatformmanager tests
 * it every frame. Not ported: movement prediction, a network client's.
 */
export class WalkablePlatformPlayer {
  readonly inst: PrefabInstance;
  boat_camera_enabled: boolean;
  platform?: PlatformEntity;
  player_zoomout?: boolean;
  player_zooms: number;
  player_zoom_task?: EntityTask;
  boatpos?: Vector3;
  boatspeed?: number;
  private test_boat_speed_task?: EntityTask;
  private readonly _doplatformcamerazoomdirty: (platform: PlatformEntity) => void;

  constructor(inst: PrefabInstance) {
    // Lua 134-135
    this.inst = inst;
    this.boat_camera_enabled = false;
    // Lua 138: self.player_zoomed_out is never read.
    // Lua 139
    this.player_zooms = NUM_ZOOMS;
    // Lua 141
    this._doplatformcamerazoomdirty = platform =>
      OnDoPlatformCameraZoomDirty(this, platform.doplatformcamerazoom!.value());
    // Lua 142
    inst.ListenForEvent('enableboatcamera', EnableBoatCamera);
    // Not ported (Lua 143): movement prediction.
    //   inst:ListenForEvent("enablemovementprediction", EnableMovementPrediction)
    // Not ported (Lua 144): DoStartBoatCamera.
    //   inst:ListenForEvent("playeractivated", function(inst) inst:DoTaskInTime(0, function() DoStartBoatCamera(inst) end) end)
  }

  /** Lua 147-152. */
  StartBoatMusicTest(): void {
    // Lua 148
    if (!this.test_boat_speed_task) {
      // Lua 149-150
      this.boatpos = this.platform!.getPosition().clone();
      this.test_boat_speed_task = this.inst.DoPeriodicTask(0.5, TestBoatMusic);
    }
  }

  /** Lua 154-160. */
  StopBoatMusicTest(): void {
    // Lua 155
    if (this.test_boat_speed_task) {
      // Lua 156-158
      this.boatpos = undefined;
      this.test_boat_speed_task.Cancel();
      this.test_boat_speed_task = undefined;
    }
  }

  /** Lua 162-176. */
  StartBoatCamera(): void {
    // Lua 163-173
    const camera_settings = {
      state: {
        target_camera_offset: new Vector3(0, DEFAULT_CAMERA_OFFSET_Y, 0),
        camera_offset: new Vector3(0, DEFAULT_CAMERA_OFFSET_Y, 0),
        last_platform_x: 0,
        last_platform_z: 0,
        target_pan_gain: 4,
      },
      UpdateFn: BoatCam_UpdateFn,
      ActiveFn: BoatCam_ActiveFn,
    };
    // Lua 175
    this.inst.worldServices?.TheFocalPoint?.components.focalpoint.StartFocusSource<BoatCamState>(
      this.platform!,
      undefined,
      undefined,
      Infinity,
      Infinity,
      -1,
      camera_settings,
    );
  }

  /** Lua 178-180. */
  StopBoatCamera(): void {
    // Lua 179
    this.inst.worldServices?.TheFocalPoint?.components.focalpoint.StopFocusSource(this.platform!);
  }

  /** Lua 182-189. */
  StartBoatCameraZooms(): void {
    const platform = this.platform!;
    // Lua 183
    if (platform.components.walkableplatform.HasPlatformCamera()) {
      // Lua 184
      this.inst.ListenForEvent('doplatformcamerazoomdirty', this._doplatformcamerazoomdirty, platform);
      // Lua 185-187
      if (platform.doplatformcamerazoom!.value()) {
        OnDoPlatformCameraZoomDirty(this, true);
      }
    }
  }

  /** Lua 191-196. */
  StopBoatCameraZooms(): void {
    // Lua 192
    this.inst.RemoveEventCallback('doplatformcamerazoomdirty', this._doplatformcamerazoomdirty, this.platform!);
    // Lua 193-195
    if (this.player_zoomout) {
      OnDoPlatformCameraZoomDirty(this, false);
    }
  }

  /** Lua 198-219. */
  GetOnPlatform(platform: PlatformEntity): void {
    // Lua 199: self.platform = platform
    this.platform = platform;
    // Not ported (Lua 200): self.inst.Transform:SetIsOnPlatform(true), the engine's.
    // Lua 203: platform.components.walkableplatform:AddPlayerOnPlatform(self.inst)
    platform.components.walkableplatform.AddPlayerOnPlatform(this.inst);
    // Not ported (Lua 206-208): movement prediction.
    //   if self.movement_prediction_enabled then
    //       platform.components.walkableplatform:SpawnPlayerCollision()
    //   end
    // Lua 210: the only player is ThePlayer.
    // Lua 211: self.inst:PushEvent("got_on_platform", platform)
    this.inst.PushEvent('got_on_platform', platform);
    // Lua 213
    this.StartBoatMusicTest();
    // Lua 214
    if (this.boat_camera_enabled && platform.components.walkableplatform.HasPlatformCamera()) {
      // Lua 215-216
      this.StartBoatCameraZooms();
      this.StartBoatCamera();
    }
  }

  /** Lua 221-242. */
  GetOffPlatform(): void {
    const platform = this.platform!;
    // Lua 223
    if (this.boat_camera_enabled) {
      // Lua 224-225
      this.StopBoatCamera();
      this.StopBoatCameraZooms();
    }
    // Lua 227
    this.StopBoatMusicTest();
    // Lua 229: self.inst:PushEvent("got_off_platform", self.platform)
    this.inst.PushEvent('got_off_platform', platform);
    // Not ported (Lua 232-234): movement prediction.
    //   if self.movement_prediction_enabled then
    //       self.platform.components.walkableplatform:DespawnPlayerCollision()
    //   end
    // Lua 237: self.platform.components.walkableplatform:RemovePlayerOnPlatform(self.inst)
    platform.components.walkableplatform.RemovePlayerOnPlatform(this.inst);
    // Not ported (Lua 240): self.inst.Transform:SetIsOnPlatform(false), the engine's.
    // Lua 241: self.platform = nil
    this.platform = undefined;
  }

  /** Lua 244-273. */
  TestForPlatform(): void {
    // Lua 246: local platform = self.inst:GetCurrentPlatform()
    const platform = this.inst.GetCurrentPlatform();
    // Lua 247: self.platform ~= platform
    if (this.platform !== platform) {
      // Lua 248: self.platform
      if (this.platform) {
        // Lua 249: self:GetOffPlatform()
        this.GetOffPlatform();
      }
      // Lua 251: platform
      if (platform) {
        // Lua 252: self:GetOnPlatform(platform)
        this.GetOnPlatform(platform);
      }
    }
    // Not ported (Lua 255-271): a client's own test.
  }

  /** Lua 275-282. */
  OnRemoveEntity(): void {
    // Lua 276: self.platform
    if (this.platform) {
      // Lua 277: self.platform:RemovePlatformFollower(self.inst)
      this.platform.RemovePlatformFollower(this.inst);
      // Lua 278: self.platform.components.walkableplatform:RemovePlayerOnPlatform(self.inst)
      this.platform.components.walkableplatform.RemovePlayerOnPlatform(this.inst);
      // Not ported (Lua 279): self.inst.Transform:SetIsOnPlatform(false), the engine's.
      // Lua 280: self.platform = nil
      this.platform = undefined;
    }
  }

  // Lua 284: WalkablePlatformPlayer.OnRemoveFromEntity = WalkablePlatformPlayer.OnRemoveEntity
  OnRemoveFromEntity(): void {
    this.OnRemoveEntity();
  }
}
