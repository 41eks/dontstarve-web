import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { Vector3 } from 'three';
import type { Combat, CombatInst } from '../../componets/src/combat';
import type { LocoMotor } from '../../componets/src/locomotor';
import { BehaviourNode, FAILED, READY, RUNNING, SUCCESS } from './behaviourtree';

/** The entity ChaseAndAttack drives: its combat, its locomotor, its stategraph tags and its facing. */
export interface ChaseAndAttackInst {
  getPosition(): Vector3;
  getPhysicsRadius(): number;
  FacePoint(point: Vector3): void;
  readonly sg?: { hasStateTag(tag: string): boolean };
  /** GetTime(): simulation seconds. */
  getTime(): number;
  ListenForEvent(name: 'onattackother' | 'onmissother', fn: () => void): () => void;
  readonly components: {
    readonly combat: Pick<
      Combat,
      'target' | 'ValidateTarget' | 'SetTarget' | 'BattleCry' | 'CalcAttackRangeSq' | 'TryAttack' | 'GiveUp'
    >;
    readonly locomotor: Pick<LocoMotor, 'Stop' | 'WantsToRun' | 'GoToPoint'>;
  };
}

interface ChaseTarget extends CombatInst {
  /** EntityScript:IsOnValidGround asks the map for visual ground at the target position. */
  IsOnValidGround?(): boolean;
}

/** World units; the spider queen supplies a standoff distance for targets off visual ground. */
type OceanTargetDistance = number | ((inst: ChaseAndAttackInst, target: ChaseTarget) => number);

/** A target ChaseAndAttack keeps chasing while it is valid: target.entity:IsValid(). */
function isValidTarget(target: CombatInst): boolean {
  return target.isValid?.() ?? !target.isRemoved;
}

/**
 * behaviours/chaseandattack.lua: chase the combat target and TryAttack it, until it dies or is lost, max_attacks hits
 * land, or the chase runs past give_up_dist (world units) or max_chase_time without a hit.
 */
export class ChaseAndAttack extends BehaviourNode {
  private readonly inst: ChaseAndAttackInst;
  private readonly findnewtargetfn?: (inst: ChaseAndAttackInst) => CombatInst | undefined;
  private readonly max_chase_time?: number;
  private readonly give_up_dist?: number;
  private readonly max_attacks?: number;
  private readonly walk: boolean;
  private readonly distance_from_ocean_target?: OceanTargetDistance;
  numattacks = 0;
  private startruntime?: number;
  private readonly stopListening: (() => void)[];

  constructor(
    inst: ChaseAndAttackInst,
    max_chase_time?: number,
    give_up_dist?: number,
    max_attacks?: number,
    findnewtargetfn?: (inst: ChaseAndAttackInst) => CombatInst | undefined,
    walk = false,
    distance_from_ocean_target?: OceanTargetDistance,
  ) {
    super('ChaseAndAttack');
    this.inst = inst;
    this.findnewtargetfn = findnewtargetfn;
    this.max_chase_time = max_chase_time;
    this.give_up_dist = give_up_dist;
    this.max_attacks = max_attacks;
    this.walk = walk;
    this.distance_from_ocean_target = distance_from_ocean_target;

    // we need to store this function as a key to use to remove itself later
    const onattackfn = () => this.OnAttackOther();
    this.stopListening = [
      this.inst.ListenForEvent('onattackother', onattackfn),
      this.inst.ListenForEvent('onmissother', onattackfn),
    ];
  }

  override DBString(): string {
    return `target ${String(this.inst.components.combat.target)}`;
  }

  override OnStop = (): void => {
    this.stopListening.forEach(stop => stop());
  };

  OnAttackOther(): void {
    this.numattacks += 1;
    this.startruntime = undefined; // reset max chase time timer
  }

  override Visit(): void {
    const combat = this.inst.components.combat;
    const locomotor = this.inst.components.locomotor;
    if (this.status === READY) {
      combat.ValidateTarget();

      if (combat.target === undefined && this.findnewtargetfn !== undefined) {
        combat.SetTarget(this.findnewtargetfn(this.inst));
      }

      if (combat.target !== undefined) {
        combat.BattleCry();
        this.startruntime = this.inst.getTime();
        this.numattacks = 0;
        this.status = RUNNING;
      } else {
        this.status = FAILED;
      }
    }

    if (this.status !== RUNNING) {
      return;
    }
    const target: ChaseTarget | undefined = combat.target;
    if (target === undefined || !isValidTarget(target)) {
      this.status = FAILED;
      combat.SetTarget(undefined);
      locomotor.Stop();
      return;
    }
    if (target.components.health?.IsDead()) {
      this.status = SUCCESS;
      combat.SetTarget(undefined);
      locomotor.Stop();
      return;
    }
    const facing_point = target.getPosition();
    let target_position = facing_point;
    const me = this.inst.getPosition();
    let dsq = target_position.distanceToSquared(me);
    const running = locomotor.WantsToRun();

    const ocean_distance = this.distance_from_ocean_target;
    if (
      ocean_distance !== undefined &&
      dsq > combat.CalcAttackRangeSq(target) &&
      target.IsOnValidGround?.() === false
    ) {
      const distance = typeof ocean_distance === 'function' ? ocean_distance(this.inst, target) : ocean_distance;
      target_position = me.clone().sub(facing_point).normalize().multiplyScalar(distance).add(facing_point);
      dsq = target_position.distanceToSquared(me);
    }

    if (!this.inst.sg?.hasStateTag('longattack')) {
      // GetPhysicsRadius(0) + target:GetPhysicsRadius(-.1) + .1: an inst without a body counts as radius 0.
      const r = this.inst.getPhysicsRadius() + target.getPhysicsRadius() + dstUnitsToWorld(0.1);
      if ((running && dsq > r * r) || (!running && dsq > combat.CalcAttackRangeSq(target))) {
        locomotor.GoToPoint(target_position, undefined, !this.walk);
      } else if (!this.inst.sg?.hasStateTag('jumping')) {
        locomotor.Stop();
        if (this.inst.sg?.hasStateTag('canrotate')) {
          this.inst.FacePoint(facing_point);
        }
      }

      if (combat.TryAttack()) {
        // reset chase timer when attack hits, not on attempts
      } else if (this.startruntime === undefined) {
        this.startruntime = this.inst.getTime();
        combat.BattleCry();
      }
    }

    if (this.max_attacks !== undefined && this.numattacks >= this.max_attacks) {
      this.status = SUCCESS;
      combat.SetTarget(undefined);
      locomotor.Stop();
      return;
    } else if (
      (this.give_up_dist !== undefined && dsq >= this.give_up_dist * this.give_up_dist) ||
      (this.max_chase_time !== undefined &&
        this.startruntime !== undefined &&
        this.inst.getTime() - this.startruntime > this.max_chase_time)
    ) {
      this.status = FAILED;
      combat.GiveUp();
      locomotor.Stop();
      return;
    }

    this.Sleep(0.125);
  }
}
