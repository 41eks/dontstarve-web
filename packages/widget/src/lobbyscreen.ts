import { GetSelectableCharacterList } from './characterlist';
import { CharacterButton, CharacterSelect, type CharacterDetailsWidget } from './characterselect';
import {
  GetCharacterDescription,
  SetHeroNameTexture_Gold,
  SetOvalPortraitTexture,
  type CharacterTunings,
} from './characterutil';
import { Image } from './image';
import { LoadoutSelect } from './loadoutselect';
import type { CharacterSkins, PlayerProfile } from './playerprofile';
import type { FrontEnd } from './popupdialog';
import { DisplayCharacterUnownedPopup, IsCharacterOwned, STRINGS } from './skinsutils';
import {
  BackButton_BesideLeftSidebar,
  LeftSideBarBackground,
  MakeStartingInventoryWidget,
  MakeUIStatusBadge,
  ScreenRoot,
  ScreenTitle_BesideLeftSideBar,
  StandardButton,
  type BackButtonButton,
  type StandardImageButton,
  type StartingInventoryWidget,
  type UIStatusBadge,
} from './templates';
import { Text, UICOLOURS } from './text';
import { Widget } from './widget';

// screens/redux/lobbyscreen.lua: picking a character and its clothes before spawning into the world.

/** mainfunctions.lua OnUserPickedCharacter's parameters. */
export type LobbyCallback = (
  char: string,
  skin_base: string | undefined,
  clothing_body: string | undefined,
  clothing_hand: string | undefined,
  clothing_legs: string | undefined,
  clothing_feet: string | undefined,
) => void;

/** util.lua GetRandomItem */
function GetRandomItem<T>(choices: readonly T[]): T {
  return choices[Math.floor(Math.random() * choices.length)];
}

/** Lua 26-35 */
function StartGame(this_: LobbyScreen): void {
  // Not ported (Lua 27-29): this.startbutton, which the redux lobby never sets.
  // Lua 31
  if (this_.cb) {
    // Lua 32
    const skins = this_.currentskins ?? {};
    // parameters are base_prefab, skin_base, clothing_body, clothing_hand, then clothing_legs
    // Lua 33
    this_.cb(this_.character_for_game!, skins.base, skins.body, skins.hand, skins.legs, skins.feet);
  }
}

/** Lua 37-39: a step of the lobby, which the screen shows one at a time. */
abstract class LobbyPanel extends Widget {
  title = '';
  next_button_title?: string;
  OnNextButton?(): boolean;
  OnBackButton?(): boolean;
  OnUpdate?(dt: number): void;
  OnBecomeActive?(): void;
  /** The screen gave this panel the front end's focus, or took it away. */
  OnGainFocus?(): void;
  OnLoseFocus?(): void;

  constructor(panel_name: string) {
    // Lua 38
    super(panel_name, document.createElement('div'));
    this.element.classList.add('widget-lobby-panel');
  }
}

/** Lua 179-258's widget: the focused character's portrait, name, stats, perks and starting items. */
class CharacterDetailsRoot extends Widget implements CharacterDetailsWidget {
  currentcharacter?: string;
  portrait!: Image;
  charactername!: Image;
  health_status!: UIStatusBadge;
  hunger_status!: UIStatusBadge;
  sanity_status!: UIStatusBadge;
  survivability_title!: Text;
  survivability!: Text;
  _perks_top = 0;
  _perks_left = 0;
  perks_title!: Text;
  perks!: Text;
  inv!: StartingInventoryWidget;

  /** Lua 222-254 */
  SetPortrait(character: string): void {
    const root = this;
    // required because this is how the lobbyscreen determines which character is selected
    // Lua 223
    this.currentcharacter = character;
    // Lua 225
    if (character !== undefined) {
      // Lua 226
      const success = SetHeroNameTexture_Gold(this.charactername, character);
      // Lua 227
      if (!success) {
        // Lua 228
        this.charactername.Hide();
      } else {
        // Lua 230
        this.charactername.Show();
      }
      // Lua 232
      SetOvalPortraitTexture(this.portrait, character);
      // Lua 233
      this.health_status.ChangeCharacter(character);
      // Lua 234
      this.hunger_status.ChangeCharacter(character);
      // Lua 235
      this.sanity_status.ChangeCharacter(character);
      // Lua 236
      this.inv.ChangeCharacter(character);
      // Lua 238
      this.survivability.SetString(
        String(STRINGS.CHARACTER_SURVIVABILITY[character] ?? STRINGS.CHARACTER_SURVIVABILITY.random),
      );
      // Lua 240
      this.perks_title.SetString(STRINGS.CHARACTER_TITLES[character] ?? '');
      // Lua 241
      let [w, h] = root.perks_title.GetRegionSize();
      // Lua 242
      root.perks_title.SetPosition(root._perks_left + 0.5 * w, root._perks_top);
      // Lua 244
      let top = root._perks_top - 15;
      // Lua 246
      this.perks.SetMultilineTruncatedString(GetCharacterDescription(character), 20, 375);
      // Lua 247
      [w, h] = this.perks.GetRegionSize();
      // Lua 248
      this.perks.SetPosition(root._perks_left + 0.5 * w, top - 0.5 * h);
      // Lua 250
      top = top - h - 20;
      // Lua 252
      this.inv.SetPosition(root._perks_left, top);
    }
  }
}

/**
 * Lua 162-307. Not ported: TheSkillTree:ApplyOnlineProfileData (Lua 165), which the skill tree needs, and the
 * controller's start button (Lua 285-294).
 */
class CharacterSelectPanel extends LobbyPanel {
  readonly character_scroll_list: CharacterSelect;
  private cached_currentcharacter?: string;
  private readonly owner: LobbyScreen;

  constructor(owner: LobbyScreen) {
    // Lua 163
    super('CharacterSelectPanel');
    this.owner = owner;
    // Lua 167
    this.SetPosition(0, 100);
    // Lua 169
    this.title = STRINGS.UI.LOBBYSCREEN.SELECTION_TITLE;
    // Lua 171
    const OnCharacterClick = (_hero: string): void => {
      // Lua 172
      owner.next_button.onclick?.();
    };
    // Lua 175-177
    const CharacterButtonCtor = (
      character: string,
      cbPortraitFocused: (is_enabled: boolean) => void,
      cbPortraitClicked: () => void,
    ): CharacterButton => new CharacterButton(character, cbPortraitFocused, cbPortraitClicked);
    // Lua 179
    const BuildCharacterDetailsWidget = (_char: string | undefined): CharacterDetailsRoot => {
      // Lua 180
      const root = new CharacterDetailsRoot('char_root', document.createElement('div'));
      // Lua 181
      root.SetPosition(85, -100);
      // Lua 183
      root.portrait = root.AddChild(new Image());
      // Lua 184
      root.portrait.SetPosition(-100, 80);
      // Lua 185
      root.portrait.SetScale(0.4);
      // Lua 187
      root.charactername = root.AddChild(new Image());
      // Lua 188
      root.charactername.SetScale(0.38);
      // Lua 189
      root.charactername.SetPosition(0, 260);
      // Lua 191
      const status_x = 100;
      // Lua 192
      const status_y = 110;
      // Lua 193
      root.health_status = root.AddChild(MakeUIStatusBadge('health', owner.tuning));
      // Lua 194
      root.health_status.SetPosition(status_x - 70, status_y);
      // Lua 195
      root.health_status.SetScale(0.9);
      // Lua 196
      root.hunger_status = root.AddChild(MakeUIStatusBadge('hunger', owner.tuning));
      // Lua 197
      root.hunger_status.SetPosition(status_x, status_y);
      // Lua 198
      root.hunger_status.SetScale(0.9);
      // Lua 199
      root.sanity_status = root.AddChild(MakeUIStatusBadge('sanity', owner.tuning));
      // Lua 200
      root.sanity_status.SetPosition(status_x + 70, status_y);
      // Lua 201
      root.sanity_status.SetScale(0.9);
      // Lua 204
      root.survivability_title = root.AddChild(
        new Text('headerfont', 25, STRINGS.CHARACTER_DETAILS.SURVIVABILITY_TITLE, UICOLOURS.GOLD_UNIMPORTANT),
      );
      // Lua 205
      root.survivability_title.SetPosition(status_x, 25);
      // Lua 206
      root.survivability = root.survivability_title.AddChild(
        new Text('headerfont', 20, STRINGS.CHARACTER_DETAILS.SURVIVABILITY_TITLE, UICOLOURS.GREY),
      );
      // Lua 207
      root.survivability.SetPosition(0, -22);
      // Lua 209
      root._perks_top = -80;
      // Lua 210
      root._perks_left = -175;
      // Lua 212
      root.perks_title = root.AddChild(new Text('headerfont', 25, '', UICOLOURS.GOLD_UNIMPORTANT));
      // Lua 213
      root.perks_title.SetHAlign('left');
      // Lua 215
      root.perks = root.AddChild(new Text('headerfont', 20, '', UICOLOURS.GREY));
      // Lua 216
      root.perks.SetHAlign('left');
      // Lua 217
      root.perks.SetVAlign('top');
      // Lua 219
      root.inv = root.AddChild(MakeStartingInventoryWidget(owner.tuning, undefined, true));
      // Lua 220
      root.inv.SetPosition(root._perks_left, -200);
      // Lua 256
      return root;
    };
    // Lua 260-270
    this.character_scroll_list = this.AddChild(
      new CharacterSelect(
        this,
        CharacterButtonCtor,
        108,
        undefined,
        undefined,
        OnCharacterClick,
        ['random'],
        12,
        BuildCharacterDetailsWidget,
      ),
    );
    // Lua 271
    this.character_scroll_list.SetPosition(170, 0);
    // Not ported (Lua 273): focus_forward: the grid's buttons take the keyboard focus themselves.
  }

  /** Lua 275-279 */
  override OnGainFocus(): void {
    // Lua 276
    this.character_scroll_list.RefocusCharacter(
      this.cached_currentcharacter ??
        this.owner.lobbycharacter ??
        this.character_scroll_list.selectedportrait.currentcharacter ??
        'wilson',
    );
    // Lua 277
    this.owner.lobbycharacter = undefined;
    // Lua 278
    this.cached_currentcharacter = undefined;
  }

  /** Lua 281-283 */
  override OnLoseFocus(): void {
    // Lua 282
    this.cached_currentcharacter = this.character_scroll_list.selectedportrait.currentcharacter;
  }

  /** Lua 296-299 */
  override OnNextButton(): boolean {
    // Lua 297
    this.owner.lobbycharacter = this.character_scroll_list.selectedportrait.currentcharacter ?? 'random';
    // Lua 298
    return true;
  }

  override Kill(): void {
    this.character_scroll_list.dispose();
    super.Kill();
  }
}

/**
 * Lua 309-412. Not ported: the controller's start button and help (Lua 335-351), and the lobby that waits for all players
 * (Lua 393-400).
 */
class LoadoutPanel extends LobbyPanel {
  readonly loadout: LoadoutSelect;
  private readonly owner: LobbyScreen;

  constructor(owner: LobbyScreen) {
    // Lua 310
    super('LoadoutPanel');
    this.owner = owner;
    // Lua 312
    this.SetPosition(-160, 0);
    // Lua 314
    this.title = STRINGS.UI.COLLECTIONSCREEN.SKINS;
    // Lua 315
    this.next_button_title = STRINGS.UI.LOBBYSCREEN.START;
    // Lua 317
    this.loadout = this.AddChild(new LoadoutSelect(owner.profile, owner.lobbycharacter!, undefined));
    // Not ported (Lua 329): focus_forward: the loadout's buttons take the keyboard focus themselves.
  }

  /** Lua 319-327 */
  protected override OnShow(): void {
    // Lua 320
    this.loadout.SetDefaultMenuOption();
    const owner = this.owner;
    // Lua 322
    if (!IsCharacterOwned(owner.lobbycharacter!)) {
      // Lua 323: delay a frame so that focus isn't broken
      owner.next_frame_tasks.push(() => {
        // Lua 324
        DisplayCharacterUnownedPopup(owner.lobbycharacter!, this.loadout.subscreener, owner.frontend);
      });
    }
  }

  /** Lua 331-333 */
  override OnUpdate(dt: number): void {
    // Lua 332
    this.loadout.OnUpdate(dt);
  }

  /** Lua 353-359 */
  override OnBecomeActive(): void {
    // Lua 354
    if (this.loadout && this.loadout.subscreener) {
      // Lua 355
      for (const sub_screen of Object.values(this.loadout.subscreener.sub_screens)) {
        // Lua 356
        sub_screen.RefreshInventory();
      }
    }
  }

  /** Lua 361-405 */
  override OnNextButton(): boolean {
    const owner = this.owner;
    // Lua 363
    owner.currentskins = this.loadout.selected_skins;
    // Lua 364
    owner.character_for_game = this.loadout.currentcharacter;
    // Not ported (Lua 366): SetCollectionTimestamp: the account's items never change.
    // Lua 368
    if (!IsCharacterOwned(owner.character_for_game)) {
      // Lua 369
      DisplayCharacterUnownedPopup(owner.character_for_game, this.loadout.subscreener, owner.frontend);
      // Lua 370
      return false;
    }
    // We can't be random character at this point
    // Lua 374
    if (owner.character_for_game === 'random') {
      // Lua 375
      const char_list = GetSelectableCharacterList();
      // remove unowned characters
      // Lua 378
      for (let i = char_list.length - 1; i >= 0; i--) {
        // Lua 379
        if (!IsCharacterOwned(char_list[i])) {
          // Lua 380
          char_list.splice(i, 1);
        }
      }
      // Lua 384. Not ported: MODCHARACTEREXCEPTIONS_DST, since there are no mods.
      const all_chars = char_list;
      // Lua 385
      owner.character_for_game = GetRandomItem(all_chars);
      // Lua 387
      const bases = owner.profile.GetSkinsForPrefab(owner.character_for_game);
      // Lua 388
      owner.currentskins = { ...owner.currentskins, base: GetRandomItem(bases) };
    } else {
      // only save the loadout when it's not a random character
      // Lua 390
      this.loadout._SaveLoadout();
    }
    // Lua 402
    StartGame(owner);
    // Lua 403
    return false;
  }

  /** Lua 406-411 */
  ChangeTitle(str: string): void {
    // Lua 407
    this.title = str;
    // Lua 408-409
    this.owner.ChangeTitle(this.title);
  }
}

type PanelCtor = new (owner: LobbyScreen) => LobbyPanel;

/**
 * Lua 511-669: the screen the player picks a character and its clothes on, before spawning. `tuning` holds the
 * TUNING the character details show, which the game owns. Not ported: the lobby music (Lua 687-706), whose front end
 * sounds are not imported; the chat sidebar and its refresh (Lua 600, 773-800, 839-844); the debug online status
 * (Lua 553-555); the event panels and the lobby that waits for all players (Lua 559-575, 608-615); the match
 * statistics (Lua 618-668); and the letterbox foreground (Lua 546), which the full-screen background replaces.
 */
export class LobbyScreen extends Widget {
  readonly profile: PlayerProfile;
  readonly tuning: CharacterTunings;
  cb?: LobbyCallback;
  lobbycharacter?: string;
  character_for_game?: string;
  currentskins?: CharacterSkins;
  private current_panel_index: number;
  readonly root: Widget;
  readonly panel_root: Widget;
  private readonly panels: { readonly panelfn: PanelCtor }[];
  readonly panel_title: Text;
  readonly back_button: BackButtonButton;
  readonly next_button: StandardImageButton;
  panel?: LobbyPanel;
  /** Lua self.inst:DoTaskInTime(0, ...), of the screen and its panels: run on the front end's next update. */
  readonly next_frame_tasks: (() => void)[] = [];
  /** Lua's TheFrontEnd, which the unowned character dialog goes on. */
  readonly frontend: FrontEnd;

  constructor(profile: PlayerProfile, cb: LobbyCallback | undefined, tuning: CharacterTunings, frontend: FrontEnd) {
    // Lua 512
    super('LobbyScreen', document.createElement('div'));
    this.element.className = 'widget-screen widget-lobbyscreen';
    this.tuning = tuning;
    this.frontend = frontend;
    // Lua 513
    this.profile = profile;
    // Lua 516
    if (cb !== undefined) {
      // Lua 517
      this.cb = (char, skin_base, clothing_body, clothing_hand, clothing_legs, clothing_feet) => {
        // Not ported (Lua 518): StopLobbyMusic: the lobby music is not ported.
        // Lua 519
        cb(char, skin_base, clothing_body, clothing_hand, clothing_legs, clothing_feet);
      };
    }
    // Lua 539-541: the fields start unset.
    // Not ported (Lua 542): time_to_refresh, which paces the chat sidebar's refresh.
    // Lua 543
    this.current_panel_index = 0;
    // Lua 545
    this.root = this.AddChild(ScreenRoot('lobbyscreen root'));
    // Lua 547
    this.root.AddChild(LeftSideBarBackground());
    // Lua 549
    this.panel_root = this.root.AddChild(new Widget('panel_root', document.createElement('div')));
    // Lua 550
    this.panel_root.SetPosition(160, 0);
    // Lua 557, 576-577
    this.panels = [{ panelfn: CharacterSelectPanel }, { panelfn: LoadoutPanel }];
    // Lua 580
    this.panel_title = this.root.AddChild(ScreenTitle_BesideLeftSideBar(''));
    // Lua 582
    this.back_button = this.root.AddChild(
      BackButton_BesideLeftSidebar(() => {
        if (this.panel!.OnBackButton === undefined || this.panel!.OnBackButton()) {
          this.back_button._onclick_goback?.();
        }
      }, ''),
    );
    // Lua 584
    this.next_button = this.root.AddChild(
      StandardButton(
        () => {
          if (this.panel!.OnNextButton === undefined || this.panel!.OnNextButton()) {
            this.ToNextPanel(1);
          }
        },
        '',
        [200, 50],
      ),
    );
    // Lua 585
    this.next_button.SetPosition(500, this.back_button.GetPosition().y - 5);
    // Lua 602
    this.ToNextPanel(1);
  }

  /** Lua 671-680. Not ported (Lua 673): StartLobbyMusic: the lobby music is not ported. */
  OnBecomeActive(): void {
    // Lua 675
    if (this.panel !== undefined && this.panel.OnBecomeActive !== undefined) {
      // Lua 676
      this.panel.OnBecomeActive();
    }
  }

  /** Lua 682-685. Not ported (Lua 683): StopLobbyMusic: the lobby music is not ported. */
  OnDestroy(): void {
    // Lua 684
    this.Kill();
  }

  override Kill(): void {
    this.panel?.Kill();
    super.Kill();
  }

  /** Lua 716-767. Not ported (Lua 757-758, 765): controllers and the chat sidebar's focus hookups. */
  ToNextPanel(dir: 1 | -1): void {
    // Lua 717
    const prev_panel_index = this.current_panel_index;
    // Lua 718
    this.current_panel_index = Math.min(
      Math.max(FindNextPanelIndex(this.panels, this.current_panel_index, dir), 1),
      this.panels.length,
    );
    // Lua 720
    if (prev_panel_index !== this.current_panel_index) {
      // Lua 721
      this.Disable();
      // Lua 722
      const prev_penel = this.panel;
      // this delay is in here so the input handling can finish this frame before activating the new screen
      // Lua 723
      this.next_frame_tasks.push(() => {
        // Lua 724
        if (prev_penel !== undefined) {
          // Lua 725
          prev_penel.Kill();
        }
        // Lua 727
        this.Enable();
        // Lua 728
        this.panel!.Show();
        // Lua 729-730
        this.panel!.OnGainFocus?.();
      });
      // Lua 733
      if (this.panel !== undefined) {
        // Lua 734
        this.panel.Disable();
        // Lua 735
        this.panel.Hide();
        // Lua 738
        this.panel.OnLoseFocus?.();
      }
      // Lua 740
      this.panel = this.panel_root.AddChild(new this.panels[this.current_panel_index - 1].panelfn(this));
      // Lua 741
      this.panel.Hide();
      // Lua 743
      this.panel_title.SetString(this.panel.title);
      // Lua 745
      if (FindNextPanelIndex(this.panels, this.current_panel_index, -1) <= 0) {
        // Not ported (Lua 746-747): DoConfirmQuit, which disconnects from the server: the local game has no front end
        // to return to, so the first panel has no back button.
        this.back_button._onclick_goback = undefined;
        this.back_button.Hide();
      } else {
        // Lua 749
        this.back_button._onclick_goback = () => {
          this.ToNextPanel(-1);
        };
        // Lua 750
        this.back_button.SetText(STRINGS.UI.LOBBYSCREEN.BACK);
        this.back_button.Show();
      }
      // Lua 753
      if (this.panel.next_button_title === undefined) {
        // Lua 754
        this.next_button.Hide();
      } else {
        // Lua 756
        this.next_button.SetText(this.panel.next_button_title);
        // Lua 760
        this.next_button.Show();
      }
    }
  }

  /** Lua 769-771 */
  ChangeTitle(str: string): void {
    // Lua 770
    this.panel_title.SetString(str);
  }

  /** Lua 781-794: CONTROL_CANCEL goes back. */
  OnControlCancel(): boolean {
    // Lua 782
    if (!this.enabled) {
      // Lua 783
      return false;
    }
    // Lua 789
    this.back_button.onclick?.();
    // Lua 790
    return true;
  }

  /** Lua 838-850 */
  OnUpdate(dt: number): void {
    for (const task of this.next_frame_tasks.splice(0)) {
      task();
    }
    // Not ported (Lua 839-844): the chat sidebar's refresh.
    // Lua 846
    if (this.panel !== undefined && this.panel.OnUpdate !== undefined) {
      // Lua 847
      this.panel.OnUpdate(dt);
    }
  }
}

/** Lua 708-714 */
function FindNextPanelIndex(
  panels: readonly { readonly panelfn: PanelCtor; enabledfn?: () => boolean }[],
  cur: number,
  dir: number,
): number {
  // Lua 709
  cur = cur + dir;
  // Lua 710
  while (cur > 0 && cur <= panels.length && panels[cur - 1].enabledfn !== undefined && !panels[cur - 1].enabledfn!()) {
    // Lua 711
    cur = cur + dir;
  }
  // Lua 713
  return cur;
}
