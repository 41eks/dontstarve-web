import { batch, createEffect, createSignal, readonlySignal, watchSignal, type ReadonlySignal } from '../../signals/src';
import { ComponentTimer } from './timer';

export interface WitherableSave {
  withered?: boolean;
  restoreCycles?: number;
  delaySeconds?: number;
  taskSeconds?: number;
  protectSeconds?: number;
}
export interface WitherablePickable {
  cycles_left: number | undefined;
  IsBarren(): boolean;
  MakeBarren(): void;
  MakeEmpty(): void;
}
/** The crop witherable.lua's DoCropWither withers: inst.components.crop. */
export interface WitherableCrop {
  MakeWithered(): void;
}
/** What witherable reads from its inst: tags, and the crop a crop branch withers. */
export interface WitherableInst {
  addTag(tag: string): void;
  removeTag(tag: string): void;
  readonly components?: { readonly crop?: WitherableCrop; readonly rainimmunity?: unknown };
}

/**
 * witherable.lua's crop and pickable branches: discrete checks, rain, fertilizer protection and save/load. A crop
 * (inst.components.crop) withers for good: CanRejuvenate is false for it.
 */
export class Witherable {
  private readonly withered = createSignal(false);
  private enabled = true;
  private removed = false;
  private restoreCycles?: number;
  private readonly task: ComponentTimer;
  private readonly delay: ComponentTimer;
  private readonly protection: ComponentTimer;
  private readonly cleanups: (() => void)[] = [];
  private readonly rain?: ReadonlySignal<'none' | 'rain' | 'snow'>;
  private readonly witherTemp: number;
  private readonly rejuvenateTemp: number;
  readonly state;

  private readonly inst: WitherableInst;
  /** inst.components.pickable; a crop has none. */
  private readonly pickable: WitherablePickable | undefined;
  private readonly temperature: () => number;
  private readonly random: () => number;
  constructor(
    inst: WitherableInst,
    pickable: WitherablePickable | undefined,
    temperature: () => number,
    rain?: ReadonlySignal<'none' | 'rain' | 'snow'>,
    saved?: WitherableSave,
    protectedCycles?: number,
    random = Math.random,
  ) {
    this.inst = inst;
    this.pickable = pickable;
    this.temperature = temperature;
    this.random = random;
    inst.addTag('witherable');
    this.witherTemp = 70 + Math.floor(random() * 25);
    this.rejuvenateTemp = 45 + Math.floor(random() * 11);
    this.task = new ComponentTimer(() => this.check());
    this.delay = new ComponentTimer(() => this.Start());
    this.protection = new ComponentTimer(() => {});
    this.state = Object.freeze({
      withered: readonlySignal(this.withered),
      timer: this.task.snapshot,
      delayTimer: this.delay.snapshot,
      protectionTimer: this.protection.snapshot,
    });
    this.rain = rain && watchSignal(rain, cleanup => this.cleanups.push(cleanup));
    this.restoreCycles = saved?.restoreCycles;
    if (saved?.withered) {
      this.withered.set(true);
      inst.addTag('withered');
      // OnLoad: DoCropWither for a crop.
      this.inst.components?.crop?.MakeWithered();
    }
    this.enabled = !(protectedCycles && protectedCycles > 0);
    if (this.enabled) {
      if (saved?.delaySeconds !== undefined) {
        this.delay.start(saved.delaySeconds);
      } else if (saved?.taskSeconds !== undefined) {
        this.task.start(saved.taskSeconds);
      } else {
        this.Start();
      }
    }
    if (saved?.protectSeconds !== undefined) {
      this.Protect(saved.protectSeconds);
    }
    let wasRaining = this.rain?.value === 'rain';
    createEffect(() => {
      const raining = this.rain?.get() === 'rain';
      if (raining && !wasRaining && this.CanRejuvenate() && this.delay.remainingSeconds !== undefined) {
        this.Stop();
        this.Start();
      }
      wasRaining = raining;
    });
  }
  IsWithered(): boolean {
    return this.withered.value;
  }
  /** Lua 187-189 */
  IsProtected(): boolean {
    return this.protection.remainingSeconds !== undefined;
  }
  /** Lua 191-193 */
  CanWither(): boolean {
    return !this.withered.value;
  }
  /** witherable.lua CanRejuvenate: a withered crop stays withered. */
  CanRejuvenate(): boolean {
    return this.withered.value && this.inst.components?.crop === undefined;
  }
  Enable(enable: boolean): void {
    if (this.removed || enable === this.enabled) {
      return;
    }
    this.enabled = enable;
    if (enable) {
      this.Start();
    } else {
      this.Stop();
    }
  }
  Start(): void {
    if (
      this.removed ||
      !this.enabled ||
      this.task.remainingSeconds !== undefined ||
      this.delay.remainingSeconds !== undefined
    ) {
      return;
    }
    if (this.protection.remainingSeconds !== undefined) {
      this.delay.start(this.protection.remainingSeconds);
      return;
    }
    // Start: neither CanWither nor CanRejuvenate (a withered crop) schedules no check.
    if (this.IsWithered() && !this.CanRejuvenate()) {
      return;
    }
    this.task.start(30 + Math.floor(this.random() * 31));
  }
  Protect(seconds: number): void {
    if (this.removed || seconds <= (this.protection.remainingSeconds ?? 0)) {
      return;
    }
    this.protection.start(seconds);
    this.ForceRejuvenate();
    // DelayWither does nothing for a crop that stays withered.
    if (this.enabled && !this.IsWithered() && seconds > (this.delay.remainingSeconds ?? 0)) {
      this.Stop();
      this.delay.start(seconds);
    }
  }
  Stop(): void {
    this.task.stop();
    this.delay.stop();
  }
  /** Lua 71-73: IsExposedToRain. */
  private IsExposedToRain(): boolean {
    return this.rain?.value === 'rain' && this.inst.components?.rainimmunity === undefined;
  }
  private check(): void {
    const raining = this.IsExposedToRain();
    if (this.IsWithered()) {
      if (this.temperature() < this.rejuvenateTemp || raining) {
        this.ForceRejuvenate();
      } else {
        this.Start();
      }
    } else if (this.temperature() > this.witherTemp && !raining) {
      this.ForceWither();
    } else {
      this.Start();
    }
  }
  ForceWither(): void {
    if (this.removed || this.IsWithered()) {
      return;
    }
    this.Stop();
    batch(() => {
      this.withered.set(true);
      this.inst.addTag('withered');
      // WitherHandler: DoCropWither, else DoPickableWither.
      const crop = this.inst.components?.crop;
      if (crop !== undefined) {
        crop.MakeWithered();
      } else if (this.pickable !== undefined) {
        this.restoreCycles = this.pickable.cycles_left;
        if (!this.pickable.IsBarren()) {
          this.pickable.MakeBarren();
        }
      }
    });
    // DelayRejuvenate(TOTAL_DAY_TIME) only acts when CanRejuvenate.
    if (this.enabled && this.CanRejuvenate()) {
      if (!this.IsExposedToRain()) {
        this.delay.start(480);
      } else {
        this.Start();
      }
    }
  }
  ForceRejuvenate(): void {
    if (this.removed || !this.CanRejuvenate()) {
      return;
    }
    this.Stop();
    batch(() => {
      // RejuvenateHandler: DoPickableRejuvenate; without a pickable it only clears withered.
      const pickable = this.pickable;
      if (pickable !== undefined) {
        pickable.cycles_left =
          this.restoreCycles === undefined ? undefined : Math.max(pickable.cycles_left ?? 0, this.restoreCycles);
        this.restoreCycles = undefined;
        // makeemptyfn sees the withered tag during dead_to_empty.
        if (!pickable.IsBarren()) {
          pickable.MakeEmpty();
        }
      }
      this.withered.set(false);
      this.inst.removeTag('withered');
    });
    if (this.enabled && this.pickable !== undefined) {
      this.delay.start(15);
    }
  }
  OnSave(): WitherableSave {
    return this.exportState();
  }

  /** witherable.lua OnLoad: restore the saved checks without recreating this component. */
  OnLoad(saved: WitherableSave): void {
    if (!saved || this.removed) {
      return;
    }
    this.Stop();
    this.protection.stop();
    this.restoreCycles = saved.restoreCycles;
    this.withered.set(saved.withered ?? false);
    if (saved.withered) {
      this.inst.addTag('withered');
      // DoCropWither for a crop.
      this.inst.components?.crop?.MakeWithered();
    } else {
      this.inst.removeTag('withered');
    }
    if (this.enabled) {
      if (saved.delaySeconds !== undefined) {
        this.delay.start(saved.delaySeconds);
      } else if (saved.taskSeconds !== undefined) {
        this.task.start(saved.taskSeconds);
      } else {
        this.Start();
      }
    }
    if (saved.protectSeconds !== undefined) {
      this.Protect(saved.protectSeconds);
    }
  }

  exportState(): WitherableSave {
    return {
      ...(this.IsWithered()
        ? { withered: true, ...(this.restoreCycles === undefined ? {} : { restoreCycles: this.restoreCycles }) }
        : {}),
      ...(this.delay.remainingSeconds === undefined ? {} : { delaySeconds: this.delay.remainingSeconds }),
      ...(this.task.remainingSeconds === undefined ? {} : { taskSeconds: this.task.remainingSeconds }),
      ...(this.protection.remainingSeconds === undefined ? {} : { protectSeconds: this.protection.remainingSeconds }),
    };
  }
  dispose(): void {
    if (this.removed) {
      return;
    }
    this.removed = true;
    this.Stop();
    this.protection.stop();
    this.cleanups.splice(0).forEach(cleanup => cleanup());
    this.inst.removeTag('witherable');
    this.inst.removeTag('withered');
  }
}
