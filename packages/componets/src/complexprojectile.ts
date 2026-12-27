import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { Vector3 } from 'three';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { DEGREES } from '../../behaviours/src/simutil';
import type { CombatActor } from './combat';
import type { LuaFn } from './luaFn';

/** Who launches it: a player, a creature or a possessed body. */
export type ComplexProjectileAttacker = CombatActor;

export type ComplexProjectileOnLaunchFn<Inst> = LuaFn<
  [inst: Inst, attacker: ComplexProjectileAttacker | undefined, targetPos: Vector3]
>;
export type ComplexProjectileOnHitFn<Inst> = LuaFn<
  [inst: Inst, attacker: ComplexProjectileAttacker | undefined, target: PrefabInstance | undefined]
>;
/** A true result skips the component's own step. */
export type ComplexProjectileOnUpdateFn<Inst> = LuaFn<[inst: Inst], boolean>;

/**
 * components/complexprojectile.lua: a thrown inst that flies an arc under its own gravity, driven by its Physics motor,
 * and hits where it comes down. Lengths, speeds and gravity are in world units (the Lua's are DST units).
 */
export class ComplexProjectile<
  Inst extends PrefabInstance & { readonly components: { readonly projectile?: unknown } } = PrefabInstance,
> {
  readonly inst: Inst;
  /** In the inst's own frame: forward, up, right. */
  readonly velocity: Vector3;
  gravity: number;
  horizontalSpeed: number;
  launchoffset?: Vector3;
  targetoffset?: Vector3;
  owningweapon?: PrefabInstance;
  attacker?: ComplexProjectileAttacker;
  onlaunchfn?: ComplexProjectileOnLaunchFn<Inst>;
  onhitfn?: ComplexProjectileOnHitFn<Inst>;
  onupdatefn?: ComplexProjectileOnUpdateFn<Inst>;
  usehigharc: boolean;

  /** Lua 3-28 */
  constructor(inst: Inst) {
    // Lua 2
    this.inst = inst;
    // Lua 4
    this.velocity = new Vector3(0, 0, 0);
    // Lua 5
    this.gravity = dstUnitsToWorld(-9.81);
    // Lua 7
    this.horizontalSpeed = dstUnitsToWorld(4);
    // Lua 8-17: the offsets, owningweapon, attacker and callbacks are nil.
    // Not ported (Lua 16): onmissfn has no setter and nothing calls it.
    //   self.onmissfn = nil
    // Lua 19
    this.usehigharc = true;
    // Lua 26
    inst.addTag('projectile');
    // Lua 27
    inst.addTag('complexprojectile');
  }

  /** Lua 30-35 */
  OnRemoveFromEntity(): void {
    // Lua 31
    this.inst.removeTag('complexprojectile');
    // Lua 32
    if (this.inst.components.projectile === undefined) {
      // Lua 33
      this.inst.removeTag('projectile');
    }
  }

  // Not ported (Lua 37-39): GetDebugString; there is no debug string view.
  //   function ComplexProjectile:GetDebugString()
  //       return tostring(self.velocity)
  //   end

  /** Lua 41-43 */
  SetHorizontalSpeed(speed: number): void {
    // Lua 42
    this.horizontalSpeed = speed;
  }

  /** Lua 45-48 */
  SetHorizontalSpeedForDistance(desired_horizontal_distance: number, fallback: number): void {
    // Lua 46
    const speed = this.CalculateMinimumSpeedForDistance(desired_horizontal_distance) ?? fallback;
    // Lua 47
    this.SetHorizontalSpeed(speed);
  }

  /** Lua 50-52 */
  SetGravity(g: number): void {
    // Lua 51
    this.gravity = g;
  }

  /** Lua 54-56 */
  SetLaunchOffset(offset: Vector3 | undefined): void {
    // Lua 55
    this.launchoffset = offset;
  }

  /** Lua 58-60 */
  SetTargetOffset(offset: Vector3 | undefined): void {
    // Lua 59
    this.targetoffset = offset;
  }

  /** Lua 62-64 */
  SetOnLaunch(fn: ComplexProjectileOnLaunchFn<Inst> | undefined): void {
    // Lua 63
    this.onlaunchfn = fn;
  }

  /** Lua 66-68 */
  SetOnHit(fn: ComplexProjectileOnHitFn<Inst> | undefined): void {
    // Lua 67
    this.onhitfn = fn;
  }

  /** Lua 70-72 */
  SetOnUpdate(fn: ComplexProjectileOnUpdateFn<Inst> | undefined): void {
    // Lua 71
    this.onupdatefn = fn;
  }

  /** Lua 74-93: undefined when no speed reaches it. */
  CalculateMinimumSpeedForDistance(desired_horizontal_distance: number): number | undefined {
    // Lua 75
    const g = -this.gravity;
    // Lua 76
    let dy = 0;
    // Lua 77
    if (this.launchoffset) {
      // Lua 78
      dy = -this.launchoffset.y;
      // Lua 79
      desired_horizontal_distance = desired_horizontal_distance - this.launchoffset.x;
    }
    // Lua 81
    if (this.targetoffset) {
      // Lua 82
      dy = dy + this.targetoffset.y;
    }
    // Lua 84
    const rangeSq = desired_horizontal_distance * desired_horizontal_distance;
    // Lua 85
    const b = -2 * dy * g;
    // Lua 86
    const c = -g * g * rangeSq;
    // Lua 87
    const discriminant = b * b - 4 * c;
    // Lua 88
    if (discriminant < 0) {
      // Lua 89
      return undefined;
    }
    // Lua 92
    return Math.sqrt((-b + Math.sqrt(discriminant)) / 2) + dstUnitsToWorld(0.001);
  }

  /** Lua 95-121 */
  CalculateTrajectory(startPos: Vector3, endPos: Vector3, speed: number): void {
    // Lua 96
    const speedSq = speed * speed;
    // Lua 97
    const g = -this.gravity;
    // Lua 99
    const dx = endPos.x - startPos.x;
    // Lua 100
    const dy = endPos.y - startPos.y;
    // Lua 101
    const dz = endPos.z - startPos.z;
    // Lua 103
    const rangeSq = dx * dx + dz * dz;
    // Lua 104
    const discriminant = speedSq * speedSq - g * (g * rangeSq + 2 * dy * speedSq);
    // Lua 105
    let angle: number;
    // Lua 106
    if (discriminant >= 0) {
      // Lua 107
      const discriminantSqrt = Math.sqrt(discriminant);
      // Lua 108
      const gXrange = g * Math.sqrt(rangeSq);
      // Lua 109
      const angleA = Math.atan((speedSq - discriminantSqrt) / gXrange);
      // Lua 110
      const angleB = Math.atan((speedSq + discriminantSqrt) / gXrange);
      // Lua 111
      angle = this.usehigharc ? Math.max(angleA, angleB) : Math.min(angleA, angleB);
    } else {
      // Lua 114: not enough speed to reach endPos
      angle = 30 * DEGREES;
    }
    // Lua 117
    const cosangleXspeed = Math.cos(angle) * speed;
    // Lua 118
    this.velocity.x = cosangleXspeed;
    // Lua 119
    this.velocity.z = 0.0;
    // Lua 120
    this.velocity.y = Math.sin(angle) * speed;
  }

  /** Lua 123-169. The Lua writes the target height into `targetPos`; here onlaunchfn gets a copy with it. */
  Launch(targetPos: Vector3, attacker: ComplexProjectileAttacker | undefined, owningweapon?: PrefabInstance): void {
    // Lua 124
    const pos = this.inst.getPosition().clone();
    // Lua 125
    this.owningweapon = owningweapon ?? this.inst;
    // Lua 126
    this.attacker = attacker;

    // Lua 128
    this.inst.ForceFacePoint(targetPos);

    // Lua 130
    const offset = this.launchoffset;
    // Lua 131
    if (attacker !== undefined && offset !== undefined) {
      // Lua 132
      const facing_angle = this.inst.rotation * DEGREES;
      // Lua 133
      pos.x = pos.x + offset.x * Math.cos(facing_angle);
      // Lua 134
      pos.y = pos.y + offset.y;
      // Lua 135
      pos.z = pos.z - offset.x * Math.sin(facing_angle);
      // Lua 138-142: Physics:Teleport and Transform:SetPosition are one write; the body follows Teleport.
      this.inst.copyPosition(pos);
      this.inst.physics.Teleport();
    }

    // Lua 146: use targetoffset height, otherwise hit when you hit the ground
    const target = targetPos.clone().setY(this.targetoffset !== undefined ? this.targetoffset.y : 0);

    // Lua 148
    this.CalculateTrajectory(pos, target, this.horizontalSpeed);

    // Not ported (Lua 151-161): adding the attacker's platform's velocity; PlatformEntity has no Physics.
    //   local attacker_platform = attacker ~= nil and attacker:GetCurrentPlatform() or nil
    //   if attacker_platform and attacker_platform.Physics then
    //       ...
    //       self.velocity.x = self.velocity.x + vx1
    //       self.velocity.z = self.velocity.z + vz1
    //   end

    // Lua 163
    if (this.onlaunchfn !== undefined) {
      // Lua 164
      this.onlaunchfn(this.inst, attacker, target);
    }

    // Lua 167
    this.inst.addTag('activeprojectile');
    // Lua 168
    this.inst.StartUpdatingComponent(this);
  }

  /** Lua 172-178 */
  Cancel(): void {
    // Lua 173
    this.inst.removeTag('activeprojectile');
    // Lua 174
    this.inst.StopUpdatingComponent(this);
    // Lua 175
    this.inst.physics.SetMotorVel(0, 0, 0);
    // Lua 176
    this.inst.physics.Stop();
    // Lua 177
    this.velocity.set(0, 0, 0);
  }

  /** Lua 180-185 */
  Hit(target?: PrefabInstance): void {
    // Lua 181
    this.Cancel();
    // Lua 182
    if (this.onhitfn !== undefined) {
      // Lua 183
      this.onhitfn(this.inst, this.attacker, target);
    }
  }

  /** Lua 187-200 */
  OnUpdate(dt: number): void {
    // Lua 188
    if (this.onupdatefn !== undefined && this.onupdatefn(this.inst)) {
      // Lua 189
      return;
    }
    // Lua 192
    this.inst.physics.SetMotorVel(this.velocity.x, this.velocity.y, this.velocity.z);
    // Lua 193
    this.velocity.y = this.velocity.y + this.gravity * dt;
    // Lua 194
    if (this.velocity.y < 0) {
      // Lua 195
      const { y } = this.inst.getPosition();
      // Lua 196: a tiny bit above y=0 to account for collision margins
      if (y <= dstUnitsToWorld(0.05)) {
        // Lua 197
        this.Hit();
      }
    }
  }
}
