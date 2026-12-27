import { animationLength, loadUiAnim, type Rgb, type UiAnimAsset } from '@dontstarve-web/animation/uiAnim';
import { UiAnimState } from '@dontstarve-web/display/uiAnimState';
import type { UiNode, UiTextJson } from '@dontstarve-web/display/uiDisplay';
import { createMemo, createSignal, readonlySignal, type ReadonlySignal } from '@dontstarve-web/signals';

const RED: Rgb = [1, 0, 0];
const GREEN: Rgb = [0, 1, 0];

export interface BadgeArt {
  readonly meter: UiAnimAsset;
  readonly pulse: UiAnimAsset;
  readonly icon: UiAnimAsset;
  /** sanity_arrow, which every stat badge's arrow plays. */
  readonly arrow: UiAnimAsset;
}

/** Badge._ctor's status_meter + hunger_health_pulse art, with the icon build circleframe overrides "icon" from. */
export async function loadBadgeArt(animRoot: string, iconbuild: string): Promise<BadgeArt> {
  const [meter, pulse, icon, arrow] = await Promise.all([
    loadUiAnim(animRoot, 'status_meter'),
    loadUiAnim(animRoot, 'hunger_health_pulse'),
    loadUiAnim(animRoot, iconbuild, iconbuild !== 'status_hunger'),
    loadUiAnim(animRoot, 'sanity_arrow'),
  ]);
  return { meter, pulse, icon, arrow };
}

/** num, shown while the badge is focused. */
export function badgeText(
  focused: ReadonlySignal<boolean>,
  num: ReadonlySignal<string>,
): ReadonlySignal<UiTextJson | undefined> {
  return createMemo(() =>
    focused.get()
      ? {
          text: num.get(),
          x: 3,
          y: 0,
          font: "33px Georgia, 'Noto Sans SC', serif",
          colour: '#ffffff',
          shadowColour: '#000000',
          shadowBlur: 3,
        }
      : undefined,
  );
}

/**
 * widgets/badge.lua without circular_meter or a custom anim: pulse, warning, backing, anim, anim_bonus, circleframe,
 * underNumber and num, declared in that child order. The badge only declares its children's animations, fill and
 * number; UiDisplay plays and draws them. Badge time only runs while the HUD's game frames do
 * (dont_update_while_paused).
 */
export abstract class Badge {
  /** Badge milliseconds, for the widget's own delays. */
  protected time = 0;
  percent = 1;
  private readonly focusedState = createSignal(false);
  private readonly numState = createSignal('');
  /** num's string, tracked. */
  readonly numberSignal: ReadonlySignal<string> = readonlySignal(this.numState);
  private readonly numText = badgeText(this.focusedState, this.numState);
  private readonly pulse: UiAnimState;
  readonly warning: UiAnimState;
  private warningstarted = false;
  private warningDelayUntil: number | undefined;
  private readonly backing: UiAnimState;
  private readonly anim: UiAnimState;
  private readonly circleframe: UiAnimState;
  /** The arrow, whose clip says how fast the stat changes. */
  readonly arrowAnim: UiAnimState;

  protected readonly art: BadgeArt;

  constructor(art: BadgeArt, tint: Rgb) {
    this.art = art;
    this.pulse = new UiAnimState(art.pulse);
    this.warning = new UiAnimState(art.pulse);
    this.warning.setVisible(false);
    this.backing = new UiAnimState(art.meter);
    this.backing.PlayAnimation('bg');
    this.anim = new UiAnimState(art.meter);
    this.anim.SetMultColour(tint);
    this.anim.SetPercent('anim', 0);
    this.circleframe = new UiAnimState(art.meter);
    this.circleframe.OverrideSymbol('icon', art.icon, 'icon');
    this.circleframe.SetPercent('frame', 0);
    this.arrowAnim = new UiAnimState(art.arrow);
    this.arrowAnim.PlayAnimation('neutral', true);
  }

  /** The badge's children in drawing order. anim_bonus is hidden: these badges never pass SetPercent a bonus value. */
  get nodes(): readonly UiNode[] {
    return [
      this.pulse,
      this.warning,
      this.backing,
      this.anim,
      this.circleframe,
      ...this.underNumber,
      { text: this.numText },
    ];
  }

  /** underNumber's children. */
  protected abstract get underNumber(): readonly UiAnimState[];

  get focused(): boolean {
    return this.focusedState.value;
  }

  /** Badge:OnGainFocus / OnLoseFocus show and hide num. */
  set focused(value: boolean) {
    this.focusedState.set(value);
  }

  /** num's string. */
  get number(): string {
    return this.numState.value;
  }

  /** The arrow animation the badge last played. */
  get arrow(): string {
    return this.arrowAnim.playback.value!.clip.name;
  }

  protected playArrow(name: string): void {
    if (this.arrow !== name) {
      this.arrowAnim.PlayAnimation(name, true);
    }
  }

  get warningVisible(): boolean {
    return this.warning.shown;
  }

  /** circleframe:Hide("frame") leaves the icon; the badge's circleframe2 draws the ring. */
  protected hideCircleframeRing(): void {
    this.circleframe.Hide('frame');
  }

  /** The fill's colour, circleframe's "icon" symbol and, where given, the backing's "bg" symbol from the icon build. */
  protected dress(tint: Rgb, icon: string, bg?: string): void {
    this.anim.SetMultColour(tint);
    this.circleframe.OverrideSymbol('icon', this.art.icon, icon);
    if (bg === undefined) {
      this.backing.ClearOverrideSymbol('bg');
    } else {
      this.backing.OverrideSymbol('bg', this.art.icon, bg);
    }
  }

  /** Badge:SetPercent(val, max) */
  SetPercent(val: number, max = 100): void {
    this.anim.SetPercent('anim', 1 - val);
    this.circleframe.SetPercent('frame', 1 - val);
    this.numState.set(String(Math.ceil(val * max)));
    this.percent = val;
  }

  private pulseWith(colour: Rgb, delay: number): void {
    this.pulse.SetMultColour(colour);
    this.pulse.PlayAnimation('pulse');
    this.warning.setVisible(false);
    this.warningDelayUntil = this.time + delay;
  }

  PulseGreen(): void {
    this.pulseWith(GREEN, 2 * animationLength(this.art.pulse, 'pulse'));
  }

  PulseRed(): void {
    this.pulseWith(RED, animationLength(this.art.pulse, 'pulse'));
  }

  StopWarning(): void {
    if (this.warningstarted) {
      this.warningstarted = false;
      this.warning.setVisible(false);
    }
  }

  StartWarning(colour: Rgb = RED): void {
    this.warning.SetMultColour(colour);
    if (!this.warningstarted) {
      this.warningstarted = true;
      if (this.warningDelayUntil === undefined && !this.warningVisible) {
        this.showWarning();
      }
    }
  }

  private showWarning(): void {
    this.warning.setVisible(true);
    this.warning.PlayAnimation('pulse', true);
  }

  /** Advances badge time by `dt` milliseconds and runs the widget's OnUpdate. */
  advance(dt: number): void {
    this.time += dt;
    if (this.warningDelayUntil !== undefined && this.time >= this.warningDelayUntil) {
      // CheckWarning
      this.warningDelayUntil = undefined;
      if (this.warningstarted && !this.warningVisible) {
        this.showWarning();
      }
    }
    this.OnUpdate();
  }

  protected abstract OnUpdate(): void;
}
