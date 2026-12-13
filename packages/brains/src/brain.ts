import { BT, type BehaviourContext } from '../../behaviours/src/behaviourtree';
import type { BrainInst } from '../../behaviours/src/types';

/** GetTickTime(): the simulation tick BrainWrangler counts sleeps in. */
const TICK_TIME = 1 / 30;
/** Game time accumulates per frame in floating point: a time within this fraction of a tick counts as that tick. */
const TICK_EPSILON = 1e-6;

/**
 * scripts/brain.lua with BrainWrangler folded in: the owning entity calls `tick(now)` every frame and
 * the brain only updates once the tree's sleep time has elapsed.
 */
export abstract class Brain<Inst extends BehaviourContext = BrainInst> {
  readonly inst: Inst;
  bt?: BT;
  stopped = true;
  paused = false;
  private wakeAt = 0;
  /** brain.lua self.events: AddEventHandler's handlers, which inst:PushEvent reaches. */
  private readonly events = new Map<string, (data: unknown) => void>();

  constructor(inst: Inst) {
    this.inst = inst;
  }

  protected abstract OnStart(): void;
  protected OnInitializationComplete?(): void;
  protected OnStop?(): void;
  protected DoUpdate?(): void;

  protected get context(): BehaviourContext {
    return this.inst;
  }

  /** Brain:AddEventHandler(event, fn). */
  AddEventHandler(event: string, fn: (data: unknown) => void): void {
    this.events.set(event, fn);
  }
  /** Brain:PushEvent: the handler for the event, if any, with the event's data. */
  PushEvent(event: string, data?: unknown): void {
    this.events.get(event)?.(data);
  }

  ForceUpdate(): void {
    this.bt?.ForceUpdate();
    this.wakeAt = 0;
  }

  GetSleepTime(): number | undefined {
    return this.bt ? this.bt.GetSleepTime() : 0;
  }

  /** EntityScript:RestartBrain → Brain:_Start_Internal. */
  Start(): void {
    if (!this.stopped) {
      return;
    }
    this.OnStart();
    this.stopped = false;
    this.wakeAt = 0;
    this.OnInitializationComplete?.();
  }

  Stop(): void {
    if (this.stopped) {
      return;
    }
    this.OnStop?.();
    this.bt?.Stop();
    this.stopped = true;
  }

  Pause(): void {
    this.paused = true;
  }
  Resume(): void {
    this.paused = false;
  }

  OnUpdate(): void {
    this.DoUpdate?.();
    this.bt?.Update();
  }

  /** BrainManager:Update for one instance: wake up once the previous sleep time has passed. */
  tick(now: number): void {
    if (this.stopped || this.paused || now < this.wakeAt - TICK_EPSILON * TICK_TIME) {
      return;
    }
    this.OnUpdate();
    const sleep = this.GetSleepTime();
    // No sleep time means the tree hibernates until something forces an update. BrainWrangler:Sleep wakes the brain on
    // tick math.floor(GetTick() + time_to_wait / GetTickTime()): the start of the tick the sleep ends in.
    this.wakeAt = sleep === undefined ? Infinity : Math.floor((now + sleep) / TICK_TIME + TICK_EPSILON) * TICK_TIME;
  }
}
