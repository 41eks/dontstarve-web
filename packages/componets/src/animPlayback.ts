import { AnimationPlayback, type PlaybackClip } from '../../animation/src/animationPlayback';
import { createSignal, readonlySignal } from '../../signals/src';
import { ComponentTimer } from './timer';

/**
 * The clip queue of the engine's AnimState on the game clock: which clip plays, and its animover and animqueueover,
 * whether or not the art is drawn. It declares no art; `inst.AnimState` (InstanceAnimState) does and drives this through
 * BindPlayback.
 */
export class AnimPlayback {
  /** The current clip; its name is empty until the first PlayAnimation. */
  private readonly state = createSignal({ name: '', loop: false, revision: 0 });
  readonly animation = readonlySignal(this.state);
  private readonly task: ComponentTimer;
  readonly timer;
  private readonly playback: AnimationPlayback<PlaybackClip>;
  private completeTask?: () => void;
  private lengths: ReadonlyMap<string, number>;
  /** Each clip's anim.bin frame rate, for GetCurrentAnimationFrame. */
  private frameRates?: ReadonlyMap<string, number>;

  constructor(
    lengths: ReadonlyMap<string, number>,
    event: (name: string) => void,
    frameRates?: ReadonlyMap<string, number>,
  ) {
    this.lengths = lengths;
    this.frameRates = frameRates;
    this.task = new ComponentTimer(() => {
      const complete = this.completeTask;
      this.completeTask = undefined;
      complete?.();
    });
    this.timer = this.task.snapshot;
    this.playback = new AnimationPlayback(
      clip => {
        const length = this.lengths.get(clip.name);
        if (length === undefined || length <= 0) {
          throw new Error(`Missing animation ${clip.name}`);
        }
        this.state.set({ name: clip.name, loop: clip.loop === true, revision: this.state.value.revision + 1 });
        return length;
      },
      (seconds, complete) => {
        this.completeTask = complete;
        this.task.start(seconds);
        return () => {
          this.task.stop();
          if (this.completeTask === complete) {
            this.completeTask = undefined;
          }
        };
      },
    );
    this.playback.on('animover', () => event('animover'));
    this.playback.on('animqueueover', () => event('animqueueover'));
  }
  /**
   * AnimState:SetBank to a bank whose clips have other lengths: every clip started from now on takes its length and
   * frame rate from these. The clip already playing keeps its scheduled end.
   */
  SetTimings(lengths: ReadonlyMap<string, number>, frameRates?: ReadonlyMap<string, number>): void {
    this.lengths = lengths;
    this.frameRates = frameRates;
  }
  /** The current clip's length in seconds; 0 before the first clip. */
  get length(): number {
    return this.lengths.get(this.state.value.name) ?? 0;
  }
  /** AnimState:GetCurrentAnimationTime, in seconds on the logical playback clock. */
  GetCurrentAnimationTime(): number {
    return Math.max(0, this.length - (this.task.remainingSeconds ?? 0));
  }
  /** AnimState:GetCurrentAnimationFrame(): the frame index of the current clip on the logical playback clock. */
  GetCurrentAnimationFrame(): number {
    const name = this.state.value.name;
    if (!name) {
      return 0;
    }
    const frameRate = this.frameRates?.get(name);
    if (frameRate === undefined) {
      throw new Error(`Missing frame rate of ${name}`);
    }
    return Math.floor(this.GetCurrentAnimationTime() * frameRate);
  }
  /** AnimState:GetCurrentAnimationNumFrames(): the current clip's anim.bin frame count. */
  GetCurrentAnimationNumFrames(): number {
    const name = this.state.value.name;
    if (!name) {
      return 0;
    }
    const frameRate = this.frameRates?.get(name);
    if (frameRate === undefined) {
      throw new Error(`Missing frame rate of ${name}`);
    }
    return Math.round(this.length * frameRate);
  }
  PlayAnimation(name: string, loop = false): void {
    this.playback.play([{ name, loop }]);
  }
  PushAnimation(name: string, loop = false): void {
    const playing = !this.playback.done;
    this.playback.push([{ name, loop }]);
    const current = this.state.value;
    if (playing && current.loop) {
      this.state.set({ ...current, loop: false });
    }
  }
  /** AnimState:IsCurrentAnimation(name). */
  IsCurrentAnimation(name: string): boolean {
    return this.state.value.name === name;
  }
  /** AnimState:AnimDone(): the current clip has finished and nothing queued follows it. */
  AnimDone(): boolean {
    return this.playback.done && this.playback.queued === 0;
  }
  stop(): void {
    this.playback.stop();
  }
  /** AnimState:SetTime(seconds): the playing clip continues from that point, ending after the rest of its length. */
  SetTime(seconds: number): void {
    const remaining = this.length - seconds,
      status = this.task.snapshot.value.status;
    if (!(remaining > 0)) {
      throw new RangeError(`Invalid time ${seconds} in ${this.state.value.name}`);
    }
    if (status === 'scheduled') {
      this.task.start(remaining);
    } else if (status === 'paused') {
      this.task.restorePaused(remaining);
    }
  }
  /** AnimState:SetFrame(frame): the playing clip continues from that frame. */
  SetFrame(frame: number): void {
    const name = this.state.value.name;
    const frameRate = this.frameRates?.get(name);
    if (frameRate === undefined) {
      throw new Error(`Missing frame rate of ${name}`);
    }
    this.SetTime(frame / frameRate);
  }
  /** Entity sleep: the playing clip keeps its remaining time, as the stategraph that waits for its animover does. */
  pause(): void {
    if (this.task.snapshot.value.status === 'scheduled') {
      this.task.pause();
    }
  }
  resume(): void {
    if (this.task.snapshot.value.status === 'paused') {
      this.task.start(this.task.remainingSeconds!);
    }
  }
  dispose(): void {
    this.stop();
  }
}
