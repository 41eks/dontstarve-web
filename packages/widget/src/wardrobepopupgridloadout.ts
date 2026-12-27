import { IsValidClothing } from '../../componets/src/clothing';
import { POPUPS, type PopupInst } from '../../componets/src/popupmanager';
import { Image } from './image';
import { LoadoutSelect } from './loadoutselect';
import { Menu } from './menu';
import type { CharacterSkins, PlayerProfile } from './playerprofile';
import { GetSkinModeFromBuild, STRINGS, TheInventory, type SkinModePlayer } from './skinsutils';
import { KillUIAnimsWithin } from './uianim';
import { Widget } from './widget';

// Lua 8. constants.lua RESOLUTION_X = 1280.
const SCREEN_OFFSET = -0.38 * 1280;

/** The player whose wardrobe the screen dresses. */
export type WardrobeOwner = SkinModePlayer & PopupInst;

/** networking.lua's client table entry of the player: the skins the player wears. */
export interface WardrobeClientTable {
  readonly base_skin?: string;
  readonly body_skin?: string;
  readonly hand_skin?: string;
  readonly legs_skin?: string;
  readonly feet_skin?: string;
}

/** What the screen reaches outside the widget tree: the front end's screen stack, the pause and the camera. */
export interface WardrobeFrontEnd {
  /** TheFrontEnd:PopScreen(screen): the front end removes the screen and destroys it. */
  PopScreen(screen: GridWardrobePopupScreen): void;
  /** mainfunctions.lua SetAutopaused. */
  SetAutopaused(autopause: boolean): void;
  /** TheCamera:PushScreenHOffset(screen, offset): the world shifts aside while the screen is valid. */
  PushScreenHOffset(screen: GridWardrobePopupScreen, offset: number): void;
}

/** skinsutils.lua 1538-1549 GetSkinsDataFromClientTableData: the base skin and clothing. */
function GetSkinsDataFromClientTableData(data: WardrobeClientTable): [string | undefined, CharacterSkins] {
  // Lua 1539-1545
  const clothing = { body: data.body_skin, hand: data.hand_skin, legs: data.legs_skin, feet: data.feet_skin };
  // Lua 1548. Not ported: the vanity items and event level, which the wardrobe ignores.
  return [data.base_skin, clothing];
}

/**
 * screens/redux/wardrobepopupgridloadout.lua: the wardrobe the player dresses at. Not ported: gift items
 * (recent_item_types), the monkey curse, controllers and help text, and the server pause widget.
 */
export class GridWardrobePopupScreen extends Widget {
  readonly owner_player: WardrobeOwner;
  readonly profile: PlayerProfile;
  private readonly frontend: WardrobeFrontEnd;
  readonly proot: Widget;
  readonly initial_skins: CharacterSkins;
  readonly previous_default_skins: CharacterSkins;
  readonly loadout: LoadoutSelect;
  readonly menu: Menu;
  readonly default_focus: Widget;
  timestamp?: number;
  /** Lua self.inst:IsValid(): the screen has not been destroyed. */
  private valid = true;

  /** `client_table` is TheNet:GetClientTableForUser(ThePlayer.userid), which the HUD reads. */
  constructor(
    owner_player: WardrobeOwner,
    profile: PlayerProfile,
    client_table: WardrobeClientTable | undefined,
    frontend: WardrobeFrontEnd,
  ) {
    // Lua 15
    super('GridWardrobePopupScreen', document.createElement('div'));
    this.element.className = 'widget-screen widget-wardrobepopup';
    this.frontend = frontend;
    // Lua 17
    this.owner_player = owner_player;
    // Lua 18
    this.profile = profile;
    // Not ported (Lua 20): previous_active_screen, which nothing reads.
    // Lua 40-43. The screen's CSS anchors the root in the middle and scales it proportionally.
    this.proot = this.AddChild(new Widget('ROOT', document.createElement('div')));
    this.proot.element.className = 'widget-screen-root';
    // Not ported (Lua 45-46): root, which no child uses.
    // Lua 48
    const bg = this.proot.AddChild(new Image('images/bg_redux_wardrobe_bg.xml', 'wardrobe_bg.tex'));
    // Lua 49
    bg.SetScale(0.8);
    // Lua 50
    bg.SetPosition(-200, 0);
    // Lua 51
    bg.SetTint(1, 1, 1, 0.76);
    // Lua 54
    if (client_table !== undefined) {
      // Lua 55
      const [base_skin, clothing] = GetSkinsDataFromClientTableData(client_table);
      // Lua 57
      this.initial_skins = {
        base: base_skin,
        body: clothing.body,
        feet: clothing.feet,
        hand: clothing.hand,
        legs: clothing.legs,
      };
    } else {
      // Lua 59
      this.initial_skins = {};
    }
    // Lua 63
    this.previous_default_skins = profile.GetSkinsForCharacter(this.owner_player.prefab);
    // Not ported (Lua 65-71): the gift item just opened, which gifts are not ported to give.
    // Lua 73
    this.profile.SetSkinsForCharacter(this.owner_player.prefab, this.initial_skins);
    // Lua 76
    const starting_skintype = GetSkinModeFromBuild(this.owner_player);
    // Not ported (Lua 78-87): the monkey curse, which is not ported.
    // Lua 89
    this.loadout = this.proot.AddChild(new LoadoutSelect(profile, this.owner_player.prefab, starting_skintype, true));
    // Lua 90
    this.loadout.SetDefaultMenuOption();
    // Lua 92
    const offline = !TheInventory.HasSupportForOfflineSkins();
    // Lua 94
    const buttons: { text: string; cb: () => void }[] = [];
    // Lua 95
    if (offline) {
      // Not ported (Lua 96): the offline OK button: the account owns every imported item offline.
    } else {
      // Lua 98
      buttons.push({ text: STRINGS.UI.WARDROBE_POPUP.CANCEL, cb: () => this.Cancel() });
      // Lua 99
      buttons.push({ text: STRINGS.UI.WARDROBE_POPUP.SET, cb: () => this.Close() });
    }
    // Lua 102
    const spacing = 70;
    // Lua 103
    this.menu = this.proot.AddChild(new Menu(buttons, spacing, false, 'carny_long', undefined, 30));
    // Lua 105
    this.loadout.SetPosition(-306, 0);
    // Lua 106
    this.menu.SetPosition(493, -260);
    // Not ported (Lua 109-112): the menu hides for controllers.
    // Lua 114
    this.default_focus = this.loadout;
    // Lua 116
    this.frontend.PushScreenHOffset(this, SCREEN_OFFSET);
    // Not ported (Lua 118): controller focus.
    // Lua 120
    this.frontend.SetAutopaused(true);
  }

  /** Lua 127-145. The front end calls it when it pops the screen. */
  OnDestroy(): void {
    // Lua 128
    this.frontend.SetAutopaused(false);
    // Lua 130. The camera drops the offset once the screen is no longer valid.
    this.frontend.PushScreenHOffset(this, SCREEN_OFFSET);
    // Lua 131: Screen.OnDestroy kills the widget and its UIAnims.
    KillUIAnimsWithin(this.element);
    this.Kill();
    this.valid = false;
    // Lua 133
    this.profile.SetSkinsForCharacter(this.loadout.currentcharacter, this.previous_default_skins);
    // Not ported (Lua 139-144): popups owned by the wardrobe, which none of the ported ones opens.
  }

  IsValid(): boolean {
    return this.valid;
  }

  /** Lua 147-159 */
  OnBecomeActive(): void {
    // Lua 150
    if (this.loadout.explorer_panels) {
      // Lua 151
      for (const sub_screen of Object.values(this.loadout.explorer_panels)) {
        // Lua 152
        sub_screen.RefreshInventory();
      }
    }
    // Not ported (Lua 156-158): controller focus.
  }

  /** Lua 161-172 */
  GetTimestamp(): number {
    // Lua 162
    const templist = TheInventory.GetFullInventory();
    // Lua 163
    let timestamp = 0;
    // Lua 165
    for (const v of templist) {
      // Lua 166
      if (v.modified_time > timestamp) {
        // Lua 167
        timestamp = v.modified_time;
      }
    }
    // Lua 171
    return timestamp;
  }

  /** Lua 179-191, for the keyboard's cancel. */
  OnControlCancel(): void {
    // Lua 183
    this.Cancel();
  }

  Cancel(): void {
    // Lua 194
    this.Reset();
    // Lua 195
    this.Close();
  }

  Reset(): void {
    // Lua 199
    this.loadout.selected_skins = { ...this.initial_skins };
  }

  Close(): void {
    // Lua 203
    const skins = this.loadout.selected_skins;
    // Lua 205
    let data: CharacterSkins = {};
    // Lua 206
    if (TheInventory.HasSupportForOfflineSkins()) {
      // Lua 207
      data = { ...skins };
    }
    const character = this.loadout.currentcharacter;
    // Lua 210
    if (!data.base || data.base === character || !TheInventory.CheckOwnership(data.base)) {
      data.base = `${character}_none`;
    }
    // Lua 211
    if (!IsValidClothing(data.body) || !TheInventory.CheckOwnership(data.body)) {
      data.body = '';
    }
    // Lua 212
    if (!IsValidClothing(data.hand) || !TheInventory.CheckOwnership(data.hand)) {
      data.hand = '';
    }
    // Lua 213
    if (!IsValidClothing(data.legs) || !TheInventory.CheckOwnership(data.legs)) {
      data.legs = '';
    }
    // Lua 214
    if (!IsValidClothing(data.feet) || !TheInventory.CheckOwnership(data.feet)) {
      data.feet = '';
    }
    // Lua 216
    POPUPS.WARDROBE.Close(this.owner_player, data.base, data.body, data.hand, data.legs, data.feet);
    // Lua 218
    this.timestamp = this.GetTimestamp();
    // Not ported (Lua 219): SetCollectionTimestamp: the account's items never change.
    // Lua 221
    this.frontend.PopScreen(this);
  }

  OnUpdate(dt: number): void {
    // Lua 233
    this.loadout.OnUpdate(dt);
  }
}
