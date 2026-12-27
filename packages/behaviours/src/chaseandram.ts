import type { Vector3 } from 'three';
import type { Combat, CombatInst } from '../../componets/src/combat';
import type { LocoMotor } from '../../componets/src/locomotor';
import { BehaviourNode, FAILED, READY, RUNNING, SUCCESS } from './behaviourtree';

/** The entity ChaseAndRam drives: its combat, its locomotor, its stategraph tags and its facing. */
export interface ChaseAndRamInst {
  getPosition(): Vector3;
  GetAngleToPoint(point: Vector3): number;
  FacePoint(point: Vector3): void;
  GetCurrentPlatform(): unknown;
  addTag(tag: string): void;
  removeTag(tag: string): void;
  readonly sg?: { hasStateTag(tag: string): boolean };
  /** GetTime(): simulation seconds. */
  getTime(): number;
  ListenForEvent(name: 'onattackother' | 'onmissother', fn: () => void): () => void;
  readonly components: {
    readonly combat: Pick<Combat, 'target' | 'SetTarget' | 'BattleCry' | 'TryAttack' | 'ForceAttack'>;
    readonly locomotor: Pick<LocoMotor, 'Stop' | 'GoToPoint' | 'RunInDirection'>;
    readonly embarker?: object;
  };
}

type RamTarget = CombatInst & { GetCurrentPlatform?(): unknown };

const isValidTarget = (target: CombatInst): boolean => target.isValid?.() ?? !target.isRemoved;

/**
 * behaviours/chaseandram.lua: charge along a fixed heading at the combat target, lining it up only while the state can
 * rotate. Distances are in world units. Not ported: ram_vector (Lua 58, 90), which nothing reads.
 */
export class ChaseAndRam extends BehaviourNode {
  private readonly inst: ChaseAndRamInst;
  private readonly max_chase_time?: number;
  private readonly give_up_dist: number;
  private readonly max_charge_dist?: number;
  private readonly max_attacks?: number;
  numattacks = 0;
  private startruntime?: number;
  private startloc?: Vector3;
  private ram_angle = 0;
  private readonly stopListening: (() => void)[];

  // Lua 1-17
  constructor(
    inst: ChaseAndRamInst,
    max_chase_time: number | undefined,
    give_up_dist: number,
    max_charge_dist?: number,
    max_attacks?: number,
  ) {
    super('ChaseAndRam');
    this.inst = inst;
    this.max_chase_time = max_chase_time;
    this.give_up_dist = give_up_dist;
    this.max_charge_dist = max_charge_dist;
    this.max_attacks = max_attacks;

    // Lua 10-16
    const onattackfn = () => this.OnAttackOther();
    this.stopListening = [
      this.inst.ListenForEvent('onattackother', onattackfn),
      this.inst.ListenForEvent('onmissother', onattackfn),
    ];
  }

  /** Lua 19-21: __tostring. */
  override DBString(): string {
    return `target ${String(this.inst.components.combat.target)}`;
  }

  /** Lua 23-26. */
  override OnStop = (): void => {
    this.stopListening.forEach(stop => stop());
  };

  /** Lua 28-31. */
  OnAttackOther(): void {
    this.numattacks += 1;
    this.startruntime = undefined; // reset max chase time timer
  }

  /** Lua 33-38. */
  AreDifferentPlatforms(inst: ChaseAndRamInst, target: RamTarget): boolean {
    // Check embarker instead because rook changes whether it can platform hop or not
    if (this.inst.components.embarker !== undefined) {
      return inst.GetCurrentPlatform() !== target.GetCurrentPlatform?.();
    }
    return false;
  }

  /** Lua 40-152. */
  override Visit(): void {
    const { combat, locomotor } = this.inst.components;
    if (this.status === READY) {
      if (combat.target !== undefined && isValidTarget(combat.target)) {
        // V2C: no Stop() here, it would make rook stutter when it switches from RunAway to ChaseAndRam while running.
        combat.BattleCry();
        this.startruntime = this.inst.getTime();
        this.numattacks = 0;
        this.status = RUNNING;
        this.startloc = this.inst.getPosition().clone();

        this.ram_angle = this.inst.GetAngleToPoint(combat.target.getPosition());
        this.inst.addTag('ChaseAndRam');
      } else {
        this.inst.removeTag('ChaseAndRam');
        this.status = FAILED;
      }
    }

    if (this.status !== RUNNING) {
      return;
    }
    const target: RamTarget | undefined = combat.target;
    if (target === undefined || !isValidTarget(target)) {
      this.status = FAILED;
      combat.SetTarget(undefined);
      locomotor.Stop();
      this.inst.removeTag('ChaseAndRam');
      return;
    }
    if (target.components.health?.IsDead()) {
      this.status = SUCCESS;
      combat.SetTarget(undefined);
      locomotor.Stop();
      this.inst.removeTag('ChaseAndRam');
      return;
    }
    const hp = target.getPosition();
    const dsq = hp.distanceToSquared(this.inst.getPosition()); // Distance to target.
    const angle = Math.abs(this.inst.GetAngleToPoint(hp)); // Angle to target.

    if (this.inst.sg?.hasStateTag('canrotate')) {
      // Line up charge here.
      this.ram_angle = this.inst.GetAngleToPoint(hp);
    }

    const on_different_platforms = this.AreDifferentPlatforms(this.inst, target);
    const offset_angle = Math.abs(angle - Math.abs(this.ram_angle));

    if (on_different_platforms) {
      if (this.inst.sg?.hasStateTag('running')) {
        locomotor.Stop();
        this.status = FAILED;
        if (this.inst.sg.hasStateTag('canrotate')) {
          this.inst.FacePoint(hp);
        }
      }
      this.inst.removeTag('ChaseAndRam');
      locomotor.GoToPoint(hp, undefined, false);
    }

    if (offset_angle <= 60 && !on_different_platforms) {
      // Running action. This is the actual "Ram"
      locomotor.RunInDirection(this.ram_angle);
    } else if (
      offset_angle > 60 &&
      (dsq >= this.give_up_dist * this.give_up_dist || this.inst.GetCurrentPlatform() !== undefined)
    ) {
      // You have run past your target. Stop!
      locomotor.Stop();
      this.status = FAILED;
      if (this.inst.sg?.hasStateTag('canrotate')) {
        this.inst.FacePoint(hp);
      }
      combat.ForceAttack();
      this.inst.removeTag('ChaseAndRam');
    }

    if (
      this.inst.sg !== undefined &&
      !this.inst.sg.hasStateTag('atk_pre') &&
      !on_different_platforms &&
      combat.TryAttack()
    ) {
      // If you're not still in the telegraphing stage then try to attack.
      this.inst.removeTag('ChaseAndRam');
    } else if (this.startruntime === undefined) {
      this.startruntime = this.inst.getTime();
      combat.BattleCry();
    }

    if (this.max_attacks !== undefined && this.numattacks >= this.max_attacks) {
      this.status = SUCCESS;
      locomotor.Stop();
      this.inst.removeTag('ChaseAndRam');
      return;
    } else if (
      (this.max_charge_dist !== undefined &&
        this.startloc!.distanceToSquared(this.inst.getPosition()) >= this.max_charge_dist * this.max_charge_dist) ||
      (this.max_chase_time !== undefined &&
        this.startruntime !== undefined &&
        this.inst.getTime() - this.startruntime > this.max_chase_time)
    ) {
      this.status = FAILED;
      locomotor.Stop();
      if (!on_different_platforms) {
        combat.ForceAttack();
      }
      this.inst.removeTag('ChaseAndRam');
      return;
    }

    this.Sleep(0.125);
  }
}
