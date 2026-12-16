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
  getPosition(): LocoMotorPoint;
  getPhysicsRadius(fallback: number): number;
  /** Transform:GetRotation in degrees; forward is (cos, -sin). */
  setRotation(degrees: number): void;
  GetAngleToPoint(x: number, y: number, z: number): number;
  /** inst.Physics: the motor the locomotor and stategraph drive (`PhysicsState`). */
  readonly physics: LocoMotorPhysics;
  readonly sg?: { hasStateTag(tag: string): boolean };
  readonly bufferedaction?: BufferedAction;
  readonly components: { health?: { IsDead?(): boolean }; drownable?: { CheckDrownable(): boolean } };
  PushEvent(name: string, data?: unknown): void;
  PushBufferedAction(action: BufferedAction): void;
  addTag(tag: string): void;
  removeTag(tag: string): void;
}

// components/locomotor.lua constants and defaults (TUNING.WILSON_WALK_SPEED / WILSON_RUN_SPEED).
export const ARRIVE_STEP = 0.15;
export const DEFAULT_WALK_SPEED = 4;
export const DEFAULT_RUN_SPEED = 6;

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
  private readonly externalspeedmultiplier = new SourceModifierList();
  walkspeed: number = DEFAULT_WALK_SPEED;
  runspeed: number = DEFAULT_RUN_SPEED;
  dest?: Dest;
  bufferedaction?: BufferedAction;
  private atdestfn?: LocoMotorReachDestinationFn;
  private wantstomoveforward = false;
  private wantstorun = false;
  private isrunning = false;
  private arrive_dist = ARRIVE_STEP;
  private updating = false;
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
    return this.updating;
  }
  SetTriggersCreep(triggers: boolean): void {
    this.triggerscreep = triggers;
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
  /** Creatures here are terrestrial or flying and never pathfind on water. */
  IsAquatic(): boolean {
    return false;
  }
  CanPathfindOnWater(): boolean {
    return false;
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
    this.updating = true;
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
    this.updating = true;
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
    this.updating = true;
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
      this.update(0, true);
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
    this.updating = true;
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
      this.update(0, true);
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
    this.updating = false;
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
    this.inst.PushEvent('locomote');
    this.updating = true;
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
  /** LocoMotor:StopUpdatingInternal. */
  private StopUpdatingInternal(): void {
    this.updating = false;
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
   * Left out because no inst with this locomotor reaches them: `hopping` and `allow_platform_hopping` (set for players,
   * whose `Locomotor` hops), the `enablegroundspeedmultiplier` creep check and GetSpeedMultiplier (1 here),
   * `customarrivecheck`, the ATTACK `LocomotorCanAttack` case and `skip_locomotor_facing` (player and combat actions),
   * `pusheventwithdirection`, `strafedir`, the move timer behind GetTimeMoving, and the client branches. Hosts only
   * update a locomotor while the inst is in the world, which stands for the `IsInLimbo` check.
   */
  update(dt: number, arriveCheckOnly = false): void {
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

        // 1571-1572: no pusheventwithdirection, so only canrotate opens the block.
        const canrotate = !sg || sg.hasStateTag('canrotate');
        if (canrotate) {
          // 1574-1607: the current path step, advanced within arrive_step_dist; past the path, the destination.
          const facepos = this.pathing?.GetMoveStep(mypos, destpos, this.inst.getPhysicsRadius(0)) ?? destpos;
          this.facepos = facepos;

          // 1609
          facedir = this.inst.GetAngleToPoint(facepos.x, facepos.y, facepos.z);

          // 1611-1626: Physics:GetMotorVel's x; strafedir is never set.
          if (this.inst.physics.GetMotorVel()[0] < 0) {
            facedir += 180;
            this.SetMoveDir(facedir);
          } else if (!sg?.hasStateTag('busy')) {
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
      this.inst.PushEvent('locomote');
    } else if (!this.wantstomoveforward && !this.WaitingForPathSearch()) {
      this.ResetPath();
      this.StopUpdatingInternal();
    }

    // 1667-1668
    const curSpeed = this.inst.physics.GetMotorSpeed();
    if (curSpeed > 0) {
      // 1669-1736: allow_platform_hopping — see above. 1737-1751, its else branch:
      if (!this.CheckDrownable()) {
        let speedMult = this.externalspeedmultiplier.Get();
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
