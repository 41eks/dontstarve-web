import { UiAnimState } from '@dontstarve-web/display/uiAnimState';
import { PlaySound } from '@dontstarve-web/prefab/sound';
import { Badge, type BadgeArt } from './badge';
import type { BadgeOwner } from './owner';

type WereAnimMode = 'beaver' | 'moose' | 'goose';

/** Lua 28-33. */
function ShowAnimMode(animstate: UiAnimState, mode: WereAnimMode): void {
  animstate.Hide('beaver');
  animstate.Hide('moose');
  animstate.Hide('goose');
  animstate.Show(mode);
}

/** widgets/werebadge.lua: Woodie's were meter, in the stomach's place while he is transformed. `art.icon` is status_were. */
export class WereBadge extends Badge {
  /** circleframe's child: the form's ring, which "new" grows. */
  private readonly circleframe2: UiAnimState;
  /** SpawnShatterFX's UIAnim: the parent's child at the badge's position, so it plays while the badge is hidden. */
  readonly shatterfx: UiAnimState;
  private val = 100;
  private mode?: WereAnimMode;
  /** StartUpdating / StopUpdating */
  private updating = false;

  private readonly owner: BadgeOwner;

  /** Lua 4-26. */
  constructor(art: BadgeArt, owner: BadgeOwner) {
    // Lua 5-8
    super(art, [70 / 255, 112 / 255, 29 / 255], new UiAnimState(art.icon));
    this.owner = owner;
    this.circleframe2 = new UiAnimState(art.icon);
    this.shatterfx = new UiAnimState(art.icon);
    this.shatterfx.setVisible(false);
    // Lua 24-25
    this.UpdateArrow();
    this.updating = true;
  }

  protected get underNumber(): readonly UiAnimState[] {
    return [this.circleframe2, this.arrowAnim];
  }

  /** Lua 39-45. */
  SpawnNewFX(): void {
    this.circleframe2.PlayAnimation('new');
    // Not ported (Lua 41-44): one of the event's sounddefs (dontstarve.fev 2348) picks from the leif and together banks,
    // which a sound.ts layer cannot name together.
    // if self.circleframe2:IsVisible() then
    //     TheFocalPoint.SoundEmitter:PlaySound("dontstarve/common/together/petrified/post")
    // end
  }

  /** Lua 47-67. */
  SpawnShatterFX(): void {
    if (this.mode !== undefined) {
      // Lua 56
      PlaySound('dontstarve/creatures/together/lavae/egg_deathcrack');
      // Lua 59-63, and RemoveFX (Lua 35-37) on animover
      ShowAnimMode(this.shatterfx, this.mode);
      this.shatterfx.PlayAnimation('destroy', false, () => this.shatterfx.setVisible(false));
      this.shatterfx.setVisible(true);
      // Lua 65
      this.mode = undefined;
    }
  }

  /** Lua 69-85. */
  private UpdateArrow(): void {
    let anim = 'neutral';
    const { wereness } = this.owner.components;
    if (this.val > 0 && wereness !== undefined) {
      const { rate } = wereness;
      if (rate < -5) {
        anim = 'arrow_loop_decrease_most';
      } else if (rate < -0.5) {
        anim = 'arrow_loop_decrease_more';
      } else if (rate < 0) {
        anim = 'arrow_loop_decrease';
      }
    }
    this.playArrow(anim);
  }

  /** Lua 87-96. */
  override SetPercent(val: number): void {
    super.SetPercent(val);
    this.val = val;
    this.updating = val > 0 && this.shown;
    this.UpdateArrow();
  }

  /** Lua 98-104. */
  protected OnUpdate(dt: number): void {
    const { wereness } = this.owner.components;
    if (this.updating && wereness !== undefined) {
      this.SetPercent(Math.max(0, this.val + (wereness.rate * dt) / 100));
    }
  }

  /** Lua 106-116. */
  protected override OnShow(): void {
    this.mode = (this.owner.hasTag('beaver') && 'beaver') || (this.owner.hasTag('weremoose') && 'moose') || 'goose';
    ShowAnimMode(this.circleframe2, this.mode);
    this.circleframe2.SetPercent('new', 1);
    if (this.val > 0) {
      this.updating = true;
    }
  }

  /** Lua 118-120. */
  protected override OnHide(): void {
    this.updating = false;
  }
}
