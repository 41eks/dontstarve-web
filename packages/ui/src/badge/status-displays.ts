import { loadUiAnim } from '@dontstarve-web/animation/uiAnim';
import { loadBadgeArt } from './badge';
import { UiAnimState } from '@dontstarve-web/display/uiAnimState';
import { PlaySound } from '@dontstarve-web/prefab/sound';
import { createEffect, createSignal, readonlySignal, watchSignal } from '@dontstarve-web/signals';
import { EFFIGY_BREAK_SOUND, HealthBadge } from './health-badge';
import { HungerBadge } from './hunger-badge';
import { MoistureMeter } from './moisture-meter';
import { SanityBadge } from './sanity-badge';
import type { BadgeOwner, BadgeEvents, StatDeltaData } from './owner';

export async function loadStatusArt(animRoot: string) {
  const [buff, hunger, health, sanity, wet, effigy] = await Promise.all([
    loadUiAnim(animRoot, 'status_abigail'),
    loadBadgeArt(animRoot, 'status_hunger'),
    loadBadgeArt(animRoot, 'status_health'),
    loadBadgeArt(animRoot, 'status_sanity'),
    loadUiAnim(animRoot, 'status_wet', false),
    loadUiAnim(animRoot, 'effigy_button'),
  ]);
  return {
    hunger,
    health: { ...health, buff },
    sanity,
    effigy,
    moisture: { meter: hunger.meter, icon: wet, arrow: hunger.arrow },
  };
}
export type StatusArt = Awaited<ReturnType<typeof loadStatusArt>>;

/** Lua 348: 15 * FRAMES, in badge milliseconds. */
const REZ_BUTTON_DELAY = 500;
const REZ_TAGS = ['remoteresurrector', 'gravestoneresurrector'] as const;

/**
 * widgets/statusdisplays.lua: the brain, stomach and heart badges with their owner's delta events, and the resurrect
 * button that takes their place for an attuned ghost. The grave type (wendy_resurrectiongrave) has no art of its own.
 */
export class StatusDisplays {
  readonly brain: SanityBadge;
  readonly stomach: HungerBadge;
  readonly heart: HealthBadge;
  readonly moisturemeter: MoistureMeter;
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
    this.heart = new HealthBadge(art.health, owner);
    // Lua 335-337
    this.moisturemeter = new MoistureMeter(art.moisture);
    // Lua 342-348
    this.resurrectbuttonfx = new UiAnimState(art.effigy);
    this.resurrectbuttonfx.setVisible(false);
    const { health, hunger, sanity, moisture } = owner.components;
    // OnSetPlayerMode
    this.stops = [
      owner.ListenForEvent('healthdelta', (_inst, data) => this.HealthDelta(data)),
      owner.ListenForEvent('hungerdelta', (_inst, data) => this.HungerDelta(data)),
      owner.ListenForEvent('sanitydelta', (_inst, data) => this.SanityDelta(data)),
      // Lua 42-45
      owner.ListenForEvent('moisturedelta', (_inst, data) => this.MoistureDelta(data)),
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
    if (owner.ghostMode) {
      const ghostMode = watchSignal(owner.ghostMode, stop => this.stops.push(stop));
      this.stops.push(createEffect(() => this.SetGhostMode(ghostMode.get())));
    } else {
      this.SetGhostMode(false);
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
  }

  dispose(): void {
    this.stops.splice(0).forEach(stop => stop());
  }

  /** Lua 539-622. */
  private SetGhostMode(ghostmode: boolean): void {
    this.ghostState.set(ghostmode);
    if (ghostmode) {
      this.heart.StopWarning();
      this.stomach.StopWarning();
      this.brain.StopWarning();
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
    if (pct <= 0.33) {
      this.heart.StartWarning();
    } else {
      this.heart.StopWarning();
    }
  }

  private HealthDelta(data: StatDeltaData): void {
    const oldpenalty = this.healthpenalty;
    this.SetHealthPercent(data.newpercent);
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
