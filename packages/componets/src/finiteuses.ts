import type { LuaFn } from './luaFn';
import { NO_TAGS, type DerivedTags } from './derivedTags';
import { batch, createMemo, createSignal, readonlySignal, type Memo, type ReadonlySignal } from '../../signals/src';

const DEPLETED = ['usesdepleted'] as const;

export interface FiniteUsesInst {
  readonly isRemoved: boolean;
  PushEvent?(name: string, data: unknown): void;
}

export interface FiniteUsesSaveData {
  uses: number;
}

export type FiniteUsesOnFinishedFn = LuaFn<[inst: FiniteUsesInst]>;

/** components/finiteuses.lua for world entities: the remaining uses are a private signal with a read-only view. */
export class FiniteUses implements DerivedTags {
  private readonly currentState = createSignal(0);
  private readonly totalState = createSignal(100);
  readonly current: ReadonlySignal<number> = readonlySignal(this.currentState);
  readonly total: ReadonlySignal<number> = readonlySignal(this.totalState);
  /** GetPercent(): derived from the uses signals. */
  readonly percent: Memo<number>;
  private readonly tags = createMemo(() => (this.currentState.get() <= 0 ? DEPLETED : NO_TAGS));
  readonly derivedTags = readonlySignal(this.tags);
  private readonly consumption = new Map<string, number>();
  /** Keep the existing default for callers that always save uses. */
  private doesnotstartfull = true;
  private onfinished?: FiniteUsesOnFinishedFn;
  private readonly inst: FiniteUsesInst;

  constructor(inst: FiniteUsesInst) {
    this.inst = inst;
    this.percent = createMemo(() => this.currentState.get() / this.totalState.get());
  }

  SetMaxUses(value: number): void {
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new RangeError('Invalid finiteuses maximum');
    }
    this.totalState.set(value);
  }

  SetOnFinished(fn: FiniteUsesOnFinishedFn | undefined): void {
    this.onfinished = fn;
  }

  SetDoesNotStartFull(enabled: boolean): void {
    this.doesnotstartfull = enabled;
  }

  SetConsumption(action: string, uses: number): void {
    this.consumption.set(action, uses);
  }

  GetConsumption(action: string): number | undefined {
    return this.consumption.get(action);
  }
  GetUses(): number {
    return this.currentState.value;
  }
  GetPercent(): number {
    return this.currentState.value / this.totalState.value;
  }

  /** finiteuses.lua SetUses: percentusedchange first, then onfinished when nothing is left. */
  SetUses(value: number): void {
    if (!Number.isFinite(value)) {
      throw new RangeError('Invalid finiteuses value');
    }
    const current = Math.max(0, value);
    batch(() => {
      this.currentState.set(current);
      this.inst.PushEvent?.('percentusedchange', { percent: current / this.totalState.value });
    });
    if (current <= 0) {
      this.onfinished?.(this.inst);
    }
  }

  Use(amount = 1): void {
    if (!Number.isFinite(amount) || amount < 0) {
      throw new RangeError('Invalid finiteuses amount');
    }
    this.SetUses(this.currentState.value - amount);
  }

  OnSave(): FiniteUsesSaveData | undefined {
    const uses = this.currentState.value;
    return this.doesnotstartfull || uses !== this.totalState.value ? { uses } : undefined;
  }

  /** Validates before changing state; a saved count above the maximum is rejected. */
  OnLoad(data: Partial<FiniteUsesSaveData>): void {
    if (data.uses === undefined) {
      return;
    }
    if (!Number.isFinite(data.uses) || data.uses < 0 || data.uses > this.totalState.value) {
      throw new RangeError('Invalid saved finiteuses');
    }
    batch(() => {
      this.currentState.set(data.uses!);
      this.inst.PushEvent?.('percentusedchange', { percent: data.uses! / this.totalState.value });
    });
  }

  dispose(): void {
    this.tags.dispose();
    this.percent.dispose();
    this.onfinished = undefined;
  }
}
