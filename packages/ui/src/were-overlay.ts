import { createAtlasImage } from '@dontstarve-web/animation/atlasImage';
import { createEffect, watchSignal, type ReadonlySignal } from '@dontstarve-web/signals';

// woodie.xml's beaver_vision_OL.tex.
const ASPECT = 1279 / 719;

/**
 * woodie.lua OnPlayerActivated's inst.HUD.beaverOL (Lua 557-566), which SetWereMode (437-439, 456-458) shows while the
 * player is in a were form. The picture is loaded the first time it shows.
 */
export class WereOverlay {
  readonly element = document.createElement('div');
  private readonly stops: (() => void)[] = [];

  constructor(weremode: ReadonlySignal<number>) {
    this.element.className = 'were-overlay';
    this.element.hidden = true;
    this.element.setAttribute('aria-hidden', 'true');
    const { style } = this.element;
    style.position = 'fixed';
    style.inset = '0';
    style.overflow = 'hidden';
    // Lua 565: SetClickable(false)
    style.pointerEvents = 'none';
    style.zIndex = '1';
    const mode = watchSignal(weremode, stop => this.stops.push(stop));
    this.stops.push(
      createEffect(() => {
        const were = mode.get() !== 0;
        if (were && !this.element.firstChild) {
          this.element.append(this.createImage());
        }
        this.element.hidden = !were;
      }),
    );
  }

  /** Lua 559-564: anchored in the middle; SCALEMODE_FILLSCREEN covers the screen, keeping the picture's proportions. */
  private createImage(): HTMLElement {
    const image = createAtlasImage('were-overlay__image', 'images/woodie.xml', 'beaver_vision_OL.tex');
    const { style } = image;
    style.position = 'absolute';
    style.left = '50%';
    style.top = '50%';
    style.translate = '-50% -50%';
    style.width = `max(100vw, calc(100vh * ${ASPECT}))`;
    style.height = `max(100vh, calc(100vw / ${ASPECT}))`;
    return image;
  }

  dispose(): void {
    this.stops.splice(0).forEach(stop => stop());
    this.element.remove();
  }
}
