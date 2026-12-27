import type { Rgb } from '@dontstarve-web/animation/uiAnim';
import { UiAnimState } from '@dontstarve-web/display/uiAnimState';
import type { UiNode } from '@dontstarve-web/display/uiDisplay';
import { Badge, type BadgeArt } from './badge';
import type { BadgeOwner } from './owner';

const SANITY_TINT: Rgb = [232 / 255, 123 / 255, 15 / 255];
const LUNACY_TINT: Rgb = [191 / 255, 232 / 255, 240 / 255];
const BLACK: Rgb = [0, 0, 0];
const SANITY_MODE_INSANITY = 0;
const SANITY_MODE_LUNACY = 1;
const FRAME_MS = 1000 / 30;

/** constants.lua RATE_SCALE */
const INCREASE_RATE_SCALE_ANIM: Record<number, string> = {
  1: 'arrow_loop_increase_most',
  2: 'arrow_loop_increase_more',
  3: 'arrow_loop_increase',
};
const DECREASE_RATE_SCALE_ANIM: Record<number, string> = {
  4: 'arrow_loop_decrease_most',
  5: 'arrow_loop_decrease_more',
  6: 'arrow_loop_decrease',
};
/** TUNING.SLEEP_SANITY_PER_TICK / TUNING.SLEEP_TICK_PERIOD */
const SLEEP_RATE = 1 / 1;

/** widgets/sanitybadge.lua; sanity has no ghost drain source yet, so ghostanim stays hidden. */
export class SanityBadge extends Badge {
  private sanitymode = SANITY_MODE_INSANITY;
  private val = 1;
  private max = 100;
  private penaltypercent = 0;
  private readonly topperanim: UiAnimState;
  private readonly circleframe2: UiAnimState;
  private transitionAt: number | undefined;
  /** SpawnTransitionFX: a sibling UIAnim at the badge's position, killed on animover. */
  private readonly transitionFx: UiAnimState;

  private readonly owner: BadgeOwner;

  constructor(art: BadgeArt, owner: BadgeOwner) {
    super(art, SANITY_TINT);
    this.owner = owner;
    this.hideCircleframeRing();
    this.topperanim = new UiAnimState(art.meter);
    this.topperanim.SetMultColour(BLACK);
    this.topperanim.SetScale(1, -1);
    this.topperanim.SetPercent('anim', 1);
    this.circleframe2 = new UiAnimState(art.icon);
    this.circleframe2.OverrideSymbol('frame_circle', art.meter, 'frame_circle');
    this.circleframe2.Hide('FX');
    this.circleframe2.PlayAnimation('frame');
    this.transitionFx = new UiAnimState(art.icon);
    this.transitionFx.Hide('frame');
    this.transitionFx.setVisible(false);
  }

  get mode(): number {
    return this.sanitymode;
  }

  protected get underNumber(): readonly UiAnimState[] {
    return [this.topperanim, this.circleframe2, this.arrowAnim];
  }

  override get nodes(): readonly UiNode[] {
    return [...super.nodes, this.transitionFx];
  }

  /** SanityBadge:DoTransition */
  private DoTransition(): void {
    const mode = this.owner.components.sanity?.GetSanityMode() ?? SANITY_MODE_INSANITY;
    if (this.sanitymode !== mode) {
      this.sanitymode = mode;
      if (mode === SANITY_MODE_INSANITY) {
        this.dress(SANITY_TINT, 'icon');
      } else {
        this.dress(LUNACY_TINT, 'lunacy_icon', 'lunacy_bg');
      }
      this.SetPercent(this.val, this.max);
    }
    this.transitionAt = undefined;
  }

  /** SanityBadge:SetPercent(val, max, penaltypercent) */
  SetSanityPercent(val: number, max: number, penaltypercent = 0): void {
    this.val = val;
    this.max = max;
    this.SetPercent(val, max);
    this.penaltypercent = penaltypercent;
    this.topperanim.SetPercent('anim', 1 - penaltypercent);

    const mode = this.owner.components.sanity?.GetSanityMode() ?? SANITY_MODE_INSANITY;
    if (mode !== this.sanitymode) {
      if (this.transitionAt !== undefined) {
        this.transitionAt = undefined;
        this.DoTransition();
      }
      const anim = this.sanitymode !== SANITY_MODE_INSANITY ? 'transition_sanity' : 'transition_lunacy';
      this.circleframe2.PlayAnimation(anim);
      this.transitionFx.PlayAnimation(anim, false, () => this.transitionFx.setVisible(false));
      this.transitionFx.setVisible(true);
      this.circleframe2.PushAnimation('frame', false);
      this.transitionAt = this.time + 6 * FRAME_MS;
    }
  }

  get penalty(): number {
    return this.penaltypercent;
  }

  override PulseGreen(): void {
    if (this.sanitymode === SANITY_MODE_LUNACY) {
      super.PulseRed();
    } else {
      super.PulseGreen();
    }
  }

  override PulseRed(): void {
    if (this.sanitymode === SANITY_MODE_LUNACY) {
      super.PulseGreen();
    } else {
      super.PulseRed();
    }
  }

  protected OnUpdate(): void {
    if (this.transitionAt !== undefined && this.time >= this.transitionAt) {
      this.DoTransition();
    }
    const sanity = this.owner.components.sanity;
    let anim = 'neutral';
    if (sanity) {
      if (this.owner.hasTag('sleeping')) {
        // At night, sanity pings between .9999 and 1 of max, so make an exception for the arrow.
        if (sanity.GetPercentWithPenalty() < 1) {
          anim =
            INCREASE_RATE_SCALE_ANIM[
              (SLEEP_RATE > 0.2 && 1) || (SLEEP_RATE > 0.1 && 2) || (SLEEP_RATE > 0.01 && 3) || 0
            ];
        }
      } else {
        const ratescale = sanity.GetRateScale();
        if (INCREASE_RATE_SCALE_ANIM[ratescale]) {
          if (sanity.GetPercentWithPenalty() < 1) {
            anim = INCREASE_RATE_SCALE_ANIM[ratescale];
          }
        } else if (DECREASE_RATE_SCALE_ANIM[ratescale]) {
          if (sanity.GetPercentWithPenalty() > 0) {
            anim = DECREASE_RATE_SCALE_ANIM[ratescale];
          }
        }
      }
    }
    this.playArrow(anim);
  }
}
