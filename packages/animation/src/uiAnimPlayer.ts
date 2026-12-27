import { createSignal, readonlySignal } from '@dontstarve-web/signals';
import type { Animation } from './animationAssets';
import { canonicalFrames, percentFrame, requireAnimation, type UiAnimAsset } from './uiAnim';

/** One clip of a UIAnim's queue. */
export interface UiAnimClip {
  readonly name: string;
  readonly loop: boolean;
  /** AnimState:SetPercent: a held pose, which time does not advance. */
  readonly percent?: number;
  /** AnimState:SetTime: seconds into the clip it starts at. */
  readonly time?: number;
  /** "animover" of a clip that does not repeat. */
  readonly complete?: () => void;
}

/** PlayAnimation writes a new clip; PushAnimation keeps the clip and extends its queue. */
export interface UiAnimPlayback {
  readonly clip: UiAnimClip;
  readonly queue: readonly UiAnimClip[];
}

/** The drawn animation and frame. */
export interface UiAnimPicture {
  readonly animation: Animation;
  readonly frame: number;
}

function clipLength(animation: Animation): number {
  return (animation.frames.length / animation.frameRate) * 1000;
}

/**
 * Plays one UIAnim's declared clips. A looping clip repeats only while it is the last queued, and a finished queue
 * holds its last frame. Elapsed time is a plain field: `picture` is written only when the drawn picture changes, so
 * advancing within a frame, or between identical frames, notifies nobody.
 */
export class UiAnimPlayer {
  private asset: UiAnimAsset;
  private readonly pictureState = createSignal<UiAnimPicture | undefined>(undefined);
  readonly picture = readonlySignal(this.pictureState);
  private playback?: UiAnimPlayback;
  private steps: readonly UiAnimClip[] = [];
  private index = 0;
  /** Milliseconds into the current clip. */
  private elapsed = 0;
  private over = true;

  constructor(asset: UiAnimAsset) {
    this.asset = asset;
  }

  /** AnimState:GetCurrentAnimationFrame */
  get frame(): number {
    const step = this.steps[this.index];
    if (!step) {
      return 0;
    }
    const animation = requireAnimation(this.asset, step.name);
    if (step.percent !== undefined) {
      return percentFrame(animation, step.percent);
    }
    return Math.min(animation.frames.length - 1, Math.floor((this.elapsed * animation.frameRate) / 1000));
  }

  /** AnimState:IsCurrentAnimation(name): the clip of the queue being drawn. */
  get current(): string | undefined {
    return this.steps[this.index]?.name;
  }

  /** AnimState:AnimDone(): the last queued clip has ended; a looping last clip never ends. */
  get done(): boolean {
    return this.over;
  }

  /**
   * AnimState:SetBank / SetBuild of a playing UIAnim: the queue and its time carry over to the new art, as the engine
   * keeps playing the clip of the same name.
   */
  setArt(asset: UiAnimAsset): void {
    this.asset = asset;
    this.publish();
  }

  /** Whether `clip` started the playback this player is on. */
  isPlaying(clip: UiAnimClip): boolean {
    return this.playback?.clip === clip;
  }

  set(playback: UiAnimPlayback | undefined): void {
    const pushed = playback !== undefined && playback.clip === this.playback?.clip;
    this.playback = playback;
    this.steps = playback ? [playback.clip, ...playback.queue] : [];
    if (!pushed) {
      this.index = 0;
      this.elapsed = (playback?.clip.time ?? 0) * 1000;
      this.over = this.steps.length === 0;
    } else if (this.over && this.index < this.steps.length - 1) {
      // PushAnimation on a finished queue plays the pushed clip at once.
      this.index++;
      this.elapsed = 0;
      this.over = false;
    }
    this.publish();
  }

  /** Advances by `dt` milliseconds, then reports the clips that ended. */
  update(dt: number): void {
    if (this.over || this.steps[this.index].percent !== undefined) {
      return;
    }
    this.elapsed += dt;
    const ended: UiAnimClip[] = [];
    for (;;) {
      const step = this.steps[this.index];
      const length = clipLength(requireAnimation(this.asset, step.name));
      if (this.elapsed < length) {
        break;
      }
      const last = this.index === this.steps.length - 1;
      if (last && step.loop) {
        this.elapsed %= length;
        break;
      }
      ended.push(step);
      if (last) {
        this.over = true;
        break;
      }
      this.index++;
      this.elapsed -= length;
    }
    this.publish();
    for (const step of ended) {
      step.complete?.();
    }
  }

  private publish(): void {
    const step = this.steps[this.index];
    if (!step) {
      this.pictureState.set(undefined);
      return;
    }
    const animation = requireAnimation(this.asset, step.name);
    const frame = canonicalFrames(animation)[this.frame];
    const drawn = this.pictureState.value;
    if (drawn?.animation !== animation || drawn.frame !== frame) {
      this.pictureState.set({ animation, frame });
    }
  }
}
