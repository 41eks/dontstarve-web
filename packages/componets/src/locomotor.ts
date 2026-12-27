import { GetTime } from './gameTimeScheduler';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { UpdatingComponent } from '../../prefab/src/update';
import { SourceModifierList } from './sourcemodifierlist';
import type { LuaFn } from './luaFn';
import { WORLD_SCALE } from '../../prefab/src/tile';
import type { BufferedAction, BufferedActionObject } from '../../stategraphs/src/bufferedaction';

export interface LocoMotorPoint {
  x: number;
  y: number;
  z: number;
}

/** An entity a buffered action can walk to. */
export interface LocoMotorTarget extends BufferedActionObject {
  isValid(): boolean;
  getPosition(): LocoMotorPoint;
  getPhysicsRadius(fallback: number): number;
}
/** An action's target is walked to when it is an entity with a position, as every Lua action target is. */
const isLocoMotorTarget = (target: BufferedActionObject | undefined): target is LocoMotorTarget =>
  target !== undefined && 'isValid' in target && 'getPosition' in target && 'getPhysicsRadius' in target;

/** The part of inst.Physics locomotor.lua uses, in world units. */
export interface LocoMotorPhysics {
  SetMotorVel(x: number, y?: number, z?: number): void;
  GetMotorVel(): readonly [x: number, y: number, z: number];
  GetMotorSpeed(): number;
  Stop(): void;
}

/** What components/locomotor.lua reads from and writes to its entity, its stategraph and its physics. */
export interface LocoMotorInst {
  isValid(): boolean;
  IsAsleep(): boolean;
  /** EntityScript:StartUpdatingComponent / StopUpdatingComponent. */
  StartUpdatingComponent(cmp: UpdatingComponent): void;
  StopUpdatingComponent(cmp: UpdatingComponent): void;
  getPosition(): LocoMotorPoint;
  getPhysicsRadius(fallback: number): number;
  /** Transform:GetRotation in degrees; forward is (cos, -sin). */
  setRotation(degrees: number): void;
  GetAngleToPoint(x: number, y: number, z: number): number;
  /** inst.Physics: the motor the locomotor and stategraph drive (`PhysicsState`). */
  readonly physics: LocoMotorPhysics;
  readonly sg?: { hasStateTag(tag: string): boolean };
  readonly bufferedaction?: BufferedAction;
  readonly components: {
    health?: { IsDead?(): boolean };
    drownable?: { CheckDrownable(): boolean };
    amphibiouscreature?: { GetTransitionDistance(): number; ShouldTransition(x: number, z: number): boolean };
  };
  /** Transform:GetRotation, and TheSim for TestForBlocked: an amphibious creature's. */
  readonly rotation?: number;
  readonly TheSim?: {
    FindEntities(point: LocoMotorPoint, radius: number, mustTags: readonly string[]): readonly unknown[];
  };
  PushEvent(name: string, data?: unknown): void;
  PushBufferedAction(action: BufferedAction): void;
  addTag(tag: string): void;
  removeTag(tag: string): void;
}

// components/locomotor.lua constants and defaults (TUNING.WILSON_WALK_SPEED / WILSON_RUN_SPEED).
export const ARRIVE_STEP = 0.15;
export const DEFAULT_WALK_SPEED = 4;
export const DEFAULT_RUN_SPEED = 6;
// Lua 1345-1347
const PLATFORM_SCAN_STEP_SIZE = dstUnitsToWorld(0.5);
const PLATFORM_SCAN_LANDING_RANGE = dstUnitsToWorld(1);
const BLOCKER_TAGS = ['blocker'];

class Dest {
  /** Dest.inst: the entity walked to, undefined for a point. */
  readonly target?: LocoMotorTarget;
  private readonly point?: LocoMotorPoint;
  constructor(target?: LocoMotorTarget, point?: LocoMotorPoint) {
    this.target = target;
    this.point = point;
  }
  isValid(): boolean {
    return this.target ? this.target.isValid() : this.point !== undefined;
  }
  getPoint(): LocoMotorPoint {
    return this.target ? this.target.getPosition() : this.point!;
  }
}

const distanceSquared = (a: LocoMotorPoint, b: LocoMotorPoint) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;

/** locomotor.pathcaps. `ignorecreep`, `ignorebridges` and `player` have nothing to change here yet. */
export interface PathCaps {
  readonly ignorewalls?: boolean;
  readonly ignorecreep?: boolean;
  readonly ignorebridges?: boolean;
  readonly allowocean?: boolean;
  readonly ignoreLand?: boolean;
  readonly player?: boolean;
}

/** What locomotor.lua calls on TheWorld.Pathfinder. */
export interface LocoMotorPathfinder {
  GetPathTileIndexFromPoint(point: LocoMotorPoint): [x: number, z: number];
  IsClear(from: LocoMotorPoint, to: LocoMotorPoint, caps?: PathCaps): boolean;
  SubmitSearch(from: LocoMotorPoint, to: LocoMotorPoint, caps?: PathCaps): number;
  GetSearchStatus(handle: number): number | undefined;
  GetSearchResult(handle: number): { readonly steps: readonly LocoMotorPoint[] } | undefined;
  KillSearch(handle: number): void;
}

export interface LocoMotorOptions {
  arriveDistance?: number;
  /** TheWorld.Pathfinder and locomotor.pathcaps; without one a creature approaches directly. */
  pathfinder?: LocoMotorPathfinder;
  pathcaps?: PathCaps;
}

const STATUS_CALCULATING = 0;
const STATUS_FOUNDPATH = 1;

/** locomotor.lua's self.path and lastdesttile, with FindPath and the parts of OnUpdate that read them. */
export class LocoMotorPath {
  private readonly pathfinder: LocoMotorPathfinder;
  private readonly pathcaps?: PathCaps;
  private handle?: number;
  private steps?: readonly LocoMotorPoint[];
  private currentstep = 0;
  private lastdesttile?: [x: number, z: number];
  private readonly arriveStep: number;

  /** `arriveStep` is arrive_step_dist in the caller's units. */
  constructor(pathfinder: LocoMotorPathfinder, pathcaps: PathCaps | undefined, arriveStep: number) {
    this.pathfinder = pathfinder;
    this.pathcaps = pathcaps;
    this.arriveStep = arriveStep;
  }

  WaitingForPathSearch(): boolean {
    return this.handle !== undefined;
  }

  ResetPath(): void {
    if (this.handle !== undefined) {
      this.pathfinder.KillSearch(this.handle);
    }
    this.handle = undefined;
    this.steps = undefined;
  }

  /** LocoMotor:Stop's part: the next destination searches even within the same path tile. */
  Stop(): void {
    this.ResetPath();
    this.lastdesttile = undefined;
  }

  FindPath(from: LocoMotorPoint, to: LocoMotorPoint): void {
    const desttile = this.pathfinder.GetPathTileIndexFromPoint(to);
    if (this.lastdesttile && desttile[0] === this.lastdesttile[0] && desttile[1] === this.lastdesttile[1]) {
      return;
    }
    this.lastdesttile = desttile;
    if (this.pathfinder.IsClear(from, to, this.pathcaps)) {
      this.ResetPath();
      return;
    }
    // While chasing, keep any path until the new one arrives, and let a first search finish.
    if (this.steps || !this.WaitingForPathSearch()) {
      if (this.handle !== undefined) {
        this.pathfinder.KillSearch(this.handle);
      }
      this.handle = this.pathfinder.SubmitSearch(from, to, this.pathcaps);
    }
  }

  /** OnUpdate: take a finished search's path. A straight line of two steps is discarded, and with no path the old one stands. */
  UpdateSearch(): void {
    if (this.handle === undefined) {
      return;
    }
    const status = this.pathfinder.GetSearchStatus(this.handle);
    if (status === STATUS_CALCULATING) {
      return;
    }
    if (status === STATUS_FOUNDPATH) {
      const steps = this.pathfinder.GetSearchResult(this.handle)?.steps;
      if (steps) {
        this.steps = steps.length > 2 ? steps : undefined;
        this.currentstep = 1;
      }
    }
    this.pathfinder.KillSearch(this.handle);
    this.handle = undefined;
  }

  /** OnUpdate's FOLLOW PATH: where to head now. The last step is the destination itself, wherever it has moved. */
  GetMoveStep(position: LocoMotorPoint, destination: LocoMotorPoint, physicsRadius: number): LocoMotorPoint {
    const { steps } = this;
    if (!steps || this.currentstep >= steps.length - 1) {
      return destination;
    }
    const step = steps[this.currentstep];
    // Add tolerance to step points that aren't the final destination.
    if (distanceSquared(position, step) - (physicsRadius * 2) ** 2 > this.arriveStep ** 2) {
      return step;
    }
    this.currentstep += 1;
    return this.currentstep < steps.length - 1 ? steps[this.currentstep] : destination;
  }

  /** The engine's physics keeps a creature on the ground; here its next stretch has to stay on ground it can path on. */
  IsGroundAhead(position: LocoMotorPoint, ahead: LocoMotorPoint): boolean {
    return this.pathfinder.IsClear(position, ahead, { ...this.pathcaps, ignorewalls: true });
  }
}

export type LocoMotorReachDestinationFn = LuaFn<[inst: LocoMotorInst]>;

/**
 * components/locomotor.lua: the stategraph starts the motor, while destinations retain movement
 * intent across StopMoving. Hosts may inject ground paths; flying creatures approach directly.
 */
export class LocoMotor {
  allow_platform_hopping = false;

  SetAllowPlatformHopping(allow: boolean): void {
    this.allow_platform_hopping = allow;
  }

  /** locomotor.lua: formation followers drive the motor directly instead of finding paths. */
  directdrive = false;
  triggerscreep = true;
  /** Lua 341: hand the locomote event the direction to move in, so an interruptible state can react to a turn. */
  pusheventwithdirection = false;
  private readonly externalspeedmultiplier = new SourceModifierList();
  /**
   * Lua 330: TUNING.DEFAULT_LOCOMOTOR_HOP_DISTANCE, in DST units as embarker.lua scales it. Only the platform hopping
   * left out below reads it; amphibious creatures set it as they enter and leave the ocean.
   */
  hop_distance = 6;
  /** Lua 300-301, in world units as every speed here: an inst that sets none, such as the bee, moves at these. */
  walkspeed: number = dstUnitsToWorld(DEFAULT_WALK_SPEED);
  runspeed: number = dstUnitsToWorld(DEFAULT_RUN_SPEED);
  dest?: Dest;
  bufferedaction?: BufferedAction;
  private atdestfn?: LocoMotorReachDestinationFn;
  private wantstomoveforward = false;
  private wantstorun = false;
  private isrunning = false;
  private arrive_dist = ARRIVE_STEP;
  /** self.isupdating: StartUpdatingInternal's flag, kept while the inst sleeps. */
  private isupdating = false;
  private readonly inst: LocoMotorInst;
  private readonly options: LocoMotorOptions;
  private readonly pathing?: LocoMotorPath;
  /** OnUpdate's facepos: where the motor is heading this update. */
  private facepos?: LocoMotorPoint;

  constructor(inst: LocoMotorInst, options: LocoMotorOptions = {}) {
    this.inst = inst;
    this.options = options;
    this.arrive_dist = options.arriveDistance ?? ARRIVE_STEP;
    this.pathing = options.pathfinder && new LocoMotorPath(options.pathfinder, options.pathcaps, this.arrive_dist);
    inst.addTag('locomotor');
  }

  OnRemoveFromEntity(): void {
    this.inst.removeTag('locomotor');
  }

  get isUpdating(): boolean {
    return this.isupdating;
  }
  /** Lua 304: groundspeedmultiplier on creep; the creep speed check reading it (Lua 621) is not ported. */
  slowmultiplier = 0.6;
  // Lua 567-569
  SetSlowMultiplier(m: number): void {
    this.slowmultiplier = m;
  }
  SetTriggersCreep(triggers: boolean): void {
    this.triggerscreep = triggers;
  }
  /** Lua 313. OnUpdate's ground speed check that reads it (Lua 1438-1445) is not ported. */
  enablegroundspeedmultiplier = true;
  // Lua 579-587
  EnableGroundSpeedMultiplier(enable: boolean): void {
    this.enablegroundspeedmultiplier = enable;
    if (!enable) {
      // Not ported (Lua 582, 585): groundspeedmultiplier, which only the creep speed check (Lua 621-636) that is not
      // ported writes, and tempgroundtile, which only the faster-on-tile speeds read.
      // self.groundspeedmultiplier = 1
      // self.tempgroundtile = nil
      this.tempgroundspeedmultiplier = undefined;
      this.tempgroundspeedmulttime = undefined;
    }
  }
  private tempgroundspeedmultiplier?: number;
  private tempgroundspeedmulttime?: number;
  /** Lua 638-653. Not ported: modifytempgroundspeedmultiplier (Lua 640-642) and the tile (Lua 649). */
  PushTempGroundSpeedMultiplier(mult: number): void {
    if (this.enablegroundspeedmultiplier) {
      const t = GetTime();
      if (
        this.tempgroundspeedmultiplier === undefined ||
        t > this.tempgroundspeedmulttime! ||
        mult <= this.tempgroundspeedmultiplier
      ) {
        this.tempgroundspeedmultiplier = mult;
      }
      this.tempgroundspeedmulttime = t;
    }
  }
  /** Lua 655-664: the pushed multiplier, for the tick after the push. */
  TempGroundSpeedMultiplier(): number | undefined {
    if (this.tempgroundspeedmultiplier !== undefined) {
      if (this.tempgroundspeedmulttime! + 0.034 > GetTime()) {
        return this.tempgroundspeedmultiplier;
      }
      this.tempgroundspeedmultiplier = undefined;
      this.tempgroundspeedmulttime = undefined;
    }
    return undefined;
  }
  SetExternalSpeedMultiplier(source: object, key: string, multiplier: number): void {
    this.externalspeedmultiplier.SetModifier(source, multiplier, key);
  }

  RemoveExternalSpeedMultiplier(source: object, key: string): void {
    this.externalspeedmultiplier.RemoveModifier(source, key);
  }

  GetWalkSpeed(): number {
    return this.walkspeed;
  }
  GetRunSpeed(): number {
    return this.runspeed;
  }
  // Lua 1760-1762
  IsAquatic(): boolean {
    const pathcaps = this.options.pathcaps;
    return pathcaps !== undefined && pathcaps.allowocean === true && pathcaps.ignoreLand === true;
  }
  // Lua 1764-1766
  CanPathfindOnWater(): boolean {
    const pathcaps = this.options.pathcaps;
    return pathcaps !== undefined && pathcaps.allowocean === true;
  }
  SetReachDestinationCallback(fn: LocoMotorReachDestinationFn | undefined): void {
    this.atdestfn = fn;
  }
  WantsToRun(): boolean {
    return this.wantstorun;
  }
  WantsToMoveForward(): boolean {
    return this.wantstomoveforward;
  }
  HasDestination(): boolean {
    return this.dest !== undefined;
  }

  WalkForward(direct = false): void {
    this.isrunning = false;
    if (direct) {
      this.wantstomoveforward = true;
    }
    this.SetMotorSpeed(this.GetWalkSpeed());
    this.StartUpdatingInternal();
  }

  /** LocoMotor:StopMoving only stops the motor; the brain's destination and movement intent survive. */
  StopMoving(): void {
    this.isrunning = false;
    this.inst.physics.Stop();
  }

  RunForward(direct = false): void {
    this.isrunning = true;
    if (direct) {
      this.wantstomoveforward = true;
    }
    this.SetMotorSpeed(this.GetRunSpeed());
    this.StartUpdatingInternal();
  }

  Clear(): void {
    this.dest = undefined;
    this.pathing?.ResetPath();
    this.atdestfn = undefined;
    this.wantstomoveforward = false;
    this.wantstorun = false;
    this.SetBufferedAction(undefined);
  }

  SetBufferedAction(action: BufferedAction | undefined): void {
    this.bufferedaction?.fail();
    this.bufferedaction = action;
  }

  FaceMovePoint(x: number, y: number, z: number): void {
    this.inst.setRotation(this.inst.GetAngleToPoint(x, y, z));
  }

  SetMoveDir(direction: number): void {
    this.inst.setRotation(direction);
  }

  PushAction(action: BufferedAction | undefined, run = false): void {
    if (!action) {
      return;
    }
    if (!action.isValid()) {
      this.inst.PushEvent('actionfailed', { action, reason: undefined });
      return;
    }
    this.Clear();
    const target = action.target;
    if (isLocoMotorTarget(target)) {
      if (action.distance !== undefined && action.distance >= Infinity) {
        // essentially instant
        const { x, y, z } = target.getPosition();
        this.FaceMovePoint(x, y, z);
        this.inst.PushBufferedAction(action);
      } else {
        this.GoToEntity(target, action, run);
      }
    } else if (!action.pos) {
      this.inst.PushBufferedAction(action);
    } else if (action.distance !== undefined && action.distance >= Infinity) {
      this.FaceMovePoint(action.pos.x, action.pos.y, action.pos.z);
      this.inst.PushBufferedAction(action);
    } else {
      this.GoToPoint(undefined, action, run);
    }
  }

  GoToEntity(target: LocoMotorTarget, action?: BufferedAction, run = false): void {
    this.dest = new Dest(target);
    this.SetBufferedAction(action);
    this.wantstomoveforward = true;
    if (action?.arrivedist !== undefined) {
      this.arrive_dist = action.arrivedist;
    } else if (action?.distance !== undefined) {
      // NOTE: the physical radii are the fallback if the action's distance is too small.
      this.arrive_dist = Math.max(
        ARRIVE_STEP + target.getPhysicsRadius(0) + this.inst.getPhysicsRadius(0),
        action.distance,
      );
    } else {
      this.arrive_dist = ARRIVE_STEP + target.getPhysicsRadius(0) + this.inst.getPhysicsRadius(0);
    }
    this.wantstorun = run;
    this.StartUpdatingInternal();
    if (this.directdrive) {
      if (run) {
        this.RunForward();
      } else {
        this.WalkForward();
      }
    } else {
      this.pathing?.FindPath(this.inst.getPosition(), target.getPosition());
    }
    // Try an instant arrive check if we're not moving.
    if (!this.inst.sg?.hasStateTag('moving')) {
      this.OnUpdate(0, true);
    }
  }

  GoToPoint(point?: LocoMotorPoint, action?: BufferedAction, run = false): void {
    const destination = point ?? action?.pos;
    if (!destination) {
      throw new Error('GoToPoint requires a point or an action position');
    }
    this.dest = new Dest(undefined, { ...destination });
    const arriveDistance = this.options.arriveDistance ?? ARRIVE_STEP;
    this.arrive_dist = action ? (action.arrivedist ?? action.distance ?? arriveDistance) : arriveDistance;
    this.wantstorun = run;
    this.wantstomoveforward = true;
    this.SetBufferedAction(action);
    this.StartUpdatingInternal();
    if (this.directdrive) {
      if (run) {
        this.RunForward();
      } else {
        this.WalkForward();
      }
    } else {
      this.pathing?.FindPath(this.inst.getPosition(), destination);
    }
    if (!this.inst.sg?.hasStateTag('moving')) {
      this.OnUpdate(0, true);
    }
  }

  Stop(): void {
    this.isrunning = false;
    this.dest = undefined;
    this.pathing?.Stop();
    this.wantstomoveforward = false;
    this.wantstorun = false;
    this.inst.physics.Stop();
    this.inst.PushEvent('locomote');
    this.StopUpdatingInternal();
  }

  WalkInDirection(direction: number, shouldRun = false): void {
    this.SetBufferedAction(undefined);
    this.dest = undefined;
    this.pathing?.Stop();
    if (!this.inst.sg || this.inst.sg.hasStateTag('canrotate')) {
      this.SetMoveDir(direction);
    }
    this.wantstomoveforward = true;
    this.wantstorun = shouldRun;
    if (this.directdrive) {
      if (shouldRun) {
        this.RunForward();
      } else {
        this.WalkForward();
      }
    }
    // Lua 1137
    this.inst.PushEvent('locomote', this.pusheventwithdirection ? { dir: direction } : undefined);
    this.StartUpdatingInternal();
  }

  RunInDirection(direction: number): void {
    this.WalkInDirection(direction, true);
  }

  /** LocoMotor:ResetPath. */
  ResetPath(): void {
    this.pathing?.ResetPath();
  }
  WaitingForPathSearch(): boolean {
    return this.pathing?.WaitingForPathSearch() ?? false;
  }
  /** Lua 365-370. */
  StartUpdatingInternal(): void {
    // Lua 366: self.isupdating = true
    this.isupdating = true;
    // Lua 367: not self.inst:IsAsleep()
    if (!this.inst.IsAsleep()) {
      // Lua 368: self.inst:StartUpdatingComponent(self)
      this.inst.StartUpdatingComponent(this);
    }
  }
  /** Lua 372-375. */
  StopUpdatingInternal(): void {
    // Lua 373: self.isupdating = nil
    this.isupdating = false;
    // Lua 374: self.inst:StopUpdatingComponent(self)
    this.inst.StopUpdatingComponent(this);
  }
  /** Lua 377-379. */
  OnEntitySleep(): void {
    // Lua 378: self:Stop()
    this.Stop();
  }
  /** Lua 381-385. */
  OnEntityWake(): void {
    // Lua 382: self.isupdating
    if (this.isupdating) {
      // Lua 383: self.inst:StartUpdatingComponent(self)
      this.inst.StartUpdatingComponent(this);
    }
  }
  /** LocoMotor:RunSpeed (ServerRunSpeed): runspeed, as no inst here has a mount or a faster-on-tile speed. */
  RunSpeed(): number {
    return this.runspeed;
  }
  /** LocoMotor:SetMotorSpeed with no strafedir: Physics:SetMotorVel(speed, 0, 0). */
  SetMotorSpeed(speed: number): void {
    this.inst.physics.SetMotorVel(speed, 0, 0);
  }
  /** LocoMotor:CheckDrownable: the drownable component's check, false without one. */
  CheckDrownable(): boolean {
    return this.inst.components.drownable?.CheckDrownable() ?? false;
  }

  /**
   * LocoMotor:OnUpdate(dt, arrive_check_only), statement by statement from components/locomotor.lua:1424
   * (`pnpm extract:lua --scaffold 'components/locomotor.lua#LocoMotor:OnUpdate'`); each block names its Lua lines.
   * Positions and speeds are world units, so the Lua's distances in DST units are scaled by WORLD_SCALE.
   *
   * Left out: `hopping` and the scan for a platform to hop to (Lua 1664-1719; only a player's `Locomotor` hops to
   * boats, so of `allow_platform_hopping` an amphibious creature's way in and out of the water remains). Because no
   * inst with this locomotor reaches them: the `enablegroundspeedmultiplier` creep check and GetSpeedMultiplier (1 here),
   * `customarrivecheck`, the ATTACK `LocomotorCanAttack` case and `skip_locomotor_facing` (player and combat actions),
   * `strafedir`, the move timer behind GetTimeMoving, and the client branches. Hosts only
   * update a locomotor while the inst is in the world, which stands for the `IsInLimbo` check.
   */
  OnUpdate(dt: number, arriveCheckOnly = false): void {
    // 1425-1428: if self.hopping then return end — never set, see above.

    // 1430-1436
    if (!this.inst.isValid()) {
      this.ResetPath();
      this.StopUpdatingInternal();
      return;
    }

    // 1438-1445: enablegroundspeedmultiplier — see above.

    // 1447
    let facedir: number | undefined;
    const sg = this.inst.sg;

    // 1450
    if (this.dest) {
      // 1452-1455
      if (!this.dest.isValid() || (this.bufferedaction && !this.bufferedaction.isValid())) {
        this.Clear();
        return;
      }
      // 1457-1460
      if (this.inst.components.health?.IsDead?.()) {
        this.Clear();
        return;
      }

      // 1462-1463
      const destpos = this.dest.getPoint();
      const mypos = this.inst.getPosition();

      // 1465-1469: no customarrivecheck, so `invalid` and `in_cooldown` stay unset.
      const dsq = distanceSquared(destpos, mypos);
      let arriveDsq = this.arrive_dist * this.arrive_dist;
      if (dt > 0) {
        const runDist = this.GetRunSpeed() * dt * 0.5;
        arriveDsq = Math.max(arriveDsq, runDist * runDist);
      }
      const reachedDest = dsq <= arriveDsq;
      // 1477-1485: the ATTACK LocomotorCanAttack case — see above.

      // 1488-1492: `if invalid` never holds without customarrivecheck.
      if (reachedDest) {
        // 1495-1499
        this.inst.PushEvent('onreachdestination', { target: this.dest.target, pos: { ...destpos } });
        this.atdestfn?.(this.inst);

        // 1501-1517
        if (this.bufferedaction && this.bufferedaction !== this.inst.bufferedaction) {
          const target = this.bufferedaction.target;
          if (isLocoMotorTarget(target)) {
            const { x, y, z } = target.getPosition();
            this.FaceMovePoint(x, y, z);
          } else if (this.bufferedaction.invobject !== undefined) {
            // BufferedAction:GetActionPoint: the action's point, as the target has no transform.
            const actPos = this.bufferedaction.pos;
            if (actPos) {
              this.FaceMovePoint(actPos.x, actPos.y, actPos.z);
            }
          }
          const bufferedaction = this.bufferedaction;
          this.bufferedaction = undefined; // so it doesn't get failed at Clear()
          this.inst.PushBufferedAction(bufferedaction);
        }
        // 1518-1520
        this.Stop();
        this.Clear();
        return;
      } else if (!arriveCheckOnly) {
        // 1523-1569: take a finished path search, discarding a straight two-step line.
        this.pathing?.UpdateSearch();

        // 1571-1572
        const canrotate = !sg || sg.hasStateTag('canrotate');
        if (canrotate || this.pusheventwithdirection) {
          // 1574-1607: the current path step, advanced within arrive_step_dist; past the path, the destination.
          const facepos = this.pathing?.GetMoveStep(mypos, destpos, this.inst.getPhysicsRadius(0)) ?? destpos;
          this.facepos = facepos;

          // 1609
          facedir = this.inst.GetAngleToPoint(facepos.x, facepos.y, facepos.z);

          // 1611-1626: Physics:GetMotorVel's x; strafedir is never set.
          if (this.inst.physics.GetMotorVel()[0] < 0) {
            facedir += 180;
            if (canrotate) {
              this.SetMoveDir(facedir);
            }
          } else if (canrotate && !sg?.hasStateTag('busy')) {
            this.SetMoveDir(facedir);
          }
        }

        // 1629
        this.wantstomoveforward = this.wantstomoveforward || !this.WaitingForPathSearch();
      }
    }

    // 1633-1635
    if (arriveCheckOnly) {
      return;
    }

    // 1637-1657: mastersim and in the world (see above); StartMoveTimerInternal is left out.
    let shouldLocomote = false;
    const isMoving = sg?.hasStateTag('moving') ?? false;
    const isRunning = sg?.hasStateTag('running') ?? false;
    if (!isMoving && this.dest === undefined && sg?.hasStateTag('overridelocomote')) {
      // Special case for "overridelocomote" states, and direct movement (no dest).
      shouldLocomote = false;
    } else {
      shouldLocomote = isMoving !== this.wantstomoveforward || (isMoving && isRunning !== this.wantstorun);
    }

    // 1659-1665
    if (shouldLocomote) {
      this.inst.PushEvent(
        'locomote',
        this.pusheventwithdirection && facedir !== undefined ? { dir: facedir } : undefined,
      );
    } else if (!this.wantstomoveforward && !this.WaitingForPathSearch()) {
      this.ResetPath();
      this.StopUpdatingInternal();
    }

    // 1667-1668
    const curSpeed = this.inst.physics.GetMotorSpeed();
    if (curSpeed > 0) {
      // Not ported (Lua 1658): action.disable_platform_hopping, which only fishing, rowing and tossing actions set.
      if (this.allow_platform_hopping && this.inst.components.amphibiouscreature !== undefined) {
        this.TransitionToOceanOrLand(this.inst.components.amphibiouscreature);
        // 1736-1738
        if (!sg?.hasStateTag('jumping')) {
          this.CheckDrownable();
        }
      } else if (!this.CheckDrownable()) {
        // 1740-1754
        let speedMult = this.externalspeedmultiplier.Get() * (this.TempGroundSpeedMultiplier() ?? 1);
        const desiredSpeed = this.isrunning ? this.RunSpeed() : this.walkspeed;
        if (this.dest?.isValid()) {
          // dsq in DST units: .25 is half a unit, and the slowdown is the remaining distance in units.
          const dsq = distanceSquared(this.dest.getPoint(), this.inst.getPosition()) / (WORLD_SCALE * WORLD_SCALE);
          if (dsq <= 0.25) {
            speedMult = Math.max(0.33, Math.sqrt(dsq));
          }
        }
        this.SetMotorSpeed(desiredSpeed * speedMult);
      }
    }

    // 1755: time_before_next_hop_is_allowed — hopping only.

    this.stopAtGroundEdge(dt);
  }

  /** OnUpdate's Lua 1721-1733, off a platform: an amphibious creature about to cross the shore hops over it. */
  private TransitionToOceanOrLand(amphibiouscreature: NonNullable<LocoMotorInst['components']['amphibiouscreature']>) {
    if (this.inst.sg?.hasStateTag('jumping')) {
      return;
    }
    const rotation = (this.inst.rotation! * Math.PI) / 180;
    const forward_x = Math.cos(rotation);
    const forward_z = -Math.sin(rotation);
    const { x: mypos_x, z: mypos_z } = this.inst.getPosition();
    const radius = this.inst.getPhysicsRadius(0);
    const dist = radius + amphibiouscreature.GetTransitionDistance();
    const _x = forward_x * dist + mypos_x;
    const _z = forward_z * dist + mypos_z;
    if (
      amphibiouscreature.ShouldTransition(_x, _z) &&
      // ~sqrt(2); _x,_z are a dist right triangle so sqrt(dist^2 + dist^2)
      !this.TestForBlocked(mypos_x, mypos_z, forward_x, forward_z, radius, dist * 1.41421)
    ) {
      this.inst.PushEvent('onhop', { x: _x, z: _z });
    }
  }

  // Lua 1348-1359
  private TestForBlocked(
    my_x: number,
    my_z: number,
    dir_x: number,
    dir_z: number,
    radius: number,
    test_length: number,
  ): boolean {
    const step_count = (test_length + PLATFORM_SCAN_LANDING_RANGE) / PLATFORM_SCAN_STEP_SIZE;
    for (let i = 1; i <= step_count; i++) {
      const step_amount = i * PLATFORM_SCAN_STEP_SIZE;
      const pt = { x: my_x + dir_x * step_amount, y: 0, z: my_z + dir_z * step_amount };
      if (this.inst.TheSim!.FindEntities(pt, radius + PLATFORM_SCAN_STEP_SIZE, BLOCKER_TAGS).length > 0) {
        return true;
      }
    }
    return false;
  }

  /**
   * Not OnUpdate: the engine's LAND_OCEAN_LIMITS collider, which keeps a walker off the ocean while its motor runs.
   * Here a walker heading for a destination stops its motor when the ground ahead of its next stretch ends.
   */
  private stopAtGroundEdge(dt: number): void {
    const speed = this.inst.physics.GetMotorSpeed();
    const point = this.facepos;
    if (speed <= 0 || !this.pathing || !point || !this.dest?.isValid()) {
      return;
    }
    const position = this.inst.getPosition();
    const length = Math.hypot(point.x - position.x, point.z - position.z);
    if (length === 0) {
      return;
    }
    const reach = (speed * dt + this.inst.getPhysicsRadius(0)) / length;
    const ahead = {
      x: position.x + (point.x - position.x) * reach,
      y: position.y,
      z: position.z + (point.z - position.z) * reach,
    };
    if (!this.pathing.IsGroundAhead(position, ahead)) {
      this.inst.physics.Stop();
    }
  }
}
