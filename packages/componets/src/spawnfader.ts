import type { UpdatingComponent } from '../../prefab/src/update';

const FRAMES = 1 / 30;

/** What spawnfader.lua reaches on its inst. */
export interface SpawnFaderInst {
  readonly AnimState: { OverrideMultColour(r: number, g: number, b: number, a: number): void };
  /** Lua's entities drawn with their owner. */
  readonly highlightchildren?: readonly SpawnFaderInst[];
  addTag(tag: string): void;
  removeTag(tag: string): void;
  PushEvent(name: 'spawnfaderin' | 'spawnfaderout'): void;
  StartUpdatingComponent(cmp: UpdatingComponent): void;
  StopUpdatingComponent(cmp: UpdatingComponent): void;
}

/**
 * components/spawnfader.lua: fades its inst in or out over a second, and leaves it unclickable while it fades. Not
 * ported (Lua 1-14, 20-21, 25-36): the net variables and OnFadeDirty / OnDeath, which only remote clients run.
 */
export class SpawnFader implements UpdatingComponent {
  private readonly inst: SpawnFaderInst;
  private fadeout = false;
  fadeval = 0;
  updating = false;

  constructor(inst: SpawnFaderInst) {
    this.inst = inst;
  }

  // Lua 38-54
  FadeIn(): void {
    this.fade(false);
  }

  // Lua 56-72
  FadeOut(): void {
    this.fade(true);
  }

  /** FadeIn and FadeOut differ only in _fadeout. */
  private fade(fadeout: boolean): void {
    this.fadeout = fadeout;
    this.fadeval = 1;
    if (!this.updating) {
      this.updating = true;
      this.inst.StartUpdatingComponent(this);
      this.inst.addTag('NOCLICK');
      this.OnUpdate(FRAMES);
    }
  }

  // Lua 74-79
  Cancel(): void {
    if (this.updating) {
      this.fadeval = 0;
      this.OnUpdate(FRAMES);
    }
  }

  // Lua 81-119
  OnUpdate(dt: number): void {
    this.fadeval = Math.max(0, this.fadeval - dt);

    const fadingout = this.fadeout;
    let k: number;
    if (fadingout) {
      k = 1 - this.fadeval;
      k = 1 - k * k;
    } else {
      k = 1 - this.fadeval * this.fadeval;
    }

    this.inst.AnimState.OverrideMultColour(1, 1, 1, k);

    if (this.inst.highlightchildren !== undefined) {
      for (const child of this.inst.highlightchildren) {
        child.AnimState.OverrideMultColour(1, 1, 1, k);
      }
    }

    if (this.fadeval <= 0) {
      this.updating = false;
      this.inst.StopUpdatingComponent(this);
      if (fadingout) {
        this.inst.PushEvent('spawnfaderout');
      } else {
        this.inst.removeTag('NOCLICK');
        this.inst.PushEvent('spawnfaderin');
      }
    }
  }
}
