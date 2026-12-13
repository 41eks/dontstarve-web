import { createMemo, createSignal, readonlySignal, type Memo, type ReadonlySignal } from '../../signals/src';
import { NO_TAGS, type DerivedTags } from './derivedTags';
import type { LuaFn } from './luaFn';

/** The inst forgerepair:OnRepair restores: only the finiteuses branch is ported (no forge-repairable armor or fuel). */
export interface ForgeRepairTarget {
  readonly components: {
    readonly finiteuses?: { GetPercent(): number; setPercent(percent: number, step: number): boolean };
  };
}

/** The kit itself: OnRepair spends one use, one of the stack, or the whole inst. */
export interface ForgeRepairKit {
  readonly components: {
    /** Every inventory item carries the component; only one with a maximum (a defined percent) has finiteuses. */
    readonly finiteuses?: { readonly percent: ReadonlySignal<number | undefined>; use(amount?: number): boolean };
    readonly stackable?: { Consume(): boolean };
  };
  remove(): void;
}

/** The acting player of ACTIONS.REPAIR, which the kit's onrepaired tells it repaired. */
export interface ForgeRepairDoer {
  PushEvent(event: string, data?: object): void;
}

export type ForgeRepairOnRepairedFn<Inst> = LuaFn<[inst: Inst, target: ForgeRepairTarget, doer: ForgeRepairDoer]>;

/**
 * components/forgerepair.lua: a kit of one forge material. `forgerepair_<material>` follows the material, as the Lua
 * property setter does, and the USEITEM entry reads that tag to offer ACTIONS.REPAIR on a matching forgerepairable.
 */
export class ForgeRepair<Inst extends ForgeRepairKit = ForgeRepairKit> implements DerivedTags {
  private readonly inst: Inst;
  private readonly material = createSignal<string | undefined>(undefined);
  private readonly tags: Memo<readonly string[]>;
  readonly derivedTags: ReadonlySignal<readonly string[]>;
  onrepaired?: ForgeRepairOnRepairedFn<Inst>;

  constructor(inst: Inst) {
    this.inst = inst;
    this.tags = createMemo(() => {
      const material = this.material.get();
      return material === undefined ? NO_TAGS : ['forgerepair_' + material];
    });
    this.derivedTags = readonlySignal(this.tags);
  }

  get repairmaterial(): string | undefined {
    return this.material.value;
  }
  SetRepairMaterial(material: string): void {
    this.material.set(material);
  }
  SetOnRepaired(fn: ForgeRepairOnRepairedFn<Inst> | undefined): void {
    this.onrepaired = fn;
  }

  OnRepair(target: ForgeRepairTarget, doer: ForgeRepairDoer): boolean {
    const finiteuses = target.components.finiteuses;
    // The armor and fueled branches precede and follow this one in Lua; no forge-repairable armor or fuel is ported.
    if (!(finiteuses && finiteuses.GetPercent() < 1 && finiteuses.setPercent(1, 1))) {
      return false;
    }
    // Spending the last kit removes it, which disposes this component; Lua still calls onrepaired afterwards.
    const onrepaired = this.onrepaired;
    const { finiteuses: uses, stackable } = this.inst.components;
    if (uses?.percent.value !== undefined) {
      uses.use(1);
    } else if (stackable) {
      stackable.Consume();
    } else {
      this.inst.remove();
    }
    onrepaired?.(this.inst, target, doer);
    return true;
  }

  dispose(): void {
    this.tags.dispose();
    this.onrepaired = undefined;
  }
}
