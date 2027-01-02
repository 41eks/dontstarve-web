import { createMemo } from '../../signals/src';
import { GetTime, scheduler } from './gameTimeScheduler';
import { ComponentTimer } from './timer';

/** What ErodeAway reads on its inst besides the erosion: the shadow it switches off. */
export interface ErodingInst {
  readonly DynamicShadow?: { Enable(enabled: boolean): void };
}

/** simutil.lua ErodeAway: interpolate erosion for one game second, then remove through the scheduler. */
export class ErodeAway {
  private readonly delayTask: ComponentTimer;
  private readonly erodeTask: ComponentTimer;
  readonly delay;
  readonly timer;
  readonly active;
  private readonly setErosion: (amount: number) => void;
  private readonly tickTime?: number;
  private readonly inst?: ErodingInst;
  private stopTick?: () => void;

  /**
   * With `tickTime`, the erosion advances on the scheduler as ErodeAway's thread does, yielding once per
   * TheSim:GetTickTime(); without it, the owner samples `update()` itself.
   */
  constructor(setErosion: (amount: number) => void, remove: () => void, tickTime?: number, inst?: ErodingInst) {
    this.setErosion = setErosion;
    this.tickTime = tickTime;
    this.inst = inst;
    this.erodeTask = new ComponentTimer(remove);
    this.delayTask = new ComponentTimer(() => this.erode());
    this.delay = this.delayTask.snapshot;
    this.timer = this.erodeTask.snapshot;
    this.active = createMemo(() => this.delay.get().status !== 'stopped' || this.timer.get().status !== 'stopped');
  }

  start(delay = 0): void {
    if (delay > 0) {
      this.delayTask.start(delay);
    } else {
      this.erode();
    }
  }

  private erode(): void {
    this.inst?.DynamicShadow?.Enable(false);
    this.erodeTask.start(1);
    if (this.tickTime) {
      this.tick();
    }
  }

  /** Presentation interpolation samples the deadline; completion never depends on rendering. */
  update(): void {
    const timer = this.timer.value;
    if (timer.status === 'scheduled') {
      this.setErosion(Math.max(0, Math.min(1, 1 - (timer.endTime - GetTime()))));
    }
  }

  private tick(): void {
    this.stopTick = undefined;
    if (this.timer.value.status !== 'scheduled') {
      return;
    }
    this.update();
    this.stopTick = scheduler.schedule(this.tickTime!, () => this.tick());
  }

  dispose(): void {
    this.stopTick?.();
    this.stopTick = undefined;
    this.delayTask.stop();
    this.erodeTask.stop();
    this.active.dispose();
  }
}
