import { loadUiAnim, type UiAnimAsset } from '@dontstarve-web/animation/uiAnim';
import { UiAnimState } from '@dontstarve-web/display/uiAnimState';
import { UiDisplay } from '@dontstarve-web/display/uiDisplay';
import { createEffect, createSignal, watchSignal, type ReadonlySignal } from '@dontstarve-web/signals';

// constants.lua RESOLUTION_X/Y; SCALEMODE_FIXEDSCREEN_NONDYNAMIC scales the canvas to the screen with CSS.
const RESOLUTION = { width: 1280, height: 720 };

/** playerhud.lua CreateOverlays / GoSane / GoInsane / GoEnlightened: an ungraded UIAnim, "insane" only while insane. */
export class SanityVignette {
  readonly canvas = document.createElement('canvas');
  private readonly vig: UiAnimState;
  private readonly display: UiDisplay;
  private readonly stops: (() => void)[] = [];

  private constructor(insane: ReadonlySignal<boolean>, art: UiAnimAsset) {
    this.canvas.className = 'sanity-vignette';
    this.canvas.setAttribute('aria-hidden', 'true');
    Object.assign(this.canvas.style, {
      position: 'fixed',
      inset: '0',
      width: '100%',
      height: '100%',
      pointerEvents: 'none',
      zIndex: '1',
    });
    this.vig = new UiAnimState(art);
    const state = watchSignal(insane, stop => this.stops.push(stop));
    createEffect(() => this.vig.PlayAnimation(state.get() ? 'insane' : 'basic', true));
    this.display = new UiDisplay({
      canvas: this.canvas,
      nodes: [this.vig],
      size: createSignal(RESOLUTION),
      view: RESOLUTION,
    });
    const picture = this.display.picture(this.vig);
    this.stops.push(
      createEffect(() => {
        const { animation, frame } = picture.get()!;
        this.canvas.dataset.animation = animation.name;
        this.canvas.dataset.frame = String(frame);
      }),
    );
  }

  static async create(insane: ReadonlySignal<boolean>, animRoot: string): Promise<SanityVignette> {
    return new SanityVignette(insane, await loadUiAnim(animRoot, 'vig'));
  }

  /** Driven by active game dt: AnimateWhilePaused(false). */
  update(dt: number): void {
    this.display.update(dt * 1000);
  }

  dispose(): void {
    this.stops.splice(0).forEach(stop => stop());
    this.display.dispose();
    this.canvas.remove();
    this.canvas.width = this.canvas.height = 0;
  }
}
