import { AccountItemFrame } from './accountitemframe';
import { Button } from './button';
import { Image } from './image';
import type { PlayerProfile } from './playerprofile';
import { GetModifiedRarityStringForItem, GetRarityForItem, GetSkinName, GetTypeForItem } from './skinsutils';
import { Text, UICOLOURS } from './text';

/** One item of an ItemExplorer's list, as ItemExplorer:_CreateWidgetDataListForItems builds it. */
export interface ItemWidgetData {
  readonly item_key: string;
  readonly item_id?: string;
  readonly acquire_timestamp?: number;
  readonly owned_count: number;
  is_active: boolean;
  is_owned: boolean;
  is_interaction_target?: boolean;
  is_unlockable?: boolean;
  is_dlc_owned?: boolean;
}

/** The screen an ItemImage's list shows its items for. */
export interface ItemImageScreen {
  readonly show_hover_text?: boolean;
}

/** widgets/redux/itemimage.lua: an item's frame as a button. Expects to be used in a ScrollingList. */
export class ItemImage extends Button {
  readonly user_profile?: PlayerProfile;
  readonly screen?: ItemImageScreen;
  image_scale: number;
  readonly frame: AccountItemFrame;
  readonly owned_count: Text;
  warning: boolean;
  readonly warn_marker: Image;
  type?: string;
  item_name?: string;
  item_id?: string;
  rarity?: string;

  constructor(user_profile?: PlayerProfile, screen?: ItemImageScreen) {
    // Lua 9
    super('ItemImage');
    this.element.classList.add('widget-itemimage');
    // Lua 11
    this.user_profile = user_profile;
    // Lua 12
    this.screen = screen;
    // Lua 13
    this.image_scale = 0.6;
    // Lua 15
    this.frame = this.AddChild(new AccountItemFrame());
    // Lua 16
    this.frame.MoveToBack();
    // Not ported (Lua 17): SetRayTestOnBB: the button's own box takes the pointer.
    // Lua 18
    this.frame.SetScale(this.image_scale);
    // Lua 20
    this.owned_count = this.frame.AddChild(new Text('chatfont', 40, undefined, UICOLOURS.WHITE));
    this.owned_count.element.classList.add('widget-text-outline');
    // Lua 21
    this.owned_count.SetPosition(-8, -40);
    // Lua 22
    this.owned_count.SetRegionSize(80, 43);
    // Lua 23
    this.owned_count.SetHAlign('left');
    // Lua 25
    this.warning = false;
    // Lua 26
    this.warn_marker = this.frame.AddChild(new Image('images/ui.xml', 'yellow_exclamation.tex'));
    // Lua 27
    this.warn_marker.SetPosition(-40, 35);
  }

  // Not ported (Lua 30-32): PlayUnlock, which only purchases call.

  PlaySpecialAnimation(name: string, pushdefault: boolean): void {
    // Lua 35
    this.frame.GetAnimState().PlayAnimation(name, false);
    // Lua 36
    if (pushdefault) {
      // Lua 37
      this.frame.GetAnimState().PushAnimation('icon', true);
    }
  }

  PlayDefaultAnim(): void {
    // Lua 42
    this.frame.GetAnimState().PlayAnimation('icon', true);
  }

  /** `name` is Lua self.name, which a widget's own name would hide. */
  SetItem(type: string | undefined, name: string | undefined, item_id?: string, timestamp?: number): void {
    // Lua 46
    this.warn_marker.Hide();
    // Display an empty frame if there's no data
    // Lua 49
    if (type === undefined && name === undefined) {
      // Lua 50
      this.ClearFrame();
      // Lua 51
      return;
    }
    // Lua 55
    if (type !== '' && type !== 'base' && name === '') {
      // Lua 56
      name = `${type}_default1`;
    }
    // Lua 60
    if (!name) {
      throw new Error('ItemImage:SetItem needs a name');
    }
    // Lua 67
    this.type = type;
    // Lua 68
    this.item_name = name;
    // Lua 69
    this.item_id = item_id;
    // Lua 71
    this.rarity = GetRarityForItem(name);
    // Lua 73
    this.frame.SetItem(name);
    // Lua 75
    const collection_timestamp = this.user_profile ? this.user_profile.GetCollectionTimestamp() : timestamp;
    // Lua 76
    const is_new =
      timestamp !== undefined &&
      timestamp > 0 &&
      collection_timestamp !== undefined &&
      timestamp > collection_timestamp;
    // Lua 78
    this.frame.SetAge(is_new);
  }

  ClearFrame(): void {
    // Lua 82
    this.frame.SetBlank();
    // Lua 83
    this.type = undefined;
    // Lua 84
    this.item_name = 'empty';
    // Lua 85
    this.rarity = 'common';
  }

  Mark(value: boolean): void {
    // Lua 89
    this.warning = value;
    // Lua 91
    if (this.warning) {
      // Lua 92
      this.warn_marker.Show();
    } else {
      // Lua 94
      this.warn_marker.Hide();
    }
  }

  protected override OnGainFocus(): void {
    // Lua 99
    super.OnGainFocus();
    // Lua 101
    this._GainFocus_Internal();
  }

  _GainFocus_Internal(): void {
    // Lua 105
    if (this.IsEnabled()) {
      // Lua 106
      this.MoveToFront();
      // Lua 107
      this.Embiggen();
    }
  }

  protected override OnLoseFocus(): void {
    // Lua 112
    super.OnLoseFocus();
    // Lua 114
    this.Shrink();
  }

  protected override OnDisable(): void {
    // Lua 118
    super.OnDisable();
    // Lua 119
    this.OnLoseFocus();
  }

  Embiggen(): void {
    // Lua 123
    this.frame.SetScale(this.image_scale * 1.18);
  }

  Shrink(): void {
    // Lua 127
    this.frame.SetScale(this.image_scale);
  }

  ScaleToSize(side: number): void {
    // All flash for ItemImage has the same dimensions: 192x192
    // Lua 132
    let side0 = 192;
    // Lua 133
    side0 = side0 * 0.7; // 1080 -> 720 conversion
    // Lua 134
    side0 = side0 - 11; // reduce to actual size (don't know why math is wrong)
    // Lua 135
    const scale = side / side0;
    // Lua 136
    this.frame.SetScale(scale, scale);
    // Lua 137
    this.image_scale = scale;
  }

  SetInteractionState(
    is_active: boolean,
    is_owned: boolean,
    is_interaction_target: boolean,
    is_unlockable: boolean,
    is_dlc_owned: boolean,
  ): void {
    // Lua 141
    this.frame.SetActivityState(is_active, is_owned, is_unlockable, is_dlc_owned);
    // Lua 142
    if (is_interaction_target) {
      // Lua 143
      this.frame.SetStyle_Highlight();
    } else {
      // Lua 145
      this.frame.SetStyle_Normal();
    }
  }

  ApplyDataToWidget(context: { readonly screen?: ItemImageScreen }, widget_data: ItemWidgetData | undefined): void {
    // Lua 160
    const list_widget = this;
    // Lua 161
    const screen = context.screen;
    // Lua 162
    if (widget_data) {
      // Lua 163
      list_widget.SetItem(
        GetTypeForItem(widget_data.item_key),
        widget_data.item_key,
        widget_data.item_id,
        widget_data.acquire_timestamp,
      );
      // Lua 165
      list_widget.owned_count.SetString(GetCountText(widget_data.owned_count));
      // Lua 167: IsUserCommerceAllowedOnItemType is false: weaving is not ported.
      list_widget.frame.SetWeavable(false);
      // Lua 169
      list_widget.Show();
      // Lua 171
      if (screen?.show_hover_text) {
        // Lua 172
        const rarity_str = GetModifiedRarityStringForItem(widget_data.item_key);
        // Lua 173
        const hover_text = rarity_str + '\n' + GetSkinName(widget_data.item_key);
        // Lua 174
        list_widget.SetHoverText(hover_text);
        // Lua 175
        if (list_widget.focus) {
          // make sure we force the hover text to appear on the default focused item
          // Lua 176
          list_widget._GainFocus_Internal();
        }
      }
    } else {
      // Lua 180
      list_widget.SetItem(undefined, undefined, undefined);
      // Lua 181
      list_widget.owned_count.SetString('');
      // Lua 183
      if (list_widget.focus) {
        // maintain focus on the widget
        // Lua 184
        list_widget._GainFocus_Internal();
      }
      // Lua 186
      if (screen?.show_hover_text) {
        // Lua 187
        list_widget.ClearHoverText();
      }
    }
  }
}

function GetCountText(count: number): string {
  // Lua 150
  if (count <= 1) {
    // Lua 151
    return '';
    // Lua 152
  } else if (count > 8) {
    // Lua 153
    return 'x9+';
  } else {
    // Lua 155
    return `x${count}`;
  }
}
