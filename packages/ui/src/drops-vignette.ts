import { UiArchiveAnimState } from '@dontstarve-web/display/uiArchiveAnimState';
import { UiDisplay } from '@dontstarve-web/display/uiDisplay';
import { createSignal, scheduler } from '@dontstarve-web/signals';
import type { BadgeEvents } from './badge/owner';

// constants.lua RESOLUTION_X/Y; SCALEMODE_FIXEDSCREEN_NONDYNAMIC scales the canvas to the screen with CSS.
const RESOLUTION = { width: 1280, height: 720 };

/** The player whose moisture splashes the screen: the moisturedelta event of moisture.lua DoDelta. */
export interface DropsOwner {
  ListenForEvent(event: 'moisturedelta', fn: (inst: unknown, data: BadgeEvents['moisturedelta']) => void): () => void;
}

// playerhud.lua 1641-1642
const DROPS_ALPHA_INCREASE_RATE = 0.01;
const DROPS_ALPHA_DECREASE_RATE = 0.05;

/**
 * playerhud.lua CreateOverlays' drops_vig (Lua 128-156) and UpdateDrops (Lua 1643-1670): the paddle_over drops on the
 * screen's edges, faded in while the owner is getting wetter and out three seconds after it stops.
 */
export class DropsVignette {
  readonly canvas = document.createElement('canvas');
  private readonly drops_vig: UiArchiveAnimState;
  private readonly display: UiDisplay;
  private drops_alpha: number;
  private dropsplash?: true;
  private droptask?: () => void;
  private readonly stopListening: () => void;

  constructor(owner: DropsOwner, animRoot: string) {
    this.canvas.className = 'drops-vignette';
    this.canvas.setAttribute('aria-hidden', 'true');
    Object.assign(this.canvas.style, {
      position: 'fixed',
      inset: '0',
      width: '100%',
      height: '100%',
      pointerEvents: 'none',
      zIndex: '1',
    });
    // Lua 128-132; AnimateWhilePaused(false) is update's active game dt.
    this.drops_vig = new UiArchiveAnimState(animRoot, ['paddle_over.zip']);
    this.drops_vig.SetBuild('paddle_over');
    this.drops_vig.SetBank('paddle_over');
    this.drops_vig.PlayAnimation('over', true);
    // Lua 134-136: anchored in the middle, scaled with the screen by the canvas.
    // Lua 138: SetClickable(false) is the canvas's pointer-events.
    // Lua 139
    this.drops_vig.setVisible(false);
    // Lua 140
    this.drops_alpha = 0;
    this.display = new UiDisplay({
      canvas: this.canvas,
      nodes: [this.drops_vig],
      size: createSignal(RESOLUTION),
      view: RESOLUTION,
    });

    // Lua 142
    this.stopListening = owner.ListenForEvent('moisturedelta', (_inst, data) => {
      // Not ported (Lua 143-148): raindomewatcher has no port, so the owner is never under a rain dome.
      //   if owner.components.raindomewatcher ~= nil and owner.components.raindomewatcher:IsUnderRainDome() then
      //     self.dropsplash = nil
      //     if self.droptask ~= nil then
      //       self.droptask:Cancel()
      //       self.droptask = nil
      //     end
      // Lua 149
      if (data.new > data.old) {
        // Lua 150
        this.dropsplash = true;
        // Lua 151-153
        this.droptask?.();
        // Lua 154: DoSimTaskInTime counts game time.
        this.droptask = scheduler.schedule(3, () => {
          this.dropsplash = undefined;
        });
      }
    });
  }

  /** The drops' current opacity, drops_alpha. */
  get alpha(): number {
    return this.drops_alpha;
  }

  /** PlayerHud:UpdateDrops(camera), from the camera's onupdatefn once a frame. */
  UpdateDrops(): void {
    // Lua 1645
    if (this.dropsplash) {
      // Lua 1646-1648
      if (this.drops_alpha >= 1) {
        return;
      }

      // Lua 1650-1655
      if (this.drops_alpha <= 0) {
        this.drops_vig.setVisible(true);
        this.drops_alpha = DROPS_ALPHA_INCREASE_RATE;
      } else if (this.drops_alpha < 1) {
        this.drops_alpha = this.drops_alpha + DROPS_ALPHA_INCREASE_RATE;
      }

      // Lua 1657
      this.drops_vig.SetMultColour(1, 1, 1, this.drops_alpha);
      // Lua 1658
    } else if (this.drops_alpha > 0) {
      // Lua 1659-1662
      if (this.drops_alpha > 0) {
        this.drops_alpha = this.drops_alpha - DROPS_ALPHA_DECREASE_RATE;
        this.drops_vig.SetMultColour(1, 1, 1, this.drops_alpha);
      }

      // Lua 1664-1667
      if (this.drops_alpha <= 0) {
        this.drops_alpha = 0;
        this.drops_vig.setVisible(false);
      }
    }
  }

  /** Driven by active game dt: AnimateWhilePaused(false). */
  update(dt: number): void {
    this.display.update(dt * 1000);
  }

  dispose(): void {
    this.stopListening();
    this.droptask?.();
    this.display.dispose();
    this.canvas.remove();
    this.canvas.width = this.canvas.height = 0;
  }
}
