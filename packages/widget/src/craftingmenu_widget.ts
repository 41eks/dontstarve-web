import type { CraftingMenuProfile } from './craftingmenuprofile';
import { Widget } from './widget';
import { Image } from './image';
import { ImageButton } from './imagebutton';
import { ScrollingGrid } from './scrollinggrid';
import { CRAFTING_FRAME, createCraftingBackground } from './crafting-background';

const CRAFTING_ATLAS = 'images/crafting_menu.xml';
const SEARCH_BOX_HEIGHT = 40;

export interface CraftingRecipe {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly product?: string;
  readonly station_tag?: string;
  readonly force_hint?: boolean;
}

export interface CraftingFilter<R extends CraftingRecipe> {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly iconAtlas?: string;
  readonly image_size?: number;
  readonly recipes: readonly R[];
}

export interface CraftingStation {
  readonly filter_text: string;
  readonly icon_atlas: string;
  readonly icon_image: string;
  hasTag(tag: string): boolean;
}

// recipes_filter.lua 20-22
function GetCharacterImage(owner: { readonly prefab: string } | undefined): string {
  return owner !== undefined ? `avatar_${owner.prefab}.tex` : 'avatar_mod.tex';
}

// Lua 190-204
function IsRecipeValidForStation(
  recipe: CraftingRecipe,
  station: CraftingStation | undefined,
  current_filter?: string,
): boolean {
  if (current_filter !== 'CRAFTING_STATION') {
    return true;
  }
  if (!station || !recipe.station_tag) {
    return true;
  }
  return station.hasTag(recipe.station_tag);
}

export interface RecipeMeta {
  readonly build_state:
    | 'buffered'
    | 'prototype'
    | 'freecrafting'
    | 'has_ingredients'
    | 'no_ingredients'
    | 'hint'
    | 'hide';
  readonly can_build: boolean;
  readonly limitedamount?: number;
  readonly hide_due_to_missing_skin?: boolean;
}

// crafting_sorting.lua 128-175. The order of a group is stable within the selected filter.
function craftableGroup(state: RecipeMeta['build_state']): number {
  if (state === 'buffered') {
    return 0;
  }
  if (state === 'freecrafting' || state === 'has_ingredients' || state === 'prototype') {
    return 1;
  }
  return 2;
}

export interface RecipeData<R extends CraftingRecipe> {
  readonly recipe: R;
  meta: RecipeMeta;
}

interface CraftingMenuOptions<R extends CraftingRecipe> {
  readonly filters: readonly CraftingFilter<R>[];
  readonly getOwner: () => { readonly prefab: string } | undefined;
  readonly getCurrentStation: () => CraftingStation | undefined;
  readonly getRecipeMeta: (recipe: R) => RecipeMeta;
  readonly createRecipeIcon: (recipe: R) => HTMLElement;
  readonly getSelectedRecipe: () => R | undefined;
  readonly populateRecipeDetailPanel: (recipe: R | undefined) => void;
  readonly doRecipeClick: (recipe: R) => void;
  readonly pinbar: {
    readonly controller: boolean;
    SetCraftingState(can_prototype: boolean, new_recipe_available: boolean): void;
  };
  readonly profile: CraftingMenuProfile;
  readonly closeCrafting: () => void;
}

interface FilterButton<R extends CraftingRecipe> {
  readonly button: ImageButton;
  readonly filter_img: Image;
  readonly bg: Image;
  readonly prototype_icon: Image;
  readonly filter_def: CraftingFilter<R>;
  num_can_build?: number;
  has_unlocked?: boolean;
}

/** Lua 1058-1093: choose independent slot background, foreground and icon colour from the HUD's metadata. */
export function slotAppearance(meta: RecipeMeta, slot: 'slot' | 'pinslot') {
  let bg = `${slot}_bg.tex`;
  let fg: string | undefined;
  let tint = 1;
  let count = meta.limitedamount;
  if (meta.build_state === 'buffered') {
    bg = `${slot}_bg_buffered.tex`;
  } else if (meta.build_state === 'prototype' && meta.can_build) {
    bg = `${slot}_bg_prototype.tex`;
    fg = `${slot}_fg_prototype.tex`;
    count = undefined;
  } else if (meta.can_build) {
    bg = `${slot}_bg.tex`;
  } else if (meta.build_state === 'hint') {
    bg = `${slot}_bg_missing_mats.tex`;
    tint = 0.7;
    fg = `${slot}_fg_lock.tex`;
    count = undefined;
  } else if (meta.build_state === 'no_ingredients' || meta.build_state === 'prototype') {
    bg = `${slot}_bg_missing_mats.tex`;
    tint = 0.7;
  } else {
    bg = `${slot}_bg_missing_mats.tex`;
    tint = 0.7;
    fg = `${slot}_fg_lock.tex`;
    count = undefined;
  }
  return { bg, fg, tint, count };
}

// Lua 156-181
function trim_spaces_and_periods(str: string): string {
  return str.replace(/[ .]/g, '');
}

function search_exact_match(search: string, str: string): boolean {
  return trim_spaces_and_periods(str).includes(search);
}

export function text_filter(recipe: CraftingRecipe, search_str: string): boolean {
  if (search_str === '') {
    return true;
  }
  const product = recipe.product ?? recipe.id;
  return (
    search_exact_match(search_str, product.toLowerCase()) ||
    search_exact_match(search_str, recipe.name.toLowerCase()) ||
    search_exact_match(search_str, recipe.description.toLowerCase())
  );
}

// Lua 97-119. DOM rectangles have their positive Y axis pointing down.
function GetClosestWidget(list: Iterable<HTMLElement>, active_widget: HTMLElement, dir_x: number, dir_y: number) {
  let closest: HTMLElement | undefined;
  let closest_score = Infinity;
  const active = active_widget.getBoundingClientRect();
  for (const v of list) {
    if (v === active_widget || v.matches(':disabled') || !v.getClientRects().length) {
      continue;
    }
    const rect = v.getBoundingClientRect();
    const viewport = v.closest('.craft-recipes')?.getBoundingClientRect();
    if (viewport && (rect.top < viewport.top || rect.bottom > viewport.bottom)) {
      continue;
    }
    const dx = rect.left + rect.width / 2 - active.left - active.width / 2;
    const dy = active.top + active.height / 2 - rect.top - rect.height / 2;
    if (dx * dir_x + dy * dir_y > 0) {
      const score = dx * dx + dy * dy;
      if (score < closest_score) {
        closest = v;
        closest_score = score;
      }
    }
  }
  return closest;
}

/** The composed widget from widgets/redux/craftingmenu_widget.lua. The HUD supplies recipe metadata and owner callbacks. */
export class CraftingMenuWidget<R extends CraftingRecipe> {
  private readonly options: CraftingMenuOptions<R>;
  private readonly frame: HTMLElement;
  private readonly valid_recipes = new Map<string, RecipeData<R>>();
  private readonly filter_buttons = new Map<string, FilterButton<R>>();
  private readonly last_recipe_state = new Map<string, RecipeMeta['build_state']>();
  private current_filter_name?: string;
  private from_filter_name?: string;
  private pre_station_selection?: { filter?: string; data?: RecipeData<R> };
  private filtered_recipes: RecipeData<R>[] = [];

  get filteredRecipes(): readonly RecipeData<R>[] {
    return this.filtered_recipes;
  }

  // craftingmenu_hud.lua 222-224. The grid and pin slots read the same metadata.
  GetRecipeState(recipe_name: string | undefined): RecipeData<R> | undefined {
    return recipe_name === undefined ? undefined : this.valid_recipes.get(recipe_name);
  }
  private last_search_text = '';
  private search_text = '';
  private searched_recipes = new Map<string, boolean>();
  private last_searched_recipes = new Map<string, boolean>();
  private sort_mode = 1;
  private grid_left = 0;
  private grid_button_space = 0;
  private event_layout = false;
  private searchFrame?: number;
  private search_delay = 0;
  private current_recipe_search?: MapIterator<string>;
  private stopHold?: () => void;
  private readonly sort_modes = [
    { str: '默认', atlas: 'images/button_icons2.xml', img: 'sort_default.tex' },
    { str: '可制作', atlas: 'images/button_icons.xml', img: 'sort_rarity.tex' },
    { str: '收藏', atlas: 'images/button_icons2.xml', img: 'sort_favorite.tex' },
    { str: '名称', atlas: 'images/button_icons.xml', img: 'sort_name.tex' },
  ];
  private readonly listeners = new AbortController();
  private readonly recipe_grid: ScrollingGrid<RecipeData<R>, HTMLElement>;
  private readonly search_box: HTMLInputElement;
  private readonly no_recipes_msg: HTMLElement;
  private readonly background: ReturnType<typeof createCraftingBackground>;
  private is_open = false;

  // Lua 25-62. The HUD owns the enclosing frame, details and pin bar.
  constructor(frame: HTMLElement, options: CraftingMenuOptions<R>) {
    this.options = options;
    this.frame = frame;
    for (const filter of options.filters) {
      for (const recipe of filter.recipes) {
        if (!this.valid_recipes.has(recipe.id)) {
          this.valid_recipes.set(recipe.id, { recipe, meta: options.getRecipeMeta(recipe) });
        }
      }
    }
    const result = this.MakeFrame(CRAFTING_FRAME.width, CRAFTING_FRAME.height);
    this.recipe_grid = result.recipe_grid;
    this.search_box = result.search_box;
    this.no_recipes_msg = result.no_recipes_msg;
    this.background = result.background;
    if (this.UpdateFilterButtons()) {
      this.ApplyFilters();
    }
    this.Initialize();
    this.DoFocusHookups();
  }

  private Initialize(): void {
    // Lua 64-71
    this.UpdateFilterButtons();
    this.SelectFilter('TOOLS', true);
    this.PopulateRecipeDetailPanel(this.filtered_recipes[0]?.recipe);
    this.Refresh();
  }

  PopulateRecipeDetailPanel(recipe: R | undefined): void {
    // Lua 152-154: the details Widget owns the skin selection.
    this.from_filter_name = this.current_filter_name;
    this.options.populateRecipeDetailPanel(recipe);
    this.recipe_grid.RefreshView();
  }

  StartSearching(clear_text: boolean): void {
    // Lua 74-80
    if (clear_text) {
      this.SetSearchText('');
      this.search_box.value = '';
    }
    this.search_box.focus();
  }

  // Not ported: the HUD does not supply virtual controller actions.
  // export const CraftingMenuWidget_OnControl: LuaSignature = (self, control, down) => {
  //   void [self, control, down];
  //   if (
  //     // Lua 83: self.crafting_hud:IsCraftingOpen()
  //     TODO<boolean>(83)
  //   ) {
  //     if (
  //       // Lua 84: self.details_root.skins_spinner ~= nil and not self.details_root.skins_spinner.focus
  //       TODO<unknown>(84) !== undefined &&
  //       !TODO<boolean>(84)
  //     ) {
  //       if (
  //         // Lua 85: self.details_root.skins_spinner:OnControl(control, down)
  //         TODO<boolean>(85)
  //       ) {
  //         // Lua 85: return true
  //         return true;
  //       }
  //     }
  //     if (
  //       // Lua 87: self.recipe_grid ~= nil and not self.recipe_grid.focus
  //       TODO<unknown>(87) !== undefined &&
  //       !TODO<boolean>(87)
  //     ) {
  //       if (
  //         // Lua 88: self.recipe_grid:OnControl(control, down)
  //         TODO<boolean>(88)
  //       ) {
  //         // Lua 88: return true
  //         return true;
  //       }
  //     }
  //   }
  //   if (
  //     // Lua 92: CraftingMenuWidget._base.OnControl(self, control, down)
  //     TODO<boolean>(92)
  //   ) {
  //     // Lua 92: return true
  //     return true;
  //   }
  //   // Lua 94: return false
  //   return false;
  // };

  private DoFocusHookups(): void {
    // Lua 121-150. Native inputs keep their text-editing and scrollbar controls.
    this.frame.addEventListener(
      'keydown',
      event => {
        const active = event.target;
        if (!this.is_open || !(active instanceof HTMLButtonElement) || event.defaultPrevented) {
          return;
        }
        const x = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft');
        const y = Number(event.key === 'ArrowUp') - Number(event.key === 'ArrowDown');
        if (!x && !y) {
          return;
        }
        if (!this.MoveFocus(active, x, y)) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
      },
      { signal: this.listeners.signal },
    );
  }

  // Lua 121-150. Keyboard and controller share the same directional focus hookups.
  MoveFocus(active: HTMLButtonElement, x: number, y: number): boolean {
    let selector: string;
    if (active.matches('.craft-recipe')) {
      if (this.recipe_grid.MoveFocus(active, x, y)) {
        return true;
      }
      selector = y > 0 ? '.craft-category' : x > 0 ? '.craft-quick-item' : '';
    } else if (active.closest('.craft-header')) {
      selector = y < 0 ? '.craft-categories button' : '.craft-header button, .craft-header input';
    } else if (active.closest('.craft-categories')) {
      selector = '.craft-categories button';
      if (y > 0) {
        selector += ', .craft-header button, .craft-header input';
      } else if (y < 0) {
        selector += ', .craft-recipe';
      } else if (x > 0) {
        selector += ', .craft-quick-item';
      }
    } else if (active.closest('.craft-quickbar') && x < 0) {
      selector = '.craft-category, .craft-recipe';
    } else {
      return false;
    }
    if (selector) {
      GetClosestWidget(this.frame.querySelectorAll<HTMLElement>(selector), active, x, y)?.focus();
    }
    return true;
  }

  private IsRecipeValidForSearch(name: string): boolean {
    // Lua 640-645
    if (!this.searched_recipes.has(name)) {
      this.ValidateRecipeForSearch(name);
    }
    return this.searched_recipes.get(name) ?? false;
  }

  private ValidateRecipeForSearch(name: string): void {
    // Lua 623-638
    if (this.search_text === '') {
      this.searched_recipes.set(name, true);
      return;
    }
    const is_narrower_search = this.search_text.length > this.last_search_text.length;
    const is_appended_string = is_narrower_search
      ? search_exact_match(this.last_search_text, this.search_text)
      : search_exact_match(this.search_text, this.last_search_text);
    const last_result = this.last_searched_recipes.get(name);
    if (!is_appended_string || last_result === undefined || is_narrower_search === last_result) {
      const recipe = this.valid_recipes.get(name)?.recipe;
      this.searched_recipes.set(name, recipe !== undefined && text_filter(recipe, this.search_text));
    } else {
      this.searched_recipes.set(name, last_result);
    }
  }

  private SetSearchText(search_text: string): void {
    // Lua 648-659
    search_text = trim_spaces_and_periods(search_text.trim().toLowerCase());
    if (search_text === this.last_search_text) {
      return;
    }
    this.last_search_text = this.search_text;
    this.search_text = search_text;
    this.last_searched_recipes = this.searched_recipes;
    this.searched_recipes = new Map();
    // Lua 661-663
    this.search_delay = 1;
    this.current_recipe_search = undefined;
    if (this.searchFrame === undefined) {
      let last = performance.now();
      const update = (time: number) => {
        this.OnUpdate((time - last) / 1000);
        last = time;
        if (this.searchFrame !== undefined) {
          this.searchFrame = requestAnimationFrame(update);
        }
      };
      this.searchFrame = requestAnimationFrame(update);
    }
  }

  private OnUpdate(dt: number): void {
    // Lua 401-421
    this.search_delay -= dt;
    if (this.search_delay > 0) {
      return;
    }
    this.current_recipe_search ??= this.valid_recipes.keys();
    let processed_recipe_count = 0;
    while (processed_recipe_count < 30) {
      const next = this.current_recipe_search.next();
      if (next.done) {
        this.searchFrame = undefined;
        return;
      }
      if (!this.searched_recipes.has(next.value)) {
        this.ValidateRecipeForSearch(next.value);
        processed_recipe_count++;
      }
    }
  }

  private ApplyFilters(): void {
    // Lua 206-232
    this.filtered_recipes = [];
    const station = this.options.getCurrentStation();
    const current_filter = this.current_filter_name;
    const filter = this.options.filters.find(def => def.id === current_filter);
    const show_hidden = current_filter === 'EVERYTHING';
    // Lua 183-188, crafting_sorting.lua 56-96. Favourites use the profile's insertion order.
    const filter_recipes =
      current_filter === 'FAVORITES'
        ? this.options.profile.GetFavorites()
        : show_hidden
          ? undefined
          : filter?.recipes.map(recipe => recipe.id);
    const sorted = filter_recipes ?? this.valid_recipes.keys();
    const seen = new Set<string>();
    for (const name of sorted) {
      const data = this.valid_recipes.get(name);
      if (!data || seen.has(name) || data.meta.hide_due_to_missing_skin) {
        continue;
      }
      seen.add(name);
      if (!show_hidden && data.meta.build_state === 'hide') {
        continue;
      }
      if (!filter_recipes && !this.IsRecipeValidForSearch(name)) {
        continue;
      }
      if (current_filter === 'CRAFTING_STATION' && data.meta.build_state === 'hint' && data.recipe.force_hint) {
        continue;
      }
      if (!IsRecipeValidForStation(data.recipe, station, current_filter)) {
        continue;
      }
      this.filtered_recipes.push(data);
    }
    // Lua crafting_sorting.lua: stable order within each build-state or favourite group.
    if (this.sort_mode === 2) {
      this.filtered_recipes.sort((a, b) => craftableGroup(a.meta.build_state) - craftableGroup(b.meta.build_state));
    } else if (this.sort_mode === 3) {
      this.filtered_recipes.sort(
        (a, b) =>
          Number(this.options.profile.IsFavorite(b.recipe.id)) - Number(this.options.profile.IsFavorite(a.recipe.id)),
      );
    } else if (this.sort_mode === 4) {
      this.filtered_recipes.sort((a, b) => a.recipe.name.localeCompare(b.recipe.name));
    }
    // Lua 234-240
    if (this.is_open) {
      this.UpdateRecipeGrid(!!this.recipe_grid.viewport.querySelector('button:focus-visible'));
    } else {
      this.recipe_grid.dirty = true;
    }
  }

  private UpdateRecipeGrid(set_focus: boolean): void {
    // Lua 423-460
    const prev_focus_data = this.valid_recipes.get(this.options.getSelectedRecipe()?.id ?? '');
    this.no_recipes_msg.hidden = this.filtered_recipes.length !== 0;
    this.recipe_grid.ResetScroll();
    this.recipe_grid.SetItemsData(this.filtered_recipes);
    this.recipe_grid.dirty = false;
    if (prev_focus_data) {
      const grid_index = this.recipe_grid.FindDataIndex(prev_focus_data);
      if (grid_index >= 0) {
        this.recipe_grid.ScrollToDataIndex(grid_index);
        if (set_focus) {
          this.recipe_grid.ForceItemFocus(grid_index);
        }
      } else if (this.recipe_grid.items.length > 0 && set_focus) {
        this.recipe_grid.ForceItemFocus(0);
      }
    } else {
      this.PopulateRecipeDetailPanel(undefined);
    }
  }

  /** Lua 462-551: pointer input preserves the selected recipe when opening. */
  OnCraftingMenuOpen(set_focus: boolean): void {
    let filter: string | undefined;
    let recipe_data: RecipeData<R> | undefined;
    const current = this.valid_recipes.get(this.options.getSelectedRecipe()?.id ?? '');
    const at_crafting_station = !!this.options.getCurrentStation();
    // Lua 467-511. Skin choices remain owned by the HUD details per recipe.
    if (at_crafting_station) {
      if (this.current_filter_name !== 'CRAFTING_STATION') {
        this.pre_station_selection ??= { filter: this.from_filter_name, data: current };
      } else {
        recipe_data = current;
      }
      filter = 'CRAFTING_STATION';
    } else if (this.pre_station_selection) {
      if (this.from_filter_name !== 'CRAFTING_STATION') {
        filter = this.from_filter_name;
        recipe_data = current;
      } else {
        filter = this.pre_station_selection.filter;
        recipe_data = this.pre_station_selection.data;
      }
      this.pre_station_selection = undefined;
    } else if (!this.is_open) {
      recipe_data = current;
    }
    this.is_open = true;
    if (filter !== undefined) {
      this.SelectFilter(filter, filter !== 'EVERYTHING');
    }
    if (this.recipe_grid.dirty) {
      this.UpdateRecipeGrid(false);
    }
    // Lua 518-551
    if (set_focus && (recipe_data || at_crafting_station)) {
      const grid_index = this.recipe_grid.FindDataIndex(recipe_data);
      if (grid_index >= 0) {
        this.recipe_grid.ScrollToDataIndex(grid_index);
        this.PopulateRecipeDetailPanel(recipe_data?.recipe);
      } else if (this.recipe_grid.items.length > 0) {
        this.PopulateRecipeDetailPanel(at_crafting_station ? this.filtered_recipes[0].recipe : recipe_data?.recipe);
      } else {
        this.PopulateRecipeDetailPanel(undefined);
      }
    }
  }

  OnCraftingMenuClose(): void {
    this.is_open = false;
    this.stopHold?.();
  }

  private SelectFilter(name: string | undefined, clear_search_text: boolean): void {
    // Lua 695-733
    if (clear_search_text) {
      this.SetSearchText('');
      this.search_box.value = '';
    }
    if (name === undefined || !this.filter_buttons.has(name)) {
      name = 'EVERYTHING';
    }
    if (name === this.current_filter_name && clear_search_text) {
      return;
    }
    if (this.current_filter_name !== undefined) {
      this.filter_buttons.get(this.current_filter_name)?.button.Unselect();
    }
    const selected = this.filter_buttons.get(name);
    if (selected) {
      selected.button.Select();
      // Lua 747
      this.search_box.placeholder = selected.button.element.title;
    }
    const filter_changed = this.current_filter_name !== name;
    if (filter_changed) {
      this.current_filter_name = name;
    }
    if (filter_changed || !clear_search_text) {
      this.ApplyFilters();
    }
  }

  private UpdateEventButtonLayout(): void {
    // Lua 243-267
    const event = this.filter_buttons.get('SPECIAL_EVENT');
    const event_layout = !!event && ((event.num_can_build ?? 0) > 0 || !!event.has_unlocked);
    if (event && this.event_layout !== event_layout) {
      this.event_layout = event_layout;
      event.button.element.hidden = !event_layout;
      this.filter_buttons
        .get('CRAFTING_STATION')
        ?.button.SetPosition(this.grid_left + this.grid_button_space * (event_layout ? 2 : 1), 0);
      const width = this.grid_button_space * (event_layout ? 5 : 6.5);
      this.search_box.parentElement!.style.width = `${width}px`;
      this.search_box.style.width = `${width - 30}px`;
    }
  }

  private UpdateFilterButtons(): boolean {
    // Lua 269-298
    const station = this.options.getCurrentStation();
    const stationButton = this.filter_buttons.get('CRAFTING_STATION');
    if (stationButton) {
      stationButton.button.element.hidden = !station;
      if (station) {
        stationButton.button.element.title = station.filter_text;
        stationButton.button.element.setAttribute('aria-label', station.filter_text);
        stationButton.filter_img.SetTexture(station.icon_atlas, station.icon_image);
      }
    }
    const character = this.filter_buttons.get('CHARACTER');
    if (character) {
      character.filter_img.SetTexture('images/crafting_menu_avatars.xml', GetCharacterImage(this.options.getOwner()));
    }
    const mods = this.filter_buttons.get('MODS');
    if (mods) {
      mods.button.element.hidden = mods.filter_def.recipes.length === 0;
    }
    let rebuild_details_list = false;
    for (const data of this.valid_recipes.values()) {
      data.meta = this.options.getRecipeMeta(data.recipe);
      const last_state = this.last_recipe_state.get(data.recipe.id) ?? 'hide';
      const new_state = data.meta.build_state;
      // CraftableSort:Refresh (Lua 181-191) only rebuilds when a recipe changes groups.
      if (
        (last_state === 'hide') !== (new_state === 'hide') ||
        (this.sort_mode === 2 && craftableGroup(last_state) !== craftableGroup(new_state))
      ) {
        rebuild_details_list = true;
      }
      this.last_recipe_state.set(data.recipe.id, new_state);
    }
    // Lua 301-343
    let can_prototype = false;
    let new_recipe_available = false;
    for (const button of this.filter_buttons.values()) {
      let has_buffered = false;
      let has_prototypeable = false;
      let has_unlocked = false;
      let num_can_build = 0;
      const recipes =
        button.filter_def.id === 'FAVORITES'
          ? [...this.valid_recipes.values()]
              .map(data => data.recipe)
              .filter(recipe => this.options.profile.IsFavorite(recipe.id))
          : button.filter_def.recipes;
      for (const recipe of recipes) {
        const data = this.valid_recipes.get(recipe.id);
        if (data) {
          if (data.meta.can_build) {
            num_can_build++;
            if (data.meta.build_state === 'prototype') {
              has_prototypeable = true;
              can_prototype = true;
            } else if (data.meta.build_state === 'buffered') {
              has_buffered = true;
            }
          } else if (data.meta.build_state === 'no_ingredients') {
            has_unlocked = true;
          }
        }
      }
      button.bg.SetTexture(
        CRAFTING_ATLAS,
        has_buffered
          ? 'filterslot_bg_buffered.tex'
          : num_can_build > 0
            ? 'filterslot_bg_highlight.tex'
            : 'filterslot_bg.tex',
      );
      button.prototype_icon.element.hidden = !has_prototypeable;
      if (button.num_can_build === undefined || num_can_build > button.num_can_build) {
        new_recipe_available = true;
      }
      button.num_can_build = num_can_build;
      button.has_unlocked = has_unlocked;
    }
    this.options.pinbar.SetCraftingState(can_prototype, new_recipe_available);
    this.UpdateEventButtonLayout();
    return rebuild_details_list;
  }

  Refresh(tech_tree_changed = false): void {
    // Lua 361-374
    const rebuild_details_list = this.UpdateFilterButtons();
    if (rebuild_details_list || (tech_tree_changed && this.current_filter_name === 'CRAFTING_STATION')) {
      this.ApplyFilters();
    } else {
      this.recipe_grid.RefreshView();
    }
    if (this.is_open && tech_tree_changed) {
      this.OnCraftingMenuOpen(true);
    }
  }

  // Not ported: the HUD does not supply virtual controller actions.
  // export const CraftingMenuWidget_RefreshControllers: LuaSignature = (self, controller_mode) => {
  //   void [self, controller_mode];
  //   // Lua 377: self.details_root:RefreshControllers(controller_mode)
  //   TODO<void>(377);
  //   if (
  //     // Lua 379: controller_mode
  //     TODO<boolean>(379)
  //   ) {
  //     // Lua 380: self.recipe_grid:OverrideControllerButtons(VIRTUAL_CONTROL_INV_ACTION_UP, VIRTUAL_CONTROL_INV_ACTION_DOWN, true)
  //     TODO<void>(380);
  //   } else {
  //     // Lua 382: self.recipe_grid:ClearOverrideControllerButtons()
  //     TODO<void>(382);
  //   }
  // };

  // Not ported: the HUD does not supply virtual controller actions.
  // export const CraftingMenuWidget_RefreshCraftingHelpText: LuaSignature = (self, controller_id) => {
  //   void [self, controller_id];
  //   if (
  //     // Lua 387: self.recipe_grid.focus
  //     TODO<boolean>(387)
  //   ) {
  //     // Lua 388: local hint_text = TheInput:GetLocalizedControl(controller_id, CONTROL_MENU_MISC_1).." "..STRINGS.UI.CRAFTING_MENU.PIN
  //     TODO<void>(388);
  //     // Lua 390: local recipe_name = self.details_root.data ~= nil and self.details_root.data.recipe.name or nil
  //     TODO<void>(390);
  //     if (
  //       // Lua 391: recipe_name
  //       TODO<boolean>(391)
  //     ) {
  //       // Lua 392: hint_text = hint_text .. "  " .. TheInput:GetLocalizedControl(controller_id, CONTROL_MENU_MISC_2).." "..(TheCraftingMenuProfile:IsFavorite(recipe_name) and STRINGS.UI.CRAFTING_MENU.FAVORITE_REMOVE or STRINGS.UI.CRAFTING_MENU.FAVORITE_ADD)
  //       TODO<void>(392);
  //     }
  //     // Lua 394: return hint_text
  //     return TODO<ReturnType<LuaSignature>>(394);
  //   } else if (
  //     // Lua 395: self.filter_panel.focus
  //     TODO<boolean>(395)
  //   ) {
  //     // Lua 396: return TheInput:GetLocalizedControl(controller_id, CONTROL_ACCEPT).." "..STRINGS.UI.HUD.SELECT
  //     return TODO<ReturnType<LuaSignature>>(396);
  //   }
  //   // Lua 398: return ""
  //   return TODO<ReturnType<LuaSignature>>(398);
  // };

  OnFavoriteChanged(recipe_name: string, is_favorite_recipe: boolean): void {
    // Lua 1138-1141. DefaultSort and FavoriteSort both read the profile on the next iteration.
    if (!this.valid_recipes.has(recipe_name) || this.options.profile.IsFavorite(recipe_name) !== is_favorite_recipe) {
      return;
    }
    this.UpdateFilterButtons();
    this.ApplyFilters();
  }

  private MakeSearchBox(box_width: number, box_height: number): { widget: Widget; textbox: HTMLInputElement } {
    // Lua 666-692 / templates.lua 1077-1115
    const searchbox = new Widget('search', document.createElement('div'));
    searchbox.element.className = 'widget-search-box';
    searchbox.element.style.width = `${box_width}px`;
    searchbox.element.style.height = `${box_height}px`;
    const bg = searchbox.AddChild(new Image('images/global_redux.xml', 'textbox3_gold_normal.tex', 'widget-search-bg'));
    searchbox.element.title = '搜索';
    const textbox = document.createElement('input');
    textbox.type = 'search';
    textbox.maxLength = 200;
    textbox.placeholder = '搜索';
    textbox.setAttribute('aria-label', '搜索配方');
    textbox.style.width = `${box_width - 30}px`;
    searchbox.element.append(textbox);
    textbox.addEventListener(
      'input',
      () => {
        this.SetSearchText(textbox.value);
        this.SelectFilter(undefined, false);
      },
      { signal: this.listeners.signal },
    );
    const updateImage = () => {
      const state = textbox.matches(':focus') ? 'focus' : searchbox.element.matches(':hover') ? 'hover' : 'normal';
      bg.SetTexture('images/global_redux.xml', `textbox3_gold_${state}.tex`);
    };
    for (const event of ['focus', 'blur', 'pointerenter', 'pointerleave']) {
      textbox.addEventListener(event, updateImage, { signal: this.listeners.signal });
    }
    return { widget: searchbox, textbox };
  }

  private MakeFilterButton(filter_def: CraftingFilter<R>, button_size: number): FilterButton<R> {
    // Lua 735-775
    const button = new ImageButton(
      CRAFTING_ATLAS,
      'filterslot_frame.tex',
      'filterslot_frame_highlight.tex',
      undefined,
      undefined,
      'filterslot_frame_select.tex',
    );
    button.element.classList.add('craft-category');
    button.element.style.width = `${button_size}px`;
    button.element.style.height = `${button_size}px`;
    button.element.title = filter_def.name;
    button.element.setAttribute('aria-label', filter_def.name);
    button.Unselect();
    button.element.addEventListener('click', () => this.SelectFilter(filter_def.id, true), {
      signal: this.listeners.signal,
    });
    const filter_img = button.AddChild(
      new Image(filter_def.iconAtlas ?? 'images/crafting_menu_icons.xml', filter_def.icon, 'craft-category-icon'),
    );
    const image_size = ((filter_def.image_size ?? 54) * button_size) / 64;
    filter_img.ScaleToSize(image_size, image_size);
    filter_img.MoveToBack();
    const bg = button.AddChild(new Image(CRAFTING_ATLAS, 'filterslot_bg.tex', 'craft-category-bg'));
    bg.MoveToBack();
    const prototype_icon = button.AddChild(
      new Image(CRAFTING_ATLAS, 'filterslot_prototype.tex', 'craft-category-prototype'),
    );
    prototype_icon.Hide();
    return { button, filter_img, bg, prototype_icon, filter_def };
  }

  private AddSorter(): ImageButton {
    // Lua 778-812: IconButton(70,70) scaled by 0.7, icon is 32 × 32 before scaling.
    const btn = new ImageButton(
      'images/global_redux.xml',
      'button_carny_square_normal.tex',
      'button_carny_square_hover.tex',
    );
    btn.element.classList.add('widget-craft-sort');
    btn.element.style.width = '49px';
    btn.element.style.height = '49px';
    const icon = btn.AddChild(new Image(this.sort_modes[0].atlas, this.sort_modes[0].img, 'widget-sort-icon'));
    icon.ScaleToSize(32 * 0.7, 32 * 0.7);
    const SetSortType = (sort_mode: number | undefined) => {
      if (sort_mode === undefined || !this.sort_modes[sort_mode - 1]) {
        sort_mode = 1;
      }
      const mode = this.sort_modes[sort_mode - 1];
      btn.element.title = `排序：${mode.str}`;
      btn.element.setAttribute('aria-label', btn.element.title);
      icon.SetTexture(mode.atlas, mode.img);
      this.sort_mode = sort_mode;
    };
    btn.element.addEventListener(
      'click',
      () => {
        SetSortType(this.sort_mode + 1);
        this.ApplyFilters();
        this.options.profile.SetSortMode(this.sort_mode);
      },
      { signal: this.listeners.signal },
    );
    SetSortType(this.options.profile.GetSortMode());
    return btn;
  }

  private MakeFilterPanel(width: number) {
    // Lua 815-915
    width -= 40;
    const button_size = 38;
    const grid_button_space = button_size + 5;
    const grid_buttons_wide = Math.floor(width / (button_size + 1));
    const grid_left = (-grid_button_space * grid_buttons_wide) / 2 + grid_button_space / 2;
    this.grid_button_space = grid_button_space;
    this.grid_left = grid_left;
    const w = new Widget('FilterPanel', document.createElement('div'));
    w.element.className = 'craft-filter-panel';
    const top_row = w.AddChild(new Widget('top_row_widgets', document.createElement('header')));
    top_row.element.className = 'craft-header';
    const top = (id: string, x: number, hidden: boolean) => {
      const filter = this.options.filters.find(def => def.id === id);
      if (!filter) {
        return;
      }
      const entry = this.MakeFilterButton(filter, button_size);
      top_row.AddChild(entry.button);
      entry.button.SetPosition(x, 0);
      entry.button.element.hidden = hidden;
      this.filter_buttons.set(id, entry);
    };
    // Lua 831-870
    top('FAVORITES', grid_left, false);
    top('SPECIAL_EVENT', grid_left + grid_button_space, true);
    top('CRAFTING_STATION', grid_left + grid_button_space, true);
    const search_box = this.MakeSearchBox(grid_button_space * 6.5, SEARCH_BOX_HEIGHT);
    top_row.AddChild(search_box.widget).SetPosition(0, 0);
    top('MODS', grid_left + grid_button_space * 9, true);
    top_row.AddChild(this.AddSorter()).SetPosition(grid_left + grid_button_space * 10, 0);
    const filter_grid = w.AddChild(new Widget('filter_grid', document.createElement('nav')));
    filter_grid.element.className = 'craft-categories';
    filter_grid.element.setAttribute('aria-label', '制作分类');
    filter_grid.element.style.gridTemplateColumns = `repeat(${grid_buttons_wide}, ${button_size}px)`;
    let num_buttons = 0;
    for (const filter_def of this.options.filters) {
      if (this.filter_buttons.has(filter_def.id)) {
        continue;
      }
      const entry = this.MakeFilterButton(filter_def, button_size);
      filter_grid.AddChild(entry.button);
      this.filter_buttons.set(filter_def.id, entry);
      num_buttons++;
    }
    // Lua 902-913: -2 - 19 - 5 - 4 - 8 - 17 - rows * 43 - 6.
    const panel_height = 61 + grid_button_space * Math.ceil(num_buttons / grid_buttons_wide);
    return { widget: w, panel_height, search_box: search_box.textbox };
  }

  private MakeRecipeList(width: number, height: number) {
    // Lua 932-938. ScrollingGrid owns its own region independent of width/height.
    void [width, height];
    const cell_size = 60;
    const row_w = cell_size;
    const row_h = cell_size;
    const row_spacing = 6;
    const item_size = 94;
    const atlas = CRAFTING_ATLAS;
    const cells = new Map<
      HTMLElement,
      {
        cell_root: ImageButton;
        bg: Image;
        item_img: HTMLElement;
        fg: Image;
        fgcount: HTMLElement;
        data?: RecipeData<R>;
        last_recipe_click?: number;
        recipe_held: boolean;
        cancelPress: () => void;
      }
    >();
    const ScrollWidgetsCtor = (index: number) => {
      // Lua 940-1042: a 128-unit slot at scale 0.475.
      const w = new Widget(`crafting-cell-${index}`, document.createElement('div'));
      w.element.className = 'widget-crafting-cell';
      const cell_root = w.AddChild(new ImageButton(atlas, 'slot_frame.tex', 'slot_frame_highlight.tex'));
      cell_root.element.classList.add('craft-recipe');
      cell_root.element.style.width = `${128 * 0.475}px`;
      cell_root.element.style.height = `${128 * 0.475}px`;
      cell_root.element.setAttribute('role', 'option');
      const bg = cell_root.AddChild(new Image(atlas, 'slot_bg.tex', 'craft-recipe-bg'));
      bg.MoveToBack();
      const item_img = document.createElement('span');
      item_img.className = 'widget-recipe-icon';
      item_img.style.width = `${item_size * 0.475}px`;
      item_img.style.height = `${item_size * 0.475}px`;
      bg.element.append(item_img);
      const fg = bg.AddChild(new Image(atlas, 'slot_fg_lock.tex', 'craft-lock'));
      const fgcount = document.createElement('span');
      fgcount.className = 'widget-recipe-count';
      bg.element.append(fgcount);
      fgcount.hidden = true;
      const cell = {
        cell_root,
        bg,
        item_img,
        fg,
        fgcount,
        data: undefined as RecipeData<R> | undefined,
        last_recipe_click: undefined as number | undefined,
        recipe_held: false,
        cancelPress: () => cancel(),
      };
      cells.set(w.element, cell);
      cell_root.element.addEventListener(
        'focus',
        () => {
          this.recipe_grid.OnWidgetFocus(w.element);
          cell.recipe_held = false;
          cell.last_recipe_click = undefined;
          // Lua 954-956
          if (this.options.pinbar.controller) {
            this.PopulateRecipeDetailPanel(cell.data?.recipe);
          }
        },
        { signal: this.listeners.signal },
      );
      // Lua 958-967, button.lua 97-100. Only the second press can enter held crafting.
      let down: RecipeData<R> | undefined;
      let repeat: number | undefined;
      const stop = () => {
        if (repeat !== undefined) {
          cancelAnimationFrame(repeat);
          repeat = undefined;
        }
        if (this.stopHold === cancel) {
          this.stopHold = undefined;
        }
      };
      const cancel = () => {
        stop();
        down = undefined;
        cell.recipe_held = false;
      };
      cell_root.element.addEventListener(
        'pointerdown',
        event => {
          if (event.button !== 0 || !cell.data) {
            return;
          }
          this.stopHold?.();
          down = cell.data;
          this.stopHold = cancel;
          if (cell.last_recipe_click !== undefined && performance.now() - cell.last_recipe_click < 1000) {
            cell.recipe_held = true;
            cell.last_recipe_click = undefined;
            const whileDown = () => {
              if (!cell.recipe_held || !down || down !== cell.data || !this.is_open) {
                cancel();
                return;
              }
              if (down.meta.can_build && down.meta.build_state !== 'buffered') {
                this.options.doRecipeClick(down.recipe);
              }
              if (cell.recipe_held) {
                repeat = requestAnimationFrame(whileDown);
              }
            };
            repeat = requestAnimationFrame(whileDown);
          }
        },
        { signal: this.listeners.signal },
      );
      cell_root.element.addEventListener('pointerup', stop, { signal: this.listeners.signal });
      for (const event of ['pointercancel', 'pointerleave', 'blur']) {
        cell_root.element.addEventListener(event, cancel, { signal: this.listeners.signal });
      }
      cell_root.element.addEventListener(
        'click',
        event => {
          const data = cell.data;
          if (!data || !this.is_open || (event.detail > 0 && data !== down)) {
            cancel();
            return;
          }
          // Lua 969-997
          const is_current = data.recipe.id === this.options.getSelectedRecipe()?.id;
          if (is_current) {
            const already_buffered = data.meta.build_state === 'buffered';
            if (!cell.recipe_held || already_buffered) {
              if (data.meta.can_build) {
                this.options.doRecipeClick(data.recipe);
                if (already_buffered) {
                  this.options.closeCrafting();
                }
              }
              if (!already_buffered) {
                cell.last_recipe_click = performance.now();
              }
            }
          } else {
            this.PopulateRecipeDetailPanel(data.recipe);
            cell.last_recipe_click = performance.now();
          }
          cancel();
        },
        { signal: this.listeners.signal },
      );
      // Not ported (Lua 983-985): no server RPC for a failed request.
      // SendRPCToServer(RPC.CannotBuild, error_msg)
      // Lua 998-1018: the HUD routes CONTROL_MENU_MISC_1 to pinbar.PinSelectedRecipe.
      // Not ported (Lua 1019-1031): controller favourite action in the details panel.
      // elseif control == CONTROL_MENU_MISC_2 then ...
      return w.element;
    };
    const ScrollWidgetSetData = (widget: HTMLElement, data: RecipeData<R> | undefined, index: number) => {
      const w = cells.get(widget)!;
      // Lua 1044-1102
      if (w.data !== data) {
        w.cancelPress();
        w.recipe_held = false;
        w.last_recipe_click = undefined;
      }
      if (data) {
        if (w.data !== data) {
          w.item_img.replaceChildren(this.options.createRecipeIcon(data.recipe));
        }
        w.cell_root.Show();
        const { bg, fg, tint, count } = slotAppearance(data.meta, 'slot');
        w.bg.SetTexture(atlas, bg);
        if (fg !== undefined) {
          w.fg.SetTexture(atlas, fg);
          w.fg.Show();
        } else {
          w.fg.Hide();
        }
        w.item_img.style.filter = `brightness(${tint})`;
        w.fgcount.hidden = count === undefined;
        w.fgcount.textContent = count === undefined ? '' : String(count);
        w.cell_root.element.setAttribute('aria-label', data.recipe.name);
        w.cell_root.element.setAttribute(
          'aria-selected',
          String(data.recipe.id === this.options.getSelectedRecipe()?.id),
        );
        w.cell_root.element.setAttribute('aria-posinset', String(index + 1));
        widget.hidden = false;
      } else {
        w.cell_root.Hide();
        widget.hidden = true;
      }
      w.data = data;
    };
    // Lua 1105-1135. ScrollingGrid configures the atlas scrollbar.
    return new ScrollingGrid<RecipeData<R>, HTMLElement>({
      widget_width: row_w + row_spacing,
      widget_height: row_h + row_spacing,
      peek_percent: 0.5,
      num_visible_rows: 3,
      num_columns: 7,
      item_ctor_fn: ScrollWidgetsCtor,
      apply_fn: ScrollWidgetSetData,
      scrollbar_offset: 7,
      scrollbar_height_offset: -50,
    });
  }

  private MakeFrame(width: number, height: number) {
    // Lua 553-621: source dimensions, filter_panel, frames, recipe grid, dividers and details.
    const w = new Widget('crafting_menu_frame', this.frame);
    const filter_panel = this.MakeFilterPanel(width);
    const filters_height = filter_panel.panel_height;
    height += Math.max(filters_height - 147, 0);
    const recipe_grid = this.MakeRecipeList(width, height - filters_height);
    const [, grid_h] = recipe_grid.GetScrollRegionSize();
    w.element.style.width = `${width}px`;
    w.element.style.height = `${height}px`;
    w.element.style.setProperty('--craft-filter-height', `${filters_height}px`);
    w.element.style.setProperty('--craft-grid-height', `${grid_h}px`);
    const background = document.createElement('div');
    background.className = 'craft-background';
    background.setAttribute('aria-hidden', 'true');
    // The stable frame images are precomposed via the existing canvas path (Lua 563-605).
    w.element.prepend(background, filter_panel.widget.element, recipe_grid.element);
    const no_recipes_msg = document.createElement('div');
    no_recipes_msg.className = 'craft-no-recipes';
    no_recipes_msg.textContent = '没有物品';
    no_recipes_msg.hidden = true;
    recipe_grid.element.append(no_recipes_msg);
    // Lua 609-610: the HUD supplies the details Widget.
    // Not ported (Lua 612-613): controller navigation hints require virtual controls.
    // self.nav_hint = w:AddChild(Text(BODYTEXTFONT, 26))
    // self.nav_hint:SetPosition(0, - height/2 - 30)
    return {
      recipe_grid,
      search_box: filter_panel.search_box,
      no_recipes_msg,
      background: createCraftingBackground(background, width, height, filters_height, grid_h),
    };
  }

  setScale(scale: number): void {
    this.background.setScale(scale);
  }

  dispose(): void {
    this.stopHold?.();
    if (this.searchFrame !== undefined) {
      cancelAnimationFrame(this.searchFrame);
    }
    this.listeners.abort();
    this.recipe_grid.dispose();
    this.background.dispose();
  }
}
