/** The caster: its sanity component, which DoCastingDelta changes. */
export interface StaffSanityInst {
  readonly components: { readonly sanity?: { DoDelta(delta: number): void } };
}

/** Lua 1-3: components/staffsanity.lua `StaffSanity`. */
export class StaffSanity {
  readonly inst: StaffSanityInst;
  multiplier?: number;

  constructor(inst: StaffSanityInst) {
    this.inst = inst;
  }

  /** Lua 5-7. */
  SetMultiplier(mult: number): void {
    this.multiplier = mult;
  }

  /** Lua 9-13. */
  DoCastingDelta(amount: number): void {
    // Lua 10-11
    this.inst.components.sanity?.DoDelta(amount * (this.multiplier ?? 1));
  }
}
