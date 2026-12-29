import type { EventData, EventListening } from '../../componets/src/entityEvents';
import { BehaviourNode, FAILED, READY, RUNNING, SUCCESS, type BehaviourContext } from './behaviourtree';

export interface UseShieldInst extends BehaviourContext, EventListening {
  readonly sg: {
    readonly stateName: string;
    hasStateTag(tag: string): boolean;
    hasAnyStateTag(...tags: string[]): boolean;
  };
  readonly components: {
    readonly health: { IsDead(): boolean; readonly takingfiredamage?: boolean };
  };
  readonly AnimState: {
    PlayAnimation(name: string): void;
    PushAnimation(name: string): void;
  };
  readonly brain?: { ForceUpdate(): void };
  PushEvent(event: 'entershield' | 'exitshield'): void;
}

type ShieldDecision = readonly [shouldShield: boolean, timeToShield?: number];

export interface UseShieldData {
  readonly dontupdatetimeonattack?: boolean;
  readonly usecustomanims?: boolean;
  readonly dontshieldforfire?: boolean;
  readonly checkstategraph?: boolean;
  /** It may also return how long to shield for. */
  readonly shouldshieldfn?: () => ShieldDecision | undefined;
  /** Whether to emerge; nil continues with the usual checks. */
  readonly shouldemergefn?: () => boolean | undefined;
  /** Whether to emerge before the time shouldshieldfn gave has passed. */
  readonly shouldemergefromshieldendfn?: () => boolean;
}

/** behaviours/useshield.lua: decide when to request the stategraph's shield and emerge states. */
export class UseShield extends BehaviourNode {
  private readonly inst: UseShieldInst;
  private readonly damageforshield: number;
  private readonly shieldtime: number;
  private readonly hidefromprojectiles: boolean;
  private readonly data?: UseShieldData;
  private readonly stopListening: (() => void)[] = [];
  private scareendtime = 0;
  private damagetaken = 0;
  private timelastattacked = 1;
  private projectileincoming = false;
  private shieldendtime?: number;

  constructor(
    inst: UseShieldInst,
    damageforshield = 100,
    shieldtime = 2,
    hidefromprojectiles = false,
    hidewhenscared = false,
    data?: UseShieldData,
  ) {
    super('UseShield');
    this.inst = inst;
    this.damageforshield = damageforshield;
    this.shieldtime = shieldtime;
    this.hidefromprojectiles = hidefromprojectiles;
    this.data = data;

    if (hidewhenscared) {
      this.stopListening.push(
        inst.ListenForEvent('epicscare', (_inst, { duration }) => {
          this.scareendtime = Math.max(this.scareendtime, duration + inst.getTime() + inst.random());
        }),
      );
    }
    const onfiredamage = () => this.OnAttacked();
    this.stopListening.push(
      // Not ported (Lua 28): if not IsEquipmentOnAttackedOrBlocked(inst, inst, data), a hit an equipped item reacts to.
      inst.ListenForEvent('attacked', (_inst, { attacker, damage }) => this.OnAttacked(attacker, damage)),
      inst.ListenForEvent('hostileprojectile', () => this.OnAttacked(undefined, 0, true)),
      inst.ListenForEvent('firedamage', onfiredamage),
      inst.ListenForEvent('startfiredamage', onfiredamage),
      inst.ListenForEvent('startelectrocute', () => inst.brain?.ForceUpdate()),
    );
  }

  override OnStop = (): void => {
    for (const stop of this.stopListening.splice(0)) {
      stop();
    }
  };

  /** Lua 66-92. */
  TimeToEmerge(): boolean {
    const shouldemerge = this.data?.shouldemergefn?.();
    if (shouldemerge !== undefined) {
      return shouldemerge;
    }
    const t = this.inst.getTime();
    if (t - this.timelastattacked <= this.shieldtime) {
      return false;
    }
    if (t < this.scareendtime) {
      return false;
    }
    return !(this.shieldendtime !== undefined && t < this.shieldendtime && !this.data?.shouldemergefromshieldendfn?.());
  }

  ShouldShield(): ShieldDecision {
    const { inst, data } = this;
    if (
      inst.components.health.IsDead() ||
      (data?.checkstategraph && inst.sg.hasStateTag('busy') && !inst.sg.hasStateTag('caninterrupt'))
    ) {
      return [false];
    }
    const custom = data?.shouldshieldfn?.();
    if (custom?.[0]) {
      return custom;
    }
    return [
      this.damagetaken > this.damageforshield ||
        this.ShieldsForFire() ||
        this.projectileincoming ||
        inst.getTime() < this.scareendtime,
    ];
  }

  OnAttacked(_attacker?: EventData<'attacked'>['attacker'], damage?: number, projectile = false): void {
    const { inst, data } = this;
    if (inst.sg.hasStateTag('frozen')) {
      return;
    }
    if (!data?.dontupdatetimeonattack) {
      this.timelastattacked = inst.getTime();
      this.shieldendtime = undefined;
    }
    if (!data?.usecustomanims && inst.sg.stateName === 'shield' && !projectile) {
      inst.AnimState.PlayAnimation('hit_shield');
      inst.AnimState.PushAnimation('hide_loop');
      return;
    }
    // Lua 135-142
    if (!inst.sg.hasAnyStateTag('shield', 'ignoredamageforshield')) {
      if (damage !== undefined) {
        this.damagetaken += damage;
      }
      if (projectile && this.hidefromprojectiles) {
        this.projectileincoming = true;
      }
    }
  }

  override Visit(): void {
    const { inst, data } = this;
    if (this.status === READY) {
      const [should_shield, time_to_shield] = this.ShouldShield();
      const shielded = inst.sg.hasStateTag('shield');
      if ((should_shield || shielded) && !inst.sg.hasAnyStateTag('electrocute', 'shield_end')) {
        this.damagetaken = 0;
        this.projectileincoming = false;
        if (time_to_shield !== undefined) {
          this.shieldendtime = inst.getTime() + time_to_shield;
        }
        if (data?.dontupdatetimeonattack) {
          this.timelastattacked = inst.getTime();
        }
        if (!data?.dontupdatetimeonattack || !shielded) {
          inst.PushEvent('entershield');
        }
        this.status = RUNNING;
      } else {
        this.status = FAILED;
      }
    }

    if (this.status === RUNNING) {
      if (inst.sg.hasStateTag('electrocute')) {
        this.status = FAILED;
        this.damagetaken = 0;
        this.projectileincoming = false;
      } else if (this.TimeToEmerge() && !this.ShieldsForFire()) {
        inst.PushEvent('exitshield');
        this.status = SUCCESS;
        this.damagetaken = 0;
        this.projectileincoming = false;
      }
    }
  }

  private ShieldsForFire(): boolean {
    return !this.data?.dontshieldforfire && this.inst.components.health.takingfiredamage === true;
  }
}
