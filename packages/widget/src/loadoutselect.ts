import type { ClothingNames } from '../../componets/src/clothing';
import { DST_CHARACTERLIST } from './characterlist';
import { SetHeroNameTexture_Gold, SetOvalPortraitTexture, SetSkinnedOvalPortraitTexture } from './characterutil';
import { ClothingExplorerPanel, type ClothingFilterOptions } from './clothingexplorerpanel';
import type { ExplorerItemData } from './itemexplorer';
import { Image } from './image';
import type { Menu } from './menu';
import type { CharacterSkins, PlayerProfile } from './playerprofile';
import { SkinsPuppet } from './skinspuppet';
import {
  GetSkinModes,
  IsPrefabSkinned,
  STRINGS,
  TheInventory,
  ValidateItemsLocal,
  ValidatePreviewItems,
  type SkinMode,
} from './skinsutils';
import { Subscreener } from './subscreener';
import { IconButton, StandardMenu, type StandardImageButton, type WardrobeButtonMinimalButton } from './templates';
import { Text, UICOLOURS } from './text';
import { Widget } from './widget';

/** The slots a loadout dresses, and the panels that pick them. */
export type LoadoutSlot = 'base' | 'body' | 'hand' | 'legs' | 'feet';

function AllowSkins(): boolean {
  // Lua 20. Not ported: TheNet:IsOnlineMode(): the account owns every imported item offline.
  return TheInventory.HasSupportForOfflineSkins();
}

/** The clothes a preview dresses the puppet in: each slot's item, or bare. */
function ClothingOf(skins: CharacterSkins): ClothingNames {
  return { body: skins.body ?? '', hand: skins.hand ?? '', legs: skins.legs ?? '', feet: skins.feet ?? '' };
}

/**
 * widgets/redux/loadoutselect.lua: the character in their clothes beside the panels that pick each slot. Not ported:
 * skin presets, starting item skins, the doodad counter and the skill tree, which need the store or the front end's
 * other screens; and controller input and help (Lua 584-639).
 */
export class LoadoutSelect extends Widget {
  readonly user_profile: PlayerProfile;
  readonly currentcharacter: string;
  readonly show_puppet: boolean;
  readonly have_base_option: boolean;
  readonly loadout_root: Widget;
  readonly wardrobe_root: Widget;
  readonly heroname: Image;
  readonly heroportrait: Image;
  readonly characterquote: Text;
  readonly hide_item_skinner?: boolean;
  puppet_root?: Widget;
  glow?: Image;
  puppet?: SkinsPuppet;
  puppet_base_offset: readonly [number, number] = [0, -160];
  puppet_default_scale = 4.5;
  selected_skins: CharacterSkins = {};
  preview_skins: CharacterSkins = {};
  readonly skinmodes: readonly SkinMode[];
  view_index: number;
  selected_skinmode?: SkinMode;
  readonly portrait_view_index: number;
  showing_portrait?: boolean;
  explorer_panels?: Partial<Record<LoadoutSlot, ClothingExplorerPanel>>;
  subscreener?: Subscreener<LoadoutSlot, ClothingExplorerPanel>;
  divider_top?: Image;
  portraitbutton?: StandardImageButton;
  menu?: Menu;
  button_base?: WardrobeButtonMinimalButton;
  button_body?: WardrobeButtonMinimalButton;
  button_hand?: WardrobeButtonMinimalButton;
  button_legs?: WardrobeButtonMinimalButton;
  button_feet?: WardrobeButtonMinimalButton;

  constructor(
    user_profile: PlayerProfile,
    character: string,
    initial_skintype: string | undefined,
    hide_item_skinner?: boolean,
    initial_skins?: CharacterSkins,
  ) {
    // Lua 24
    super('LoadoutSelect', document.createElement('div'));
    this.element.className = 'widget-loadoutselect';
    // Lua 25
    this.user_profile = user_profile;
    // Lua 27
    this.currentcharacter = character;
    // Not ported (Lua 28-29): monkey_curse and is_scarecrow: the wonkey curse and scarecrows are not ported.
    // Lua 31
    this.show_puppet = this.currentcharacter !== 'random';
    // Lua 32
    this.have_base_option = DST_CHARACTERLIST.includes(this.currentcharacter);
    // Lua 35
    this.loadout_root = this.AddChild(new Widget('LoadoutRoot', document.createElement('div')));
    // Lua 36
    this.wardrobe_root = this.loadout_root.AddChild(new Widget('LoadoutRoot', document.createElement('div')));
    // Lua 38
    this.heroname = this.loadout_root.AddChild(new Image());
    // Lua 39
    this.heroname.SetScale(0.3);
    // Lua 40
    this.heroname.SetPosition(-35, 240);
    // Lua 42
    this.heroportrait = this.loadout_root.AddChild(new Image());
    // Lua 43
    this.heroportrait.SetScale(0.75);
    // Lua 44
    this.heroportrait.SetPosition(-35, 0);
    // Lua 46
    this.characterquote = this.loadout_root.AddChild(new Text('talkingfont', 28));
    // Lua 47
    this.characterquote.SetHAlign('middle');
    // Lua 48
    this.characterquote.SetVAlign('middle');
    // Lua 49
    this.characterquote.SetPosition(-30, -270);
    // Lua 50
    this.characterquote.SetRegionSize(300, 150);
    // Lua 51
    this.characterquote.EnableWordWrap(true);
    // Lua 52
    this.characterquote.SetColour(UICOLOURS.IVORY);
    // Lua 54
    this.hide_item_skinner = hide_item_skinner;
    // Lua 56
    if (this.show_puppet) {
      // Lua 57
      this.heroportrait.Hide();
      // Lua 59
      this.puppet_root = this.AddChild(new Widget('puppet_root', document.createElement('div')));
      // Lua 60
      this.puppet_root.SetPosition(-35, -30);
      // Lua 62
      this.glow = this.puppet_root.AddChild(new Image('images/lobbyscreen.xml', 'glow.tex'));
      // Lua 63
      this.glow.SetPosition(0, -50);
      // Lua 64
      this.glow.SetScale(2.5);
      // Lua 65
      this.glow.SetTint(1, 1, 1, 0.5);
      // Lua 66
      this.glow.SetClickable(false);
      // Lua 68
      this.puppet = this.puppet_root.AddChild(new SkinsPuppet());
      // Lua 69
      this.puppet.AddShadow();
      // Lua 70
      this.puppet_base_offset = [0, -160];
      // Lua 71
      this.puppet.SetPosition(this.puppet_base_offset[0], this.puppet_base_offset[1]);
      // Lua 72
      this.puppet_default_scale = 4.5;
      // Lua 73
      this.puppet.SetScale(this.puppet_default_scale);
      // Lua 74
      this.puppet.SetClickable(false);
    } else {
      // Lua 76
      this.heroportrait.Show();
    }
    // Lua 79
    this._LoadSavedSkins(initial_skins);
    // Lua 81
    if (IsPrefabSkinned(this.currentcharacter)) {
      // Lua 82
      this.skinmodes = GetSkinModes(this.currentcharacter);
    } else {
      // Lua 84-85
      this.skinmodes = [GetSkinModes('default')[0]];
    }
    // Not ported (Lua 88-105): MODCHARACTERMODES, the skin modes of mod characters.
    // Lua 107
    this.view_index = 1;
    // Lua 108
    this.selected_skinmode = this.skinmodes[this.view_index - 1];
    // Portrait view index must be 1 < ind <= #self.skinmodes+1
    // Lua 111
    this.portrait_view_index = this.skinmodes.length + 1;
    // Lua 113
    if (initial_skintype !== undefined && initial_skintype !== 'normal_skin') {
      // Lua 114
      for (const [i, v] of this.skinmodes.entries()) {
        // Lua 115
        if (v.type === initial_skintype) {
          // Lua 116
          this.view_index = i + 1;
          // Lua 117
          this._SetSkinMode(v);
          // Lua 118
          break;
        }
      }
    }
    // Lua 123
    if (!AllowSkins()) {
      // Not ported (Lua 124-145): the offline notice: the account owns every imported item offline.
    } else {
      // Not ported (Lua 147-149): the doodad counter, which needs the store.
      // Lua 151
      const reader = (item_key: string): boolean => Object.values(this.selected_skins).includes(item_key);
      // Lua 154
      const writer_builder =
        (item_type: LoadoutSlot) =>
        (item_data: ExplorerItemData): void => {
          // Lua 156
          this._SelectSkin(item_type, item_data.item_key, item_data.is_active, item_data.is_owned);
        };
      // Lua 160
      const filter_options: ClothingFilterOptions = {
        // Lua 161
        ignore_hero: !this.have_base_option,
      };
      // Lua 162-167
      const explorer_panels: Partial<Record<LoadoutSlot, ClothingExplorerPanel>> = {
        body: this.wardrobe_root.AddChild(
          new ClothingExplorerPanel(this, this.user_profile, 'body', reader, writer_builder('body'), filter_options),
        ),
        hand: this.wardrobe_root.AddChild(
          new ClothingExplorerPanel(this, this.user_profile, 'hand', reader, writer_builder('hand'), filter_options),
        ),
        legs: this.wardrobe_root.AddChild(
          new ClothingExplorerPanel(this, this.user_profile, 'legs', reader, writer_builder('legs'), filter_options),
        ),
        feet: this.wardrobe_root.AddChild(
          new ClothingExplorerPanel(this, this.user_profile, 'feet', reader, writer_builder('feet'), filter_options),
        ),
      };
      // Lua 168
      if (this.have_base_option) {
        // Lua 169
        explorer_panels.base = this.wardrobe_root.AddChild(
          new ClothingExplorerPanel(this, this.user_profile, 'base', reader, writer_builder('base')),
        );
      }
      // Lua 172
      this.explorer_panels = explorer_panels;
      // Lua 174
      this.subscreener = new Subscreener<LoadoutSlot, ClothingExplorerPanel>(
        this,
        (_owner, subscreener) => this._MakeMenu(subscreener),
        explorer_panels as Record<LoadoutSlot, ClothingExplorerPanel>,
      );
      // Lua 175
      if (this.have_base_option) {
        // Lua 176
        this.subscreener.menu.SetPosition(375, 315);
      } else {
        // Lua 178
        this.subscreener.menu.SetPosition(409, 315);
      }
      // Lua 181
      for (const screen of Object.values<Widget>(this.subscreener.sub_screens)) {
        // Lua 182
        screen.SetScale(0.85);
        // Lua 183
        screen.SetPosition(130, -10);
      }
      // Lua 186
      this.subscreener.SetPostMenuSelectionAction(selection => {
        // Lua 187
        if (selection !== 'base') {
          // Lua 188
          this._CycleView(true);
        }
      });
      // Lua 192
      this.divider_top = this.wardrobe_root.AddChild(new Image('images/global_redux.xml', 'item_divider.tex'));
      // Lua 193
      this.divider_top.SetScale(0.53, 0.5);
      // Lua 194
      this.divider_top.SetPosition(405, 282);
      // Not ported (Lua 196-197): controller focus.
    }
    // Lua 200: no controller is attached.
    // Lua 201
    if (this.show_puppet && this.skinmodes.length > 1) {
      // Lua 202-205
      this.portraitbutton = this.loadout_root.AddChild(
        IconButton(
          'images/button_icons.xml',
          'player_info.tex',
          STRINGS.UI.WARDROBESCREEN.CYCLE_VIEW,
          false,
          false,
          () => this._CycleView(),
        ),
      );
      // Lua 206
      this.portraitbutton.SetPosition(-260, 270);
      // Lua 207
      this.portraitbutton.SetScale(0.77);
      // Not ported (Lua 209-233): the skin presets and starting item skins buttons, which open screens not ported.
    }
    // Not ported (Lua 237-247): the skill tree button, which shows in the lobby (without ThePlayer): the skill tree
    // screen is not ported.
  }

  private _SetSkinMode(skinmode: SkinMode): void {
    // Lua 312
    this.selected_skinmode = skinmode;
    // Lua 313
    this._ApplySkins(this.preview_skins, true);
    // Lua 314
    this.puppet!.SetScale((skinmode.scale ?? 1) * this.puppet_default_scale);
    // Lua 315
    if (skinmode.offset !== undefined) {
      // Lua 316
      this.puppet!.SetPosition(
        this.puppet_base_offset[0] + (skinmode.offset[0] ?? 0),
        this.puppet_base_offset[1] + (skinmode.offset[1] ?? 0),
      );
    } else {
      // Lua 318
      this.puppet!.SetPosition(this.puppet_base_offset[0], this.puppet_base_offset[1]);
    }
  }

  SetDefaultMenuOption(): void {
    // Lua 323
    if (this.subscreener) {
      // Lua 324
      if (this.have_base_option) {
        // Lua 325
        this.subscreener.OnMenuButtonSelected('base');
      } else {
        // Lua 327
        this.subscreener.OnMenuButtonSelected('body');
      }
    }
  }

  /**
   * When the cycle view button is clicked an index is incremented, EXCEPT when the index is about to become the same as
   * the portrait view index, in which case the portrait is toggled on.
   */
  _CycleView(reset?: boolean): void {
    // Lua 341
    if (reset) {
      // Lua 342
      if (this.showing_portrait) {
        // Lua 343
        this._SetShowPortrait(false);
        // Lua 345
        this.view_index = 1;
        // Lua 346
        this._SetSkinMode(this.skinmodes[this.view_index - 1]);
      }
      // Lua 348
      return;
    }
    // Lua 351
    if (this.view_index === this.portrait_view_index - 1 && !this.showing_portrait) {
      // Lua 352
      this._SetShowPortrait(true);
    } else {
      // Lua 354
      if (this.showing_portrait) {
        this._SetShowPortrait(false);
      }
      // Lua 356
      this.view_index = this.view_index + 1;
      // Lua 357
      if (this.view_index > this.skinmodes.length) {
        // Lua 358
        this.view_index = 1;
      }
      // Lua 361
      this._SetSkinMode(this.skinmodes[this.view_index - 1]);
    }
  }

  private _SetShowPortrait(show: boolean): void {
    // Lua 366
    if (show) {
      // Lua 367
      this.heroportrait.Show();
      // Lua 368
      this.puppet_root!.Hide();
      // Lua 369
      this.showing_portrait = true;
    } else {
      // Lua 371
      this.heroportrait.Hide();
      // Lua 372
      this.puppet_root!.Show();
      // Lua 373
      this.showing_portrait = false;
    }
  }

  private _MakeMenu(subscreener: Subscreener<LoadoutSlot, ClothingExplorerPanel>): Menu {
    // Lua 378
    this.button_body = subscreener.WardrobeButtonMinimal('body');
    // Lua 379
    this.button_hand = subscreener.WardrobeButtonMinimal('hand');
    // Lua 380
    this.button_legs = subscreener.WardrobeButtonMinimal('legs');
    // Lua 381
    this.button_feet = subscreener.WardrobeButtonMinimal('feet');
    // Lua 383
    let menu_items;
    // Lua 384
    if (this.have_base_option) {
      // Lua 385
      this.button_base = subscreener.WardrobeButtonMinimal('base');
      // Lua 386-393
      menu_items = [
        { widget: this.button_base },
        { widget: this.button_body },
        { widget: this.button_hand },
        { widget: this.button_legs },
        { widget: this.button_feet },
      ];
    } else {
      // Lua 395-401
      menu_items = [
        { widget: this.button_body },
        { widget: this.button_hand },
        { widget: this.button_legs },
        { widget: this.button_feet },
      ];
    }
    // Lua 404
    this._UpdateMenu(this.selected_skins);
    // Lua 405
    this.menu = this.wardrobe_root.AddChild(StandardMenu(menu_items, 65, true));
    // Lua 406
    return this.menu;
  }

  _SaveLoadout(): void {
    // Lua 411
    if (AllowSkins()) {
      // Lua 412
      this.user_profile.SetSkinsForCharacter(this.currentcharacter, this.selected_skins);
    }
  }

  // Not ported (Lua 416-462): the skin presets and starting item skins screens.

  private _LoadSavedSkins(initial_skins: CharacterSkins | undefined): void {
    // Lua 465
    if (AllowSkins()) {
      // Lua 466
      this.selected_skins = initial_skins ?? this.user_profile.GetSkinsForCharacter(this.currentcharacter);
    } else {
      // Lua 468
      this.selected_skins = { base: `${this.currentcharacter}_none` };
    }
    // Lua 470
    this.preview_skins = { ...this.selected_skins };
    // Lua 472
    this._RefreshAfterSkinsLoad();
  }

  private _RefreshAfterSkinsLoad(): void {
    // Creating the subscreens requires skins to be loaded, so we might not have subscreener yet.
    // Lua 477
    if (this.subscreener) {
      // Lua 478
      for (const key of Object.keys(this.preview_skins) as LoadoutSlot[]) {
        // Lua 479
        if (this.explorer_panels?.[key] !== undefined) {
          // Lua 480
          this.explorer_panels[key].RefreshInventory();
        }
      }
    }
    // Lua 484
    this._ApplySkins(this.preview_skins, false);
    // Lua 485
    this._UpdateMenu(this.selected_skins);
  }

  _SelectSkin(item_type: LoadoutSlot, item_key: string, is_selected: boolean, is_owned: boolean): void {
    // Lua 489
    if (item_type !== 'base') {
      // Lua 490
      this._CycleView(true);
    }
    // Lua 493
    const is_previewing = is_selected || !is_owned;
    // Lua 494
    if (is_previewing) {
      // selecting the item or previewing an item
      // Lua 496
      this.preview_skins[item_type] = item_key;
    }
    // Lua 498
    if (is_owned && is_selected) {
      // Lua 499
      this.selected_skins[item_type] = item_key;
    }
    // Lua 502
    this._ApplySkins(this.preview_skins);
    // Lua 503
    this._UpdateMenu(this.selected_skins);
  }

  private _ApplySkins(skins: CharacterSkins, skip_change_emote?: boolean): void {
    // Lua 507
    ValidateItemsLocal(this.currentcharacter, this.selected_skins);
    // Lua 508
    ValidatePreviewItems(this.currentcharacter, skins);
    // Lua 510
    this._SetPortrait();
    // Lua 511
    if (this.show_puppet) {
      // Lua 512
      this.puppet!.SetSkins(
        this.currentcharacter,
        skins.base,
        ClothingOf(skins),
        skip_change_emote,
        this.selected_skinmode,
      );
      // Not ported (Lua 513-515): the scarecrow's poses.
    }
  }

  private _UpdateMenu(skins: CharacterSkins): void {
    // Lua 520
    if (this.button_base) {
      // Lua 521-525
      this.button_base.SetItem(skins.base ?? `${this.currentcharacter}_none`);
    }
    // Lua 527
    if (this.button_body) {
      // Lua 528-532
      this.button_body.SetItem(skins.body ?? 'body_default1');
    }
    // Lua 534
    if (this.button_hand) {
      // Lua 535-539
      this.button_hand.SetItem(skins.hand ?? 'hand_default1');
    }
    // Lua 541
    if (this.button_legs) {
      // Lua 542-546
      this.button_legs.SetItem(skins.legs ?? 'legs_default1');
    }
    // Lua 548
    if (this.button_feet) {
      // Lua 549-553
      this.button_feet.SetItem(skins.feet ?? 'feet_default1');
    }
  }

  private _SetPortrait(): void {
    // Not ported (Lua 558-563): scarecrows.
    // Lua 565
    const herocharacter = this.currentcharacter;
    // Lua 566
    const skin = this.preview_skins.base;
    // Lua 568
    const found_name = SetHeroNameTexture_Gold(this.heroname, herocharacter);
    // Lua 569
    if (found_name) {
      // Lua 570
      this.heroname.Show();
    } else {
      // Lua 572
      this.heroname.Hide();
    }
    // Lua 575
    if (skin) {
      // Lua 576
      SetSkinnedOvalPortraitTexture(this.heroportrait, herocharacter, skin);
    } else {
      // Lua 578
      SetOvalPortraitTexture(this.heroportrait, herocharacter);
    }
    // Lua 581
    this.characterquote.SetString(
      (skin !== undefined ? STRINGS.SKIN_QUOTES[skin] : undefined) ?? STRINGS.CHARACTER_QUOTES[herocharacter] ?? '',
    );
  }

  OnUpdate(dt: number): void {
    // Lua 642
    if (this.puppet) {
      // Lua 643
      this.puppet.EmoteUpdate(dt);
    }
  }
}
