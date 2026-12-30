import { STARTING_TEMP, TemperatureOver, type FrontEndSound, type TemperatureOverOwner } from './temperatureover';

// Lua 45
const all_up_thresh = [65, 70, 75, 80];
// Lua 47-53
const heat_sounds = [
  'dontstarve_DLC001/common/HUD_hot_level1',
  'dontstarve_DLC001/common/HUD_hot_level2',
  'dontstarve_DLC001/common/HUD_hot_level3',
  'dontstarve_DLC001/common/HUD_hot_level4',
] as const;
// Lua 54-60
const heat_sounds_names = ['HUD_hot_level1', 'HUD_hot_level2', 'HUD_hot_level3', 'HUD_hot_level4'];
// Lua 93-96
const alpha_mins = [0.4, 0.3, 0.1, 0];
// Lua 98-102
const distortion_size = [0.01, 0.011, 0.012, 0.013];
// Lua 104-107
const distortion_frequency = [10, 13, 17, 20];
// Lua 109-113
const distortion_speed = [7, 7, 7, 7];

export type HeatOverSound = (typeof heat_sounds)[number];

/** widgets/heatover.lua: a glowing, wavering haze at the screen's edges as the player gets hot. */
export class HeatOver extends TemperatureOver {
  private readonly sound: FrontEndSound<HeatOverSound>;
  private effectTime = 0;
  private effectSize = 0;
  private effectSize_target = 0;
  private effectFrequency = 0;
  private effectFrequency_target = 0;
  private effectSpeed = 0;

  /** Lua 5-35. */
  constructor(owner: TemperatureOverOwner, sound: FrontEndSound<HeatOverSound>) {
    super('HeatOver', owner, 'images/fx2.xml', 'heat_over.tex', 'shaders/overheat.ksh');
    this.sound = sound;
    // Lua 15: SetBlendMode(BLENDMODE.Additive). The page blends this widget as a whole, its z-index isolating the image.
    this.element.style.mixBlendMode = 'plus-lighter';
    // Lua 16
    this.img.SetUVScale(1.05, 1);
    // Lua 30
    this.StartUpdating();
    // Lua 32-33
    this.ListenForTemperature(() => this.OnHeatChange());
    // Not ported (Lua 34): updateheatover, pushed only as WX-78's circuits block the effect.
  }

  /** Lua 37-118. */
  private OnHeatChange(): void {
    // Lua 38-41
    const temp = this.owner.components.temperature?.GetCurrent() ?? STARTING_TEMP;
    // Lua 43
    const num_steps = 4;
    // Not ported (Lua 62, 65, 86): is_blocked, IsOverheatingEffectBlocked, which only WX-78's circuits set.
    // Lua 63
    let isup = false;
    // Lua 66-69. `(temp >= 65 or TheWorld.state.issummer or GetLocalTemperature(self.owner) >= 65)` always holds here:
    // no threshold is below 65.
    while (this.laststep < num_steps && temp > all_up_thresh[this.laststep]) {
      // Lua 71-72
      this.laststep = this.laststep + 1;
      isup = true;
    }
    // Lua 76
    if (isup) {
      // Lua 77-80: not again while it plays, as the temperature moves back and forth across the threshold.
      if (!this.sound.PlayingSound(heat_sounds_names[this.laststep - 1])) {
        this.sound.PlaySound(heat_sounds[this.laststep - 1], heat_sounds_names[this.laststep - 1]);
      }
    } else {
      // Lua 82-87
      while (this.laststep > 0 && temp < all_up_thresh[this.laststep - 1]) {
        this.laststep = this.laststep - 1;
      }
    }
    // Lua 90
    if (this.laststep === 0) {
      // Lua 91
      this.alpha_min_target = 1;
    } else {
      // Lua 97-116
      const index = this.laststep - 1;
      this.alpha_min_target = alpha_mins[index];
      this.effectSize_target = distortion_size[index];
      this.effectFrequency_target = distortion_frequency[index];
      this.effectSpeed = distortion_speed[index];
      this.StartUpdating();
    }
  }

  /** Lua 120-135. */
  protected OnUpdate(dt: number): void {
    // Lua 121, held to 1: a browser frame may last as long as its tab was hidden.
    const lspeed = Math.min(1, dt);
    // Lua 122-123
    this.alpha_min = (1 - lspeed) * this.alpha_min + lspeed * this.alpha_min_target;
    this.img.SetAlphaRange(this.alpha_min, 1);
    // Lua 124
    if (this.alpha_min >= 0.99) {
      // Lua 125-126
      this.Hide();
      this.StopUpdating();
    } else {
      // Lua 128
      this.Show();
    }
    // Lua 130-134
    this.effectTime = this.effectTime + dt;
    this.effectSize = (1 - lspeed) * this.effectSize + lspeed * this.effectSize_target;
    this.effectFrequency = (1 - lspeed) * this.effectFrequency + lspeed * this.effectFrequency_target;
    this.img.SetEffectParams(this.effectTime, this.effectSize, this.effectFrequency, this.effectSpeed);
  }
}
