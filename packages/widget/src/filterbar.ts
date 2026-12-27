import type { ItemExplorer } from './itemexplorer';
import { Profile } from './playerprofile';
import { GetItemCollectionName, GetSkinData, GetSkinName, STRINGS } from './skinsutils';
import { bytes, do_search_subwords, subfmt } from './stringutil';
import {
  IconButton,
  StandardSingleLineTextEntry,
  type SingleLineTextEntry,
  type StandardImageButton,
} from './templates';
import { UICOLOURS } from './text';
import { Widget } from './widget';

type ItemFilter = (item_key: string) => boolean;

/** A filter button: the IconButton with the filter's state. */
class FilterButton {
  readonly widget: StandardImageButton;
  readonly SetFilterState: (should_enable: boolean | undefined) => void;

  constructor(widget: StandardImageButton, SetFilterState: (should_enable: boolean | undefined) => void) {
    this.widget = widget;
    this.SetFilterState = SetFilterState;
  }
}

/** The sort button: the IconButton with the sort mode. */
class SortButton {
  readonly widget: StandardImageButton;
  readonly SetSortType: (sort_mode: string) => void;

  constructor(widget: StandardImageButton, SetSortType: (sort_mode: string) => void) {
    this.widget = widget;
    this.SetSortType = SetSortType;
  }
}

// Lua 94-99
const modes = [
  { name: 'SORT_RELEASE', image: 'sort_release.tex' },
  { name: 'SORT_NAME', image: 'sort_name.tex' },
  { name: 'SORT_RARITY', image: 'sort_rarity.tex' },
  { name: 'SORT_COUNT', image: 'sort_count.tex' },
] as const;
// Lua 100
const MAX_MODES = modes.length;

/** Lua 102-108, with Lua's 1-based index. */
function GetInfoForModeName(name: string): [number, (typeof modes)[number]] | undefined {
  // Lua 103
  for (const [i, data] of modes.entries()) {
    // Lua 104
    if (data.name === name) {
      // Lua 105
      return [i + 1, data];
    }
  }
  return undefined;
}

/** Lua 146-164 */
function search_match(search: string, str: string): boolean {
  // Lua 147
  search = search.replaceAll(' ', '');
  // Lua 148
  str = str.replaceAll(' ', '');
  // Simple find in strings for multi word search
  // Lua 151
  if (str.includes(search)) {
    // Lua 152
    return true;
  }
  const search_bytes = bytes(search);
  const str_bytes = bytes(str);
  // Lua 154
  const sub_len = search_bytes.length;
  // Lua 156
  if (sub_len > 3) {
    // Lua 157
    if (do_search_subwords(search_bytes, str_bytes, sub_len, 1)) {
      return true;
    }
    // Try again with 1 fewer character
    // Lua 160
    if (do_search_subwords(search_bytes, str_bytes, sub_len - 1, 1)) {
      return true;
    }
  }
  // Lua 163
  return false;
}

// Lua 166-170
const SKIN_NAME_REDIRECTS: Readonly<Record<string, string>> = {
  // NOTES(JBK): This is a hack for a discrepency between itemdefs and what the game has for the prefab naming.
  wx78_drone_delivery_small: 'wx78_drone_delivery',
};

/** widgets/redux/filterbar.lua: the filter, sort and search buttons over an item explorer. */
export class FilterBar extends Widget {
  readonly picker: ItemExplorer;
  readonly filter_category: string;
  readonly filters: Record<string, ItemFilter> = {};
  readonly filter_btns: { readonly btnid: string; readonly widget: FilterButton }[] = [];
  private no_refresh_picker?: boolean;
  private sort_btn?: SortButton;
  private thin_mode?: boolean;
  private search_box?: Widget;
  private search_delay?: ReturnType<typeof setTimeout>;
  private entered_string?: string;

  constructor(picker: ItemExplorer, filter_category: string) {
    // Lua 24
    super('FilterBar', document.createElement('div'));
    // Lua 26
    this.picker = picker;
    // Lua 27
    this.filter_category = filter_category;
    // Lua 29-30: the fields' initialisers.
  }

  // Not ported (Lua 34-44): BuildFocusFinder, which only controllers use.

  RefreshFilterState(): void {
    // Lua 47
    this.no_refresh_picker = true; // we don't want to refresh the picker multiple times when setting the filter states and sort type.
    // Lua 48
    for (const filter of this.filter_btns) {
      // Lua 49
      const state = Profile.GetCustomizationFilterState(this.filter_category, filter.btnid);
      // Lua 50
      filter.widget.SetFilterState(state);
    }
    // Lua 53
    if (this.sort_btn) {
      // Lua 54
      const sort_mode = Profile.GetItemSortMode() ?? 'SORT_RELEASE';
      // Lua 55
      this.sort_btn.SetSortType(sort_mode);
    }
    // Lua 57
    this.no_refresh_picker = undefined;
    // Lua 59
    this.picker.RefreshItems(this._ConstructFilter());
  }

  AddFilter(text_fmt: string, on_tex: string, off_tex: string, id: string, filterfn: ItemFilter): StandardImageButton {
    // Lua 63
    const btn = IconButton('images/button_icons.xml', on_tex, '', false, false, () => onclick());
    // Lua 64
    btn.SetScale(0.9);
    // Lua 65
    const filter = new FilterButton(btn, should_enable => {
      // Lua 66
      if (should_enable) {
        // Lua 67
        btn.SetHoverText(subfmt(text_fmt, { mode: STRINGS.UI.WARDROBESCREEN.FILTER_ON }));
        // Lua 68
        btn.icon!.SetTexture('images/button_icons.xml', on_tex);
        // Lua 69
        this.filters[id] = filterfn;
      } else {
        // Lua 71
        btn.SetHoverText(subfmt(text_fmt, { mode: STRINGS.UI.WARDROBESCREEN.FILTER_OFF }));
        // Lua 72
        btn.icon!.SetTexture('images/button_icons.xml', off_tex);
        // Lua 73
        delete this.filters[id];
      }
      // Lua 75
      if (!this.no_refresh_picker) {
        // Lua 76
        this.picker.RefreshItems(this._ConstructFilter());
      }
    });
    // Lua 80
    const onclick = (): void => {
      // Lua 81
      const was_off = this.filters[id] === undefined;
      // Lua 82
      filter.SetFilterState(was_off);
      // Lua 83
      Profile.SetCustomizationFilterState(this.filter_category, id, was_off);
    };
    // Lua 85: the IconButton's onclick above.
    // Lua 87
    this.filter_btns.push({ btnid: id, widget: filter });
    // Lua 89
    this._UpdatePositions();
    // Lua 91
    return btn;
  }

  AddSorter(): StandardImageButton {
    // Lua 112
    const btn = IconButton('images/button_icons.xml', modes[0].image, '', false, false, () => onclick());
    // Lua 113
    btn.SetScale(0.9);
    // Lua 114
    const sorter = new SortButton(btn, sort_mode => {
      // Lua 116
      btn.SetHoverText(subfmt(STRINGS.UI.WARDROBESCREEN.SORT_MODE_FMT, { mode: STRINGS.UI.WARDROBESCREEN[sort_mode] }));
      // Lua 117
      const [, data] = GetInfoForModeName(sort_mode) ?? [1, modes[0]];
      // Lua 118
      btn.icon!.SetTexture('images/button_icons.xml', data.image);
      // Lua 120
      if (!this.no_refresh_picker) {
        // Lua 121
        this.picker.RefreshItems(this._ConstructFilter());
      }
    });
    // Lua 124
    const onclick = (): void => {
      // Lua 125
      let sort_mode = Profile.GetItemSortMode() ?? 'SORT_RELEASE';
      // Lua 127
      let [index] = GetInfoForModeName(sort_mode) ?? [1];
      // Lua 128
      index = index + 1;
      // Lua 129
      if (index > MAX_MODES) {
        // Lua 130
        index = 1;
      }
      // Lua 132
      sort_mode = modes[index - 1].name;
      // Lua 134
      Profile.SetItemSortMode(sort_mode);
      // Lua 135
      sorter.SetSortType(sort_mode);
    };
    // Lua 137: the IconButton's onclick above.
    // Lua 139
    this.sort_btn = sorter;
    // Lua 141
    this._UpdatePositions();
    // Lua 143
    return btn;
  }

  AddSearch(thin?: boolean): Widget {
    // Lua 173
    this.thin_mode = thin;
    // Lua 175
    const searchbox = new Widget('search', document.createElement('div'));
    searchbox.element.className = 'widget-filterbar-search';
    // Lua 176
    let box_size = 145;
    // Lua 177
    if (this.thin_mode) {
      // Lua 178
      box_size = 120;
    }
    // Lua 180
    const box_height = 40;
    // Lua 181
    const textbox_root: SingleLineTextEntry = searchbox.AddChild(
      StandardSingleLineTextEntry(undefined, box_size, box_height),
    );
    // Lua 182
    const textbox = textbox_root.textbox;
    // Lua 183
    textbox.SetTextLengthLimit(16);
    // Not ported (Lua 184-188): the engine's edit window and controller help text.
    // Lua 189
    textbox.SetTextPrompt(STRINGS.UI.WARDROBESCREEN.SEARCH, UICOLOURS.GREY);
    // Lua 190: CSS centres the prompt.
    // Lua 191
    textbox.OnTextEntered = () => {
      // Lua 192
      if (this.search_delay !== undefined) {
        // Lua 193
        clearTimeout(this.search_delay);
        // Lua 194
        this.search_delay = undefined;
      }
      // Lua 197
      if (!this.no_refresh_picker) {
        // Lua 198
        this.picker.RefreshItems(this._ConstructFilter());
      }
      // Lua 200-202: the input keeps its focus.
      // Lua 203
      this.entered_string = textbox.GetString(); // just used for filter on input below, so we can avoid triggering a second refresh
    };
    // Lua 205
    textbox.OnTextInputted = () => {
      // Lua 206
      if (this.search_delay !== undefined) {
        // Lua 207
        clearTimeout(this.search_delay);
        // Lua 208
        this.search_delay = undefined;
      }
      // Lua 211
      if (this.entered_string !== textbox.GetString()) {
        // Lua 212. The front end's task runs on real time, which the browser's timer keeps.
        this.search_delay = setTimeout(() => {
          // Lua 213
          textbox.OnTextEntered?.(textbox.GetString());
        }, 250);
      }
    };
    // Lua 219
    this.filters.SEARCH = (item_key: string) => {
      // Lua 220
      const search_str = textbox.GetString().toUpperCase().trim();
      // Lua 221
      if (search_str === '') {
        // Early out
        // Lua 223
        return true;
      }
      // Lua 226
      if (search_match(search_str, GetSkinName(item_key).toUpperCase())) {
        // Lua 227
        return true;
      }
      // Lua 230
      const data = GetSkinData(item_key);
      const base_prefab = data && 'base_prefab' in data ? data.base_prefab : undefined;
      // Lua 231
      if (base_prefab !== undefined) {
        // Lua 232
        const name = STRINGS.NAMES[(SKIN_NAME_REDIRECTS[base_prefab] ?? base_prefab).toUpperCase()] ?? '';
        if (search_match(search_str, name.toUpperCase())) {
          // Lua 233
          return true;
        }
      }
      // Lua 237
      const collection_name = GetItemCollectionName(item_key);
      // Lua 238
      if (collection_name !== undefined) {
        // Lua 239
        if (search_match(search_str, collection_name.toUpperCase())) {
          // Lua 240
          return true;
        }
      }
      // Lua 244
      return false;
    };
    // Not ported (Lua 248-251): focus forwarding to the textbox, which the input has itself.
    // Lua 253
    this.search_box = searchbox;
    // Lua 255
    this._UpdatePositions();
    // Lua 257
    return searchbox;
  }

  HideFilter(id: string): void {
    // Lua 261
    for (const v of this.filter_btns) {
      // Lua 262
      if (v.btnid === id) {
        // Lua 263
        v.widget.widget.Hide();
        // Lua 264
        break;
      }
    }
    // Lua 268
    this._UpdatePositions();
  }

  ShowFilter(id: string): void {
    // Lua 272
    for (const v of this.filter_btns) {
      // Lua 273
      if (v.btnid === id) {
        // Lua 274
        v.widget.widget.Show();
        // Lua 275
        break;
      }
    }
    // Lua 278
    this._UpdatePositions();
  }

  private _UpdatePositions(): void {
    // Lua 282
    const [width] = this.picker.scroll_list!.GetScrollRegionSize();
    // Lua 284
    let squeeze = 0;
    // Lua 285
    if (this.thin_mode) {
      // Lua 286
      squeeze = 12;
    }
    // Lua 289
    const x_offset = 10;
    // Lua 293
    let num_btns = 0;
    let prev_btn: StandardImageButton | undefined;
    // Lua 294
    for (const v of this.filter_btns) {
      const widget = v.widget.widget;
      // Lua 295. Hidden is the widget's own state: the header is not in the page yet.
      if (!widget.element.hidden) {
        const size_x = widget.size_x!;
        // Lua 296
        widget.SetPosition(x_offset + -width / 2 + size_x / 2 + num_btns * size_x - num_btns * squeeze, 3);
        // Lua 297
        num_btns = num_btns + 1;
        // Not ported (Lua 299-304): focus directions, which only controllers use.
        // Lua 305
        prev_btn = widget;
      }
    }
    // Sort button now
    // Lua 310
    if (this.sort_btn) {
      const size_x = this.sort_btn.widget.size_x!;
      // Lua 311
      this.sort_btn.widget.SetPosition(x_offset + -width / 2 + size_x / 2 + num_btns * size_x - num_btns * squeeze, 3);
      // Lua 312
      num_btns = num_btns + 1;
      // Lua 318
      prev_btn = this.sort_btn.widget;
    }
    // Lua 321
    if (this.search_box && prev_btn && this.sort_btn) {
      // Lua 322
      let search_width = 80;
      // Lua 323
      if (this.thin_mode) {
        // Lua 324
        search_width = 23;
      }
      // Lua 326
      this.search_box.SetPosition(x_offset + -width / 2 + num_btns * this.sort_btn.widget.size_x! + search_width, 4);
    }
  }

  _ConstructFilter(): ItemFilter {
    // Lua 336
    return (item_key: string) => {
      // Lua 337
      for (const fn of Object.values(this.filters)) {
        // Lua 338
        if (!fn(item_key)) {
          // Lua 339
          return false;
        }
      }
      // Lua 343
      return true;
    };
  }
}
