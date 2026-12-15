import { createMemo, createSignal, readonlySignal, type Memo, type ReadonlySignal } from '../../signals/src';
import { NO_TAGS, type DerivedTags } from './derivedTags';
import type { ForgeRepairDoer, ForgeRepairTarget } from './forgerepair';
import type { LuaFn } from './luaFn';

/** The inst whose armor, finiteuses or fueled decides whether it can be repaired. */
export interface ForgeRepairableInst extends ForgeRepairTarget {
  readonly components: ForgeRepairTarget['components'] & {
    readonly armor?: { readonly percent: ReadonlySignal<number> };
    /** Every inventory item carries the component; only one with a maximum (a defined percent) has finiteuses. */
    readonly finiteuses?: { readonly percent: ReadonlySignal<number | undefined> };
    readonly fueled?: { readonly percent: ReadonlySignal<number> };
  };
}

/** components/forgerepair.lua on the repair kit, which the kit prefab owns. */
export interface ForgeRepairItem {
  readonly components: {
    readonly forgerepair?: {
      readonly repairmaterial?: string;
      OnRepair(target: ForgeRepairTarget, doer: ForgeRepairDoer): boolean;
    };
  };
}

export type ForgeRepairableOnRepairedFn<Inst> = LuaFn<
  [inst: Inst, doer: ForgeRepairDoer, repair_item: ForgeRepairItem]
>;

/**
 * Lua 22-38: components/forgerepairable.lua `ForgeRepairable`, the material that repairs the inst. The setters
 * onrepairmaterial (Lua 1-10) and onrepairable (Lua 12-20) keep `forgerepairable_<material>` while the inst is
 * repairable; it is a derived tag here, which RemoveComponent drops as OnRemoveFromEntity (Lua 40-44) does.
 *
 * `repairable` is derived too. Lua's copy has no writers but the constructor (Lua 28-32) and SetRepairable (Lua
 * 50-52), which armor.lua PercentChanged, finiteuses.lua onfiniteuses and fueled.lua onmaxfuel call with "below the
 * maximum" after each change. As in Lua, the prefab adds that component first.
 */
export class ForgeRepairable<Inst extends ForgeRepairableInst = ForgeRepairableInst> implements DerivedTags {
  private readonly inst: Inst;
  private readonly material = createSignal<string | undefined>(undefined);
  readonly repairmaterial: ReadonlySignal<string | undefined> = readonlySignal(this.material);
  readonly repairable: Memo<boolean>;
  private readonly tags: Memo<readonly string[]>;
  readonly derivedTags: ReadonlySignal<readonly string[]>;
  onrepaired?: ForgeRepairableOnRepairedFn<Inst>;

  constructor(inst: Inst) {
    // Lua 23: self.inst = inst
    this.inst = inst;
    this.repairable = createMemo(() => {
      const { armor, finiteuses, fueled } = inst.components;
      return (armor?.percent.get() ?? finiteuses?.percent.get() ?? fueled?.percent.get() ?? 1) < 1;
    });
    this.tags = createMemo(() => {
      const material = this.material.get();
      return material !== undefined && this.repairable.get() ? ['forgerepairable_' + material] : NO_TAGS;
    });
    this.derivedTags = readonlySignal(this.tags);
  }

  /** Lua 46-48. */
  SetRepairMaterial(material: string): void {
    this.material.set(material);
  }

  /** Lua 54-56. */
  SetOnRepaired(fn: ForgeRepairableOnRepairedFn<Inst> | undefined): void {
    this.onrepaired = fn;
  }

  /** Lua 58-73. */
  Repair(doer: ForgeRepairDoer, repair_item: ForgeRepairItem): boolean {
    const forgerepair = repair_item.components.forgerepair;
    if (forgerepair === undefined || this.material.value !== forgerepair.repairmaterial) {
      // Lua 60: wrong material
      return false;
    } else if (!this.repairable.value) {
      // Lua 63: not repairable
      return false;
    } else if (!forgerepair.OnRepair(this.inst, doer)) {
      return false;
    }
    // Lua 69-71
    this.onrepaired?.(this.inst, doer, repair_item);
    return true;
  }

  dispose(): void {
    this.tags.dispose();
    this.repairable.dispose();
    this.onrepaired = undefined;
  }
}
