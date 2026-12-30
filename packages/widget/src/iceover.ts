import { STARTING_TEMP, TemperatureOver, type FrontEndSound, type TemperatureOverOwner } from './temperatureover';

// Lua 36
const all_up_thresh = [5, 0, -5, -10];
// Lua 38-44
const freeze_sounds = [
  'dontstarve/winter/freeze_1st',
  'dontstarve/winter/freeze_2nd',
  'dontstarve/winter/freeze_3rd',
  'dontstarve/winter/freeze_4th',
] as const;
// Lua 74-76
const alpha_mins = [0.7, 0.5, 0.3, 0];

export type IceOverSound = (typeof freeze_sounds)[number];

/** widgets/iceover.lua: ice closing in from the screen's edges as the player gets cold. */
export class IceOver extends TemperatureOver {
  private readonly sound: FrontEndSound<IceOverSound>;

  /** Lua 5-25. */
  constructor(owner: TemperatureOverOwner, sound: FrontEndSound<IceOverSound>) {
    super('IceOver', owner, 'images/fx.xml', 'ice_over.tex', 'shaders/uifade.ksh');
    this.sound = sound;
    // Lua 22-23
    this.ListenForTemperature(() => this.OnIceChange());
    // Not ported (Lua 24): updateiceover, pushed only as WX-78's circuits block the effect.
  }

  /** Lua 27-81. */
  private OnIceChange(): void {
    // Lua 29-32
    const temp = this.owner.components.temperature?.GetCurrent() ?? STARTING_TEMP;
    // Lua 34
    const num_steps = 4;
    // Not ported (Lua 46, 49, 64): is_blocked, IsFreezingEffectBlocked, which only WX-78's circuits set.
    // Lua 47
    let isup = false;
    // Lua 50-53. `(temp < 5 or TheWorld.state.iswinter or GetLocalTemperature(self.owner) < 5)` always holds here: no
    // threshold is above 5.
    while (this.laststep < num_steps && temp < all_up_thresh[this.laststep]) {
      // Lua 55-56
      this.laststep = this.laststep + 1;
      isup = true;
    }
    // Lua 60
    if (isup) {
      // Lua 61
      this.sound.PlaySound(freeze_sounds[this.laststep - 1]);
    } else {
      // Lua 63-68
      while (this.laststep > 0 && temp > all_up_thresh[this.laststep - 1]) {
        this.laststep = this.laststep - 1;
      }
    }
    // Lua 71
    if (this.laststep === 0) {
      // Lua 72
      this.alpha_min_target = 1;
    } else {
      // Lua 77-79
      this.alpha_min_target = alpha_mins[this.laststep - 1];
      this.StartUpdating();
    }
  }

  /** Lua 83-94. */
  protected OnUpdate(dt: number): void {
    // Lua 84, held to 1: a browser frame may last as long as its tab was hidden.
    const lspeed = Math.min(1, dt * 2);
    // Lua 85-86
    this.alpha_min = (1 - lspeed) * this.alpha_min + lspeed * this.alpha_min_target;
    this.img.SetAlphaRange(this.alpha_min, 1);
    // Lua 88
    if (this.alpha_min >= 0.99) {
      // Lua 89-90
      this.Hide();
      this.StopUpdating();
    } else {
      // Lua 92
      this.Show();
    }
  }
}
