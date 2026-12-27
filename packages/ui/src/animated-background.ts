import { loadUiAnim, uiAnimBounds } from '@dontstarve-web/animation/uiAnim';
import { UiAnimState } from '@dontstarve-web/display/uiAnimState';
import { UiDisplay } from '@dontstarve-web/display/uiDisplay';
import { createSignal } from '@dontstarve-web/signals';

const live = new Set<AnimatedBackground>();

/**
 * Advances the panels', saving indicator's and item meters' clips by one active game frame. containerwidget.lua,
 * savingindicator.lua and itemtile.lua all set AnimateWhilePaused(false), so `dt` is zero while the game is paused.
 */
export function advanceAnimatedBackgrounds(dt: number): void {
  // A finished clip may dispose its background or create another.
  for (const background of [...live]) {
    background.update(dt);
  }
}

/** Declares one original DST UIAnim on its own canvas, keeping one origin across clips. */
export class AnimatedBackground {
  private readonly canvas: HTMLCanvasElement;
  private anim?: UiAnimState;
  private display?: UiDisplay;
  /** The latest declaration, applied once the art has loaded. */
  private declare?: (anim: UiAnimState) => void;
  private multColour?: readonly [number, number, number];
  private disposed = false;

  constructor(
    canvas: HTMLCanvasElement,
    url: string,
    onLayout: (asset: { width: number; height: number; originX: number; originY: number }) => void,
  ) {
    this.canvas = canvas;
    this.canvas.dataset.archive = url;
    const split = url.lastIndexOf('/');
    void loadUiAnim(url.slice(0, split), url.slice(split + 1).replace(/\.zip$/, ''))
      .then(art => {
        if (this.disposed) {
          return;
        }
        const { minX, minY, width, height } = uiAnimBounds(art);
        const anim = new UiAnimState(art);
        this.declare?.(anim);
        if (this.multColour) {
          anim.SetMultColour(this.multColour);
        }
        this.anim = anim;
        this.display = new UiDisplay({
          canvas,
          nodes: [anim],
          size: createSignal({ width, height }),
          view: { width, height },
          originX: -minX - width / 2,
          originY: -minY - height / 2,
        });
        live.add(this);
        onLayout({ width, height, originX: -minX, originY: -minY });
        this.canvas.dataset.loaded = 'true';
      })
      .catch((error: unknown) => {
        if (this.disposed) {
          return;
        }
        this.canvas.dataset.error = error instanceof Error ? error.message : String(error);
      });
  }

  playOnce(name: string, onComplete?: () => void): void {
    this.play(name, false, onComplete);
  }

  playLoop(name: string): void {
    this.play(name, true);
  }

  private play(name: string, loop: boolean, onComplete?: () => void): void {
    this.canvas.dataset.animation = name;
    this.canvas.dataset.playing = 'true';
    this.apply(anim =>
      anim.PlayAnimation(name, loop, () => {
        this.canvas.dataset.playing = 'false';
        onComplete?.();
      }),
    );
  }

  /** AnimState:SetPercent selects a pose only when its input changes. */
  setPercent(name: string, percent: number): void {
    const clamped = Math.max(0, Math.min(1, percent));
    this.canvas.dataset.animation = name;
    this.canvas.dataset.percent = String(clamped);
    this.canvas.dataset.playing = 'false';
    this.apply(anim => anim.SetPercent(name, clamped));
  }

  /** AnimState:SetMultColour(r, g, b, a) */
  SetMultColour(r: number, g: number, b: number, a: number): void {
    this.multColour = [r, g, b];
    this.canvas.style.opacity = String(a);
    this.anim?.SetMultColour(this.multColour);
  }

  private apply(declare: (anim: UiAnimState) => void): void {
    if (this.disposed) {
      return;
    }
    if (this.anim) {
      declare(this.anim);
    } else {
      this.declare = declare;
    }
  }

  update(dt: number): void {
    this.display?.update(dt * 1000);
  }

  dispose(): void {
    this.disposed = true;
    live.delete(this);
    this.display?.dispose();
    this.display = undefined;
    this.anim = undefined;
    this.declare = undefined;
  }
}
