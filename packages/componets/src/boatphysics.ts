import { GetTick, GetTime } from '@dontstarve-web/signals';
import { dstUnitsToWorld } from '../../animation/src/units';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { SoundEmitter } from '../../prefab/src/soundEmitter';
import type { BoatDrifter } from './boatdrifter';
import type { NetBool } from './netbool';
import type { CollisionContact } from './physicsState';
import { WorldLimits } from './physicsWorld';
import { SourceModifierList } from './sourcemodifierlist';

/** tuning.lua TUNING.BOAT, in DST units. */
const BOAT = {
  MASS: 500,
  MAX_ALLOWED_VELOCITY: 10,
  BASE_DRAG: 0.2,
  MAX_DRAG: 1.5,
  BASE_DAMPENING: 0,
  MAX_DAMPENING: 1,
  MAX_VELOCITY_MOD: 1,
  SCARY_MINSPEED: 1,
} as const;

/** boatphysics.lua OnSave. */
export interface BoatPhysicsSaveData {
  target_rudder_direction_x: number;
  target_rudder_direction_z: number;
  boat_rotation_offset: number;
  velocity_x: number;
  velocity_z: number;
}

/** A mast on the boat, as boatphysics.lua reaches it. */
export interface BoatMast {
  CalcSailForce(): number;
  CalcMaxVelocity(): number;
  SetRudderDirection(rudder_direction_x: number, rudder_direction_z: number): void;
  CloseSail(): void;
}

export type BoatPhysicsInst = PrefabInstance & {
  readonly SoundEmitter: SoundEmitter;
  /** boat.lua: the platform's camera zooms out while the boat sails. */
  readonly doplatformcamerazoom?: NetBool;
  readonly sounds?: { readonly damage: Parameters<SoundEmitter['PlaySoundWithParams']>[0] };
};

/** ShakeAllCamerasOnPlatform(CAMERASHAKE.FULL, duration, speed, scale, platform). */
export type ShakeCamerasOnPlatform = (platform: PrefabInstance, duration: number, speed: number, scale: number) => void;

/** `on_collide`'s data: OnCollide's contact, in world units, and how squarely the boat hit it. */
export interface BoatCollision extends CollisionContact {
  readonly other: PrefabInstance | WorldLimits;
  readonly hit_dot_velocity: number;
}

const boatphysicsOf = (inst: PrefabInstance) => (inst.components as { readonly boatphysics?: BoatPhysics }).boatphysics;

/** vecutil.lua VecUtil_NormalizeNoNaN. */
function VecUtil_NormalizeNoNaN(x: number, z: number): [x: number, z: number] {
  const length = Math.hypot(x, z);
  return length > 0 ? [x / length, z / length] : [0, 0];
}

/** vecutil.lua VecUtil_GetAngleInRads: within [0, 2π). */
function VecUtil_GetAngleInRads(x: number, z: number): number {
  const angle = Math.atan2(z, x);
  return angle < 0 ? angle + 2 * Math.PI : angle;
}

/** easing.lua inExpo, outExpo and inCubic. */
const inExpo = (t: number, b: number, c: number, d: number): number =>
  t === 0 ? b : c * 2 ** (10 * (t / d - 1)) + b - c * 0.001;
const inCubic = (t: number, b: number, c: number, d: number): number => c * (t / d) ** 3 + b;

/** Lua 7-135. `other` is TheWorld as its limits, an entity, or undefined for a body no entity owns. */
function OnCollide(inst: BoatPhysicsInst, other: unknown, contact: CollisionContact): void {
  const boat_physics = boatphysicsOf(inst)!;
  // Lua 8
  const entity = other instanceof WorldLimits ? undefined : (other as PrefabInstance | undefined);
  const other_boat_physics = entity && boatphysicsOf(entity);
  if (
    entity ? !entity.isValid() || !(entity.hasTag('blocker') || other_boat_physics) : !(other instanceof WorldLimits)
  ) {
    return;
  }
  // Lua 10-12
  if (boat_physics.invalid_collision_remove) {
    return;
  }
  const { world_position_on_a, world_position_on_b, world_normal_on_b } = contact;
  // Lua 15-24: vertical collision, destroy the boat and early out to prevent NaN save corruption.
  if (world_normal_on_b.x === 0 && world_normal_on_b.z === 0) {
    boat_physics.invalid_collision_remove = true;
    if (inst.components.health) {
      inst.components.health.Kill();
    } else {
      inst.remove();
    }
    return;
  }

  // Lua 28-46: prevent multiple collisions with the same object in very short time periods.
  const body = other as object;
  const current_tick = GetTick();
  let too_soon = false;
  for (const [id, tick] of boat_physics._recent_collisions) {
    if (tick + 4 < current_tick) {
      boat_physics._recent_collisions.delete(id);
    } else if (id === body) {
      too_soon = true;
    }
  }
  boat_physics._recent_collisions.set(body, current_tick);
  if (too_soon) {
    return;
  }

  // Lua 49-50
  let relative_velocity_x = boat_physics.velocity_x;
  let relative_velocity_z = boat_physics.velocity_z;
  // Lua 52-65
  if (other_boat_physics) {
    const cached = other_boat_physics.cached_velocity;
    if (cached) {
      relative_velocity_x -= cached.x;
      relative_velocity_z -= cached.z;
      other_boat_physics.cached_velocity = undefined;
    } else {
      boat_physics.cached_velocity = { x: relative_velocity_x, z: relative_velocity_z };
      relative_velocity_x -= other_boat_physics.velocity_x;
      relative_velocity_z -= other_boat_physics.velocity_z;
    }
  }

  // Lua 67-75
  const speed = Math.hypot(relative_velocity_x, relative_velocity_z);
  const [velocity_normalized_x, velocity_normalized_z] = VecUtil_NormalizeNoNaN(
    relative_velocity_x,
    relative_velocity_z,
  );
  const [hit_normal_x, hit_normal_z] = VecUtil_NormalizeNoNaN(world_normal_on_b.x, world_normal_on_b.z);
  const hit_dot_velocity = hit_normal_x * velocity_normalized_x + hit_normal_z * velocity_normalized_z;

  // Lua 77-92: if other is a boat, then in its OnCollide callback it will push the event outside this loop.
  if (!other_boat_physics) {
    inst.PushEvent('on_collide', {
      ...contact,
      other: entity ?? (other as WorldLimits),
      hit_dot_velocity,
    } satisfies BoatCollision);
  }
  // Lua 94-116. Nothing listens to TheWorld for either event.
  if (entity) {
    entity.PushEvent('on_collide', {
      other: inst,
      world_position_on_a: world_position_on_b,
      world_position_on_b: world_position_on_a,
      world_normal_on_b: { x: -world_normal_on_b.x, y: -world_normal_on_b.y, z: -world_normal_on_b.z },
      hit_dot_velocity,
    } satisfies BoatCollision);
    entity.PushEvent('hit_boat', inst);
  }

  // Lua 118
  const destroyed_other = entity !== undefined && !entity.isValid();

  // Lua 120-124
  const restitution = entity?.components.waterphysics?.restitution ?? 1;
  let push_back = restitution * speed * Math.abs(hit_dot_velocity);
  if (destroyed_other) {
    push_back *= 0.35;
  }

  // Lua 126-131
  const shake_percent = Math.min((Math.abs(hit_dot_velocity) * speed) / BOAT.MAX_ALLOWED_VELOCITY, 1);
  if (inst.sounds !== undefined) {
    inst.SoundEmitter.PlaySoundWithParams(inst.sounds.damage, { intensity: shake_percent });
  }
  boat_physics.shakeCameras?.(inst, destroyed_other ? 1.5 : 0.7, 0.02, (destroyed_other ? 0.45 : 0.15) * shake_percent);

  // Lua 133
  boat_physics.velocity_x += push_back * hit_normal_x;
  boat_physics.velocity_z += push_back * hit_normal_z;
}

/** Lua 144-146. */
function on_death(inst: BoatPhysicsInst): void {
  boatphysicsOf(inst)?.OnDeath();
}

/**
 * components/boatphysics.lua: the boat's velocity, in DST units per second, which rowing and sails feed, drag and
 * collisions take away, and the motor carries out. Not ported, as their components are not: boat drag (anchors), magnets,
 * the steering wheel's SetCanSteeringRotate and master_crewman, and physicsmodifiedexternally.
 */
export class BoatPhysics {
  private readonly inst: BoatPhysicsInst;
  velocity_x = 0;
  velocity_z = 0;
  has_speed = false;
  max_velocity = BOAT.MAX_VELOCITY_MOD;
  readonly masts = new Set<BoatMast>();
  target_rudder_direction_x = 1;
  target_rudder_direction_z = 0;
  rudder_direction_x = 1;
  rudder_direction_z = 0;
  boat_rotation_offset = 0;
  turn_vel = 0;
  readonly turn_acc = Math.PI;
  private readonly emergencybrakesources = new SourceModifierList(0, Math.max);
  halting = false;
  private was_moving = false;
  private lastzoomtime?: number;
  /** OnCollide's: the objects hit lately and when, a vertical hit's removal, and the velocity the other boat reads. */
  readonly _recent_collisions = new Map<object, number>();
  invalid_collision_remove = false;
  cached_velocity?: { readonly x: number; readonly z: number };
  readonly shakeCameras?: ShakeCamerasOnPlatform;

  constructor(inst: BoatPhysicsInst, shakeCameras?: ShakeCamerasOnPlatform) {
    this.inst = inst;
    this.shakeCameras = shakeCameras;
    // Lua 179
    this.StartUpdating();
    // Lua 181
    inst.physics.SetCollisionCallback((other, contact) => OnCollide(inst, other, contact));
    // Lua 186
    inst.ListenForEvent('death', () => on_death(inst));
  }

  OnSave(): BoatPhysicsSaveData {
    return {
      target_rudder_direction_x: this.target_rudder_direction_x,
      target_rudder_direction_z: this.target_rudder_direction_z,
      boat_rotation_offset: this.boat_rotation_offset,
      velocity_x: this.velocity_x,
      velocity_z: this.velocity_z,
    };
  }

  OnLoad(data: Partial<BoatPhysicsSaveData> | undefined): void {
    if (data === undefined) {
      return;
    }
    this.target_rudder_direction_x = data.target_rudder_direction_x ?? this.target_rudder_direction_x;
    this.rudder_direction_x = data.target_rudder_direction_x ?? this.rudder_direction_x;
    this.target_rudder_direction_z = data.target_rudder_direction_z ?? this.target_rudder_direction_z;
    this.rudder_direction_z = data.target_rudder_direction_z ?? this.rudder_direction_z;
    this.boat_rotation_offset = data.boat_rotation_offset ?? this.boat_rotation_offset;
    this.velocity_x = data.velocity_x ?? this.velocity_x;
    this.velocity_z = data.velocity_z ?? this.velocity_z;
  }

  SetTargetRudderDirection(dir_x: number, dir_z: number): void {
    // Lua 245-246
    this.target_rudder_direction_x = dir_x;
    this.target_rudder_direction_z = dir_z;
  }

  AddMast(mast: BoatMast): void {
    // Lua 258
    this.masts.add(mast);
  }

  RemoveMast(mast: BoatMast): void {
    // Lua 262
    this.masts.delete(mast);
  }

  OnDeath(): void {
    // Lua 274
    this.inst.SoundEmitter.KillSound('boat_movement');
  }

  GetVelocity(): number {
    // Lua 286
    return Math.hypot(this.velocity_x, this.velocity_z);
  }

  GetForceDampening(): number {
    // Lua 290
    const dampening = 1;
    // Not ported (Lua 292-294): boatdrag.
    // for k,v in pairs(self.boatdraginstances) do
    //     dampening = dampening - v.forcedampening
    // end
    // Lua 296
    return Math.max(0, dampening);
  }

  private DoApplyForce(dir_x: number, dir_z: number, force: number): void {
    // Lua 300
    this.velocity_x += dir_x * force;
    this.velocity_z += dir_z * force;
    // Lua 302-307
    if (this.GetVelocity() > BOAT.MAX_ALLOWED_VELOCITY) {
      this.SetSpeed(BOAT.MAX_ALLOWED_VELOCITY);
    }
  }

  /** VecUtil_Scale(VecUtil_NormalizeNoNaN(velocity), speed). */
  private SetSpeed(speed: number): void {
    const [velocity_normal_x, velocity_normal_z] = VecUtil_NormalizeNoNaN(this.velocity_x, this.velocity_z);
    this.velocity_x = velocity_normal_x * speed;
    this.velocity_z = velocity_normal_z * speed;
  }

  ApplyRowForce(dir_x: number, dir_z: number, force: number, max_velocity: number): void {
    // Lua 311-313
    const [dir_normal_x, dir_normal_z] = VecUtil_NormalizeNoNaN(dir_x, dir_z);
    const [velocity_normal_x, velocity_normal_z] = VecUtil_NormalizeNoNaN(this.velocity_x, this.velocity_z);
    const force_dir_modifier = Math.max(0, velocity_normal_x * dir_normal_x + velocity_normal_z * dir_normal_z);
    // Lua 315
    const base_dampening = this.GetForceDampening();
    // Lua 317
    if (force_dir_modifier > 0) {
      // Lua 318-321
      const dir_length = Math.hypot(dir_normal_x, dir_normal_z);
      const forward_dir_length = dir_length * force_dir_modifier;
      const side_dir_length = dir_length * (1 - force_dir_modifier);
      // Lua 323-324
      const velocity_left_normal_x = velocity_normal_z;
      const velocity_left_normal_z = -velocity_normal_x;
      const is_left = velocity_left_normal_x * dir_normal_x + velocity_left_normal_z * dir_normal_z > 0;
      // Lua 326-331
      const velocity_dampening =
        base_dampening -
        inExpo(
          Math.min(this.GetVelocity(), max_velocity),
          BOAT.BASE_DAMPENING,
          BOAT.MAX_DAMPENING - BOAT.BASE_DAMPENING,
          max_velocity,
        );
      // Lua 333-334
      this.DoApplyForce(
        velocity_normal_x,
        velocity_normal_z,
        force * Math.max(0, velocity_dampening) * forward_dir_length,
      );
      this.DoApplyForce(
        velocity_left_normal_x,
        velocity_left_normal_z,
        force * Math.max(0, base_dampening) * side_dir_length * (is_left ? 1 : -1),
      );
    } else {
      // Lua 336
      this.DoApplyForce(dir_x, dir_z, force * Math.max(0, base_dampening));
    }
  }

  GetMaxVelocity(): number {
    // Lua 347-360
    let max_vel = 0;
    const mast_maxes = [...this.masts].map(k => k.CalcMaxVelocity()).filter(vel => vel !== 0);
    mast_maxes.sort((a, b) => a - b);
    let mult = 1;
    for (const mast_vel of mast_maxes) {
      max_vel += mast_vel * mult;
      mult *= 0.7;
    }
    // Not ported (Lua 362-375): the magnets' max velocities, added the same way.
    // Lua 377
    max_vel *= this.max_velocity;
    // Not ported (Lua 379-381): boatdrag.
    // for _, v in pairs(self.boatdraginstances) do
    //     max_vel = max_vel * v.max_velocity_mod
    // end
    // Lua 383
    return Math.min(max_vel, BOAT.MAX_ALLOWED_VELOCITY);
  }

  GetBoatDrag(velocity: number): number {
    // Lua 395-400. Not ported (Lua 400-405): the anchors' drag, which easing.outExpo adds.
    return inCubic(velocity, BOAT.BASE_DRAG, BOAT.MAX_DRAG - BOAT.BASE_DRAG, BOAT.MAX_ALLOWED_VELOCITY);
  }

  GetRudderTurnSpeed(): number {
    // Lua 417
    const velocity_length = this.GetVelocity();
    // Lua 419-423. Not ported (Lua 425-438): the steering wheel's master_crewman sailor.
    return velocity_length > 7
      ? 0.1975
      : velocity_length > 5
        ? 0.255
        : velocity_length > 3
          ? 0.37
          : velocity_length > 1.5
            ? 0.48
            : 0.6;
  }

  private ApplyDrag(
    dt: number,
    total_drag: number,
    cur_velocity: number,
    velocity_normal_x: number,
    velocity_normal_z: number,
  ): number {
    // Lua 458
    if (cur_velocity > 0) {
      // Lua 459-461
      const velocity_length = Math.min(-total_drag, 0) * dt;
      this.velocity_x += velocity_normal_x * velocity_length;
      this.velocity_z += velocity_normal_z * velocity_length;
      cur_velocity += velocity_length;
      // Lua 463-466
      if (cur_velocity < 0) {
        this.velocity_x = 0;
        this.velocity_z = 0;
        cur_velocity = 0;
      }
    }
    // Lua 469
    return cur_velocity;
  }

  private ApplySailForce(dt: number, sail_force: number, cur_velocity: number, max_velocity: number): number {
    // Lua 473
    if (sail_force > 0 && cur_velocity < max_velocity) {
      // Lua 474-476
      const velocity_length = sail_force * dt;
      this.velocity_x += this.rudder_direction_x * velocity_length;
      this.velocity_z += this.rudder_direction_z * velocity_length;
      cur_velocity += velocity_length;
      // Lua 478-482
      if (cur_velocity > max_velocity) {
        this.SetSpeed(max_velocity);
        cur_velocity = max_velocity;
      }
    }
    // Lua 485
    return cur_velocity;
  }

  OnUpdate(dt: number): void {
    const { inst } = this;
    // Lua 510-522: turning.
    let p1_angle = VecUtil_GetAngleInRads(this.rudder_direction_x, this.rudder_direction_z);
    let p2_angle = VecUtil_GetAngleInRads(this.target_rudder_direction_x, this.target_rudder_direction_z);
    if (Math.abs(p2_angle - p1_angle) > Math.PI) {
      if (p2_angle > p1_angle) {
        p2_angle -= 2 * Math.PI;
      } else {
        p1_angle -= 2 * Math.PI;
      }
    }
    const stop = Math.abs(p2_angle - p1_angle) < Math.PI / 32;
    // Lua 524-529
    const target_vel = stop ? 0 : this.GetRudderTurnSpeed();
    if (target_vel > this.turn_vel) {
      this.turn_vel = Math.min(this.turn_vel + dt * this.turn_acc, target_vel);
    } else {
      this.turn_vel = Math.max(this.turn_vel - dt * this.turn_acc, 0);
    }
    // Lua 531-536
    if (this.turn_vel > 0) {
      const newangle = p1_angle < p2_angle ? p1_angle + dt * this.turn_vel : p1_angle - dt * this.turn_vel;
      this.rudder_direction_x = Math.cos(newangle);
      this.rudder_direction_z = Math.sin(newangle);
    }
    // Not ported (Lua 539-543): "stopturning", which only the characters at a steering wheel hear.

    // Lua 545-549. The anchors' sail force modifier is not ported.
    let sail_force = 0;
    for (const k of this.masts) {
      sail_force += k.CalcSailForce();
    }
    // Not ported (Lua 551-558, 563): the magnets' force.

    // Lua 560-561
    const [velocity_normal_x, velocity_normal_z] = VecUtil_NormalizeNoNaN(this.velocity_x, this.velocity_z);
    let cur_velocity = this.GetVelocity();
    const max_velocity = this.GetMaxVelocity();
    // Lua 572-573. Not ported (Lua 568-570): the sails pulling against an anchor.
    cur_velocity = this.ApplyDrag(
      dt,
      this.GetBoatDrag(cur_velocity),
      cur_velocity,
      velocity_normal_x,
      velocity_normal_z,
    );
    cur_velocity = this.ApplySailForce(dt, sail_force, cur_velocity, max_velocity);

    // Lua 577-596
    const is_moving = cur_velocity > 0;
    if (this.was_moving !== is_moving) {
      const { boatdrifter } = inst.components as { readonly boatdrifter?: BoatDrifter };
      if (is_moving) {
        boatdrifter?.OnStartMoving();
      } else {
        boatdrifter?.OnStopMoving();
      }
      // startmovingfn and stopmovingfn are never set on the ported boats.
      inst.PushEvent(is_moving ? 'boat_start_moving' : 'boat_stop_moving');
      this.was_moving = is_moving;
    }

    // Lua 598-605
    const new_speed_is_scary = cur_velocity > BOAT.SCARY_MINSPEED;
    if (this.has_speed !== new_speed_is_scary) {
      this.has_speed = new_speed_is_scary;
      if (new_speed_is_scary) {
        inst.addTag('scarytoprey');
      } else {
        inst.removeTag('scarytoprey');
      }
    }

    // Lua 607
    const time = GetTime();
    // Lua 608
    if (this.lastzoomtime === undefined || time - this.lastzoomtime > 1) {
      // Lua 609. The anchors, which would keep it in, are not ported.
      const should_zoom_out = sail_force > 0;
      // Lua 610-617
      inst.doplatformcamerazoom?.set(should_zoom_out);
      // Lua 619
      this.lastzoomtime = time;
    }

    // Lua 625-627. Not ported (Lua 622-623): steering_rotate, which turns the boat with its rudder.
    for (const mast of this.masts) {
      mast.SetRudderDirection(this.rudder_direction_x, this.rudder_direction_z);
    }

    // Lua 631: VecUtil_RotateDir(velocity, rotation), as the motor drives along the boat's own heading.
    const rotation = (inst.rotation * Math.PI) / 180;
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    let corrected_vel_x = this.velocity_x * cos - this.velocity_z * sin;
    let corrected_vel_z = this.velocity_x * sin + this.velocity_z * cos;
    // Lua 632-634
    if (this.halting) {
      corrected_vel_x = 0;
      corrected_vel_z = 0;
      cur_velocity = 0;
    }
    // Lua 635
    inst.physics.SetMotorVel(dstUnitsToWorld(corrected_vel_x), 0, dstUnitsToWorld(corrected_vel_z));
    // Lua 637
    inst.SoundEmitter.SetParameter('boat_movement', 'speed', cur_velocity / BOAT.MAX_ALLOWED_VELOCITY);
  }

  AddEmergencyBrakeSource(source: unknown): void {
    // Lua 642-644
    this.emergencybrakesources.SetModifier(source, 1, BOATBRAKE_REASON);
    this.halting = true;
    this.inst.physics.SetMass(0);
  }

  RemoveEmergencyBrakeSource(source: unknown): void {
    // Lua 647-648
    this.emergencybrakesources.RemoveModifier(source, BOATBRAKE_REASON);
    this.halting = this.emergencybrakesources.Get() > 0;
    // Lua 649-651
    if (!this.halting) {
      this.inst.physics.SetMass(BOAT.MASS);
    }
  }

  /** walkableplatform's: gameplay uses AddEmergencyBrakeSource and RemoveEmergencyBrakeSource. */
  SetHalting(halt: boolean): void {
    // Lua 657
    if (halt) {
      // Lua 659-660
      this.CloseAllSails();
      this.AddEmergencyBrakeSource(HALTING_SOURCE);
    } else {
      // Lua 662
      this.RemoveEmergencyBrakeSource(HALTING_SOURCE);
    }
  }

  private StartUpdating(): void {
    // Lua 671
    this.inst.StartUpdatingComponent(this);
  }

  private CloseAllSails(): void {
    // Lua 679-681
    for (const mast of this.masts) {
      mast.CloseSail();
    }
  }

  OnEntitySleep(): void {
    // Lua 686: close all the masts on the boat.
    this.CloseAllSails();
  }
}

const BOATBRAKE_REASON = 'stoprightthere';
const HALTING_SOURCE = 'boatinbadstate';
