import type { LuaFn } from './luaFn';

export interface FarmPlantTendableInst {
  addTag(tag: string): void;
  removeTag(tag: string): void;
}

export interface FarmPlantTendableSaveData {
  readonly tendable?: boolean;
}

/**
 * Lua 2-8. The `tendable` property setter. A setter and not a derived tag: farm_plants.lua and weed_plants.lua add
 * "tendable_farmplant" in their pristine state as well, and a tended plant loses that tag too.
 */
function ontendable(self: { readonly inst: FarmPlantTendableInst; readonly tendable: boolean | undefined }): void {
  // Lua 3
  if (self.tendable) {
    // Lua 4
    self.inst.addTag('tendable_farmplant');
  } else {
    // Lua 6
    self.inst.removeTag('tendable_farmplant');
  }
}

/** Lua 11-20: components/farmplanttendable.lua `FarmPlantTendable`; INTERACT_WITH looks for the tag `tendable` keeps. */
export class FarmPlantTendable<Inst extends FarmPlantTendableInst = FarmPlantTendableInst, Doer = unknown> {
  readonly inst: Inst;
  private tendableValue: boolean | undefined;
  /** Lua 14: whether the plant took the care. Instruments and books tend without a doer. */
  ontendtofn?: LuaFn<[inst: Inst, doer: Doer | undefined], boolean | undefined>;

  constructor(inst: Inst) {
    // Lua 12
    this.inst = inst;
    // Lua 15
    this.tendable = true;
  }

  /** nil where a growth stage does not declare it. */
  get tendable(): boolean | undefined {
    return this.tendableValue;
  }
  set tendable(tendable: boolean | undefined) {
    this.tendableValue = tendable;
    ontendable(this);
  }

  /** Lua 22-24. */
  SetTendable(tendable: boolean | undefined): void {
    // Lua 23
    this.tendable = tendable;
  }

  /** Lua 26-31. */
  TendTo(doer?: Doer): true | undefined {
    // Lua 27
    if (this.tendable && this.ontendtofn !== undefined && this.ontendtofn(this.inst, doer)) {
      // Lua 28
      this.tendable = false;
      // Lua 29
      return true;
    }
    return undefined;
  }

  /** Lua 33-35. */
  OnSave(): FarmPlantTendableSaveData {
    // Lua 34: a nil field leaves the table empty, and an empty table is not saved.
    return this.tendable === undefined ? {} : { tendable: this.tendable };
  }

  /** Lua 37-41. */
  OnLoad(data: FarmPlantTendableSaveData | undefined): void {
    // Lua 38
    if (data !== undefined) {
      // Lua 39
      this.tendable = data.tendable;
    }
  }
}
