import { Image } from './image';
import { ItemImage, type ItemImageScreen, type ItemWidgetData } from './itemimage';
import { Profile, type PlayerProfile } from './playerprofile';
import { ScrollingGrid } from './scrollinggrid';
import {
  CompareItemDataForSortByCount,
  CompareItemDataForSortByName,
  CompareItemDataForSortByRarity,
  CompareItemDataForSortByRelease,
  GetColorForItem,
  GetItemCollectionName,
  GetModifiedRarityStringForItem,
  GetMostRecentlySelectedItem,
  GetOwnedItemCounts,
  GetSkinDescription,
  GetSkinName,
  GetTypeForItem,
  IsDefaultSkinOwned,
  ShouldDisplayItemInCollection,
  TheInventory,
} from './skinsutils';
import { Text, UICOLOURS } from './text';
import { Widget } from './widget';

/** An item of the explorer's list, with the grid widget that shows it while it is in view. */
export interface ExplorerItemData extends ItemWidgetData {
  widget?: ExplorerGridItem;
}

/** Whoever the explorer tells about clicks and focus: the explorer itself and its owner's panels. */
export interface ItemExplorerReceiver {
  _OnClickWidget?(item_widget: ExplorerGridItem): void;
  OnClickedItem?(item_data: ExplorerItemData, is_selected: boolean): void;
  OnGainGridItemFocus?(item_data: ExplorerItemData): void;
  OnLoseGridItemFocus?(item_data: ExplorerItemData): void;
}

/** The list's context, which every grid item shares. */
export interface ItemExplorerContext {
  readonly owner?: unknown;
  input_receivers: ItemExplorerReceiver[];
  readonly user_profile: PlayerProfile;
  readonly selection_type?: 'single';
  readonly selection_allow_nil?: boolean;
  readonly screen?: ItemImageScreen;
}

/** The list options ClothingExplorerPanel and other owners pass. */
export interface ItemExplorerListOptions {
  scroll_context: ItemExplorerContext;
  readonly widget_width: number;
  readonly widget_height: number;
  readonly num_visible_rows: number;
  readonly num_columns: number;
  readonly scrollbar_offset: number;
  readonly activity_checker_fn?: (item_key: string) => boolean;
  readonly activity_writer_fn?: (item_data: ExplorerItemData) => void;
}

/** The fields and method ItemExplorer:_CreateScrollingGridItem gives each grid widget. */
export class ExplorerGridItem extends ItemImage {
  data: Partial<ExplorerItemData> = {};
  scroll_index = 0;
  private readonly context: ItemExplorerContext;

  constructor(context: ItemExplorerContext) {
    super(context.user_profile, context.screen);
    this.context = context;
  }

  /** Lua 831-836 */
  UpdateSelectionState(): void {
    // Lua 832
    const item_data = this.data;
    // Lua 833
    if (item_data.item_key !== undefined) {
      // Lua 834. IsUserCommerceBuyAllowedOnItem is false: the store is not ported.
      this.SetInteractionState(
        IsDataSelected(this.context, item_data),
        item_data.is_owned ?? false,
        item_data.is_interaction_target ?? false,
        false,
        item_data.is_dlc_owned ?? false,
      );
    }
  }
}

/** Lua 108-110 */
function IsDataSelected(context: ItemExplorerContext, item_data: Partial<ItemWidgetData>): boolean {
  return (item_data.is_active ?? false) || context.selection_type === undefined;
}

/** Lua 113-121 */
function CountOwnedItems(item_list: readonly ItemWidgetData[]): number {
  // Lua 114
  let count = 0;
  // Lua 115
  for (const item of item_list) {
    // Lua 116
    if (IsDefaultSkinOwned(item.item_key) || TheInventory.CheckOwnership(item.item_key)) {
      // Lua 117
      count = count + 1;
    }
  }
  // Lua 120
  return count;
}

/**
 * widgets/redux/itemexplorer.lua: a grid of account items for the user to explore and select. Not ported: buying,
 * weaving, the market and set information, which need the store; and controller focus and help.
 */
export class ItemExplorer extends Widget implements ItemExplorerReceiver {
  readonly primary_item_type: string;
  readonly item_table: readonly string[];
  readonly activity_checker_fn: (item_key: string) => boolean;
  readonly activity_writer_fn: (item_data: ExplorerItemData) => void;
  readonly selection_allow_nil?: boolean;
  selected_items: Record<string, true> = {};
  scroll_list?: ScrollingGrid<ExplorerItemData, HTMLButtonElement>;
  private readonly list_widgets = new Map<HTMLButtonElement, ExplorerGridItem>();
  header!: Widget;
  footer!: Widget;
  private progress!: Text;
  private focus_label!: Text;
  private focus_rarity!: Text;
  private collection_title!: Text;
  private divider_top!: Image;
  private description!: Text;
  private action_info!: Text;
  private divider_bottom!: Image;
  last_interaction_target?: ExplorerItemData;
  /** Lua self.scroll_list.context */
  private context?: ItemExplorerContext;
  private hidden_selected_item_data?: ExplorerItemData;
  private item_filter_fn?: (item_key: string) => boolean;
  private ignore_selection_allow_nil?: boolean;
  clearSelectionCB?: () => void;

  /** Lua self.scroll_list.context.selection_type */
  private get selection_type(): 'single' | undefined {
    return this.context?.selection_type;
  }

  constructor(
    title_text: string,
    primary_item_type: string,
    item_table_getter: readonly string[],
    list_options: ItemExplorerListOptions,
  ) {
    // Lua 26
    super('ItemExplorer', document.createElement('div'));
    this.element.className = 'widget-itemexplorer';
    // Not ported (Lua 28-32): filter_options: the beefalo costumes and npc characters are not ported.
    // Lua 34
    if (!primary_item_type) {
      throw new Error('ItemExplorer needs an item type');
    }
    // Lua 35
    this.primary_item_type = primary_item_type;
    // Lua 36-39
    this.item_table = item_table_getter;
    // Lua 41
    if ((list_options.activity_checker_fn === undefined) !== (list_options.activity_writer_fn === undefined)) {
      throw new Error('Set both or neither activity functions.');
    }
    // Lua 42-55. Not ported: the default profile functions, which only the collection screens use.
    if (!list_options.activity_checker_fn || !list_options.activity_writer_fn) {
      throw new Error('The ported ItemExplorer needs its activity functions');
    }
    this.activity_checker_fn = list_options.activity_checker_fn;
    this.activity_writer_fn = list_options.activity_writer_fn;
    // Lua 57
    const contained_items = this._CreateWidgetDataListForItems(
      this.item_table,
      this.primary_item_type,
      this.activity_checker_fn,
    );
    // Allow no selection at all for "single" contexts.
    // Lua 69
    this.selection_allow_nil = list_options.scroll_context.selection_allow_nil;
    // Lua 71: the field's initialiser.
    // Lua 73
    if (contained_items.length === 0) {
      // We show all items even if the player hasn't unlocked them, so we should never show nothing.
      // Lua 74
      console.log("ItemExplorer needs more than 0 items. Well, technically it's okay...");
      // Not ported (Lua 75-77): TEMPLATES.CurlyWindow is not ported.
      // self.fail = self:AddChild(TEMPLATES.CurlyWindow(400, 200, title_text, nil, nil, STRINGS.UI.COLLECTIONSCREEN.FAILED_TO_LOAD))
      // self.focus_forward = self.fail
    } else {
      // Lua 80
      this._DoInit(title_text, contained_items, list_options);
      // Ensure that anything passed in as active is setup correctly and a current item is selected (if possible).
      // Lua 83
      const last_item_key = GetMostRecentlySelectedItem(
        list_options.scroll_context.user_profile,
        this.primary_item_type,
      );
      // Lua 84
      for (const w of this.GetListWidgets()) {
        // Don't call IsDataSelected here to avoid "clicking" on everything for no selection type.
        // Lua 86
        if (w.data.is_active) {
          // Call directly through to click results to avoid toggling the item.
          // Lua 88
          this.selected_items[w.data.item_key!] = true;
          // Lua 89
          this._UpdateClickedWidget(w);
          // Lua 90
          if (w.data.item_key === last_item_key) {
            // Lua 91
            for (const receiver of list_options.scroll_context.input_receivers) {
              // Lua 92-94
              receiver.OnClickedItem?.(w.data as ExplorerItemData, true);
            }
          }
        }
      }
      // Not ported (Lua 99-104): controller focus directions.
    }
  }

  /** templates.lua ScrollingGrid's GetListWidgets: the grid's widgets. */
  GetListWidgets(): ExplorerGridItem[] {
    return this.scroll_list!.widgets_to_update.map(element => this.list_widgets.get(element)!);
  }

  private _DoInit(
    _title_text: string,
    contained_items: ExplorerItemData[],
    list_options: ItemExplorerListOptions,
  ): void {
    // Add ourself to input receivers.
    // Lua 125-126: the context's input_receivers are given.
    const context = list_options.scroll_context;
    this.context = context;
    // Lua 128
    if (context.selection_type === undefined) {
      // Lua 129
      for (const item of contained_items) {
        // If no selection type, then everything is always active.
        // Lua 131
        item.is_active = true;
      }
    }
    // Lua 134
    context.input_receivers.push(this);
    // Lua 137-145: the default item_ctor_fn.
    // Lua 149-151: the default apply_fn.
    // Not ported (Lua 155): scissor_pad: the grid's overflow clips, and CSS pads it.
    // Ensure full and empty screens look the same by always applying peek.
    // Lua 158
    const peek_percent = 0.25;
    // Lua 160
    this.scroll_list = new ScrollingGrid<ExplorerItemData, HTMLButtonElement>({
      widget_width: list_options.widget_width,
      widget_height: list_options.widget_height,
      num_visible_rows: list_options.num_visible_rows,
      num_columns: list_options.num_columns,
      peek_percent,
      scrollbar_offset: list_options.scrollbar_offset,
      scrollbar_height_offset: 0,
      item_ctor_fn: index => {
        const w = this._CreateScrollingGridItem(context, index, list_options.widget_width, list_options.widget_height);
        this.list_widgets.set(w.element, w);
        return w.element;
      },
      apply_fn: (widget, data, index) =>
        ItemExplorer._ApplyDataToWidget(context, this.list_widgets.get(widget)!, data, index),
    });
    this.scroll_list.element.classList.add('widget-itemexplorer-grid');
    this.element.append(this.scroll_list.element);
    this.scroll_list.SetItemsData(contained_items);
    // Lua 162
    const [width, height] = this.scroll_list.GetScrollRegionSize();
    this.scroll_list.viewport.style.height = `${height}px`;
    // Lua 163
    const nudge_y = 25;
    // Lua 165
    this.header = this.AddChild(new Widget('header', document.createElement('div')));
    this.header.element.className = 'widget-itemexplorer-header';
    // Lua 166
    this.header.SetPosition(0, height / 2 + nudge_y);
    // Lua 174
    this.progress = this.header.AddChild(new Text('headerfont', 25));
    // Lua 175
    this.progress.SetColour(UICOLOURS.GOLD_UNIMPORTANT);
    // Lua 176
    this.progress.SetRegionSize(width, 50);
    // Lua 177
    this.progress.SetHAlign('right');
    // Lua 178
    this.progress.SetPosition(-10, 0);
    // Lua 179
    this.progress.SetString(`${CountOwnedItems(contained_items)}/${contained_items.length}`);
    // Lua 181
    this.footer = this.AddChild(new Widget('footer', document.createElement('div')));
    this.footer.element.className = 'widget-itemexplorer-footer';
    // Lua 182
    this.footer.SetPosition(10, -height / 2 + 45);
    // Lua 184
    this.focus_label = this.footer.AddChild(new Text('headerfont', 25));
    // Lua 185
    this.focus_label.SetColour(UICOLOURS.GOLD_SELECTED);
    // Lua 186
    this.focus_label.SetHAlign('left');
    // Lua 188
    this.focus_rarity = this.footer.AddChild(new Text('headerfont', 20));
    // Lua 189
    this.focus_rarity.SetPosition(0, -25);
    // Lua 190
    this.focus_rarity.SetColour(UICOLOURS.HIGHLIGHT_GOLD);
    // Lua 191
    this.focus_rarity.SetHAlign('left');
    // Lua 193
    this.collection_title = this.footer.AddChild(new Text('headerfont', 20));
    // Lua 194
    this.collection_title.SetPosition(0, -68);
    // Lua 195
    this.collection_title.SetColour(UICOLOURS.HIGHLIGHT_GOLD);
    // Lua 196
    this.collection_title.SetHAlign('left');
    // Not ported (Lua 198-205): the store button, which opens the store.
    // Lua 207
    this.divider_top = this.footer.AddChild(new Image('images/global_redux.xml', 'item_divider.tex'));
    // Lua 208
    this.divider_top.SetPosition(0, -50);
    // Lua 209
    this.divider_top.Hide();
    // Lua 211
    this.description = this.footer.AddChild(new Text('chatfont', 20));
    // Lua 212
    this.description.SetPosition(0, -125);
    // Lua 213
    this.description.SetColour(UICOLOURS.WHITE);
    // Lua 214
    this.description.SetHAlign('left');
    // Lua 215
    this.description.SetVAlign('top');
    // Lua 216
    this.description.EnableWordWrap(true);
    // Lua 218
    this.action_info = this.footer.AddChild(new Text('chatfont', 16));
    // Lua 219
    this.action_info.SetPosition(0, -190);
    // Lua 220
    this.action_info.SetColour(UICOLOURS.HIGHLIGHT_GOLD);
    // Lua 221
    this.action_info.SetHAlign('left');
    // Lua 222
    this.action_info.SetVAlign('bottom');
    // Lua 223
    this.action_info.EnableWordWrap(true);
    // Lua 225
    this.divider_bottom = this.footer.AddChild(new Image('images/global_redux.xml', 'item_divider.tex'));
    // Lua 226
    this.divider_bottom.SetPosition(0, -230);
    // Lua 227
    this.divider_bottom.Hide();
    // Not ported (Lua 229-268): the buy, weave, market and set information buttons.
    // Lua 271
    this.RepositionFooter(this, -height / 2 - 30, width);
  }

  RepositionFooter(new_parent: Widget, y: number, footer_width: number): void {
    // Lua 282
    if (this.footer) {
      // Lua 283
      new_parent.AddChild(this.footer);
      // Lua 284
      this.footer.SetPosition(0, y);
      // Lua 286
      this.focus_label.SetRegionSize(footer_width, 40);
      // Lua 287
      this.focus_rarity.SetRegionSize(footer_width, 30);
      // Lua 288
      this.collection_title.SetRegionSize(footer_width, 30);
      // Lua 289
      this.description.SetRegionSize(footer_width, 130);
      // Lua 290
      this.action_info.SetRegionSize(footer_width, 60);
      // Lua 291
      this.divider_top.ScaleToSize(footer_width, 5);
      // Lua 292
      this.divider_bottom.ScaleToSize(footer_width, 5);
      // Lua 294-307: the interact buttons are not ported.
    }
  }

  OnGainGridItemFocus(_item_data: ExplorerItemData): void {}

  _ApplyDataToDescription(item_data?: ExplorerItemData): void {
    // Lua 315
    if (item_data?.item_key) {
      // Lua 316
      const item_key = item_data.item_key;
      // Lua 320
      this.focus_label.SetString(GetSkinName(item_key));
      // Lua 321
      this.focus_rarity.SetString(GetModifiedRarityStringForItem(item_key));
      // Lua 322
      this.focus_rarity.SetColour(GetColorForItem(item_key));
      // Lua 324
      const sd = GetSkinDescription(item_key);
      // Lua 325
      this.description.SetString(sd);
      // Lua 326
      const line_count = sd.split('\n').length - 1;
      // Lua 327
      if (line_count < 5) {
        // Lua 328
        this.description.SetSize(20);
        // Lua 329
      } else if (line_count === 5) {
        // Lua 330
        this.description.SetSize(18);
      } else {
        // Lua 333
        this.description.SetSize(14);
      }
      // Lua 335
      this.action_info.SetString(this._GetActionInfoText(item_data));
      // Lua 336
      this.divider_top.Show();
      // Lua 337
      this.divider_bottom.Show();
    } else {
      // Lua 339
      this.focus_label.SetString();
      // Lua 340
      this.focus_rarity.SetString();
      // Lua 341
      this.description.SetString();
      // Lua 342
      this.action_info.SetString();
      // Lua 343
      this.divider_top.Hide();
      // Lua 344
      this.divider_bottom.Hide();
    }
  }

  OnLoseGridItemFocus(_item_data: ExplorerItemData): void {}

  private _SetItemActiveFlag(item_data: ExplorerItemData, is_active: boolean): void {
    // Lua 352
    item_data.is_active = is_active;
    // Lua 353
    if (!this.selection_type) {
      throw new Error('Why save data if we will never use it?');
    }
    // Lua 354
    this.activity_writer_fn(item_data);
    // Lua 356
    if (is_active) {
      this.selected_items[item_data.item_key] = true;
    } else {
      delete this.selected_items[item_data.item_key];
    }
  }

  /**
   * Lua 367-408. Weaving is not ported, so an owned item answers COMMERCE_INFO_NOGRIND and an unowned one the text for
   * an item the store does not sell; the account owns every item, so only the first is reached.
   */
  private _GetActionInfoText(_item_data: ExplorerItemData): string {
    // Not ported (Lua 368-407): the weaving and market prices, which need the store.
    return '';
  }

  // Not ported (Lua 410-546): commerce, the market and the set information, which need the store.

  ClearSelection(): void {
    // Lua 549
    this.last_interaction_target = undefined;
    // Lua 550
    this.selected_items = {};
    // Lua 551
    this._UpdateItemSelectedInfo(undefined);
    // Lua 552
    this._ApplyDataToDescription();
    // Lua 553-555: the interact buttons are not ported.
    // Lua 556
    if (this.clearSelectionCB !== undefined) {
      // Lua 557
      this.clearSelectionCB();
    }
  }

  RefreshItems(new_item_filter_fn?: (item_key: string) => boolean): void {
    const scroll_list = this.scroll_list;
    // Lua 562
    if (!scroll_list) {
      // Failed initial load, so don't try to refresh.
      // Lua 564
      return;
    }
    // Clear old selections.
    // Lua 568
    let prev_target_key: string | undefined;
    // Lua 569
    if (this.last_interaction_target) {
      // Lua 570
      prev_target_key = this.last_interaction_target.item_key;
    }
    // Lua 572
    if (this.selection_type === 'single' && this.hidden_selected_item_data === undefined) {
      // Lua 573
      const selected_key = Object.keys(this.selected_items)[0];
      // Lua 574
      if (selected_key !== undefined) {
        // Lua 575
        for (const item_data of scroll_list.items) {
          // Lua 576
          if (item_data.item_key === selected_key) {
            // Lua 577
            this.hidden_selected_item_data = item_data;
            // Lua 578
            break;
          }
        }
      }
    }
    // Lua 583
    this.ClearSelection();
    // Lua 585
    let contained_items = this._CreateWidgetDataListForItems(
      this.item_table,
      this.primary_item_type,
      this.activity_checker_fn,
    );
    // Lua 586
    this.item_filter_fn = new_item_filter_fn ?? this.item_filter_fn;
    // Lua 587
    if (this.item_filter_fn) {
      const item_filter_fn = this.item_filter_fn;
      // Lua 588-594
      contained_items = contained_items.filter(item_data => item_filter_fn(item_data.item_key));
    }
    // Lua 596
    for (const item_data of contained_items) {
      // Lua 597
      if (item_data.is_active) {
        // Lua 598
        this.selected_items[item_data.item_key] = true;
      }
      // Lua 600
      if (this.hidden_selected_item_data && this.hidden_selected_item_data.item_key === item_data.item_key) {
        // Lua 601
        this.hidden_selected_item_data = undefined;
      }
    }
    // Lua 604
    this.progress.SetString(`${CountOwnedItems(contained_items)}/${contained_items.length}`);
    // Lua 605
    scroll_list.SetItemsData(contained_items);
    // Restore previous selection (good to show nice text when first loading the screen).
    // Be conservative: avoid clearing unowned preview side effect when changing filters.
    // Lua 611
    const can_click_without_side_effects = this.selection_type === undefined;
    let prev_target_keys: Readonly<Record<string, true>> | undefined;
    // Lua 613
    if (prev_target_key !== undefined) {
      // Lua 614
      prev_target_keys = { [prev_target_key]: true };
      // Lua 616
    } else if (can_click_without_side_effects && Object.keys(this.selected_items).length > 0) {
      // Lua 617
      prev_target_keys = this.selected_items;
      // Lua 619
    } else if (can_click_without_side_effects && contained_items.length > 0) {
      // Lua 620
      prev_target_keys = { [contained_items[0].item_key]: true };
    }
    // Lua 623
    if (prev_target_keys) {
      // Lua 624
      for (const w of this.GetListWidgets()) {
        // Lua 625
        if (w.data.item_key !== undefined) {
          // Lua 626
          if (prev_target_keys[w.data.item_key]) {
            // Double click to preserve selection state.
            // NOTES(JBK): Ignore the allowing of selecting nil to workaround menus popping up back and forth.
            // Lua 629
            this.ignore_selection_allow_nil = true;
            // Lua 630
            w.onclick?.();
            // Lua 631
            w.onclick?.();
            // Lua 632
            this.ignore_selection_allow_nil = undefined;
            // Lua 633
            break;
          }
        }
      }
    }
  }

  _OnClickWidget(item_widget: ExplorerGridItem): void {
    const item_data = item_widget.data as ExplorerItemData;
    // Lua 642. Not having a highlight means first click and no prior active state.
    const was_active = this.last_interaction_target !== undefined && item_data.is_active;
    // if no selection type, then ignore is_active.
    // Lua 645
    if (
      this.selection_type &&
      item_data.is_owned &&
      (this.selection_type !== 'single' || !item_data.is_active) &&
      !this.ignore_selection_allow_nil
    ) {
      // Lua 646
      this._SetItemActiveFlag(item_data, !item_data.is_active);
    }
    // Lua 649
    if (this.last_interaction_target) {
      // Lua 650
      this.last_interaction_target.is_interaction_target = false;
      // The widget could have scrolled off the screen.
      // Lua 653
      this.last_interaction_target.widget?.UpdateSelectionState();
    }
    // Lua 655
    this.last_interaction_target = item_data;
    // Lua 656
    if (this.last_interaction_target.widget !== item_widget) {
      throw new Error('The clicked widget shows another item');
    }
    // Lua 657
    this.last_interaction_target.is_interaction_target = true;
    // Not ported (Lua 658-659): commerce and the market, which need the store.
    // Lua 660
    this._ApplyDataToDescription(item_data);
    // Lua 662
    this._UpdateClickedWidget(item_widget, was_active);
  }

  _UpdateClickedWidget(item_widget: ExplorerGridItem, was_active?: boolean): void {
    // Lua 667
    if (item_widget.data.item_key === undefined) {
      // Ignore empty widgets.
      // Lua 669
      return;
    }
    // Lua 671-673
    if (
      this.selection_type === 'single' && // only want one
      IsDataSelected(this.context!, item_widget.data) && // selected new one
      item_widget.data.is_owned // previewing unowned items doesn't invalidate old selection
    ) {
      // must unselect old one
      // Lua 675
      let prev_key: string | undefined;
      // Both keys are in selected_items, so search for the old one.
      // Lua 677
      for (const item_key of Object.keys(this.selected_items)) {
        // Lua 678
        if (item_key !== item_widget.data.item_key) {
          // Lua 679
          prev_key = item_key;
          // Lua 680
          break;
        }
      }
      // Lua 683
      if (prev_key !== undefined) {
        // We have the key so find the corresponding data.
        // Lua 685
        let prev_data: ExplorerItemData | undefined;
        // Lua 686
        for (const item_data of this.scroll_list!.items) {
          // Lua 687
          if (item_data.item_key === prev_key) {
            // Lua 688
            prev_data = item_data;
            // Lua 689
            break;
          }
        }
        // Lua 692
        if (prev_data && prev_data !== item_widget.data) {
          // Lua 693
          this._SetItemActiveFlag(prev_data, false);
          // Lua 694. could have scrolled off screen?
          prev_data.widget?.UpdateSelectionState();
        }
        // Lua 698
      } else if (this.hidden_selected_item_data) {
        // Lua 699
        this._SetItemActiveFlag(this.hidden_selected_item_data, false);
        // Lua 700
        this.hidden_selected_item_data = undefined;
        // Lua 701
      } else if (was_active && this.selection_allow_nil && !this.ignore_selection_allow_nil) {
        // Just one thing is selected and it was already selected, turn it off.
        // Lua 703
        this._SetItemActiveFlag(item_widget.data as ExplorerItemData, false);
      }
    }
    // Lua 706
    item_widget.UpdateSelectionState();
  }

  OnClickedItem(item_data: ExplorerItemData, _is_selected: boolean): void {
    // Lua 710
    this._UpdateItemSelectedInfo(item_data.item_key);
  }

  private _UpdateItemSelectedInfo(item_key: string | undefined): void {
    // Not ported (Lua 714-731): the market and the store button.
    // Not ported (Lua 734-750): skin sets (skin_set_info.lua), which are not imported.
    // Lua 752
    const collection_str = item_key === undefined ? undefined : GetItemCollectionName(item_key);
    // Lua 761
    if (collection_str !== undefined) {
      // Lua 762
      this.collection_title.SetString(collection_str);
      // Lua 763
      this.collection_title.Show();
      // Lua 764
      this.description.SetPosition(0, -145);
    } else {
      // Lua 766
      this.collection_title.Hide();
      // Lua 767
      this.description.SetPosition(0, -125);
    }
    // Not ported (Lua 770-776): the set information button.
  }

  /** Returns a table of item_key -> true. */
  GetSelectedItems(): Readonly<Record<string, true>> {
    // Lua 783
    if (this.scroll_list && !this.selection_type) {
      throw new Error('Selection is ignored unless we have a selection_type.');
    }
    // Lua 784
    return this.selected_items;
  }

  private _CreateScrollingGridItem(
    context: ItemExplorerContext,
    scroll_index: number,
    width: number,
    _height: number,
  ): ExplorerGridItem {
    // Lua 789
    const w = new ExplorerGridItem(context);
    // Lua 790: the field's initialiser.
    // Lua 791
    w.scroll_index = scroll_index;
    // Lua 793
    const spacing = 10;
    // Lua 794
    const x = width - spacing;
    // Lua 795: y = height - spacing, which ItemImage:ScaleToSize ignores: its items are square.
    // Lua 797
    w.ScaleToSize(x);
    // Lua 798
    w.ongainfocus = () => {
      // Lua 799
      this.scroll_list!.OnWidgetFocus(w.element);
      // Lua 800
      for (const receiver of context.input_receivers) {
        // Lua 801-803
        receiver.OnGainGridItemFocus?.(w.data as ExplorerItemData);
      }
    };
    // Lua 806
    w.onlosefocus = () => {
      // Lua 807
      for (const receiver of context.input_receivers) {
        // Lua 808-810
        receiver.OnLoseGridItemFocus?.(w.data as ExplorerItemData);
      }
    };
    // Lua 813
    w.SetOnClick(() => {
      // Only act on widgets containing valid data.
      // Lua 815
      if (w.data.item_key !== undefined) {
        // Lua 816
        for (const receiver of context.input_receivers) {
          // Most users shouldn't implement this.
          // Lua 818-820
          receiver._OnClickWidget?.(w);
        }
        // Lua 822
        for (const receiver of context.input_receivers) {
          // Most users will want this instead.
          // Lua 824-826
          receiver.OnClickedItem?.(w.data as ExplorerItemData, IsDataSelected(context, w.data));
        }
      }
    });
    // Lua 831-836: ExplorerGridItem.UpdateSelectionState.
    // Lua 838
    return w;
  }

  /** static! */
  static _ApplyDataToWidget(
    context: ItemExplorerContext,
    widget: ExplorerGridItem,
    data: ExplorerItemData | undefined,
    _index: number,
  ): void {
    // data will sometimes be nil!
    // Lua 844
    if (data) {
      // Lua 845
      widget.data = data;
      // Lua 846
      data.widget = widget;
    } else {
      // Lua 849
      widget.data = {};
    }
    // Lua 851-857: the ItemImage path; no composite widget is ported.
    widget.ApplyDataToWidget(context, data);
    // Lua 858
    if (data) {
      // Lua 859
      widget.UpdateSelectionState();
    }
  }

  _CreateWidgetDataListForItems(
    item_table: readonly string[],
    item_type: string,
    activity_checker_fn: (item_key: string) => boolean,
  ): ExplorerItemData[] {
    // locally cache item data, rather than fetching from the c-side for each item
    // Lua 865
    const item_counts: Record<string, number> = {};
    // Lua 866
    const item_latest: Record<string, number> = {};
    // Lua 869
    const inventory_list = TheInventory.GetFullInventory();
    // Lua 870
    for (const inv_item of inventory_list) {
      // Lua 871
      const key = inv_item.item_type;
      // Lua 872-876
      item_counts[key] = (item_counts[key] ?? 0) + 1;
      // Lua 878
      if (item_latest[key] === undefined || item_latest[key] < inv_item.modified_time) {
        // Lua 879
        item_latest[key] = inv_item.modified_time;
      }
      // Not ported (Lua 882-883): TEMP_ITEM_ID: the account holds no DLC items.
    }
    // gather the data for the list
    // Lua 888
    const contained_items: ExplorerItemData[] = [];
    // Lua 889
    for (const item_key of item_table) {
      // Lua 890
      if (GetTypeForItem(item_key) === item_type && ShouldDisplayItemInCollection(item_key)) {
        // Lua 891
        let is_owned = item_latest[item_key] !== undefined;
        // Lua 892
        let timestamp = item_latest[item_key];
        // Lua 893
        if (IsDefaultSkinOwned(item_key) || TheInventory.CheckOwnership(item_key)) {
          // Lua 894
          is_owned = true;
          // Lua 895
          timestamp = 0;
        }
        // Not ported (Lua 898-914): the beefalo costume filter.
        // Lua 916-923
        contained_items.push({
          item_key,
          is_active: (is_owned && activity_checker_fn(item_key)) || false,
          acquire_timestamp: timestamp,
          is_owned,
          owned_count: item_counts[item_key] ?? 0,
          is_dlc_owned: false,
        });
      }
    }
    // Sort the data that is going into the list
    // Lua 931
    const sort_type = Profile.GetItemSortMode();
    let sort_fn: (item_key_a: string, item_key_b: string) => boolean;
    // Lua 933
    if (sort_type === 'SORT_NAME') {
      // Lua 934-936
      sort_fn = CompareItemDataForSortByName;
      // Lua 937
    } else if (sort_type === 'SORT_RARITY') {
      // Lua 938-940
      sort_fn = CompareItemDataForSortByRarity;
      // Lua 941
    } else if (sort_type === 'SORT_COUNT') {
      // Lua 942
      const owned_counts = GetOwnedItemCounts();
      // Lua 943-945
      sort_fn = (item_key_a, item_key_b) => CompareItemDataForSortByCount(item_key_a, item_key_b, owned_counts);
    } else {
      // "SORT_RELEASE" or nil
      // Lua 947-949
      sort_fn = CompareItemDataForSortByRelease;
    }
    // Lua 952-954: table.sort with a less-than comparator.
    contained_items.sort((a, b) => (sort_fn(a.item_key, b.item_key) ? -1 : sort_fn(b.item_key, a.item_key) ? 1 : 0));
    // Lua 956
    return contained_items;
  }

  // Not ported (Lua 956-1008): OnControl and GetHelpText, which only controllers use.
}
