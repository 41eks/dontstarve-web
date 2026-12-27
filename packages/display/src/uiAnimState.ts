import { smallHash } from '@dontstarve-web/animation/animationAssets';
import type { DrawOptions, Rgb, SymbolOverride, UiAnimAsset } from '@dontstarve-web/animation/uiAnim';
import type { UiAnimClip, UiAnimPlayback } from '@dontstarve-web/animation/uiAnimPlayer';
import { createSignal, readonlySignal } from '@dontstarve-web/signals';

/** How a UIAnim's current picture is drawn. */
export interface UiAnimLook extends DrawOptions {
  readonly visible: boolean;
}

/** What the display's player answers; set by the display while it draws the UIAnim. */
export interface UiAnimProbe {
  readonly frame: number;
  isPlaying(clip: UiAnimClip): boolean;
}

function same(a: readonly number[] | undefined, b: readonly number[]): boolean {
  return a !== undefined && a.every((value, index) => value === b[index]);
}

/**
 * A UIAnim widget's declared AnimState, the HUD's counterpart of SpriteState: which clips play and how they look.
 * UiDisplay follows both signals, plays the clips and draws; the widget never handles time or a canvas.
 */
export class UiAnimState {
  readonly art: UiAnimAsset;
  private readonly playbackState = createSignal<UiAnimPlayback | undefined>(undefined);
  readonly playback = readonlySignal(this.playbackState);
  private readonly lookState = createSignal<UiAnimLook>({ visible: true });
  readonly look = readonlySignal(this.lookState);
  private probe?: UiAnimProbe;

  constructor(art: UiAnimAsset) {
    this.art = art;
  }

  PlayAnimation(name: string, loop = false, complete?: () => void): void {
    this.playbackState.set({ clip: { name, loop, complete }, queue: [] });
  }

  PushAnimation(name: string, loop = true): void {
    const playback = this.playbackState.value;
    if (playback) {
      this.playbackState.set({ clip: playback.clip, queue: [...playback.queue, { name, loop }] });
    } else {
      this.PlayAnimation(name, loop);
    }
  }

  SetPercent(name: string, percent: number): void {
    this.playbackState.set({ clip: { name, loop: false, percent }, queue: [] });
  }

  /** The current frame of the declared clips; 0 until the display has started them. */
  GetCurrentAnimationFrame(): number {
    const clip = this.playbackState.value?.clip;
    return clip && this.probe?.isPlaying(clip) ? this.probe.frame : 0;
  }

  bindProbe(probe: UiAnimProbe | undefined): void {
    this.probe = probe;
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

  /** AnimState:SetMultColour (rgb) */
  SetMultColour(tint: Rgb): void {
    if (!same(this.lookState.value.tint, tint)) {
      this.lookState.set({ ...this.lookState.value, tint });
    }
  }

  /** Widget:SetScale */
  SetScale(x: number, y: number): void {
    const scale = [x, y] as const;
    if (!same(this.lookState.value.scale, scale)) {
      this.lookState.set({ ...this.lookState.value, scale });
    }
  }

  /** Widget:SetRotation, in clockwise degrees. */
  SetRotation(rotation: number): void {
    if (this.lookState.value.rotation !== rotation) {
      this.lookState.set({ ...this.lookState.value, rotation });
    }
  }

  /** AnimState:Show(layer) */
  Show(layer: string): void {
    const look = this.lookState.value;
    const hash = smallHash(layer);
    if (look.hiddenLayers?.has(hash)) {
      this.lookState.set({ ...look, hiddenLayers: new Set([...look.hiddenLayers].filter(key => key !== hash)) });
    }
  }

  /** AnimState:Hide(layer) */
  Hide(layer: string): void {
    const look = this.lookState.value;
    this.lookState.set({ ...look, hiddenLayers: new Set([...(look.hiddenLayers ?? []), smallHash(layer)]) });
  }

  /** AnimState:OverrideSymbol(symbol, build, source) */
  OverrideSymbol(symbol: string, asset: UiAnimAsset, source: string): void {
    const look = this.lookState.value;
    const override: SymbolOverride = { asset, symbol: smallHash(source) };
    const current = look.overrides?.get(smallHash(symbol));
    if (current?.asset !== override.asset || current.symbol !== override.symbol) {
      this.lookState.set({ ...look, overrides: new Map([...(look.overrides ?? []), [smallHash(symbol), override]]) });
    }
  }

  /** AnimState:ClearOverrideSymbol(symbol) */
  ClearOverrideSymbol(symbol: string): void {
    const look = this.lookState.value;
    const hash = smallHash(symbol);
    if (look.overrides?.has(hash)) {
      this.lookState.set({ ...look, overrides: new Map([...look.overrides].filter(([key]) => key !== hash)) });
    }
  }
}
