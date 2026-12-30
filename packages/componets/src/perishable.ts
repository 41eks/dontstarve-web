import {
  batch,
  createEffect,
  createMemo,
  createSignal,
  readonlySignal,
  watchSignal,
  type ReadonlySignal,
} from '../../signals/src';
import type { PerishClock, PerishTick } from './worldperishclock';
import { GetTime } from './gameTimeScheduler';
import { ComponentTimer, type TimerSnapshot } from './timer';

// tuning.lua (perish_warp = 1).
export const TOTAL_DAY_TIME = 30 * 16;
export const PERISH_SUPERFAST = 3 * TOTAL_DAY_TIME;
export const PERISH_FAST = 6 * TOTAL_DAY_TIME;
export const PERISH_FASTISH = 8 * TOTAL_DAY_TIME;
export const PERISH_MED = 10 * TOTAL_DAY_TIME;
export const PERISH_SLOW = 15 * TOTAL_DAY_TIME;
export const PERISH_PRESERVED = 20 * TOTAL_DAY_TIME;
export const PERISH_FRESH = 0.5;
export const PERISH_STALE = 0.2;
const PERISH_GROUND_MULT = 1.5;
const PERISH_FRIDGE_MULT = 0.5;
export const PERISH_CAGE_MULT = 0.25;
const PERISH_WET_MULT = 1.3;
const PERISH_GLOBAL_MULT = 1;
const UPDATE_PERIOD = 10;

/** perishremainingtime with its updatetask: perishing, paused (StopPerishing), unset, or Perish() done. */
export type PerishTimer =
  | { readonly status: 'stopped' }
  | { readonly status: 'perishing'; readonly remainingSeconds: number }
  | { readonly status: 'paused'; readonly remainingSeconds: number }
  | { readonly status: 'perished' };

/** perishable.lua's fresh / stale / spoiled tags, derived from GetPercent(). */
export type PerishStage = 'fresh' | 'stale' | 'spoiled';

export interface PerishableInst {
  readonly isRemoved: boolean;
  hasTag?(tag: string): boolean;
  addTag?(tag: string): unknown;
  removeTag?(tag: string): unknown;
  readonly components: {
    inventoryitem: { readonly owner: PerishableOwner | null; readonly slot: PerishableSlot | null };
    stackable?: { stacksize: number };
  };
  readonly transform?: { readonly position: { readonly x: number; readonly y: number; readonly z: number } };
  PushEvent(name: string, data: unknown): void;
  remove?(): unknown;
}

/** The replacement SpawnPrefab made: an inst placed where the perished one was. */
export interface PerishReplacement {
  readonly components: { stackable?: { stacksize: number } };
  readonly transform: { setPosition(x: number, y: number, z: number): void };
  PushEvent(name: string, data?: unknown): void;
}

/** inventoryitem.owner, whose preserver or fridge tags slow perishing. */
export interface PerishableOwner {
  hasTag(tag: string): boolean;
  readonly components?: { readonly preserver?: { GetPerishRateMultiplier(item: object): number } };
}
/** The holder's slot of the inst: holder:GiveItem(goop, slot) after the perished inst leaves it. */
export interface PerishableSlot {
  replace(prefab: string): boolean;
}

/** The world owns temperature integration; entities only sample cumulative ticks. */
export interface PerishWorld {
  readonly perishClock: PerishClock;
  /** SpawnPrefab of onperishreplacement; without it a perished inst outside any holder stays where it is. */
  SpawnPrefab?(prefab: string): PerishReplacement | undefined;
}

const STOPPED = Object.freeze({ status: 'stopped' as const });
const PERISHED: PerishTimer = Object.freeze({ status: 'perished' });

function perishPercent(perishtime: number | undefined, timer: PerishTimer): number | undefined {
  if (perishtime === undefined || timer.status === 'stopped') {
    return undefined;
  }
  if (timer.status === 'perished' || perishtime <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(1, timer.remainingSeconds / perishtime));
}

const PERISH_STAGES: readonly PerishStage[] = ['fresh', 'stale', 'spoiled'];

function perishStage(percent: number | undefined): PerishStage | undefined {
  return percent === undefined
    ? undefined
    : percent >= PERISH_FRESH
      ? 'fresh'
      : percent > PERISH_STALE
        ? 'stale'
        : 'spoiled';
}

/** Lua 1-25: `local function onpercent`, the setter of perishtime and perishremainingtime. */
function onpercent(inst: PerishableInst, percent: number | undefined): void {
  const stage = perishStage(percent);
  if (stage === undefined || inst.hasTag?.(stage)) {
    return;
  }
  for (const other of PERISH_STAGES) {
    if (other !== stage) {
      inst.removeTag?.(other);
    }
  }
  inst.addTag?.(stage);
  // Not ported (Lua 9, 17, 24): inst:PushEvent("forceperishchange"); the spoilage icons follow `percent` themselves.
}

/** components/perishable.lua; elapsed time settles every 10 game seconds. */
export class Perishable {
  private readonly perishTimeState = createSignal<number | undefined>(undefined);
  private readonly timerState = createSignal<PerishTimer>(STOPPED);
  readonly perishtime = readonlySignal(this.perishTimeState);
  readonly timer = readonlySignal(this.timerState);
  private readonly updateTaskState = createSignal<ComponentTimer | undefined>(undefined);
  private readonly updateTimerMemo = createMemo(
    (): TimerSnapshot => this.updateTaskState.get()?.snapshot.get() ?? STOPPED,
  );
  readonly updateTimer = readonlySignal(this.updateTimerMemo);
  /** undefined without a perish time, so presentations hide the spoilage meter. */
  readonly percent: ReadonlySignal<number | undefined>;
  readonly stage: ReadonlySignal<PerishStage | undefined>;
  onperishreplacement?: string;
  perishfn?: (inst: PerishableInst) => void;
  /** Lua 134: being wet does not speed up the perishing. */
  ignorewentness = false;
  /** perishable.lua SetLocalMultiplier, evaluated at each settlement so holder changes take effect. */
  localMultiplier?: () => number;
  /** perishable.lua Update: with no owner, a caged occupant uses occupier:GetOwner() (a "cage", PERISH_CAGE_MULT). */
  occupierCage?: () => boolean;
  private readonly percentMemo;
  private readonly stageMemo;
  private readonly inst: PerishableInst;
  private readonly wet: ReadonlySignal<boolean>;
  private readonly stopWatchingWet: () => void;
  /** Wetness in effect at lastTick, rather than the already changed source value. */
  private settledWet: boolean;
  private get updateTask(): ComponentTimer | undefined {
    return this.updateTaskState.value;
  }
  private world?: PerishWorld;
  private lastTick: PerishTick = Object.freeze({ time: 0, total: 0 });
  private disposed = false;

  constructor(inst: PerishableInst, wet: ReadonlySignal<boolean>, world?: PerishWorld) {
    this.inst = inst;
    let stop!: () => void;
    this.wet = watchSignal(wet, cleanup => {
      stop = cleanup;
    });
    this.stopWatchingWet = stop;
    this.settledWet = this.wet.value;
    this.percentMemo = createMemo(() => perishPercent(this.perishTimeState.get(), this.timerState.get()));
    this.stageMemo = createMemo(() => perishStage(this.percentMemo.get()));
    this.percent = readonlySignal(this.percentMemo);
    this.stage = readonlySignal(this.stageMemo);
    createEffect(() => {
      this.setWetness(this.wet.get());
    });
    if (world) {
      this.BindWorld(world);
    }
  }

  /** perishremainingtime with its task; the property setter runs onpercent. */
  private setTimer(timer: PerishTimer): void {
    this.timerState.set(timer);
    onpercent(this.inst, perishPercent(this.perishTimeState.value, timer));
  }

  /** Lua 56-58. */
  OnRemoveEntity(): void {
    this.dispose();
  }

  /** Lua 50-54. */
  OnRemoveFromEntity(): void {
    this.dispose();
    for (const stage of PERISH_STAGES) {
      this.inst.removeTag?.(stage);
    }
  }

  IsFresh(): boolean {
    return this.stage.value === 'fresh';
  }
  IsStale(): boolean {
    return this.stage.value === 'stale';
  }
  IsSpoiled(): boolean {
    return this.stage.value === 'spoiled';
  }
  IsPerishing(): boolean {
    return this.timerState.value.status === 'perishing';
  }
  GetPercent(): number {
    return this.percentMemo.value ?? 0;
  }

  /** perishremainingtime: undefined before SetPerishTime. */
  get perishremainingtime(): number | undefined {
    const timer = this.timerState.value;
    return timer.status === 'stopped' ? undefined : timer.status === 'perished' ? 0 : timer.remainingSeconds;
  }

  /** Lua 168-178. `percent` publishes the perishchange. */
  Dilute(number: number, timeleft: number): void {
    if (
      // Lua 169: self.inst.components.stackable
      this.inst.components.stackable !== undefined
    ) {
      this.flush();
      // Lua 171: local perishtime = self.perishremainingtime or self.perishtime
      const perishtime = this.perishremainingtime ?? this.perishtime.value;
      if (
        // Lua 170: self.perishremainingtime or self.perishtime
        perishtime !== undefined
      ) {
        // Lua 172: self.perishremainingtime = (self.inst.components.stackable.stacksize * perishtime + number * timeleft) / ( number + self.inst.components.stackable.stacksize )
        const stacksize = this.inst.components.stackable.stacksize;
        this.SetPercent((stacksize * perishtime + number * timeleft) / (number + stacksize) / this.perishtime.value!);
      }
      // Not ported (Lua 173-175): an item without a perish time has no percent to show the time left against.
      //   else self.perishremainingtime = timeleft end
    }
  }

  SetPerishTime(time: number): void {
    if (!Number.isFinite(time) || time <= 0) {
      throw new RangeError('Invalid perish time');
    }
    this.flush();
    const status = this.timerState.value.status;
    if (this.disposed || this.inst.isRemoved || status === 'perished') {
      return;
    }
    batch(() => {
      this.perishTimeState.set(time);
      this.setTimer(Object.freeze({ status: status === 'perishing' ? 'perishing' : 'paused', remainingSeconds: time }));
    });
    if (status === 'perishing') {
      this.updateTask?.start(UPDATE_PERIOD);
    }
  }

  SetPercent(percent: number): void {
    const currentPerishTime = this.perishTimeState.value;
    if (currentPerishTime === undefined || !Number.isFinite(percent)) {
      return;
    }
    const clamped = Math.max(0, Math.min(1, percent));
    const currentTimer = this.timerState.value;
    if (this.disposed || this.inst.isRemoved || currentTimer.status === 'perished') {
      return;
    }
    // Store commits re-apply snapshots: a no-op must retain the pending batch.
    // Read authoritative time because derived percent may be pending in an outer batch.
    if (currentTimer.status !== 'stopped' && currentTimer.remainingSeconds / currentPerishTime === clamped) {
      return;
    }
    this.flush();
    const perishtime = this.perishTimeState.value!;
    const timer = this.timerState.value;
    if (this.disposed || this.inst.isRemoved || timer.status === 'perished') {
      return;
    }
    const remainingSeconds = clamped * perishtime;
    if (timer.status !== 'stopped' && timer.remainingSeconds / perishtime === clamped) {
      return;
    }
    this.setTimer(
      Object.freeze({
        status: timer.status === 'perishing' ? 'perishing' : 'paused',
        remainingSeconds,
      }),
    );
    if (timer.status === 'perishing') {
      this.updateTask?.start(UPDATE_PERIOD);
    }
  }

  StartPerishing(): void {
    if (this.disposed || this.inst.isRemoved) {
      return;
    }
    // Rebase while paused so restarting never charges time spent stopped.
    this.flush();
    const timer = this.timerState.value;
    if (timer.status === 'paused' || timer.status === 'perishing') {
      this.setTimer(Object.freeze({ status: 'perishing', remainingSeconds: timer.remainingSeconds }));
      this.updateTask?.start(UPDATE_PERIOD);
    }
  }

  StopPerishing(): void {
    this.flush();
    this.updateTask?.stop();
    const timer = this.timerState.value;
    if (timer.status === 'perishing') {
      this.setTimer(Object.freeze({ status: 'paused', remainingSeconds: timer.remainingSeconds }));
    }
  }

  /** perishable.lua OnSave: perishremainingtime, and `paused` while no update task runs. */
  OnSave(): { time: number; paused?: true } | undefined {
    this.flush();
    const timer = this.timerState.value;
    if (timer.status === 'perishing') {
      return { time: timer.remainingSeconds };
    }
    if (timer.status === 'paused') {
      return { time: timer.remainingSeconds, paused: true };
    }
    return undefined;
  }

  /** perishable.lua OnLoad: perishremainingtime, then StopPerishing when it was paused, else StartPerishing. */
  OnLoad(data: { time?: number; paused?: true } | undefined): void {
    if (!data || this.disposed || this.inst.isRemoved || this.perishTimeState.value === undefined) {
      return;
    }
    if (data.time !== undefined) {
      if (!Number.isFinite(data.time) || data.time < 0) {
        throw new RangeError('Invalid perish time');
      }
      this.flush();
      this.setTimer(Object.freeze({ status: 'paused', remainingSeconds: data.time }));
    }
    if (data.paused) {
      this.StopPerishing();
    } else if (data.time !== undefined) {
      this.StartPerishing();
    }
  }

  /** Settle a partial period before saving, transferring, eating or changing the timer. */
  flush(): void {
    if (this.disposed || this.inst.isRemoved || !this.world) {
      return;
    }
    this.Update(this.world.perishClock.GetTick(Math.max(this.lastTick.time, GetTime())));
  }

  /** Normal settlement, wake-up and future morning snapshots all consume the same prefix difference. */
  Update(tick: PerishTick): void {
    if (this.disposed || this.inst.isRemoved) {
      return;
    }
    if (
      !Number.isFinite(tick.time) ||
      !Number.isFinite(tick.total) ||
      tick.time < this.lastTick.time ||
      tick.total < this.lastTick.total
    ) {
      throw new RangeError('Perish ticks must be finite and monotonic');
    }
    const owner = this.inst.components.inventoryitem.owner;
    const frozen = this.inst.hasTag?.('frozen') === true;
    const refrigeratedFrozen =
      frozen &&
      !owner?.components?.preserver &&
      owner?.hasTag('fridge') === true &&
      !owner.hasTag('nocool') &&
      !owner.hasTag('lowcool');
    const frozenClock = frozen ? this.world?.perishClock.GetFrozenTick?.bind(this.world.perishClock) : undefined;
    const accumulatedPerish = refrigeratedFrozen
      ? 0
      : frozenClock
        ? frozenClock(tick.time).total - frozenClock(this.lastTick.time).total
        : tick.total - this.lastTick.total;
    // Advance before callbacks: a perish event can remove or transfer this entity and flush again.
    this.lastTick = Object.freeze({ time: tick.time, total: tick.total });
    const timer = this.timerState.value,
      perishtime = this.perishTimeState.value;
    if (timer.status !== 'perishing' || perishtime === undefined || this.inst.isRemoved) {
      return;
    }
    if (accumulatedPerish === 0 && timer.remainingSeconds > 0) {
      return;
    }
    this.updateRemainingTime(timer.remainingSeconds, perishtime, accumulatedPerish);
  }

  /** perishable.lua:253. Spoil the time spent in a trap after placing the released item. */
  LongUpdate(dt: number): void {
    const timer = this.timerState.value;
    const perishtime = this.perishTimeState.value;
    if (timer.status === 'perishing' && perishtime !== undefined && !this.inst.isRemoved) {
      this.updateRemainingTime(timer.remainingSeconds, perishtime, dt);
    }
  }

  private updateRemainingTime(remaining: number, perishtime: number, accumulatedPerish: number): void {
    const remainingSeconds = Math.min(perishtime, remaining - accumulatedPerish * this.rateModifier());
    if (remainingSeconds > 0) {
      this.setTimer(Object.freeze({ status: 'perishing', remainingSeconds }));
      return;
    }
    this.Perish();
  }

  Perish(): void {
    this.updateTask?.stop();
    this.setTimer(PERISHED);
    this.perishfn?.(this.inst);
    if (this.inst.isRemoved) {
      return;
    }
    this.inst.PushEvent('perished', undefined);
    const slot = this.inst.components.inventoryitem.slot,
      replacement = this.onperishreplacement;
    if (this.inst.isRemoved || replacement === undefined) {
      return;
    }
    // Holders give the replacement to the perished inst's slot.
    if (slot) {
      slot.replace(replacement);
      return;
    }
    // Otherwise SpawnPrefab(onperishreplacement) takes its place with its stack size, and the inst is removed.
    const goop = this.world?.SpawnPrefab?.(replacement);
    if (!goop) {
      return;
    }
    const stackable = this.inst.components.stackable;
    if (goop.components.stackable && stackable) {
      goop.components.stackable.stacksize = stackable.stacksize;
    }
    const position = this.inst.transform?.position;
    if (position) {
      goop.transform.setPosition(position.x, position.y, position.z);
    }
    this.inst.remove?.();
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.flush();
    this.disposed = true;
    this.stopWatchingWet();
    this.updateTask?.stop();
    this.updateTimerMemo.dispose();
    this.world = undefined;
    this.percentMemo.dispose();
    this.stageMemo.dispose();
  }

  /** Bind at creation/restoration, before the first world frame; preserve state when changing worlds. */
  BindWorld(world: PerishWorld): void {
    if (this.disposed || this.inst.isRemoved || world.perishClock === this.world?.perishClock) {
      return;
    }
    this.flush();
    if (this.inst.isRemoved || this.disposed) {
      return;
    }
    const remaining = this.updateTask?.remainingSeconds ?? UPDATE_PERIOD;
    this.updateTask?.stop();
    this.world = world;
    this.lastTick = world.perishClock.GetTick(GetTime());
    const task = new ComponentTimer(() => {
      // Callbacks sample their deadline, including transfers and removals during a long-frame catch-up.
      if (GetTime() >= this.lastTick.time) {
        this.Update(world.perishClock.GetTick(GetTime()));
      }
      if (!this.disposed && !this.inst.isRemoved && this.updateTask === task && this.IsPerishing()) {
        task.start(UPDATE_PERIOD);
      }
    });
    this.updateTaskState.set(task);
    if (this.IsPerishing()) {
      task.start(remaining);
    }
  }

  private setWetness(wet: boolean): void {
    if (this.disposed || this.inst.isRemoved || wet === this.settledWet) {
      return;
    }
    this.flush();
    this.settledWet = wet;
  }

  private rateModifier(): number {
    const owner = this.inst.components.inventoryitem.owner;
    // perishable.lua 79-83: the owner's preserver comes before its fridge tag.
    const preserver = owner?.components?.preserver;
    let modifier = preserver
      ? preserver.GetPerishRateMultiplier(this.inst)
      : owner?.hasTag('fridge')
        ? PERISH_FRIDGE_MULT
        : owner
          ? 1
          : this.occupierCage?.()
            ? PERISH_CAGE_MULT
            : PERISH_GROUND_MULT;
    if (this.settledWet && !this.ignorewentness) {
      modifier *= PERISH_WET_MULT;
    }
    return modifier * PERISH_GLOBAL_MULT * (this.localMultiplier?.() ?? 1);
  }
}
