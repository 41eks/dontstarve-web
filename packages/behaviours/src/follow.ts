import type { Vector3 } from 'three';
import { BehaviourNode, FAILED, READY, RUNNING, SUCCESS } from './behaviourtree';
import type { BrainEntity, BrainInst } from './types';

export interface FollowTarget extends BrainEntity {
  getPosition(): Vector3;
  GetCurrentPlatform(): unknown;
}

interface FollowInst extends BrainInst {
  getPosition(): Vector3;
  GetCurrentPlatform(): unknown;
  readonly sg?: { hasStateTag(tag: string): boolean };
  readonly components: BrainInst['components'] & {
    locomotor: NonNullable<BrainInst['components']['locomotor']>;
  };
}

type Distance = number | (() => number);

/** behaviours/follow.lua. Distances are supplied in world units. */
export class Follow extends BehaviourNode {
  currenttarget?: FollowTarget;
  private action: 'APPROACH' | 'BACKOFF' | 'STAND' = 'STAND';
  private minimum = 0;
  private preferred = 0;
  private maximum = 0;

  private readonly inst: FollowInst;
  private readonly target: () => FollowTarget | undefined;
  private readonly minDist: Distance;
  private readonly targetDist: Distance;
  private readonly maxDist: Distance;
  private readonly canrun: boolean;
  private readonly alwayseval: boolean;
  private readonly inlimbo_invalid: boolean;

  constructor(
    inst: FollowInst,
    target: () => FollowTarget | undefined,
    minDist: Distance,
    targetDist: Distance,
    maxDist: Distance,
    canrun = true,
    alwayseval = true,
    inlimbo_invalid = false,
  ) {
    super('Follow');
    this.inst = inst;
    this.target = target;
    this.minDist = minDist;
    this.targetDist = targetDist;
    this.maxDist = maxDist;
    this.canrun = canrun;
    this.alwayseval = alwayseval;
    this.inlimbo_invalid = inlimbo_invalid;
  }

  GetTarget(): FollowTarget | undefined {
    const target = this.target();
    return target?.isValid() ? target : undefined;
  }

  EvaluateDistances(): void {
    this.minimum = typeof this.minDist === 'number' ? this.minDist : this.minDist();
    this.preferred = typeof this.targetDist === 'number' ? this.targetDist : this.targetDist();
    this.maximum = typeof this.maxDist === 'number' ? this.maxDist : this.maxDist();
  }

  AreDifferentPlatforms(inst: FollowInst, target: FollowTarget): boolean {
    return (
      inst.components.locomotor.allow_platform_hopping && inst.GetCurrentPlatform() !== target.GetCurrentPlatform()
    );
  }

  override DBString(): string {
    const target = this.currenttarget;
    const distance = target?.isValid() ? this.inst.getPosition().distanceTo(target.getPosition()) : 0;
    return `${target?.prefab ?? 'nil'} ${this.action}, (${distance.toFixed(2)})`;
  }

  override Visit(): void {
    const inst = this.inst;
    const locomotor = inst.components.locomotor;
    const previous = this.currenttarget;
    const target = this.GetTarget();
    this.currenttarget = target;
    const switched = target !== previous;
    let position: Vector3 | undefined;
    let distance: number | undefined;
    if (this.status === READY || switched) {
      const wasRunning = this.status === RUNNING;
      this.status = FAILED;
      if (target) {
        position = target.getPosition();
        distance = inst.getPosition().distanceToSquared(position);
        if (switched || this.alwayseval) {
          this.EvaluateDistances();
        }
        const different = this.AreDifferentPlatforms(inst, target);
        if (!different && distance < this.minimum ** 2) {
          this.status = RUNNING;
          this.action = 'BACKOFF';
        } else if (different || distance > this.maximum ** 2) {
          this.status = RUNNING;
          this.action = 'APPROACH';
        }
      }
      if (this.status === FAILED && wasRunning) {
        locomotor.Stop();
      }
    }
    if (this.status !== RUNNING) {
      return;
    }
    if (
      !target?.isValid() ||
      target.components.health?.IsDead?.() ||
      (this.inlimbo_invalid && target.hasTag('INLIMBO'))
    ) {
      this.status = FAILED;
      locomotor.Stop();
      return;
    }
    position ??= target.getPosition();
    distance ??= inst.getPosition().distanceToSquared(position);
    if (this.action === 'APPROACH') {
      const different = this.AreDifferentPlatforms(inst, target);
      if (!different && distance < this.preferred ** 2) {
        this.status = SUCCESS;
        return;
      }
      const run =
        this.canrun && (distance > (different ? 0 : (this.maximum * 0.75) ** 2) || inst.sg?.hasStateTag('running'));
      locomotor.GoToPoint(position, undefined, run === true);
    } else if (this.action === 'BACKOFF') {
      if (distance > this.preferred ** 2) {
        this.status = SUCCESS;
        return;
      }
      const angle = inst.GetAngleToPoint(position.x, position.y, position.z) + 180;
      if (this.canrun) {
        locomotor.RunInDirection(angle);
      } else {
        locomotor.WalkInDirection(angle);
      }
    }
    this.Sleep(0.25);
  }
}
