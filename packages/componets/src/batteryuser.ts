import type { Battery } from './battery';
import type { LuaFn } from './luaFn';

/** Lua's `return success, reason`. */
export type ChargeFromResult = readonly [success: boolean, reason?: string];

/** A structure with a battery, as a user draws from it. */
export interface ChargeTarget {
  readonly components: {
    readonly battery?: Pick<Battery, 'ResolvePartialChargeMult' | 'CanBeUsed' | 'OnUsed'>;
  };
}

/** How much of a full charge is asked for; without one the battery decides. */
export type ChargeMultFn<Inst> = LuaFn<[inst: Inst, battery: ChargeTarget], number | undefined>;
export type OnBatteryUsedFn<Inst> = LuaFn<[inst: Inst, battery: ChargeTarget, mult?: number], ChargeFromResult>;

export interface BatteryUserInst {
  addTag(tag: string): void;
  removeTag(tag: string): void;
}

/** components/batteryuser.lua: an item or a character that charges from a battery. */
export class BatteryUser<Inst extends BatteryUserInst = BatteryUserInst> {
  private readonly inst: Inst;
  private chargemultfn?: ChargeMultFn<Inst>;
  private onbatteryused?: OnBatteryUsedFn<Inst>;
  private allowpartialcharge = false;

  constructor(inst: Inst) {
    this.inst = inst;
    // Lua 8
    this.inst.addTag('batteryuser');
  }

  /** Lua 13-15. */
  OnRemoveFromEntity(): void {
    this.inst.removeTag('batteryuser');
  }

  /** Lua 17-19. */
  SetChargeMultFn(fn: ChargeMultFn<Inst> | undefined): void {
    this.chargemultfn = fn;
  }

  /** Lua 21-23. */
  SetOnBatteryUsedFn(fn: OnBatteryUsedFn<Inst> | undefined): void {
    this.onbatteryused = fn;
  }

  /** Lua 25-27. */
  SetAllowPartialCharge(allow: boolean): void {
    this.allowpartialcharge = allow;
  }

  /** Lua 31-48. */
  ChargeFrom(charge_target: ChargeTarget): ChargeFromResult {
    const battery = charge_target.components.battery!;
    let mult = this.chargemultfn?.(this.inst, charge_target);
    // Lua 33: a mult of 0, when nothing is missing, is asked about too.
    if (mult !== undefined && this.allowpartialcharge) {
      mult = battery.ResolvePartialChargeMult(this.inst, mult);
    }
    // Lua 36
    let [result, reason] = battery.CanBeUsed(this.inst, mult);
    if (result && this.onbatteryused !== undefined) {
      [result, reason] = this.onbatteryused(this.inst, charge_target, mult);
    }
    // Lua 42-45: once it is charged, the battery pays.
    if (result) {
      battery.OnUsed(this.inst, mult);
    }
    return [result, reason];
  }
}
