import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { PlatformEntity } from '../../prefab/src/walkablePlatformMap';

// Not ported: the boat music test, the boat camera with its zooms, and movement prediction, a client's.

// Lua 1: local BOAT_SPEED_MUSIC_THRESHOLD = 0.2
// Lua 100: local ZOOM_STEP = 0.25
// Lua 101: local ZOOM_TARGET = 5
// Lua 102: local ZOOM_TIME = 4
// Lua 104: local NUM_ZOOMS = ZOOM_TARGET / ZOOM_STEP
// Lua 105: local ZOOM_TASK_PERIOD = ZOOM_TIME / NUM_ZOOMS

// /** Lua 3-14. */
// function TestBoatMusic<InstTypeUnknown>(inst: InstTypeUnknown): void {
//   void [inst];
//   // Lua 4: local self = inst.components.walkableplatformplayer
//   TODO<void>(4);
//   if (
//     // Lua 5: self
//     TODO<boolean>(5)
//   ) {
//     // Lua 6: local boatpos = self.platform:GetPosition()
//     let boatpos = TODO<Vector3>(6);
//     // Lua 7: local boatspeed = (boatpos - self.boatpos):LengthSq()
//     let boatspeed = boatpos.clone().sub(TODO<Vector3>(7)).lengthSq();
//     if (
//       // Lua 8: boatspeed >= BOAT_SPEED_MUSIC_THRESHOLD and (not self.boatspeed or self.boatspeed < BOAT_SPEED_MUSIC_THRESHOLD)
//       boatspeed >= TODO<number>(8) &&
//       (!TODO<boolean>(8) ||
//         TODO<number>(8) < TODO<number>(8))
//     ) {
//       // Lua 9: self.inst:PushEvent("playboatmusic")
//       TODO<void>(9);
//     }
//     // Lua 11: self.boatspeed = boatspeed
//     TODO<void>(11);
//     // Lua 12: self.boatpos = boatpos
//     TODO<void>(12);
//   }
// }

// /** Lua 16-23. */
// function BoatCam_ActiveFn<ParamsTypeUnknown, ParentTypeUnknown, BestDistSqTypeUnknown>(
//   params: ParamsTypeUnknown,
//   parent: ParentTypeUnknown,
//   best_dist_sq: BestDistSqTypeUnknown,
// ): void {
//   void [params, parent, best_dist_sq];
//   // Lua 17: local state = params.updater.state
//   TODO<void>(17);
//   // Lua 18: local tpos = params.target:GetPosition()
//   let tpos = TODO<Vector3>(18);
//   void [tpos];
//   // Lua 19: state.last_platform_x, state.last_platform_z = tpos.x, tpos.z
//   TODO<void>(19);
//   // Lua 21: local pan_gain, heading_gain, distance_gain = TheCamera:GetGains()
//   TODO<void>(21);
//   // Lua 22: TheCamera:SetGains(1.5, heading_gain, distance_gain)
//   TODO<void>(22);
// }

// /** Lua 25-66. */
// function BoatCam_UpdateFn<ParamsTypeUnknown, ParentTypeUnknown, BestDistSqTypeUnknown>(
//   dt: number,
//   params: ParamsTypeUnknown,
//   parent: ParentTypeUnknown,
//   best_dist_sq: BestDistSqTypeUnknown,
// ): void {
//   void [dt, params, parent, best_dist_sq];
//   // Lua 26: local tpos = params.target:GetPosition()
//   let tpos = TODO<Vector3>(26);
//   // Lua 28: local state = params.updater.state
//   TODO<void>(28);
//   // Lua 29: local platform_x, platform_y, platform_z = tpos:Get()
//   let { x: platform_x, y: platform_y, z: platform_z } = tpos;
//   void [platform_x, platform_y, platform_z];
//   // Lua 31: local velocity_x = dt == 0 and 0 or ((platform_x - state.last_platform_x) / dt)
//   let velocity_x = TODO<number>(31);
//   // Lua 32: local velocity_z = dt == 0 and 0 or ((platform_z - state.last_platform_z) / dt)
//   let velocity_z = TODO<number>(32);
//   // Lua 33: local velocity_normalized_x, velocity_normalized_z = 0, 0
//   TODO<void>(33);
//   // Lua 34: local velocity = 0
//   let velocity = 0;
//   // Lua 35: local min_velocity = 0.4
//   let min_velocity = 0.4;
//   // Lua 36: local velocity_sq = velocity_x * velocity_x + velocity_z * velocity_z
//   let velocity_sq = velocity_x * velocity_x + velocity_z * velocity_z;
//   if (
//     // Lua 38: velocity_sq >= min_velocity * min_velocity
//     velocity_sq >=
//     min_velocity * min_velocity
//   ) {
//     // Lua 39: velocity = math.sqrt(velocity_sq)
//     velocity = Math.sqrt(velocity_sq);
//     // Lua 40: velocity_normalized_x = velocity_x / velocity
//     TODO<void>(40);
//     // Lua 41: velocity_normalized_z = velocity_z / velocity
//     TODO<void>(41);
//     // Lua 42: velocity = math.max(velocity - min_velocity, 0)
//     velocity = Math.max(velocity - min_velocity, 0);
//   }
//   // Lua 45: local look_ahead_max_dist = 5
//   // Units: look_ahead_max_dist 5 is a length in DST units; write dstUnitsToWorld(5).
//   TODO<void>(45);
//   // Lua 46: local look_ahead_max_velocity = 3
//   let look_ahead_max_velocity = 3;
//   // Lua 47: local look_ahead_percentage = math.min(math.max(velocity / look_ahead_max_velocity, 0), 1)
//   let look_ahead_percentage = Math.min(Math.max(velocity / look_ahead_max_velocity, 0), 1);
//   // Lua 48: local look_ahead_amount = look_ahead_max_dist * look_ahead_percentage
//   let look_ahead_amount = TODO<number>(48) * look_ahead_percentage;
//   void [look_ahead_amount];
//   // Lua 51: state.target_camera_offset.x = (state.target_camera_offset.x + velocity_normalized_x * look_ahead_amount) / 2
//   TODO<void>(51);
//   // Lua 52: state.target_camera_offset.z = (state.target_camera_offset.z + velocity_normalized_z * look_ahead_amount) / 2
//   TODO<void>(52);
//   // Lua 54: state.last_platform_x, state.last_platform_z = platform_x, platform_z
//   TODO<void>(54);
//   // Lua 56: local camera_offset_lerp_speed = 0.25
//   let camera_offset_lerp_speed = 0.25;
//   void [camera_offset_lerp_speed];
//   // Lua 57: state.camera_offset.x, state.camera_offset.z = VecUtil_Lerp(state.camera_offset.x, state.camera_offset.z, state.target_camera_offset.x, state.target_camera_offset.z, dt * camera_offset_lerp_speed)
//   TODO<void>(57);
//   // Lua 59: TheCamera:SetOffset(state.camera_offset + (tpos - parent:GetPosition()))
//   TODO<void>(59);
//   // Lua 61: local pan_gain, heading_gain, distance_gain = TheCamera:GetGains()
//   TODO<void>(61);
//   // Lua 62: local pan_lerp_speed = 0.75
//   let pan_lerp_speed = 0.75;
//   void [pan_lerp_speed];
//   // Lua 63: pan_gain = Lerp(pan_gain, state.target_pan_gain, dt * pan_lerp_speed)
//   TODO<void>(63);
//   // Lua 65: TheCamera:SetGains(pan_gain, heading_gain, distance_gain)
//   TODO<void>(65);
// }

// /** Lua 68-82. */
// function EnableBoatCamera<InstTypeUnknown>(inst: InstTypeUnknown, enabled: boolean): void {
//   void [inst, enabled];
//   // Lua 69: local self = inst.components.walkableplatformplayer
//   TODO<void>(69);
//   if (
//     // Lua 70: self
//     TODO<boolean>(70)
//   ) {
//     // Lua 71: self.boat_camera_enabled = enabled
//     TODO<void>(71);
//     if (
//       // Lua 72: self.platform and self.platform.components.walkableplatform:HasPlatformCamera()
//       TODO<boolean>(72) &&
//       TODO<boolean>(72)
//     ) {
//       if (
//         // Lua 73: enabled
//         enabled
//       ) {
//         // Lua 74: self:StartBoatCamera()
//         TODO<void>(74);
//         // Lua 75: self:StartBoatCameraZooms()
//         TODO<void>(75);
//       } else {
//         // Lua 77: self:StopBoatCamera()
//         TODO<void>(77);
//         // Lua 78: self:StopBoatCameraZooms()
//         TODO<void>(78);
//       }
//     }
//   }
// }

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

// /** Lua 107-115. */
// function player_zoom<InstTypeUnknown extends { isValid(): boolean } | undefined>(
//   inst: InstTypeUnknown,
//   self: WalkablePlatformPlayer,
// ): void {
//   void [inst, self];
//   if (
//     // Lua 108: inst and inst:IsValid() and self.player_zooms <= NUM_ZOOMS
//     inst &&
//     inst.isValid() &&
//     TODO<number>(108) <= TODO<number>(108)
//   ) {
//     // Lua 109: inst:PushEvent("zoomcamera", {zoomout = self.player_zoomout, zoom = ZOOM_STEP})
//     TODO<void>(109);
//     // Lua 110: self.player_zooms = self.player_zooms + 1
//     TODO<void>(110);
//   } else {
//     // Lua 112: self.player_zoom_task:Cancel()
//     TODO<void>(112);
//     // Lua 113: self.player_zoom_task = nil
//     TODO<void>(113);
//   }
// }

// /** Lua 117-123. */
// function OnDoPlatformCameraZoomDirty<DoplatformcamerazoomTypeUnknown>(
//   self: WalkablePlatformPlayer,
//   doplatformcamerazoom: DoplatformcamerazoomTypeUnknown,
// ): void {
//   void [self, doplatformcamerazoom];
//   // Lua 118: self.player_zoomout = doplatformcamerazoom
//   TODO<void>(118);
//   // Lua 119: self.player_zooms = NUM_ZOOMS - self.player_zooms
//   TODO<void>(119);
//   if (
//     // Lua 120: not self.player_zoom_task
//     !(
//       TODO<boolean>(120)
//     )
//   ) {
//     // Lua 121: self.player_zoom_task = self.inst:DoPeriodicTask(ZOOM_TASK_PERIOD, player_zoom, nil, self)
//     TODO<void>(121);
//   }
// }

// /** Lua 125-131. */
// function DoStartBoatCamera<InstTypeUnknown>(inst: InstTypeUnknown): void {
//   void [inst];
//   // Lua 126: local self = inst.components.walkableplatformplayer
//   TODO<void>(126);
//   if (
//     // Lua 127-128: self and self.platform and not TheNet:IsDedicated() and self.inst == ThePlayer and self.boat_camera_enabled
//     //   and self.platform.components.walkableplatform:HasPlatformCamera()
//     TODO<boolean>(127) &&
//     TODO<boolean>(127) &&
//     !(
//       TODO<boolean>(127)
//     ) &&
//     TODO<unknown>(127) === TODO<unknown>(127) &&
//     TODO<boolean>(127) &&
//     TODO<boolean>(128)
//   ) {
//     // Lua 129: self:StartBoatCamera()
//     TODO<void>(129);
//   }
// }

/**
 * Lua 133-286: components/walkableplatformplayer.lua `WalkablePlatformPlayer`. It tells the player and the platform when
 * the player gets on and off; walkableplatformmanager tests it every frame.
 */
export class WalkablePlatformPlayer {
  readonly inst: PrefabInstance;
  platform?: PlatformEntity;

  constructor(inst: PrefabInstance) {
    // Lua 134: self.inst = inst
    this.inst = inst;
    // Not ported (Lua 135-144): the boat camera and movement prediction.
    //   self.boat_camera_enabled = false
    //   --self.platform = nil
    //
    //   self.player_zoomed_out = false
    //   self.player_zooms = NUM_ZOOMS
    //
    //   self._doplatformcamerazoomdirty = function(platform) OnDoPlatformCameraZoomDirty(self, platform.doplatformcamerazoom:value()) end
    //   inst:ListenForEvent("enableboatcamera", EnableBoatCamera)
    //   inst:ListenForEvent("enablemovementprediction", EnableMovementPrediction)
    //   inst:ListenForEvent("playeractivated", function(inst) inst:DoTaskInTime(0, function() DoStartBoatCamera(inst) end) end)
  }

  // /** Lua 147-152. */
  // StartBoatMusicTest(): void {
  //   if (
  //     // Lua 148: not self.test_boat_speed_task
  //     !(
  //       TODO<boolean>(148)
  //     )
  //   ) {
  //     // Lua 149: self.boatpos = self.platform:GetPosition()
  //     TODO<void>(149);
  //     // Lua 150: self.test_boat_speed_task = self.inst:DoPeriodicTask(0.5, TestBoatMusic)
  //     TODO<void>(150);
  //   }
  // }

  // /** Lua 154-160. */
  // StopBoatMusicTest(): void {
  //   if (
  //     // Lua 155: self.test_boat_speed_task
  //     TODO<boolean>(155)
  //   ) {
  //     // Lua 156: self.boatpos = nil
  //     TODO<void>(156);
  //     // Lua 157: self.test_boat_speed_task:Cancel()
  //     TODO<void>(157);
  //     // Lua 158: self.test_boat_speed_task = nil
  //     TODO<void>(158);
  //   }
  // }

  // /** Lua 162-176. */
  // StartBoatCamera(): void {
  //   // Lua 163-173: local camera_settings =
  //   //   {
  //   //   state = {
  //   //   target_camera_offset = Vector3(0,1.5,0),
  //   //   camera_offset = Vector3(0,1.5,0),
  //   //   last_platform_x = 0, last_platform_z = 0,
  //   //   target_pan_gain = 4,
  //   //   },
  //   //   UpdateFn = BoatCam_UpdateFn,
  //   //   ActiveFn = BoatCam_ActiveFn,
  //   //   }
  //   TODO<void>(163);
  //   // Lua 175: TheFocalPoint.components.focalpoint:StartFocusSource(self.platform, nil, nil, math.huge, math.huge, -1, camera_settings)
  //   TODO<void>(175);
  // }

  // /** Lua 178-180. */
  // StopBoatCamera(): void {
  //   // Lua 179: TheFocalPoint.components.focalpoint:StopFocusSource(self.platform)
  //   TODO<void>(179);
  // }

  // /** Lua 182-189. */
  // StartBoatCameraZooms(): void {
  //   if (
  //     // Lua 183: self.platform.components.walkableplatform:HasPlatformCamera()
  //     TODO<boolean>(183)
  //   ) {
  //     // Lua 184: self.inst:ListenForEvent("doplatformcamerazoomdirty", self._doplatformcamerazoomdirty, self.platform)
  //     TODO<void>(184);
  //     if (
  //       // Lua 185: self.platform.doplatformcamerazoom:value()
  //       TODO<boolean>(185)
  //     ) {
  //       // Lua 186: OnDoPlatformCameraZoomDirty(self, true)
  //       TODO<void>(186);
  //     }
  //   }
  // }

  // /** Lua 191-196. */
  // StopBoatCameraZooms(): void {
  //   // Lua 192: self.inst:RemoveEventCallback("doplatformcamerazoomdirty", self._doplatformcamerazoomdirty, self.platform)
  //   TODO<void>(192);
  //   if (
  //     // Lua 193: self.player_zoomout
  //     TODO<boolean>(193)
  //   ) {
  //     // Lua 194: OnDoPlatformCameraZoomDirty(self, false)
  //     TODO<void>(194);
  //   }
  // }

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
    // Not ported (Lua 213-217): the boat music and camera.
    //   self:StartBoatMusicTest()
    //   if self.boat_camera_enabled and platform.components.walkableplatform:HasPlatformCamera() then
    //       self:StartBoatCameraZooms()
    //       self:StartBoatCamera()
    //   end
  }

  /** Lua 221-242. */
  GetOffPlatform(): void {
    const platform = this.platform!;
    // Not ported (Lua 223-227): the boat camera and music.
    //   if self.boat_camera_enabled then
    //       self:StopBoatCamera()
    //       self:StopBoatCameraZooms()
    //   end
    //   self:StopBoatMusicTest()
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
