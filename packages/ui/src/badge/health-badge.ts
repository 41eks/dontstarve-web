import type { UiAnimAsset } from '@dontstarve-web/animation/uiAnim';
import { PlaySound } from '@dontstarve-web/prefab/sound';
import { UiAnimState } from '@dontstarve-web/display/uiAnimState';
import { Badge, type BadgeArt } from './badge';
import type { BadgeOwner } from './owner';

/** statusdisplays.lua 331: self.heart.effigybreaksound */
export const EFFIGY_BREAK_SOUND = 'dontstarve/creatures/together/lavae/egg_deathcrack';

const BLACK = [0, 0, 0] as const;

export interface HealthBadgeArt extends BadgeArt {
  /** status_abigail: the bufficon's build. */
  readonly buff: UiAnimAsset;
}

/**
 * widgets/healthbadge.lua with the arrow branches whose sources exist here (starving, sleep healing and regen
 * equipment) and the meat effigy. The gravestone effigy, ghostly elixir buffs, acid, corrosives, health regen debuffs and the WX-78 shield have no
 * source yet, so their children stay hidden; the bufficon shows its idle buff_none.
 */
export class HealthBadge extends Badge {
  private readonly topperanim: UiAnimState;
  private readonly circleframe2: UiAnimState;
  private readonly effigyanim: UiAnimState;
  private readonly bufficon: UiAnimState;
  /** Badge time at which HideEffigy's PlayEffigyBreakSound runs. */
  private breakSoundTime?: number;
  effigy = false;

  private readonly owner: BadgeOwner;

  constructor(art: HealthBadgeArt, owner: BadgeOwner) {
    super(art, [174 / 255, 21 / 255, 21 / 255]);
    this.owner = owner;
    this.hideCircleframeRing();
    this.topperanim = new UiAnimState(art.meter);
    this.topperanim.SetMultColour(BLACK);
    this.topperanim.SetScale(1, -1);
    this.topperanim.SetPercent('anim', 1);
    this.circleframe2 = new UiAnimState(art.meter);
    this.circleframe2.PlayAnimation('frame');
    // Lua 48-55
    this.effigyanim = new UiAnimState(art.icon);
    this.effigyanim.PlayAnimation('effigy_deactivate');
    this.effigyanim.setVisible(false);
    this.bufficon = new UiAnimState(art.buff);
    this.bufficon.SetScale(-1, 1);
    this.bufficon.PlayAnimation('buff_none');
  }

  protected get underNumber(): readonly UiAnimState[] {
    return [this.topperanim, this.circleframe2, this.arrowAnim, this.effigyanim, this.bufficon];
  }

  /** HealthBadge:SetPercent(val, max, penaltypercent) */
  SetHealthPercent(val: number, max: number, penaltypercent = 0): void {
    this.SetPercent(val, max);
    this.topperanim.SetPercent('anim', 1 - penaltypercent);
  }

  /** Lua 173-184, without the grave type. */
  ShowEffigy(): void {
    if (!this.effigyanim.shown) {
      this.effigyanim.PlayAnimation('effigy_activate');
      this.effigyanim.PushAnimation('effigy_idle', false);
      this.effigyanim.setVisible(true);
    }
    this.effigy = true;
  }

  /** Lua 195-212, without the grave type. */
  HideEffigy(): void {
    this.effigy = false;
    if (this.effigyanim.shown) {
      // Lua 6-10: OnEffigyDeactivated hides it once the clip is over.
      this.effigyanim.PlayAnimation('effigy_deactivate', false, () => this.effigyanim.setVisible(false));
      this.breakSoundTime = this.time + (7 / 30) * 1000;
    }
  }

  protected OnUpdate(): void {
    // Lua 187-193: PlayEffigyBreakSound
    if (this.breakSoundTime !== undefined && this.time >= this.breakSoundTime) {
      this.breakSoundTime = undefined;
      if (this.effigyanim.playback.value?.clip.name === 'effigy_deactivate' && !this.owner.ghostMode?.value) {
        PlaySound(EFFIGY_BREAK_SOUND);
      }
    }
    const { components } = this.owner;
    const down = components.hunger?.IsStarving() ? '_most' : undefined;
    // Show the up-arrow when we're sleeping (but not in a straw roll: that doesn't heal us).
    const up =
      down === undefined &&
      (components.sleepingbaguser?.bed?.healthsleep === true || components.inventory?.EquipHasTag('regen') === true) &&
      components.health?.IsHurt() === true;
    const anim = (down !== undefined && `arrow_loop_decrease${down}`) || (!up && 'neutral') || 'arrow_loop_increase';
    this.playArrow(anim);
  }
}
