import { AnimState } from '@dontstarve-web/animation/animState';
import { FACING } from '@dontstarve-web/animation/facing';
import type { Rgb } from '@dontstarve-web/animation/uiAnim';
import type { UiAnimClip, UiAnimPlayback } from '@dontstarve-web/animation/uiAnimPlayer';
import { createSignal, readonlySignal, type ReadonlySignal, type Signal } from '@dontstarve-web/signals';

/** The bank, build and facing a UIAnim names; UiDisplay loads them from `animRoot`. */
export interface UiArchiveArtJson {
  readonly animRoot: string;
  /** The archives whose anim.bin the bank's clips are found in, as AnimState:PlayAnimation searches them. */
  readonly animationArchives: readonly string[];
  readonly bank?: string;
  /** The build's archive, such as `accountitem_frame.zip` or `dynamic/wortox_none.zip`. */
  readonly build?: string;
  /** constants.lua FACING_* bits: the clip drawn when the bank holds one for several facings. */
  readonly facing: number;
}

/** How the picture is drawn, apart from the AnimState's overrides and visibility. */
export interface UiArchiveLook {
  readonly visible: boolean;
  readonly tint?: Rgb;
  readonly alpha?: number;
}

/** What the display's player answers about the playing clips. */
export interface UiArchiveProbe {
  readonly current: string | undefined;
  readonly done: boolean;
}

/**
 * A UIAnim widget's AnimState when it names its art, as widgets/uianim.lua's does: SetBank and SetBuild pick archives,
 * and the inherited AnimState declares symbol overrides, override builds and hidden layers and symbols by name. The
 * widget never loads art, handles time or draws; UiDisplay follows these signals, loads what they name and plays the
 * clips.
 */
export class UiArchiveAnimState extends AnimState {
  private readonly artState: Signal<UiArchiveArtJson>;
  readonly art: ReadonlySignal<UiArchiveArtJson>;
  private readonly playbackState = createSignal<UiAnimPlayback | undefined>(undefined);
  readonly playback = readonlySignal(this.playbackState);
  private readonly lookState = createSignal<UiArchiveLook>({ visible: true });
  readonly look = readonlySignal(this.lookState);
  private probe?: UiArchiveProbe;
  /** AnimState:Pause: time stops for the clips until Resume, whatever is played meanwhile. */
  paused = false;

  constructor(animRoot: string, animationArchives: readonly string[]) {
    super();
    this.artState = createSignal<UiArchiveArtJson>({ animRoot, animationArchives, facing: FACING.DOWN });
    this.art = readonlySignal(this.artState);
  }

  private setArt(patch: Partial<UiArchiveArtJson>): void {
    this.artState.set({ ...this.artState.value, ...patch });
  }

  /** AnimState:SetBank(bank) */
  SetBank(bank: string): void {
    if (bank !== this.artState.value.bank) {
      this.setArt({ bank });
    }
  }

  /** AnimState:SetBuild(build): `build` is the build's name, whose archive is `<build>.zip` unless it is registered. */
  SetBuild(build: string): void {
    const archive = this.buildArchive(build);
    if (archive !== this.artState.value.build) {
      this.setArt({ build: archive });
    }
  }

  /** AnimState:SetSkin(skin, default_build): the build anim/dynamic/<skin>.zip, or the default build without a skin. */
  SetSkin(skin: string, default_build = ''): void {
    const archive = skin ? `dynamic/${skin}.zip` : this.buildArchive(default_build);
    if (archive !== this.artState.value.build) {
      this.setArt({ build: archive });
    }
  }

  private buildArchive(build: string): string {
    return build.endsWith('.zip') ? build : `${build}.zip`;
  }

  /** UIAnim:SetFacing(facing), as a FACING bit. */
  SetFacing(facing: number): void {
    if (facing !== this.artState.value.facing) {
      this.setArt({ facing });
    }
  }

  /** AnimState:PlayAnimation(name, loop) */
  PlayAnimation(name: string, loop = false): void {
    this.playbackState.set({ clip: { name, loop }, queue: [] });
  }

  /** AnimState:PushAnimation(name, loop): the engine loops a pushed clip unless told not to. */
  PushAnimation(name: string, loop = true): void {
    const playback = this.playbackState.value;
    const pushed: UiAnimClip = { name, loop };
    if (playback) {
      this.playbackState.set({ clip: playback.clip, queue: [...playback.queue, pushed] });
    } else {
      this.playbackState.set({ clip: pushed, queue: [] });
    }
  }

  /** AnimState:SetTime(t): the playing clip restarts `t` seconds in, keeping its queue. */
  SetTime(t: number): void {
    const playback = this.playbackState.value;
    if (playback) {
      this.playbackState.set({ clip: { ...playback.clip, time: t }, queue: playback.queue });
    }
  }

  /** AnimState:Pause() */
  Pause(): void {
    this.paused = true;
  }

  /** AnimState:Resume() */
  Resume(): void {
    this.paused = false;
  }

  /** AnimState:IsCurrentAnimation(name); before the display plays the clips, the clip declared first. */
  IsCurrentAnimation(name: string): boolean {
    return (this.probe ? this.probe.current : this.playbackState.value?.clip.name) === name;
  }

  /** AnimState:AnimDone(); false until the display plays the clips. */
  AnimDone(): boolean {
    return this.probe?.done ?? false;
  }

  /** AnimState:SetMultColour(r, g, b, a) */
  SetMultColour(r: number, g: number, b: number, a: number): void {
    this.lookState.set({ ...this.lookState.value, tint: [r, g, b], alpha: a });
  }

  get shown(): boolean {
    return this.lookState.value.visible;
  }

  /** Widget:Show / Widget:Hide */
  setVisible(visible: boolean): void {
    if (this.shown !== visible) {
      this.lookState.set({ ...this.lookState.value, visible });
    }
  }

  bindProbe(probe: UiArchiveProbe | undefined): void {
    this.probe = probe;
  }
}
