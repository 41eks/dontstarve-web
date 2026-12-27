import { loadUiAnim, type UiAnimAsset } from '@dontstarve-web/animation/uiAnim';
import { loadBadgeArt } from './badge';
import { UiAnimState } from '@dontstarve-web/display/uiAnimState';
import { PlaySound } from '@dontstarve-web/prefab/sound';
import { createEffect, createSignal, readonlySignal, watchSignal } from '@dontstarve-web/signals';
import { EFFIGY_BREAK_SOUND, HealthBadge } from './health-badge';
import { BoatMeter } from './boat-meter';
import { HungerBadge } from './hunger-badge';
import { MoistureMeter } from './moisture-meter';
import { SanityBadge } from './sanity-badge';
import { OldAgeBadge } from './wanda-age-badge';
import { WereBadge } from './were-badge';
import type { BadgeOwner, BadgeEvents, StatDeltaData } from './owner';

export async function loadStatusArt(animRoot: string) {
  const [buff, hunger, health, sanity, wet, boat, effigy] = await Promise.all([
    loadUiAnim(animRoot, 'status_abigail'),
    loadBadgeArt(animRoot, 'status_hunger'),
    loadBadgeArt(animRoot, 'status_health'),
    loadBadgeArt(animRoot, 'status_sanity'),
    loadUiAnim(animRoot, 'status_wet', false),
    loadUiAnim(animRoot, 'status_boat'),
    loadUiAnim(animRoot, 'effigy_button'),
  ]);
  return {
    hunger,
    health: { ...health, buff },
    sanity,
    effigy,
    moisture: { meter: hunger.meter, icon: wet, arrow: hunger.arrow },
    boat: { meter: hunger.meter, boat },
  };
}
export type StatusArt = Awaited<ReturnType<typeof loadStatusArt>> & OwnerStatusArt;

/** The art only some characters' badges use. */
export interface OwnerStatusArt {
  readonly oldage?: UiAnimAsset;
  readonly were?: UiAnimAsset;
}

export async function loadOwnerStatusArt(animRoot: string, owner: BadgeOwner): Promise<OwnerStatusArt> {
  const [oldage, were] = await Promise.all([
    owner.hasTag('health_as_oldage') ? loadUiAnim(animRoot, 'status_oldage') : undefined,
    owner.hasTag('wereness') ? loadUiAnim(animRoot, 'status_were') : undefined,
  ]);
  return { oldage, were };
}

/** Lua 348: 15 * FRAMES, in badge milliseconds. */
const REZ_BUTTON_DELAY = 500;
/** woodie.lua 117-119: any mode but WEREMODES.NONE. */
function IsWereMode(mode: number): boolean {
  return mode !== 0;
}

const REZ_TAGS = ['remoteresurrector', 'gravestoneresurrector'] as const;

/**
 * widgets/statusdisplays.lua: the brain, stomach and heart badges with their owner's delta events, and the resurrect
 * button that takes their place for an attuned ghost. The grave type (wendy_resurrectiongrave) has no art of its own.
 */
export class StatusDisplays {
  readonly brain: SanityBadge;
  readonly stomach: HungerBadge;
  readonly heart: HealthBadge | OldAgeBadge;
  /** Woodie's, in the stomach's place while he is transformed. */
  readonly wereness?: WereBadge;
  readonly moisturemeter: MoistureMeter;
  readonly boatmeter: BoatMeter;
  /** resurrectbuttonfx: the button's breaking animation. */
  readonly resurrectbuttonfx: UiAnimState;
  private readonly ghostState = createSignal(false);
  /** self.isghostmode: the badges are hidden. */
  readonly isghostmode = readonlySignal(this.ghostState);
  private readonly buttonState = createSignal(false);
  /** resurrectbutton:IsVisible(). */
  readonly resurrectbuttonShown = readonlySignal(this.buttonState);
  private time = 0;
  private rezbutton_new_task?: number;
  private rezbutton_lost_task?: number;
  private healthpenalty = 0;
  private readonly stops: (() => void)[];

  private readonly owner: BadgeOwner;

  constructor(art: StatusArt, owner: BadgeOwner) {
    this.owner = owner;
    this.brain = new SanityBadge(art.sanity, owner);
    this.stomach = new HungerBadge(art.hunger, owner);
    // Lua 329: owner.CreateHealthBadge, which wanda.lua sets with this tag.
    this.heart = owner.hasTag('health_as_oldage')
      ? new OldAgeBadge(
          { pulse: art.health.pulse, oldage: art.oldage!, health: art.health.icon, buff: art.health.buff },
          owner,
        )
      : new HealthBadge(art.health, owner);
    // Lua 335-337
    this.moisturemeter = new MoistureMeter(art.moisture);
    // Lua 339
    this.boatmeter = new BoatMeter(art.boat);
    // Lua 342-348
    this.resurrectbuttonfx = new UiAnimState(art.effigy);
    this.resurrectbuttonfx.setVisible(false);
    const { health, hunger, sanity, moisture, wereness } = owner.components;
    // Lua 398-400
    if (owner.hasTag('wereness')) {
      this.wereness = this.AddWereness(art);
    }
    // OnSetPlayerMode
    this.stops = [
      owner.ListenForEvent('healthdelta', (_inst, data) => this.HealthDelta(data)),
      owner.ListenForEvent('hungerdelta', (_inst, data) => this.HungerDelta(data)),
      owner.ListenForEvent('sanitydelta', (_inst, data) => this.SanityDelta(data)),
      // Lua 64-68
      owner.ListenForEvent('werenessdelta', (_inst, data) => this.WerenessDelta(data)),
      // Lua 42-45
      owner.ListenForEvent('moisturedelta', (_inst, data) => this.MoistureDelta(data)),
      // Lua 57-61
      owner.ListenForEvent('got_on_platform', (_inst, platform) => {
        if (platform.components.healthsyncer) {
          this.boatmeter.Enable(platform);
        }
      }),
      owner.ListenForEvent('got_off_platform', (_inst, platform) => {
        if (platform.components.healthsyncer) {
          this.boatmeter.Disable();
        }
      }),
      // Lua 357-368: the delay keeps the button from drawing focus from entity anims, and flattens one frame's changes.
      owner.ListenForEvent('gotnewattunement', (_inst, { proxy }) => {
        if (REZ_TAGS.some(tag => proxy.IsAttunableType(tag))) {
          this.rezbutton_new_task = this.time + REZ_BUTTON_DELAY;
        }
      }),
      // Lua 370-386: losing one attunement does not mean none of its type is left.
      owner.ListenForEvent('attunementlost', (_inst, { proxy }) => {
        if (REZ_TAGS.some(tag => proxy.IsAttunableType(tag) && !owner.components.attuner?.HasAttunement(tag))) {
          this.rezbutton_lost_task = this.time + REZ_BUTTON_DELAY;
        }
      }),
    ];
    // Lua 49-55. The new meter is closed, so there is nothing to disable off a boat (instantboatmeterclose).
    const my_platform = owner.GetCurrentPlatform();
    if (my_platform?.components.healthsyncer) {
      this.boatmeter.Enable(my_platform);
    }
    if (owner.ghostMode) {
      const ghostMode = watchSignal(owner.ghostMode, stop => this.stops.push(stop));
      this.stops.push(createEffect(() => this.OwnerSetGhostMode(ghostMode.get())));
    } else {
      this.OwnerSetGhostMode(false);
    }
    if (owner.weremode) {
      // woodie.lua 481-485: OnWereModeDirty
      const weremode = watchSignal(owner.weremode, stop => this.stops.push(stop));
      this.stops.push(
        createEffect(() => {
          const mode = weremode.get();
          if (!owner.ghostMode?.value) {
            this.SetWereMode(IsWereMode(mode));
          }
        }),
      );
    }
    if (health) {
      this.SetHealthPercent(health.GetPercent());
    }
    if (hunger) {
      this.SetHungerPercent(hunger.GetPercent());
    }
    if (sanity) {
      this.SetSanityPercent(sanity.GetPercent());
    }
    if (moisture) {
      this.SetMoisturePercent(moisture.GetMoisture());
    }
    if (wereness) {
      this.SetWerenessPercent(wereness.GetPercent());
    }
  }

  dispose(): void {
    this.stops.splice(0).forEach(stop => stop());
    this.boatmeter.dispose();
    if (this.heart instanceof OldAgeBadge) {
      this.heart.dispose();
    }
  }

  /** Lua 474-487. */
  private AddWereness(art: StatusArt): WereBadge {
    const { meter, pulse, arrow } = art.hunger;
    return new WereBadge({ meter, pulse, arrow, icon: art.were! }, this.owner);
  }

  // Not ported: nothing in the source calls it.
  // /** Lua 489-500. */
  // RemoveWereness(): void {
  //   // Lua 490: if self.wereness ~= nil then
  //   // Lua 491-494: if self.onwerenessdelta ~= nil then
  //   //   self.inst:RemoveEventCallback("werenessdelta", self.onwerenessdelta, self.owner)
  //   //   self.onwerenessdelta = nil
  //   // Lua 496: self:SetWereMode(false)
  //   // Lua 497: self.wereness:Kill()
  //   // Lua 498: self.wereness = nil
  // }

  /** Lua 502-519. */
  private SetWereMode(weremode: boolean, nofx = false): void {
    if (this.ghostState.value || this.wereness === undefined) {
      return;
    } else if (weremode) {
      this.stomach.Hide();
      this.wereness.Show();
      if (!nofx) {
        this.wereness.SpawnNewFX();
      }
    } else {
      this.stomach.Show();
      this.wereness.Hide();
      if (!nofx) {
        this.wereness.SpawnShatterFX();
      }
    }
  }

  /** The owner's inst:SetGhostMode, which Woodie's wraps (woodie.lua 471-479) to leave and restore the were badge. */
  private OwnerSetGhostMode(isghost: boolean): void {
    if (isghost) {
      this.SetWereMode(false, true);
      this.SetGhostMode(true);
    } else {
      this.SetGhostMode(false);
      this.SetWereMode(IsWereMode(this.owner.weremode?.value ?? 0), true);
    }
  }

  /** Lua 539-622. */
  private SetGhostMode(ghostmode: boolean): void {
    const changed = this.ghostState.value !== ghostmode;
    this.ghostState.set(ghostmode);
    if (ghostmode) {
      this.heart.StopWarning();
      this.stomach.StopWarning();
      this.brain.StopWarning();
      // Lua 554-558
      this.wereness?.Hide();
      this.wereness?.StopWarning();
    } else if (changed) {
      // Lua 584-586. Lua 540-541 returns when the mode is unchanged, so a new badge is not shown here.
      this.wereness?.Show();
    }
    // Lua 603-610
    this.rezbutton_new_task = undefined;
    this.rezbutton_lost_task = undefined;
    // Lua 611-615
    const { attuner } = this.owner.components;
    this.EnableResurrect(REZ_TAGS.some(tag => attuner?.HasAttunement(tag)));
  }

  /** Lua 1001-1021. */
  private EnableResurrect(enable: boolean): void {
    if (enable) {
      this.heart.ShowEffigy();
    } else {
      this.heart.HideEffigy();
    }
    this.buttonState.set(enable && this.ghostState.value);
  }

  /** Lua 250-272: UpdateRezButton_Enable and UpdateRezButton_Disable. */
  private updateRezButton(): void {
    if (this.rezbutton_new_task !== undefined && this.time >= this.rezbutton_new_task) {
      this.rezbutton_new_task = undefined;
      this.EnableResurrect(true);
    }
    if (this.rezbutton_lost_task !== undefined && this.time >= this.rezbutton_lost_task) {
      this.rezbutton_lost_task = undefined;
      const was_button_visible = this.buttonState.value;
      this.EnableResurrect(false);
      if (was_button_visible) {
        this.resurrectbuttonfx.PlayAnimation('break', false, () => this.resurrectbuttonfx.setVisible(false));
        this.resurrectbuttonfx.setVisible(true);
        PlaySound(EFFIGY_BREAK_SOUND);
      }
    }
  }

  advance(dt: number): void {
    this.time += dt;
    this.updateRezButton();
    this.brain.advance(dt);
    this.stomach.advance(dt);
    this.heart.advance(dt);
    this.moisturemeter.advance();
    this.boatmeter.advance(dt);
    this.wereness?.advance(dt);
  }

  private SetMoisturePercent(pct: number): void {
    // Lua 964
    const moisture = this.owner.components.moisture!;
    this.moisturemeter.SetValue(pct, moisture.GetMaxMoisture(), moisture.GetRateScale());
  }

  private MoistureDelta(data: BadgeEvents['moisturedelta']): void {
    // Lua 968
    this.SetMoisturePercent(data.new);
  }

  private SetHealthPercent(pct: number): void {
    const health = this.owner.components.health!;
    this.healthpenalty = health.penalty;
    this.heart.SetHealthPercent(pct, health.maxhealth, this.healthpenalty);
    // Lua 634: self.heart.warning_precent or .33
    if (pct <= (this.heart instanceof OldAgeBadge ? this.heart.warning_precent : 0.33)) {
      this.heart.StartWarning();
    } else {
      this.heart.StopWarning();
    }
  }

  private HealthDelta(data: StatDeltaData): void {
    const oldpenalty = this.healthpenalty;
    this.SetHealthPercent(data.newpercent);
    // Lua 645-646
    if (this.heart instanceof OldAgeBadge) {
      this.heart.HealthDelta(data);
      return;
    }
    // The health penalty pulse takes priority.
    if (oldpenalty > this.healthpenalty) {
      this.heart.PulseGreen();
    } else if (oldpenalty < this.healthpenalty) {
      this.heart.PulseRed();
    } else if (data.overtime) {
      // Ignore the red pulse for healthdelta overtime.
      if (data.newpercent > data.oldpercent) {
        this.heart.PulseGreen();
      }
    } else if (data.newpercent > data.oldpercent) {
      this.heart.PulseGreen();
    } else if (data.newpercent < data.oldpercent) {
      this.heart.PulseRed();
    }
  }

  /** Lua 903-905. */
  private SetWerenessPercent(pct: number): void {
    this.wereness?.SetPercent(pct);
  }

  /** Lua 907-919. */
  private WerenessDelta(data: StatDeltaData): void {
    this.SetWerenessPercent(data.newpercent);
    if (!data.overtime) {
      if (data.newpercent > data.oldpercent) {
        this.wereness?.PulseGreen();
        PlaySound('dontstarve/HUD/health_up');
      } else if (data.newpercent < data.oldpercent) {
        PlaySound('dontstarve/HUD/health_down');
        this.wereness?.PulseRed();
      }
    }
  }

  private SetHungerPercent(pct: number): void {
    this.stomach.SetPercent(pct, this.owner.components.hunger!.max);
    if (pct <= 0) {
      this.stomach.StartWarning();
    } else {
      this.stomach.StopWarning();
    }
  }

  private HungerDelta(data: StatDeltaData): void {
    this.SetHungerPercent(data.newpercent);
    if (!data.overtime) {
      if (data.newpercent > data.oldpercent) {
        this.stomach.PulseGreen();
      } else if (data.newpercent < data.oldpercent) {
        this.stomach.PulseRed();
      }
    }
  }

  private SetSanityPercent(pct: number): [number, number] {
    const sanity = this.owner.components.sanity!;
    const oldpenalty = this.brain.penalty;
    const newpenalty = sanity.GetPenaltyPercent();
    this.brain.SetSanityPercent(pct, sanity.max, newpenalty);
    if (sanity.IsInsane() || sanity.IsEnlightened()) {
      this.brain.StartWarning();
    } else {
      this.brain.StopWarning();
    }
    return [oldpenalty, newpenalty];
  }

  private SanityDelta(data: StatDeltaData): void {
    const [oldpenalty, newpenalty] = this.SetSanityPercent(data.newpercent);
    let green = false,
      red = false;
    if (!data.overtime) {
      if (data.newpercent > data.oldpercent) {
        green = true;
      } else if (data.newpercent < data.oldpercent) {
        red = true;
      }
    }
    if (newpenalty > oldpenalty) {
      red = true;
    } else if (newpenalty < oldpenalty) {
      green = true;
    }
    if (red) {
      this.brain.PulseRed();
    } else if (green) {
      this.brain.PulseGreen();
    }
  }
}
