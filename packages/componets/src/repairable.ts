import { createMemo, createSignal, readonlySignal, type Memo, type ReadonlySignal } from '@dontstarve-web/signals';
import { NO_TAGS, type DerivedTags } from './derivedTags';
import type { WorkInst, Workable } from './workable';
import type { Repairer } from './repairer';
import type { Health } from './health';

export interface RepairItem {
  readonly prefab?: string;
  readonly components?: { repairer?: Repairer; stackable?: { Consume(): boolean } };
  remove?(): boolean;
}

const HEALTH_TAGS = Object.freeze(['healthrepairable']),
  WORK_TAGS = Object.freeze(['workrepairable']);
const BOTH_TAGS = Object.freeze(['healthrepairable', 'workrepairable']);
/** Shared arrays, so a health change that keeps the same tags notifies nobody. */
const repairTags = (health: boolean, work: boolean): readonly string[] =>
  health && work ? BOTH_TAGS : health ? HEALTH_TAGS : work ? WORK_TAGS : NO_TAGS;

/** repairable.lua's work and health branches. The inventory consumes one repair item. */
export class Repairable implements DerivedTags {
  private readonly disposed = createSignal(false);
  private readonly repairableMemo;
  readonly workrepairable;
  private readonly derivedTagsMemo: Memo<readonly string[]>;
  readonly derivedTags: ReadonlySignal<readonly string[]>;
  noannounce = false;
  /** repairable.lua onrepaired(inst, doer, repair_item); the inst is the callback's own closure. */
  onrepaired?: (doer: unknown) => void;
  /** repairable.lua testvalidrepairfn(inst, repair_item): whether the inst can be repaired where it stands now. */
  testvalidrepairfn?: (item: RepairItem) => boolean;
  /** repairable.lua checkmaterialfn(inst, repair_item): success and the failure reason, after the material matched. */
  checkmaterialfn?: (item: RepairItem) => readonly [success: boolean, reason?: string];
  private readonly inst: WorkInst;
  private readonly workable?: Workable;
  private readonly health?: Health;
  readonly repairmaterial: string;
  constructor(
    inst: WorkInst & { components?: { health?: Health } },
    workable: Workable | undefined,
    repairmaterial: string,
  ) {
    this.inst = inst;
    this.workable = workable;
    this.repairmaterial = repairmaterial;
    this.health = inst.components?.health;
    this.repairableMemo = createMemo(
      () =>
        !this.disposed.get() &&
        !!workable &&
        workable.enabled.get() &&
        workable.maxwork.get() > 0 &&
        workable.workleft.get() < workable.maxwork.get(),
    );
    this.workrepairable = readonlySignal(this.repairableMemo);
    const health = this.health;
    // onhealthrepairable / onworkrepairable, which health.lua and workable.lua set from their own state.
    this.derivedTagsMemo = createMemo(() =>
      repairTags(
        !this.disposed.get() && !!health && health.current.get() < health.maxWithPenalty.get(),
        this.repairableMemo.get(),
      ),
    );
    this.derivedTags = readonlySignal(this.derivedTagsMemo);
    inst.addTag(`repairable_${repairmaterial}`);
  }
  /** address_repair_amount: an item with a health value repairs health alone, and nothing at full health. */
  private AddressRepairAmount(repairer: Repairer): boolean {
    const { health, workable } = this;
    if (health && repairer.healthrepairvalue > 0) {
      if (health.GetPercent() >= 1) {
        return false;
      }
      health.DoDelta(repairer.healthrepairvalue);
      return true;
    }
    if (workable && repairer.workrepairvalue > 0) {
      if (!workable.enabled.value || workable.workleft.value >= workable.maxwork.value) {
        return false;
      }
      workable.SetWorkLeft(workable.GetWorkLeft() + repairer.workrepairvalue);
      return true;
    }
    return false;
  }
  /** repairable.lua Repair(doer, repair_item): apply the repair, then remove one of the repair item's stack. */
  Repair(doer: unknown, item: RepairItem): boolean {
    if (this.disposed.value || this.inst.isRemoved || (this.testvalidrepairfn && !this.testvalidrepairfn(item))) {
      return false;
    }
    const repairer = item.components?.repairer;
    if (repairer?.repairmaterial !== this.repairmaterial) {
      return false;
    }
    if (this.checkmaterialfn && !this.checkmaterialfn(item)[0]) {
      return false;
    }
    if (!this.AddressRepairAmount(repairer)) {
      return false;
    }
    if (item.components?.stackable) {
      item.components.stackable.Consume();
    } else {
      item.remove?.();
    }
    this.onrepaired?.(doer);
    return true;
  }
  dispose(): void {
    if (this.disposed.value) {
      return;
    }
    this.disposed.set(true);
    this.inst.removeTag(`repairable_${this.repairmaterial}`);
    this.derivedTagsMemo.dispose();
    this.repairableMemo.dispose();
    this.onrepaired = undefined;
    this.testvalidrepairfn = undefined;
    this.checkmaterialfn = undefined;
  }
}
