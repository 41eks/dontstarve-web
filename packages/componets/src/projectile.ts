import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { Vector3 } from 'three';
import { DEGREES } from '../../behaviours/src/simutil';
import type { EntityTask, PrefabInstance } from '../../prefab/src/prefabInstance';
import type { Combat, CombatActor, CombatInst } from './combat';
import type { ItemHolder } from './inventoryitem';
import type { LuaFn } from './luaFn';
import { COLLISION } from './physicsState';
import type { Weapon } from './weapon';

const DOZE_OFF_TIME = 2;

export type ProjectileTarget = CombatInst;

/** What throws the projectile: the weapon that launched it, or an attacker with a combat of its own. */
export interface ProjectileOwner {
  hasTag(tag: string): boolean;
  isValid(): boolean;
  getPosition(): Vector3;
  readonly components: {
    readonly combat?: Combat;
    readonly weapon?: Weapon;
    readonly inventoryitem?: { readonly owner: ItemHolder | null; GetGrandOwner(): ItemHolder | null };
  };
}

export type ProjectileOnHitFn<Inst> = LuaFn<
  [inst: Inst, attacker: CombatActor | undefined, target: ProjectileTarget | undefined]
>;
export type ProjectileOnMissFn<Inst> = ProjectileOnHitFn<Inst>;
export type ProjectileOnThrownFn<Inst> = LuaFn<
  [inst: Inst, owner: ProjectileOwner, target: ProjectileTarget, attacker: CombatActor | undefined]
>;

/** The projectile inst: what the component reads of its other components. */
type ProjectileInst = PrefabInstance & {
  readonly components: {
    readonly complexprojectile?: unknown;
    readonly inventoryitem?: unknown;
    readonly weapon?: { readonly attackrange?: number };
  };
};

// Not ported (Lua 3-9, 48-52): oncatchable, the "catchable" tag of a projectile that can be caught; no catcher is
// ported.
// function oncatchable(self: Projectile): void {
//   // Lua 4: if self.cancatch and self.target ~= nil then
//   //   Lua 5: self.inst:AddTag("catchable")
//   // else
//   //   Lua 7: self.inst:RemoveTag("catchable")
//   // end
// }

/** Lua 54-60 */
function StopTrackingDelayOwner<Inst extends ProjectileInst>(self: Projectile<Inst>): void {
  // Lua 55
  if (self.delayowner !== undefined) {
    // Lua 56
    self.inst.RemoveEventCallback('onremove', self._ondelaycancel, self.delayowner);
    // Lua 57
    self.inst.RemoveEventCallback('newstate', self._ondelaycancel, self.delayowner);
    // Lua 58
    self.delayowner = undefined;
  }
}

/** Lua 62-71 */
function StartTrackingDelayOwner<Inst extends ProjectileInst>(
  self: Projectile<Inst>,
  owner: PrefabInstance | undefined,
): void {
  // Lua 63
  if (owner !== self.delayowner) {
    // Lua 64
    StopTrackingDelayOwner(self);
    // Lua 65
    if (owner !== undefined) {
      // Lua 66
      self.inst.ListenForEvent('onremove', self._ondelaycancel, owner);
      // Lua 67
      self.inst.ListenForEvent('newstate', self._ondelaycancel, owner);
      // Lua 68
      self.delayowner = owner;
    }
  }
}

/** target:IsValid(); a target without it is valid while not removed. */
function IsValid(target: ProjectileTarget): boolean {
  return target.isValid?.() ?? !target.isRemoved;
}

/** Lua 268-272 */
function DozeOff<Inst extends ProjectileInst>(_inst: Inst, self: Projectile<Inst>): void {
  // Lua 269
  self.dozeOffTask = undefined;
  // Lua 271
  self.Miss(self.target);
}

/** Lua 293-301 */
function CheckTarget(target: ProjectileTarget | undefined): target is ProjectileTarget {
  // Lua 294-300
  return (
    target !== undefined &&
    IsValid(target) &&
    !target.hasTag('INLIMBO') &&
    (target.IsVisible?.() ?? true) &&
    (target.sg === undefined || !(target.sg.hasStateTag('flight') || target.sg.hasStateTag('invisible')))
  );
}

/** Lua 303-310 */
function RestoreDelayPos(inst: ProjectileInst, pos: Vector3, rot: number | undefined): void {
  // Lua 304-308: Physics:Teleport and Transform:SetPosition are one write; a body follows Teleport.
  inst.copyPosition(pos);
  inst.physics.Teleport();
  // Lua 309
  inst.setRotation(rot ?? 0);
}

const STUCKCHECK_TIME_TO_BE_STUCK = 1;
/** If a projectile is near the target it should be considered stuck if it cannot reach it. */
const STUCKCHECK_2D_DIST_TO_NONMOVING_TARGET = dstUnitsToWorld(4) * dstUnitsToWorld(4);

/** Lua 315-365 */
function CheckStuck<Inst extends ProjectileInst>(
  self: Projectile<Inst>,
  target: ProjectileTarget,
  distsqtotarget: number,
  pos: Vector3,
  dt: number,
): boolean {
  // Lua 316
  if (self.stuckcheck_distsqtotarget === undefined) {
    // Lua 317
    self.stuckcheck_targetpos = target.getPosition().clone();
    // Lua 318
    self.stuckcheck_pos = pos;
    // Lua 319
    self.stuckcheck_distsqtotarget = distsqtotarget;
    // Lua 320
    self.stuckcheck_movedtowardstarget = undefined;
    // Lua 321
    self.stuckcheck_stucktime = 0;
    // Lua 322
    return false;
  }

  // Lua 325
  const expectedtraveldist = self.speed! * dt;
  // Lua 326
  const realtraveldistsq = self.stuckcheck_pos!.distanceToSquared(pos);
  // Lua 327
  const oldmovedtowardstarget = self.stuckcheck_movedtowardstarget;
  // Lua 328
  self.stuckcheck_movedtowardstarget = distsqtotarget < self.stuckcheck_distsqtotarget;
  // Lua 329
  const targetpos = target.getPosition();
  // Lua 330
  const cancheck2Ddist =
    targetpos.distanceToSquared(self.stuckcheck_targetpos!) < 0.01 * dstUnitsToWorld(1) * dstUnitsToWorld(1);
  // Lua 331
  if (!cancheck2Ddist) {
    // Lua 332
    self.stuckcheck_targetpos = targetpos.clone();
  }
  // Lua 334
  if (
    realtraveldistsq < expectedtraveldist * expectedtraveldist ||
    (cancheck2Ddist && distsqtotarget < STUCKCHECK_2D_DIST_TO_NONMOVING_TARGET)
  ) {
    // Lua 335
    self.stuckcheck_stucktime = self.stuckcheck_stucktime! + dt;
    // Lua 336
    if (self.stuckcheck_stucktime >= STUCKCHECK_TIME_TO_BE_STUCK) {
      // Lua 337
      return true;
    }
  } else {
    // Lua 340
    self.stuckcheck_pos = pos;
    // Lua 341
    if (self.stuckcheck_movedtowardstarget) {
      // Lua 342
      if (oldmovedtowardstarget === false) {
        // Lua 343
        self.stuckcheck_stucktime = self.stuckcheck_stucktime! + dt;
        // Lua 344
        if (self.stuckcheck_stucktime >= STUCKCHECK_TIME_TO_BE_STUCK) {
          // Lua 345
          return true;
        }
      } else {
        // Lua 348
        self.stuckcheck_stucktime = 0;
      }
    } else {
      // Lua 351
      if (oldmovedtowardstarget === true) {
        // Lua 352
        self.stuckcheck_stucktime = self.stuckcheck_stucktime! + dt;
        // Lua 353
        if (self.stuckcheck_stucktime >= STUCKCHECK_TIME_TO_BE_STUCK) {
          // Lua 354
          return true;
        }
      } else {
        // Lua 357
        self.stuckcheck_stucktime = 0;
      }
    }
  }

  // Lua 362
  self.stuckcheck_distsqtotarget = distsqtotarget;

  // Lua 364
  return false;
}

/** Lua 367-460: true once the projectile has hit or missed. */
function DoUpdate<Inst extends ProjectileInst>(
  self: Projectile<Inst>,
  target: ProjectileTarget | undefined,
  pos: Vector3,
  rot: number | undefined,
  force: boolean,
  dt: number,
): boolean {
  // Lua 368
  if (self.range !== undefined && self.start!.distanceToSquared(pos) > self.range * self.range) {
    // Lua 369
    if (force) {
      // Lua 370
      RestoreDelayPos(self.inst, pos, rot);
    }
    // Lua 372
    self.Miss(target);
    // Lua 373
    return true;
  } else if (!self.homing) {
    // Lua 375
    if (target !== undefined && IsValid(target) && !target.hasTag('INLIMBO')) {
      // Lua 376
      const range = target.getPhysicsRadius() + self.hitdist;
      // Lua 379: 3D, as combat's range checks are; `<` where combat uses `<=`, for a tiny bit of room for error.
      const distsqtotarget = pos.distanceToSquared(target.getPosition());
      // Lua 380
      if (distsqtotarget < range * range) {
        // Lua 381
        if (force) {
          // Lua 382
          RestoreDelayPos(self.inst, pos, rot);
        }
        // Lua 384
        self.Hit(target);
        // Lua 385
        return true;
      } else {
        // Lua 387
        if (CheckStuck(self, target, distsqtotarget, pos, dt)) {
          // Lua 388
          if (force) {
            // Lua 389
            RestoreDelayPos(self.inst, pos, rot);
          }
          // Lua 391
          self.Miss(target);
          // Lua 392
          return true;
        }
      }
    }
  } else if (CheckTarget(target)) {
    // Lua 397
    const range = target.getPhysicsRadius() + self.hitdist;
    // Lua 400
    const distsqtotarget = pos.distanceToSquared(target.getPosition());
    // Lua 401
    if (distsqtotarget < range * range) {
      // Lua 402
      if (force) {
        // Lua 403
        RestoreDelayPos(self.inst, pos, rot);
      }
      // Lua 405
      self.Hit(target);
      // Lua 406
      return true;
    } else {
      // Lua 408
      const direction = self.dest!.clone().sub(pos).normalize();
      // Lua 409: this update's dt is the tick time.
      const projectedSpeed = self.speed! * dt;
      // Lua 410
      const projected = pos.clone().addScaledVector(direction, projectedSpeed);
      // Lua 411
      if (direction.dot(projected.subVectors(self.dest!, projected)) < 0) {
        // Lua 412
        if (force) {
          // Lua 413
          RestoreDelayPos(self.inst, pos, rot);
        }
        // Lua 415
        self.Hit(target);
        // Lua 416
        return true;
      } else if (!force) {
        // Lua 418
        self.RotateToTarget(self.dest!);
      }
      // Lua 420
      if (CheckStuck(self, target, distsqtotarget, pos, dt)) {
        // Lua 421
        if (force) {
          // Lua 422
          RestoreDelayPos(self.inst, pos, rot);
        }
        // Lua 424
        self.Miss(target);
        // Lua 425
        return true;
      }
    }
  } else if (
    // Lua 428-432
    self.owner === undefined ||
    !self.owner.isValid() ||
    self.owner.components.combat === undefined ||
    self.inst.components.weapon?.attackrange === undefined
  ) {
    // Lua 434: lost our target, e.g. bird flew away
    if (force) {
      // Lua 435
      RestoreDelayPos(self.inst, pos, rot);
    }
    // Lua 437
    self.Miss(target);
    // Lua 438
    return true;
  } else {
    // Lua 441: enough info to make our weapon fly to max distance before "missing"
    const range = self.owner.components.combat.attackrange + self.inst.components.weapon.attackrange;
    // Lua 442
    const distsqtotarget = self.owner.getPosition().distanceToSquared(pos);
    // Lua 443
    if (distsqtotarget > range * range) {
      // Lua 444
      if (force) {
        // Lua 445
        RestoreDelayPos(self.inst, pos, rot);
      }
      // Lua 447
      self.Miss(target);
      // Lua 448
      return true;
    } else {
      // Lua 450. A nil target would error in the Lua's CheckStuck; an updating projectile always has one.
      if (target !== undefined && CheckStuck(self, target, distsqtotarget, pos, dt)) {
        // Lua 451
        if (force) {
          // Lua 452
          RestoreDelayPos(self.inst, pos, rot);
        }
        // Lua 454
        self.Miss(target);
        // Lua 455
        return true;
      }
    }
  }
  // Lua 459
  return false;
}

/** Lua 499-503 */
function OnShow<Inst extends ProjectileInst>(inst: Inst, self: Projectile<Inst>): void {
  // Lua 500
  self.delaytask = undefined;
  // Lua 501
  inst.Show();
  // Lua 502
  StopTrackingDelayOwner(self);
}

/**
 * components/projectile.lua: a thrown inst that its Physics motor drives at a target, and that hits it through the
 * attacker's combat or misses. Lengths and speeds are in world units (the Lua's are DST units).
 */
export class Projectile<Inst extends ProjectileInst = PrefabInstance> {
  readonly inst: Inst;
  owner?: ProjectileOwner;
  target?: ProjectileTarget;
  start?: Vector3;
  dest?: Vector3;
  speed?: number;
  hitdist: number;
  homing: boolean;
  range?: number;
  onthrown?: ProjectileOnThrownFn<Inst>;
  onhit?: ProjectileOnHitFn<Inst>;
  onmiss?: ProjectileOnMissFn<Inst>;
  delaytask?: EntityTask;
  delayowner?: PrefabInstance;
  delaypos?: { readonly pos: Vector3; readonly rot: number }[];
  dozeOffTask?: EntityTask;
  readonly _ondelaycancel: () => void;
  stuckcheck_targetpos?: Vector3;
  stuckcheck_pos?: Vector3;
  stuckcheck_distsqtotarget?: number;
  stuckcheck_movedtowardstarget?: boolean;
  stuckcheck_stucktime?: number;

  /** Lua 11-47 */
  constructor(inst: Inst) {
    // Lua 12
    this.inst = inst;
    // Lua 13-16, 19, 22-24: owner, target, start, dest, speed, range and the callbacks are nil.
    // Not ported (Lua 17, 25): cancatch and oncaught; no catcher is ported.
    // Lua 20
    this.hitdist = dstUnitsToWorld(1);
    // Lua 21
    this.homing = true;
    // Not ported (Lua 27-32): ondeflect, keepondeflect, stimuli and has_damage_set; no ported projectile sets them.
    // Lua 37
    this._ondelaycancel = () => inst.remove();
    // Not ported (Lua 39-40): overridestartpos and bounced; no ported projectile sets them.
    // Lua 46: projectile and complexprojectile are mutually exclusive because they share this tag.
    inst.addTag('projectile');
  }

  /** Lua 73-87 */
  OnRemoveFromEntity(): void {
    // Lua 74
    if (this.inst.components.complexprojectile === undefined) {
      // Lua 75
      this.inst.removeTag('projectile');
    }
    // Not ported (Lua 77): RemoveTag("catchable"), see oncatchable.
    // Lua 78
    if (this.dozeOffTask !== undefined) {
      // Lua 79
      this.dozeOffTask.Cancel();
      // Lua 80
      this.dozeOffTask = undefined;
    }
    // Lua 82
    if (this.delaytask !== undefined) {
      // Lua 83
      this.delaytask.Cancel();
      // Lua 84
      this.delaytask = undefined;
    }
    // Lua 86
    StopTrackingDelayOwner(this);
  }

  // Not ported (Lua 89-91): GetDebugString; there is no debug string view.
  // GetDebugString(): string {
  //   // Lua 90: return string.format("target: %s, owner %s", tostring(self.target), tostring(self.owner))
  // }

  /** Lua 93-98 */
  SetSpeed(speed: number): void {
    // Lua 94
    this.speed = speed;
    // Lua 95
    if (this.IsThrown()) {
      // Lua 96
      this.inst.physics.SetMotorVel(this.speed, 0, 0);
    }
  }

  // Not ported (Lua 100-102): SetStimuli; no ported projectile has a stimuli.
  // SetStimuli(stimuli: string): void {
  //   // Lua 101: self.stimuli = stimuli
  // }

  /** Lua 104-106 */
  SetRange(range: number | undefined): void {
    // Lua 105
    this.range = range;
  }

  /** Lua 108-110 */
  SetHitDist(dist: number): void {
    // Lua 109
    this.hitdist = dist;
  }

  /** Lua 112-114 */
  SetOnThrownFn(fn: ProjectileOnThrownFn<Inst> | undefined): void {
    // Lua 113
    this.onthrown = fn;
  }

  /** Lua 116-118 */
  SetOnHitFn(fn: ProjectileOnHitFn<Inst> | undefined): void {
    // Lua 117
    this.onhit = fn;
  }

  // Not ported (Lua 120-126): SetOnPreHitFn and SetOnCaughtFn; no ported projectile sets them.
  // SetOnPreHitFn(fn: ProjectileOnHitFn<Inst> | undefined): void {
  //   // Lua 121: self.onprehit = fn
  // }
  // SetOnCaughtFn(fn: LuaFn<[inst: Inst, catcher: PrefabInstance]> | undefined): void {
  //   // Lua 125: self.oncaught = fn
  // }

  /** Lua 128-130 */
  SetOnMissFn(fn: ProjectileOnMissFn<Inst> | undefined): void {
    // Lua 129
    this.onmiss = fn;
  }

  // Not ported (Lua 132-142): SetOnDeflectFn, SetKeepOnDeflect and SetCanCatch; no ported projectile sets them.
  // SetOnDeflectFn(fn): void {
  //   // Lua 133: self.ondeflect = fn
  // }
  // SetKeepOnDeflect(keep: boolean): void {
  //   // Lua 137: self.keepondeflect = keep
  // }
  // SetCanCatch(cancatch: boolean): void {
  //   // Lua 141: self.cancatch = cancatch
  // }

  /** Lua 144-146 */
  SetHoming(homing: boolean): void {
    // Lua 145
    this.homing = homing;
  }

  // Not ported (Lua 148-150): SetLaunchOffset; no ported projectile sets it.
  // SetLaunchOffset(offset: Vector3): void {
  //   // Lua 149: self.launchoffset = offset
  // }

  /** Lua 152-154 */
  IsThrown(): boolean {
    // Lua 153
    return this.target !== undefined;
  }

  // Not ported (Lua 156-158): SetLaunchAngle; no ported projectile sets it.
  // SetLaunchAngle(angle: number): void {
  //   // Lua 157: self.launchangle = angle
  // }

  /** Lua 160-192 */
  Throw(owner: ProjectileOwner, target: ProjectileTarget, attacker: CombatActor | undefined): void {
    // Lua 161
    this.owner = owner;
    // Lua 162
    this.target = target;
    // Lua 163
    if (this.inst.IsAsleep()) {
      // Lua 164
      this.DelayOffscreenMiss_Internal();
    }
    // Lua 166. Not ported: overridestartpos.
    this.start = owner.getPosition().clone();
    // Lua 167
    this.dest = target.getPosition().clone();
    // Lua 168
    this.inst.physics.ClearCollidesWith(COLLISION.LIMITS);

    // Not ported (Lua 170-174): launchoffset, see SetLaunchOffset.
    //   if attacker ~= nil and self.launchoffset ~= nil then
    //     local x, y, z = self.inst.Transform:GetWorldPosition()
    //     local facing_angle = attacker.Transform:GetRotation() * DEGREES
    //     self.inst.Transform:SetPosition(...)
    //   end

    // Not ported (Lua 176-177): launchangle, see SetLaunchAngle.
    // Lua 179
    this.RotateToTarget(this.dest);
    // Lua 181
    this.inst.physics.SetMotorVel(this.speed!, 0, 0);
    // Lua 182
    this.inst.StartUpdatingComponent(this);
    // Lua 183
    this.inst.addTag('activeprojectile');
    // Lua 184
    this.inst.PushEvent('onthrown', { thrower: owner, target });
    // Lua 185
    target.PushEvent?.('hostileprojectile', { thrower: owner, attacker, target });
    // Lua 186
    if (this.onthrown !== undefined) {
      // Lua 187
      this.onthrown(this.inst, owner, target, attacker);
    }
    // Not ported (Lua 189-191): the target's catcher.
    //   if self.cancatch and target.components.catcher ~= nil then
    //     target.components.catcher:StartWatching(self.inst)
    //   end
  }

  // Not ported (Lua 194-203): Catch; no catcher is ported.
  // Catch(catcher: PrefabInstance): void {
  //   // Lua 195: if self.cancatch then
  //   //   Lua 196: StopTrackingDelayOwner(self)
  //   //   Lua 197: self:Stop()
  //   //   Lua 198: self.inst.Physics:Stop()
  //   //   Lua 199: if self.oncaught ~= nil then
  //   //     Lua 200: self.oncaught(self.inst, catcher)
  //   //   end
  //   // end
  // }

  /** Lua 205-215 */
  Miss(target: ProjectileTarget | undefined): void {
    // Lua 206
    const { owner } = this;
    let attacker = owner as CombatActor | undefined;
    // Lua 207
    if (
      owner !== undefined &&
      owner.components.combat === undefined &&
      owner.components.weapon !== undefined &&
      owner.components.inventoryitem !== undefined
    ) {
      // Lua 208: what holds a weapon is an attacker.
      attacker = (owner.components.inventoryitem.owner ?? undefined) as CombatActor | undefined;
    }
    // Lua 210
    StopTrackingDelayOwner(this);
    // Lua 211
    this.Stop();
    // Lua 212
    if (this.onmiss !== undefined) {
      // Lua 213
      this.onmiss(this.inst, attacker, target);
    }
  }

  /** Lua 217-234 */
  Stop(): void {
    // Lua 218
    this.inst.physics.CollidesWith(COLLISION.LIMITS);

    // Lua 220
    this.inst.removeTag('activeprojectile');
    // Lua 221
    this.inst.StopUpdatingComponent(this);
    // Lua 222
    this.target = undefined;
    // Lua 223
    this.owner = undefined;
    // Lua 224
    this.delaypos = undefined;
    // Lua 225
    if (this.dozeOffTask) {
      // Lua 226
      this.dozeOffTask.Cancel();
      // Lua 227
      this.dozeOffTask = undefined;
    }
    // Lua 229
    this.stuckcheck_targetpos = undefined;
    // Lua 230
    this.stuckcheck_pos = undefined;
    // Lua 231
    this.stuckcheck_distsqtotarget = undefined;
    // Lua 232
    this.stuckcheck_movedtowardstarget = undefined;
    // Lua 233
    this.stuckcheck_stucktime = undefined;
  }

  /** Lua 236-266 */
  Hit(target: ProjectileTarget): void {
    // Lua 237
    const owner = this.owner!;
    let attacker = owner as CombatActor | undefined;
    // Lua 238
    let weapon: object = this.inst;
    // Lua 239
    StopTrackingDelayOwner(this);
    // Lua 240
    this.Stop();
    // Lua 241
    this.inst.physics.Stop();

    // Lua 243
    if (
      owner.components.combat === undefined &&
      owner.components.weapon !== undefined &&
      owner.components.inventoryitem !== undefined
    ) {
      // Lua 244. Not ported: has_damage_set.
      weapon = owner;
      // Lua 245
      attacker = (owner.components.inventoryitem.owner ?? undefined) as CombatActor | undefined;
    }

    // Not ported (Lua 248-250): onprehit, see SetOnPreHitFn.
    // Lua 251
    const combat = attacker?.components.combat;
    if (combat !== undefined) {
      // Lua 252
      if (combat.ignorehitrange) {
        // Lua 253
        combat.DoAttack(target, weapon as Parameters<Combat['DoAttack']>[1], this.inst);
      } else {
        // Lua 255
        combat.ignorehitrange = true;
        // Lua 256
        combat.DoAttack(target, weapon as Parameters<Combat['DoAttack']>[1], this.inst);
        // Lua 257
        combat.ignorehitrange = false;
      }
      // Lua 259
      if (!this.inst.isValid()) {
        // Lua 260
        return;
      }
    }
    // Lua 263
    if (this.onhit !== undefined) {
      // Lua 264
      this.onhit(this.inst, attacker, target);
    }
  }

  /** Lua 274-278 */
  DelayOffscreenMiss_Internal(): void {
    // Lua 275
    if (this.dozeOffTask === undefined) {
      // Lua 276
      this.dozeOffTask = this.inst.DoTaskInTime(DOZE_OFF_TIME, inst => DozeOff(inst, this));
    }
  }

  /** Lua 280-284 */
  OnEntitySleep(): void {
    // Lua 281
    if (this.target) {
      // Lua 282
      this.DelayOffscreenMiss_Internal();
    }
  }

  /** Lua 286-291 */
  OnEntityWake(): void {
    // Lua 287
    if (this.dozeOffTask !== undefined) {
      // Lua 288
      this.dozeOffTask.Cancel();
      // Lua 289
      this.dozeOffTask = undefined;
    }
  }

  /** Lua 462-489 */
  OnUpdate(dt: number): void {
    // Lua 463
    const { target } = this;
    // Lua 464
    if (this.homing && target !== undefined && IsValid(target) && !target.hasTag('INLIMBO')) {
      // Lua 465
      this.dest = target.getPosition().clone();
    }

    // Lua 468
    const pos = this.inst.getPosition().clone();
    // Lua 469
    if (this.delaypos !== undefined) {
      // Lua 470
      if (!this.inst.IsVisible()) {
        // Lua 471
        this.delaypos.push({ pos, rot: this.inst.rotation });
        // Lua 472
        if (this.homing && CheckTarget(target)) {
          // Lua 473
          this.RotateToTarget(this.dest!);
        }
        // Lua 475
        return;
      }

      // Lua 478
      const rot = this.inst.rotation;
      // Lua 479
      for (const v of this.delaypos) {
        // Lua 480
        if (DoUpdate(this, target, v.pos, v.rot, true, dt)) {
          // Lua 481
          return;
        }
      }
      // Lua 484
      this.delaypos = undefined;
      // Lua 485
      RestoreDelayPos(this.inst, pos, rot);
    }

    // Lua 488
    DoUpdate(this, target, pos, undefined, false, dt);
  }

  /** Lua 491-497 */
  RotateToTarget(dest: Vector3): void {
    // Lua 492-493
    const direction = dest.clone().sub(this.inst.getPosition()).normalize();
    // Lua 494
    const angle = Math.acos(direction.x) / DEGREES;
    // Lua 495
    this.inst.setRotation(angle);
    // Lua 496
    this.inst.FacePoint(dest);
  }

  /** Lua 505-522 */
  DelayVisibility(duration: number): void {
    // Lua 506
    if (this.delaytask !== undefined) {
      // Lua 507
      this.delaytask.Cancel();
    }
    // Lua 509
    this.inst.Hide();
    // Lua 510-519. Not ported: cancatch.
    const { owner } = this;
    StartTrackingDelayOwner(
      this,
      this.inst.components.inventoryitem === undefined && owner !== undefined && owner.isValid()
        ? ((owner.components.inventoryitem?.GetGrandOwner() ?? owner) as PrefabInstance)
        : undefined,
    );
    // Lua 520
    this.delaypos = [];
    // Lua 521
    this.delaytask = this.inst.DoTaskInTime(duration, inst => OnShow(inst, this));
  }

  // Not ported (Lua 524-539): SetBounced, IsBounced and Deflect; no ported projectile bounces or is deflected.
  // SetBounced(bounced?: boolean): void {
  //   // Lua 525: self.bounced = bounced ~= false
  // }
  // IsBounced(): boolean {
  //   // Lua 529: return self.bounced == true
  // }
  // Deflect(deflector: PrefabInstance): void {
  //   // Lua 533: if self.ondeflect then
  //   //   Lua 534: self.ondeflect(self.inst, self.owner, deflector)
  //   // end
  //   // Lua 536: if not self.keepondeflect then
  //   //   Lua 537: self.inst:Remove()
  //   // end
  // }
}
