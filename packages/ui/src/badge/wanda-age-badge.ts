import type { UiAnimAsset } from '@dontstarve-web/animation/uiAnim';
import { UiAnimState } from '@dontstarve-web/display/uiAnimState';
import type { UiNode } from '@dontstarve-web/display/uiDisplay';
import { PlaySound, type SoundHandle } from '@dontstarve-web/prefab/sound';
import { BadgeBase } from './badge';
import { EFFIGY_BREAK_SOUND } from './health-badge';
import type { BadgeOwner, StatDeltaData } from './owner';

/** tuning.lua 4987-4991. */
const WANDA_MIN_YEARS_OLD = 20;
const WANDA_MAX_YEARS_OLD = 80;
const WANDA_AGE_THRESHOLD_OLD = 0.25;
const WANDA_AGE_THRESHOLD_YOUNG = 0.75;

export interface OldAgeBadgeArt {
  readonly pulse: UiAnimAsset;
  /** status_oldage: the clock face and its hands. */
  readonly oldage: UiAnimAsset;
  /** status_health: the effigy's build. */
  readonly health: UiAnimAsset;
  /** status_abigail: the bufficon's build. */
  readonly buff: UiAnimAsset;
}

/**
 * widgets/wandaagebadge.lua: Wanda's age, a clock whose year hand turns once from 20 to 80 and whose days hand turns
 * once a year. As in HealthBadge, the gravestone effigy, buffs, corrosives, hots and acid sizzling (Lua 42-49, 63-72,
 * 86-113, 118-140) have no source yet, so the bufficon shows its idle buff_none.
 */
export class OldAgeBadge extends BadgeBase {
  /** Lua 17: what StatusDisplays:SetHealthPercent warns at. */
  readonly warning_precent = 0.1;
  private health_precent = 1;
  private readonly anim: UiAnimState;
  private readonly year_hand: UiAnimState;
  private readonly days_hand: UiAnimState;
  private readonly effigyanim: UiAnimState;
  private readonly bufficon: UiAnimState;
  effigy = false;
  /** Badge time at which HideEffigy's PlayEffigyBreakSound runs. */
  private breakSoundTime?: number;
  private healthpenalty = 0;
  private pulsing?: 'green' | 'red';
  /** Badge time at which turnofftask runs PulseOff. */
  private turnofftask?: number;
  /** The frontend's "pulse_loop" sound. */
  private pulse_loop?: SoundHandle;

  private readonly owner: BadgeOwner;

  /** Lua 10-116. Badge ignores the tint of a badge with its own anim. */
  constructor(art: OldAgeBadgeArt, owner: BadgeOwner) {
    super(art.pulse);
    this.owner = owner;
    this.anim = new UiAnimState(art.oldage);
    this.anim.PlayAnimation('anim');
    // Lua 21-31
    this.year_hand = new UiAnimState(art.oldage);
    this.year_hand.PlayAnimation('year');
    this.days_hand = new UiAnimState(art.oldage);
    this.days_hand.PlayAnimation('day');
    // Lua 33-40
    this.effigyanim = new UiAnimState(art.health);
    this.effigyanim.PlayAnimation('effigy_deactivate');
    this.effigyanim.setVisible(false);
    // Lua 54-61
    this.bufficon = new UiAnimState(art.buff);
    this.bufficon.SetScale(-1, 1);
    this.bufficon.PlayAnimation('buff_none');
    // Not ported (Lua 74-84): serverpauseddirty ends and restarts the pulse loop with the server's pause.
  }

  get nodes(): readonly UiNode[] {
    return [
      this.pulse,
      this.warning,
      this.anim,
      this.year_hand,
      this.days_hand,
      this.effigyanim,
      this.bufficon,
      { text: this.numText },
    ];
  }

  /** The hands' angles in degrees, clockwise from their art. */
  get hands(): { readonly year: number; readonly days: number } {
    return { year: this.year_hand.look.value.rotation ?? 0, days: this.days_hand.look.value.rotation ?? 0 };
  }

  /** The clip the pulse last started. */
  get pulseClip(): string | undefined {
    return this.pulse.playback.value?.clip.name;
  }

  /** Lua 142-153, without the grave type. */
  ShowEffigy(): void {
    if (!this.effigyanim.shown) {
      this.effigyanim.PlayAnimation('effigy_activate');
      this.effigyanim.PushAnimation('effigy_idle', false);
      this.effigyanim.setVisible(true);
    }
    this.effigy = true;
  }

  /** Lua 163-180, without the grave type. */
  HideEffigy(): void {
    this.effigy = false;
    if (this.effigyanim.shown) {
      // Lua 4-8: OnEffigyDeactivated hides it once the clip is over.
      this.effigyanim.PlayAnimation('effigy_deactivate', false, () => this.effigyanim.setVisible(false));
      this.breakSoundTime = this.time + (7 / 30) * 1000;
    }
  }

  /** Lua 155-161. */
  private PlayEffigyBreakSound(): void {
    if (this.effigyanim.playback.value?.clip.name === 'effigy_deactivate' && !this.owner.ghostMode?.value) {
      PlaySound(EFFIGY_BREAK_SOUND);
    }
  }

  /** Lua 182-191: OldAgeBadge:SetPercent(val, max, penaltypercent), which reads only val. */
  SetHealthPercent(val: number): void {
    const age_precent = 1 - val;
    const age = WANDA_MIN_YEARS_OLD + age_precent * (WANDA_MAX_YEARS_OLD - WANDA_MIN_YEARS_OLD);
    this.health_precent = val;
    this.setNumber(Math.floor(age + 0.5));
    this.year_hand.SetRotation(360 * age_precent);
  }

  /** Lua 193-215. The client's prediction (Lua 203-212) is not ported: there is one simulation. */
  protected OnUpdate(): void {
    if (this.breakSoundTime !== undefined && this.time >= this.breakSoundTime) {
      this.breakSoundTime = undefined;
      this.PlayEffigyBreakSound();
    }
    if (this.turnofftask !== undefined && this.time >= this.turnofftask) {
      this.turnofftask = undefined;
      this.PulseOff();
    }
    const { oldager } = this.owner.components;
    if (oldager) {
      this.days_hand.SetRotation(360 * oldager.GetCurrentYearPercent());
    }
  }

  /** Lua 217-221. */
  private PulseColor(r: number, g: number, b: number): void {
    this.pulse.SetMultColour([r, g, b]);
    this.pulse.PlayAnimation('on');
    this.pulse.PushAnimation('on_loop', true);
  }

  /** Lua 223-225. */
  override PulseGreen(): void {
    this.PulseColor(0, 1, 0);
  }

  /** Lua 227-229. */
  override PulseRed(): void {
    this.PulseColor(1, 0, 0);
  }

  /** Lua 231-238. */
  private PulseOff(): void {
    this.pulse.SetMultColour([1, 0, 0]);
    this.pulse.PlayAnimation('off');
    this.pulse.PushAnimation('idle');
    this.killPulseLoop();
    this.pulsing = undefined;
  }

  /** TheFrontEnd:GetSound():KillSound("pulse_loop") */
  private killPulseLoop(): void {
    this.pulse_loop?.stop();
    this.pulse_loop = undefined;
  }

  /** Lua 240-263. */
  private Pulse(color: 'green' | 'red'): void {
    this.killPulseLoop();
    if (color === 'green') {
      this.PulseGreen();
      this.pulse_loop = PlaySound('wanda2/characters/wanda/up_health_LP');
      PlaySound('dontstarve/HUD/health_up');
    } else {
      this.PulseRed();
      this.pulse_loop = PlaySound('wanda2/characters/wanda/down_health_LP');
      // Lua 256-259
      const volume =
        (this.owner.components.oldager?.damage_per_second ?? 0) > 0 || this.health_precent <= WANDA_AGE_THRESHOLD_OLD
          ? 1
          : this.health_precent < WANDA_AGE_THRESHOLD_YOUNG
            ? 0.65
            : 0.4;
      PlaySound('dontstarve/HUD/health_down').setVolume(volume);
    }
    this.pulsing = color;
  }

  /** Lua 265-307. */
  HealthDelta(data: StatDeltaData): void {
    const oldpenalty = this.healthpenalty;
    this.healthpenalty = this.owner.components.health!.penalty;
    this.SetHealthPercent(data.newpercent);
    // Lua 272-278
    let should_pulse: 'green' | 'red' | undefined;
    if (oldpenalty > this.healthpenalty || data.newpercent > data.oldpercent) {
      should_pulse = 'green';
    } else if (oldpenalty < this.healthpenalty || data.newpercent < data.oldpercent) {
      should_pulse = 'red';
    }
    // Lua 280-306
    if (should_pulse) {
      if (should_pulse !== this.pulsing) {
        this.Pulse(should_pulse);
      }
      this.turnofftask = this.time + 250;
    } else {
      this.turnofftask = undefined;
      this.PulseOff();
    }
  }

  // Not ported: only wx78_moduledefs.lua pushes forcehealthpulse.
  // /** Lua 309-315. */
  // ForceHealthPulse(data: { readonly up?: boolean; readonly down?: boolean }): void {
  //   // Lua 310: local pulse_colour = (data.up and "green") or (data.down and "red")
  //   // Lua 311: if pulse_colour then
  //   // Lua 312: self:Pulse(pulse_colour)
  //   // Lua 313: self.turnofftask = self.inst:DoTaskInTime(0.25, function() self:PulseOff() end)
  // }

  /** Ends the loop that would otherwise outlive the widget. */
  dispose(): void {
    this.killPulseLoop();
  }
}
