import type { LuaFn } from './luaFn';
import type { GameTimeScheduler } from './gameTimeScheduler';
import { ComponentTimer } from './timer';

export type MultColour = readonly [number, number, number, number];

export interface ColourTween {
  readonly from: MultColour;
  readonly to: MultColour;
  readonly start: number;
  readonly duration: number;
  readonly now: () => number;
}

interface ColourTweenerInst {
  PushEvent(name: string): void;
  readonly sprite: {
    getMultColour(): MultColour;
    setMultColour(colour: MultColour): void;
    setColourTween(tween: ColourTween | undefined): void;
  };
}

export function sampleColourTween({ from, to, start, duration, now }: ColourTween): MultColour {
  const progress = Math.max(0, Math.min(1, (now() - start) / duration));
  return [
    from[0] + (to[0] - from[0]) * progress,
    from[1] + (to[1] - from[1]) * progress,
    from[2] + (to[2] - from[2]) * progress,
    from[3] + (to[3] - from[3]) * progress,
  ];
}

export class ColourTweener<Inst extends ColourTweenerInst = ColourTweenerInst> {
  private readonly timer: ComponentTimer;
  private tween?: ColourTween;
  private callback?: LuaFn<[inst: Inst]>;
  readonly timerState;

  private readonly inst: Inst;
  private readonly scheduler: GameTimeScheduler;
  constructor(inst: Inst, scheduler: GameTimeScheduler) {
    this.inst = inst;
    this.scheduler = scheduler;
    this.timer = new ComponentTimer(scheduler, () => this.EndTween());
    this.timerState = this.timer.snapshot;
  }

  IsTweening(): boolean {
    return this.tween !== undefined;
  }

  StartTween(colour: MultColour, time: number, callback?: LuaFn<[inst: Inst]>): void {
    const tween: ColourTween = {
      from: this.tween && this.tween.duration > 0 ? sampleColourTween(this.tween) : this.inst.sprite.getMultColour(),
      to: colour,
      start: this.scheduler.now,
      duration: time,
      now: () => this.scheduler.now,
    };
    this.tween = tween;
    this.callback = callback;
    this.inst.PushEvent('colourtweener_start');
    if (this.tween !== tween) {
      return;
    }
    if (time > 0) {
      this.timer.start(time);
      this.inst.sprite.setColourTween(tween);
    } else {
      this.EndTween();
    }
  }

  EndTween(): void {
    const tween = this.tween;
    if (!tween) {
      return;
    }
    const callback = this.callback;
    this.tween = undefined;
    this.callback = undefined;
    if (this.timerState.value.status === 'scheduled') {
      this.timer.stop();
    }
    this.inst.sprite.setMultColour(tween.to);
    this.inst.sprite.setColourTween(undefined);
    callback?.(this.inst);
    this.inst.PushEvent('colourtweener_end');
  }

  OnRemoveFromEntity(): void {
    this.timer.stop();
    this.tween = undefined;
    this.callback = undefined;
    this.inst.sprite.setColourTween(undefined);
  }
}
