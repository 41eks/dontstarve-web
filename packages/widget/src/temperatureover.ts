import { EffectImage, type ImageEffect } from './effectimage';
import { Widget } from './widget';

/** The player whose temperature.lua SetTemperature pushes temperaturedelta. */
export interface TemperatureOverOwner {
  readonly components: { readonly temperature?: { GetCurrent(): number } };
  ListenForEvent(event: 'temperaturedelta', fn: () => void): () => void;
}

/** TheFrontEnd:GetSound(), as these widgets reach it. */
export interface FrontEndSound<Path extends string> {
  PlaySound(path: Path, name?: string): void;
  PlayingSound(name: string): boolean;
}

/** tuning.lua STARTING_TEMP */
export const STARTING_TEMP = 35;

/**
 * What iceover.lua and heatover.lua build alike: a hidden, unclickable Widget over the whole screen, whose one image is
 * shown from alpha_min up, and updates from TheFrontEnd:Update between StartUpdating and StopUpdating.
 */
export abstract class TemperatureOver extends Widget {
  protected readonly owner: TemperatureOverOwner;
  protected readonly img: EffectImage;
  protected laststep = 0;
  protected alpha_min = 1;
  protected alpha_min_target = 1;
  private updating = false;
  private stopListening?: () => void;

  protected constructor(
    name: string,
    owner: TemperatureOverOwner,
    atlas: string,
    texture: string,
    effect: ImageEffect,
  ) {
    super(name, document.createElement('div'));
    this.owner = owner;
    this.SetClickable(false);
    this.element.setAttribute('aria-hidden', 'true');
    const { style } = this.element;
    style.position = 'fixed';
    style.inset = '0';
    style.overflow = 'hidden';
    style.zIndex = '1';
    this.img = this.AddChild(new EffectImage(atlas, texture, effect));
    this.Hide();
  }

  /** The step last reached, 0 to 4. */
  get step(): number {
    return this.laststep;
  }

  /** The texture alpha from which the overlay is drawn: 1 shows none of it. */
  get alphaMin(): number {
    return this.alpha_min;
  }

  /** self.inst:ListenForEvent("temperaturedelta", fn, self.owner) */
  protected ListenForTemperature(fn: () => void): void {
    this.stopListening = this.owner.ListenForEvent('temperaturedelta', fn);
  }

  protected StartUpdating(): void {
    this.updating = true;
  }

  protected StopUpdating(): void {
    this.updating = false;
  }

  protected abstract OnUpdate(dt: number): void;

  /** TheFrontEnd:Update(dt), which runs on while the game is paused, then the engine's drawing of the image. */
  Update(dt: number): void {
    if (!this.updating) {
      return;
    }
    this.OnUpdate(dt);
    if (!this.element.hidden) {
      this.img.Draw();
    }
  }

  override Kill(): void {
    this.stopListening?.();
    this.StopUpdating();
    this.img.Kill();
    super.Kill();
  }
}
