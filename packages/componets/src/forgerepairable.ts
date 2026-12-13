import { createMemo, createSignal, readonlySignal, type Memo, type ReadonlySignal } from '../../signals/src';
import { NO_TAGS, type DerivedTags } from './derivedTags';
import type { ForgeRepairDoer, ForgeRepairTarget } from './forgerepair';
import type { LuaFn } from './luaFn';

/** The inst whose finiteuses decides whether it can be repaired (finiteuses.lua onfiniteuses). */
export interface ForgeRepairableInst extends ForgeRepairTarget {
  readonly components: ForgeRepairTarget['components'] & {
    readonly finiteuses?: { readonly percent: ReadonlySignal<number | undefined> };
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
 * components/forgerepairable.lua: the material that repairs the inst, and `forgerepairable_<material>` while it is
 * repairable. Lua's finiteuses / armor / fueled property setters call SetRepairable; here `repairable` follows the
 * inst's finiteuses (current < total) as a derived tag. Armor and fueled forge items are not ported.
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
    this.inst = inst;
    this.repairable = createMemo(() => (inst.components.finiteuses?.percent.get() ?? 1) < 1);
    this.tags = createMemo(() => {
      const material = this.material.get();
      return material !== undefined && this.repairable.get() ? ['forgerepairable_' + material] : NO_TAGS;
    });
    this.derivedTags = readonlySignal(this.tags);
  }

  SetRepairMaterial(material: string): void {
    this.material.set(material);
  }
  SetOnRepaired(fn: ForgeRepairableOnRepairedFn<Inst> | undefined): void {
    this.onrepaired = fn;
  }

  Repair(doer: ForgeRepairDoer, repair_item: ForgeRepairItem): boolean {
    const forgerepair = repair_item.components.forgerepair;
    if (forgerepair === undefined || this.material.value !== forgerepair.repairmaterial) {
      // wrong material
      return false;
    } else if (!this.repairable.value) {
      // not repairable
      return false;
    } else if (!forgerepair.OnRepair(this.inst, doer)) {
      return false;
    }
    this.onrepaired?.(this.inst, doer, repair_item);
    return true;
  }

  dispose(): void {
    this.tags.dispose();
    this.repairable.dispose();
    this.onrepaired = undefined;
  }
}
