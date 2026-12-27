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
 * widgets/badge.lua: what every badge has, a custom `anim` one included: pulse, warning, num, and Widget's Show and
 * Hide. The badge only declares its children's animations and number; UiDisplay plays and draws them. Badge time only
 * runs while the HUD's game frames do (dont_update_while_paused).
 */
export abstract class BadgeBase {
  /** Badge milliseconds, for the widget's own delays. */
  protected time = 0;
  percent = 1;
  private readonly focusedState = createSignal(false);
  private readonly numState = createSignal('');
  /** num's string, tracked. */
  readonly numberSignal: ReadonlySignal<string> = readonlySignal(this.numState);
  protected readonly numText = badgeText(this.focusedState, this.numState);
  protected readonly pulse: UiAnimState;
  private readonly pulseArt: UiAnimAsset;
  readonly warning: UiAnimState;
  private warningstarted = false;
  private warningDelayUntil: number | undefined;
  private readonly shownState = createSignal(true);
  /** self.shown, tracked. */
  readonly shownSignal: ReadonlySignal<boolean> = readonlySignal(this.shownState);

  constructor(pulse: UiAnimAsset) {
    this.pulseArt = pulse;
    this.pulse = new UiAnimState(pulse);
    this.warning = new UiAnimState(pulse);
    this.warning.setVisible(false);
  }

  /** The badge's children in drawing order. */
  abstract get nodes(): readonly UiNode[];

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

  protected setNumber(value: number): void {
    this.numState.set(String(value));
  }

  get warningVisible(): boolean {
    return this.warning.shown;
  }

  get shown(): boolean {
    return this.shownState.value;
  }

  /** Widget:Show, which calls OnShow also when the widget is already shown. */
  Show(): void {
    this.shownState.set(true);
    this.OnShow();
  }

  /** Widget:Hide */
  Hide(): void {
    this.shownState.set(false);
    this.OnHide();
  }

  protected OnShow(): void {}

  protected OnHide(): void {}

  private pulseWith(colour: Rgb, delay: number): void {
    this.pulse.SetMultColour(colour);
    this.pulse.PlayAnimation('pulse');
    this.warning.setVisible(false);
    this.warningDelayUntil = this.time + delay;
  }

  PulseGreen(): void {
    this.pulseWith(GREEN, 2 * animationLength(this.pulseArt, 'pulse'));
  }

  PulseRed(): void {
    this.pulseWith(RED, animationLength(this.pulseArt, 'pulse'));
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
    this.OnUpdate(dt / 1000);
  }

  /** The widget's OnUpdate, with dt in seconds. */
  protected abstract OnUpdate(dt: number): void;
}

/**
 * widgets/badge.lua without circular_meter or a custom anim: pulse, warning, backing, anim, anim_bonus, circleframe,
 * underNumber and num, declared in that child order.
 */
export abstract class Badge extends BadgeBase {
  private readonly backing: UiAnimState;
  private readonly anim: UiAnimState;
  private readonly circleframe: UiAnimState;
  /** The arrow, whose clip says how fast the stat changes. */
  readonly arrowAnim: UiAnimState;

  protected readonly art: BadgeArt;

  /** `circleframe` replaces the status_meter one that shows the icon build's "icon" (Lua's iconbuild == nil). */
  constructor(art: BadgeArt, tint: Rgb, circleframe?: UiAnimState) {
    super(art.pulse);
    this.art = art;
    this.backing = new UiAnimState(art.meter);
    this.backing.PlayAnimation('bg');
    this.anim = new UiAnimState(art.meter);
    this.anim.SetMultColour(tint);
    this.anim.SetPercent('anim', 0);
    if (circleframe) {
      this.circleframe = circleframe;
    } else {
      this.circleframe = new UiAnimState(art.meter);
      this.circleframe.OverrideSymbol('icon', art.icon, 'icon');
    }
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

  /** The arrow animation the badge last played. */
  get arrow(): string {
    return this.arrowAnim.playback.value!.clip.name;
  }

  protected playArrow(name: string): void {
    if (this.arrow !== name) {
      this.arrowAnim.PlayAnimation(name, true);
    }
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
    this.setNumber(Math.ceil(val * max));
    this.percent = val;
  }
}
