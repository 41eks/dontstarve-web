import { CLOTHING } from '../../componets/src/clothing';
import { FilterBar } from './filterbar';
import { ItemExplorer, type ExplorerItemData } from './itemexplorer';
import type { PlayerProfile } from './playerprofile';
import {
  GetAffinityFilterForHero,
  GetCharacterSkinBases,
  GetLockedSkinFilter,
  GetNullFilter,
  GetWeaveableSkinFilter,
  STRINGS,
} from './skinsutils';
import { Widget } from './widget';

// Lua 8-9
const WIDGET_WIDTH = 90;
const WIDGET_HEIGHT = 90;

/** The screen a ClothingExplorerPanel belongs to. */
export interface ClothingExplorerOwner {
  readonly currentcharacter: string;
}

/** What the panel's filter bar ignores. Not ported: the beefalo costume and npc character options. */
export interface ClothingFilterOptions {
  readonly ignore_hero?: boolean;
  readonly ignore_survivor?: boolean;
}

/** widgets/redux/clothingexplorerpanel.lua: an item explorer of one clothing slot, with its filter bar. */
export class ClothingExplorerPanel extends Widget {
  readonly owner: ClothingExplorerOwner;
  readonly user_profile: PlayerProfile;
  readonly item_type: string;
  readonly activity_checker_fn: (item_key: string) => boolean;
  readonly activity_writer_fn: (item_data: ExplorerItemData) => void;
  readonly filter_options?: ClothingFilterOptions;
  readonly picker: ItemExplorer;
  readonly filter_bar: FilterBar;

  constructor(
    owner: ClothingExplorerOwner,
    user_profile: PlayerProfile,
    item_type: string,
    activity_checker_fn: (item_key: string) => boolean,
    activity_writer_fn: (item_data: ExplorerItemData) => void,
    filter_options?: ClothingFilterOptions,
  ) {
    // Lua 13
    super('ClothingExplorerPanel', document.createElement('div'));
    this.element.className = 'widget-clothingexplorerpanel';
    // Lua 14
    this.owner = owner;
    // Lua 15
    this.user_profile = user_profile;
    // Lua 16
    this.item_type = item_type;
    // Lua 17
    this.activity_checker_fn = activity_checker_fn;
    // Lua 18
    this.activity_writer_fn = activity_writer_fn;
    // Lua 20
    if (filter_options) {
      // Lua 21
      this.filter_options = filter_options;
      // Not ported (Lua 22-23): yotb_filter and npccharacter.
    }
    // Lua 26
    this.picker = this.AddChild(this._BuildItemExplorer());
    // Lua 27
    this.picker.SetPosition(310, 130);
    // Lua 29
    this.filter_bar = this.AddChild(new FilterBar(this.picker, 'wardrobescreen'));
    // Lua 30
    let hero_filter = GetAffinityFilterForHero(this.owner.currentcharacter);
    // Lua 31
    if (filter_options !== undefined && filter_options.ignore_hero) {
      // Lua 32
      hero_filter = GetNullFilter();
    }
    // Lua 35
    if (!filter_options || !filter_options.ignore_survivor) {
      // Lua 36
      this.picker.header.AddChild(
        this.filter_bar.AddFilter(
          STRINGS.UI.WARDROBESCREEN.SURVIVOR_FILTER_FMT,
          'survivor_filter_on.tex',
          'survivor_filter_off.tex',
          'heroFilter',
          hero_filter,
        ),
      );
    }
    // Lua 38
    this.picker.header.AddChild(
      this.filter_bar.AddFilter(
        STRINGS.UI.WARDROBESCREEN.OWNED_FILTER_FMT,
        'owned_filter_on.tex',
        'owned_filter_off.tex',
        'lockedFilter',
        GetLockedSkinFilter(),
      ),
    );
    // Lua 39
    this.picker.header.AddChild(
      this.filter_bar.AddFilter(
        STRINGS.UI.WARDROBESCREEN.WEAVEABLE_FILTER_FMT,
        'weave_filter_on.tex',
        'weave_filter_off.tex',
        'weaveableFilter',
        GetWeaveableSkinFilter(),
      ),
    );
    // Lua 40
    this.picker.header.AddChild(this.filter_bar.AddSorter());
    // Lua 41
    if (this.item_type === 'base' || (filter_options !== undefined && filter_options.ignore_hero)) {
      // Lua 42
      this.filter_bar.HideFilter('heroFilter');
      // Lua 43
      this.picker.header.AddChild(this.filter_bar.AddSearch());
    } else {
      // Lua 45
      this.picker.header.AddChild(this.filter_bar.AddSearch(true));
    }
    // Not ported (Lua 48-49): controller focus.
  }

  /** Lua 56-59 */
  _GetCurrentClothing(): string | undefined {
    return Object.keys(this.picker.GetSelectedItems())[0];
  }

  /**
   * Handle writing from OnClickedItem to ensure we can differentiate deselected items and items that were unselected
   * due to another item being selected.
   */
  OnClickedItem(item_data: ExplorerItemData, _is_selected: boolean): void {
    // Lua 63
    this.activity_writer_fn(item_data);
  }

  protected override OnShow(): void {
    // Lua 67: the base OnShow.
    super.OnShow();
    // Lua 68
    this.filter_bar.RefreshFilterState();
  }

  private _BuildItemExplorer(): ItemExplorer {
    // Lua 72-86
    const list_options = {
      scroll_context: {
        owner: this.owner,
        input_receivers: [this],
        user_profile: this.user_profile,
        selection_type: 'single' as const,
      },
      widget_width: WIDGET_WIDTH,
      widget_height: WIDGET_HEIGHT,
      num_visible_rows: 3,
      num_columns: 5,
      scrollbar_offset: 20,
      activity_checker_fn: this.activity_checker_fn,
      activity_writer_fn: () => {}, // ignore writes and use OnClickedItem instead
    };
    // Lua 88
    let item_table: readonly string[] = Object.keys(CLOTHING);
    // Not ported (Lua 89-91): beefalo clothing.
    // Lua 92
    if (this.item_type === 'base') {
      // Lua 93
      item_table = GetCharacterSkinBases(this.owner.currentcharacter);
    }
    // Lua 96
    return new ItemExplorer('', this.item_type, item_table, list_options);
  }

  ClearSelection(): void {
    // Lua 101
    this.picker.ClearSelection();
  }

  RefreshInventory(): void {
    // Ensure we apply the current filter state to new data.
    // Lua 106
    this.filter_bar.RefreshFilterState();
  }
}
