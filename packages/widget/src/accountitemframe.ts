import {
  EVENT_ICONS,
  GetBuildForItem,
  GetEventIconForItem,
  GetFrameSymbolForRarity,
  GetRarityForItem,
  STRINGS,
} from './skinsutils';
import { Text, UICOLOURS } from './text';
import { UIAnim } from './uianim';

/** The archives accountitem_frame's bank and the frame backgrounds are in, which the wardrobe screens' Assets declare. */
const ANIMATION_ARCHIVES = ['accountitem_frame.zip'];

/** widgets/redux/accountitemframe.lua: an item's icon in a frame coloured by its rarity. */
export class AccountItemFrame extends UIAnim {
  readonly age_text: Text;

  constructor() {
    // Lua 10
    super(ANIMATION_ARCHIVES, { width: 240, height: 240 });
    this.element.classList.add('widget-accountitemframe');
    // Lua 12
    this.age_text = this.AddChild(new Text('bodytextfont', 20, STRINGS.UI.SKINSSCREEN.NEW));
    // Lua 13
    this.age_text.SetRotation(43);
    // Lua 14
    this.age_text.SetPosition(41, 34);
    // Lua 15
    this.age_text.SetColour(UICOLOURS.WHITE);
    // The frame_BG symbols _SetRarity uses are in frame_bg.zip, whose build is named frame_BG.
    this.GetAnimState().RegisterBuild('frame_BG', 'frame_bg.zip');
    // Lua 17
    this.GetAnimState().SetBuild('accountitem_frame'); // use the animation file as the build, then override it
    // Lua 18
    this.GetAnimState().SetBank('accountitem_frame'); // top level symbol from accountitem_frame
    // Lua 19
    this._HideExtraLayers(); // only show these layers when requested.
  }

  SetItem(item_key: string): void {
    // Not ported (Lua 23): assert(type(item_key) == "string", ...): the parameter is a string.
    // Lua 25
    this._HideExtraLayers();
    // Lua 26
    this._SetBuild(GetBuildForItem(item_key));
    // Lua 27
    this._SetRarity(GetRarityForItem(item_key));
    // Lua 28
    this._SetEventIcon(item_key);
  }

  private _SetBuild(build: string): void {
    // Lua 32
    this.GetAnimState().OverrideSkinSymbol('SWAP_ICON', build, 'SWAP_ICON');
  }

  private _SetRarity(rarity: string): void {
    // Lua 36
    this.GetAnimState().OverrideSymbol('SWAP_frameBG', 'frame_BG', GetFrameSymbolForRarity(rarity));
  }

  private _SetEventIcon(item_key: string): void {
    // Lua 40
    const event_icon = GetEventIconForItem(item_key);
    // Lua 41
    if (event_icon !== undefined) {
      // Lua 42
      this.GetAnimState().Show(event_icon);
    }
  }

  SetWeavable(weavable: boolean): void {
    // Lua 47
    if (weavable) {
      // Lua 48
      this.GetAnimState().Show('IC_WEAVE');
    } else {
      // Lua 50
      this.GetAnimState().Hide('IC_WEAVE');
    }
  }

  SetBlank(): void {
    // Lua 55
    this.GetAnimState().ClearAllOverrideSymbols();
    // Reset the stuff that just got cleared to an empty frame state
    // Lua 57
    this.GetAnimState().SetBuild('accountitem_frame');
    // Lua 58
    this.GetAnimState().PlayAnimation('icon', true);
    // Lua 59
    this._HideExtraLayers();
  }

  HideFrame(): void {
    // Lua 63
    this.GetAnimState().Hide('frame');
    // Lua 64
    this.GetAnimState().Hide('SWAP_frameBG');
  }

  private _HideExtraLayers(): void {
    // Lua 68
    this.GetAnimState().Hide('TINT');
    // Lua 69
    this.GetAnimState().Hide('LOCK');
    // Lua 70
    this.GetAnimState().Hide('NEW');
    // Lua 71
    this.age_text.Hide();
    // Lua 72
    this.GetAnimState().Hide('SELECT');
    // Lua 73
    this.GetAnimState().Hide('FOCUS');
    // Lua 74
    this.GetAnimState().Hide('IC_WEAVE');
    // Lua 75
    for (const k of Object.keys(EVENT_ICONS)) {
      // Lua 76
      this.GetAnimState().Hide(k);
    }
    // Lua 78
    this.GetAnimState().Hide('DLC');
  }

  SetLocked(): void {
    // Lua 82
    this.GetAnimState().Show('TINT');
    // Lua 83
    this.GetAnimState().Show('LOCK');
  }

  SetUnowned(): void {
    // Lua 87
    this.GetAnimState().Show('TINT');
  }

  // /** Lua 90-100: purchases play the unlock; they are not ported. */
  // PlayUnlock(): void {
  //   // Lua 92
  //   this.GetAnimState().Hide('LOCK');
  //   // Lua 94-96
  //   this.inst.DoTaskInTime(0.5, () => this.GetAnimState().Hide('TINT'));
  //   // Lua 98
  //   this.GetAnimState().PlayAnimation('unlock', false);
  //   // Lua 99
  //   this.GetAnimState().PushAnimation('icon', true);
  // }

  SetActivityState(is_active: boolean, is_owned: boolean, is_unlockable: boolean, is_dlc_owned: boolean): void {
    // Lua 103
    if (is_owned) {
      // Lua 104
      if (is_active) {
        // Lua 105
        this.GetAnimState().Show('SELECT');
      } else {
        // Lua 107
        this.GetAnimState().Hide('SELECT');
      }
    } else {
      // Lua 110
      if (is_unlockable) {
        // Lua 111
        this.SetLocked();
      } else {
        // Lua 113
        this.SetUnowned();
      }
    }
    // Lua 117
    if (is_dlc_owned) {
      // Lua 118
      this.GetAnimState().Show('DLC');
    } else {
      // Lua 120
      this.GetAnimState().Hide('DLC');
    }
  }

  SetAge(is_new: boolean): void {
    // Lua 126
    if (is_new) {
      // Lua 127
      this.GetAnimState().Show('NEW');
      // Lua 128
      this.age_text.Show();
    }
    // Lua 130
    this.GetAnimState().PlayAnimation('icon', true);
  }

  SetStyle_Highlight(): void {
    // Lua 134
    this.GetAnimState().PlayAnimation('hover', true);
  }

  SetStyle_Normal(): void {
    // Lua 138
    this.GetAnimState().PlayAnimation('icon', true);
  }

  // Special case functions for lobby screen menu items
  ShowFocus(f: boolean): void {
    // Lua 143
    if (f) {
      // Lua 144
      this.GetAnimState().Show('FOCUS');
    } else {
      // Lua 146
      this.GetAnimState().Hide('FOCUS');
    }
  }

  ShowSelect(s: boolean): void {
    // Lua 150
    if (s) {
      // Lua 151
      this.SetStyle_Highlight();
    } else {
      // Lua 153
      this.SetStyle_Normal();
    }
  }
}
