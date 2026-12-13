/** tuning.lua HEALING_SMALL, the healer's default amount. */
export const HEALING_SMALL = 3;
/** tuning.lua HEALING_MEDSMALL (bandage_butterflywings.lua, per wing). */
export const HEALING_MEDSMALL = 8;
/** tuning.lua HEALING_MED (healingsalve.lua). */
export const HEALING_MED = 20;
/** tuning.lua HEALING_MEDLARGE (bandage.lua). */
export const HEALING_MEDLARGE = 30;

/** The healing item: its prefab names the heal's cause, and one of it is used up (stackable:Get():Remove()). */
export interface HealerInst {
  readonly prefab: string;
  readonly components: { stackable?: { Consume(): unknown } };
  remove(): unknown;
}

/** The healed target's health component, as Heal reaches it. */
export interface HealTarget {
  readonly components: {
    health?: { readonly canheal: boolean; DoDelta(amount: number, overtime?: boolean, cause?: string): unknown };
  };
}

export type CanHealFn<Inst, Target, Doer> = (inst: Inst, target: Target, doer: Doer) => readonly [boolean, string?];
export type OnHealFn<Inst, Target, Doer> = (inst: Inst, target: Target, doer: Doer) => void;

/** Lua 1-7: components/healer.lua `Healer`. */
export class Healer<Inst extends HealerInst = HealerInst, Target extends HealTarget = HealTarget, Doer = unknown> {
  private readonly inst: Inst;
  health = HEALING_SMALL;
  private onhealfn?: OnHealFn<Inst, Target, Doer>;
  private canhealfn?: CanHealFn<Inst, Target, Doer>;

  constructor(inst: Inst) {
    this.inst = inst;
  }

  /** Lua 9-11. */
  SetHealthAmount(health: number): void {
    this.health = health;
  }

  /** Lua 13-15. */
  SetOnHealFn(fn: OnHealFn<Inst, Target, Doer> | undefined): void {
    this.onhealfn = fn;
  }

  /** Lua 17-19. */
  SetCanHealFn(fn: CanHealFn<Inst, Target, Doer> | undefined): void {
    this.canhealfn = fn;
  }

  /**
   * Lua 21-53: heals a target that has health (only when it can be healed), runs onhealfn and uses up one of the item.
   * Returns false, with the canhealfn's reason, when nothing is healed.
   */
  Heal(target: Target, doer: Doer): readonly [boolean, string?] {
    const health = target.components.health;

    if (health === undefined) {
      return [false];
    }

    if (this.canhealfn !== undefined) {
      const [valid, reason] = this.canhealfn(this.inst, target, doer);

      if (!valid) {
        return [false, reason];
      }
    }

    // Not ported (Lua 36): the doer's efficientuser multiplier; no efficientuser is ported.
    // local delta = self.health * (doer.components.efficientuser ~= nil and doer.components.efficientuser:GetMultiplier(ACTIONS.HEAL) or 1)
    const delta = this.health;

    // healerbuffs items can heal things that cannot be healed; they get no health.
    if (health.canheal) {
      health.DoDelta(delta, false, this.inst.prefab);
    }

    if (this.onhealfn !== undefined) {
      this.onhealfn(this.inst, target, doer);
    }

    if (this.inst.components.stackable !== undefined) {
      // stackable:IsStack() and stackable:Get():Remove(), else inst:Remove(): Consume removes the last one itself.
      this.inst.components.stackable.Consume();
    } else {
      this.inst.remove();
    }

    return [true];
  }
}
