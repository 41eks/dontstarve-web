import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CraftingMenuPinBar } from '../src/craftingmenu_pinbar';
import { CraftingMenuProfile } from '../src/craftingmenuprofile';
import {
  CraftingMenuWidget,
  slotAppearance,
  text_filter,
  type CraftingStation,
  type CraftingRecipe,
} from '../src/craftingmenu_widget';
import { scrollingGridLayout } from '../src/scrollinggrid';

vi.mock('../src/scrollbar', () => ({ createScrollbar: () => ({ refresh: vi.fn(), dispose: vi.fn() }) }));
vi.mock('../src/crafting-background', () => ({
  CRAFTING_FRAME: { width: 500, height: 600 },
  createCraftingBackground: () => ({ dispose: vi.fn() }),
}));
vi.mock('@dontstarve-web/animation/atlasImage', () => ({
  createAtlasImage: (_css: string, _atlas: string, texture: string) => {
    const region = document.createElement('span');
    region.dataset.texture = texture;
    return region;
  },
}));

// These tests drive the real Widget tree and DOM events without image decoding or layout.
class ElementStub extends EventTarget {
  children: ElementStub[] = [];
  parentElement?: ElementStub;
  style = { setProperty: vi.fn() };
  dataset: Record<string, string> = {};
  attrs = new Map<string, string>();
  className = '';
  classList = {
    add: (value: string) => {
      this.className += ' ' + value;
    },
  };
  value = '';
  scrollTop = 0;
  hidden = false;
  tag: string;
  constructor(tag: string) {
    super();
    this.tag = tag;
  }
  setAttribute(key: string, value: string) {
    this.attrs.set(key, value);
  }
  removeAttribute(key: string) {
    this.attrs.delete(key);
  }
  append(...nodes: ElementStub[]) {
    for (const node of nodes) {
      node.parentElement = this;
      this.children.push(node);
    }
  }
  prepend(...nodes: ElementStub[]) {
    this.children = this.children.filter(node => !nodes.includes(node));
    this.children.unshift(...nodes);
    for (const node of nodes) {
      node.parentElement = this;
    }
  }
  replaceWith(node: ElementStub) {
    const parent = this.parentElement!;
    parent.children[parent.children.indexOf(this)] = node;
    node.parentElement = parent;
  }
  replaceChildren(...nodes: ElementStub[]) {
    this.children = [];
    this.append(...nodes);
  }
  static active?: ElementStub;
  matches(selector: string) {
    return selector === ':focus-within' && (ElementStub.active === this || ElementStub.active?.parentElement === this);
  }
  focus() {
    ElementStub.active = this;
  }
  remove() {
    if (this.parentElement) {
      this.parentElement.children = this.parentElement.children.filter(el => el !== this);
    }
  }
  querySelector(selector: string): ElementStub | undefined {
    for (const child of this.children) {
      if (child.tag === selector || child.className.split(' ').includes(selector.slice(1))) {
        return child;
      }
      const nested = child.querySelector(selector);
      if (nested) {
        return nested;
      }
    }
    return undefined;
  }
}

beforeEach(() => {
  vi.stubGlobal('document', { createElement: (tag: string) => new ElementStub(tag) });
  vi.stubGlobal(
    'requestAnimationFrame',
    vi.fn(() => 10),
  );
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
});
afterEach(() => vi.unstubAllGlobals());

it('persists ordered favourites and the Lua sort index, retaining dirty changes after a failed save', () => {
  const storage = { getItem: vi.fn(), setItem: vi.fn() };
  vi.stubGlobal('localStorage', storage);
  const profile = new CraftingMenuProfile();
  profile.AddFavorite('axe');
  profile.AddFavorite('torch');
  profile.AddFavorite('axe');
  profile.RemoveFavorite('axe');
  profile.AddFavorite('axe');
  profile.SetSortMode(3);
  storage.setItem.mockImplementationOnce(() => {
    throw new Error('storage full');
  });
  profile.Save();
  profile.Save();
  profile.Save();
  expect(storage.setItem).toHaveBeenCalledTimes(2);
  storage.getItem.mockReturnValue(storage.setItem.mock.calls[1][1]);
  const restored = new CraftingMenuProfile();
  restored.Load();
  expect(restored.GetFavorites()).toEqual(['torch', 'axe']);
  expect(restored.GetFavoritesOrder().get('torch')).toBe(1);
  expect(restored.GetSortMode()).toBe(3);
});

it('separates missing materials, locked hints and prototype overlays, including limited counts of zero', () => {
  expect(slotAppearance({ build_state: 'no_ingredients', can_build: false, limitedamount: 0 }, 'slot')).toEqual({
    bg: 'slot_bg_missing_mats.tex',
    fg: undefined,
    tint: 0.7,
    count: 0,
  });
  expect(slotAppearance({ build_state: 'hint', can_build: false, limitedamount: 1 }, 'slot')).toMatchObject({
    fg: 'slot_fg_lock.tex',
    count: undefined,
  });
  expect(slotAppearance({ build_state: 'prototype', can_build: true }, 'slot')).toMatchObject({
    fg: 'slot_fg_prototype.tex',
    bg: 'slot_bg_prototype.tex',
  });
  expect(slotAppearance({ build_state: 'buffered', can_build: true }, 'slot')).toMatchObject({
    fg: undefined,
    bg: 'slot_bg_buffered.tex',
  });
  const recipe = { id: 'tool', name: 'Hand Axe', description: 'Chop. Wood', product: 'axe' };
  expect(text_filter(recipe, 'chopwood')).toBe(true);
  expect(text_filter(recipe, 'handaxe')).toBe(true);
  expect(text_filter(recipe, 'tool')).toBe(false);
});

function menu() {
  const root = new ElementStub('section');
  const recipes: CraftingRecipe[] = Array.from({ length: 45 }, (_, i) => ({
    id: 'tool' + i,
    name: 'Tool ' + i,
    description: '',
  }));
  let selected: CraftingRecipe | undefined;
  let station: CraftingStation | undefined;
  const click = vi.fn();
  const profile = new CraftingMenuProfile();
  const widget = new CraftingMenuWidget<CraftingRecipe>(root as unknown as HTMLElement, {
    profile,
    filters: [
      { id: 'TOOLS', name: 'Tools', icon: 'tool', recipes },
      { id: 'EVERYTHING', name: 'All', icon: 'all', recipes },
      { id: 'FAVORITES', name: 'Favorites', icon: 'star', recipes: [] },
      {
        id: 'CRAFTING_STATION',
        name: 'Station',
        icon: 'none',
        recipes: [
          { id: 'blocked', name: 'Blocked', description: '', station_tag: 'forge' },
          { id: 'allowed', name: 'Allowed', description: '', station_tag: 'altar' },
        ],
      },
    ],
    getOwner: () => undefined,
    getCurrentStation: () => station,
    getRecipeMeta: recipe => ({ can_build: true, build_state: recipe.id === 'tool2' ? 'buffered' : 'has_ingredients' }),
    createRecipeIcon: () => document.createElement('span'),
    getSelectedRecipe: () => selected,
    populateRecipeDetailPanel: recipe => {
      selected = recipe;
    },
    doRecipeClick: click,
    closeCrafting: vi.fn(),
    pinbar: { controller: false, SetCraftingState: vi.fn() },
  });
  widget.OnCraftingMenuOpen(true);
  return {
    root,
    widget,
    click,
    profile,
    selected: () => selected?.id,
    filtered: () => widget.filteredRecipes.map(data => data.recipe.id),
    setStation: (next?: CraftingStation) => {
      station = next;
      widget.Refresh(true);
    },
  };
}

it('reuses five rows, invalidates an interrupted press, then selects before crafting the new recipe', () => {
  expect(
    scrollingGridLayout({
      widget_width: 66,
      widget_height: 66,
      num_columns: 7,
      num_visible_rows: 3,
      peek_percent: 0.5,
    }),
  ).toEqual({ width: 462, height: 231, items_per_view: 35 });
  const { root, widget, click, selected } = menu();
  const viewport = root.querySelector('.craft-recipes')!;
  const list = viewport.children[0];
  const first = list.children[0].querySelector('button')!;
  expect(list.children).toHaveLength(35);
  expect(first.attrs.get('aria-selected')).toBe('true');
  class PointerDown extends Event {
    button = 0;
  }
  first.dispatchEvent(new PointerDown('pointerdown'));
  viewport.scrollTop = 66;
  viewport.dispatchEvent(new Event('scroll'));
  expect(list.children[0].querySelector('button')).toBe(first);
  expect(first.attrs.get('aria-label')).toBe('Tool 7');
  expect(first.attrs.get('aria-selected')).toBe('false');
  class PointerClick extends Event {
    detail = 1;
  }
  first.dispatchEvent(new PointerClick('click'));
  expect(selected()).toBe('tool0');
  first.dispatchEvent(new Event('click'));
  expect(selected()).toBe('tool7');
  expect(click).not.toHaveBeenCalled();
  first.dispatchEvent(new Event('click'));
  expect(click).toHaveBeenCalledOnce();
  first.dispatchEvent(new PointerDown('pointerdown'));
  expect(requestAnimationFrame).toHaveBeenCalledOnce();
  viewport.scrollTop = 132;
  viewport.dispatchEvent(new Event('scroll'));
  expect(cancelAnimationFrame).toHaveBeenCalledWith(10);
  widget.dispose();
  first.dispatchEvent(new Event('click'));
  expect(click).toHaveBeenCalledOnce();
});

it('restores the pre-station selection, applies craftable sorting and searches the complete recipe set', () => {
  const { root, widget, profile, filtered, selected, setStation } = menu();
  setStation({ filter_text: 'Altar', icon_atlas: 'icons', icon_image: 'altar', hasTag: tag => tag === 'altar' });
  expect(filtered()).toEqual(['allowed']);
  expect(selected()).toBe('allowed');
  setStation();
  expect(selected()).toBe('tool0');
  root.querySelector('.widget-craft-sort')!.dispatchEvent(new Event('click'));
  expect(profile.GetSortMode()).toBe(2);
  const viewport = root.querySelector('.craft-recipes')!;
  viewport.scrollTop = 66;
  widget.Refresh();
  expect(viewport.scrollTop).toBe(66);
  expect(filtered()[0]).toBe('tool2');
  const input = root.querySelector('input')!;
  input.value = 'TO.OL 40';
  input.dispatchEvent(new Event('input'));
  expect(filtered()).toEqual(['tool40']);
  widget.dispose();
  expect(cancelAnimationFrame).toHaveBeenCalled();
});

it('keeps sparse pin pages, skin IDs, favorites and the current page across a save and wraparound', () => {
  const storage = { getItem: vi.fn(), setItem: vi.fn() };
  vi.stubGlobal('localStorage', storage);
  const profile = new CraftingMenuProfile();
  expect([...profile.GetPinnedRecipes().values()].map(pin => pin.recipe_name)).toEqual([
    'torch',
    'campfire',
    'axe',
    'pickaxe',
    'researchlab',
  ]);
  profile.NextPage();
  expect([...profile.GetPinnedRecipes().values()].map(pin => pin.recipe_name)).toEqual([
    'rope',
    'boards',
    'cutstone',
    'transistor',
    'papyrus',
  ]);
  profile.AddFavorite('torch');
  profile.SetSortMode(4);
  profile.NextPage();
  expect(profile.GetPinnedRecipes().size).toBe(0);
  profile.SetPinnedRecipe(1, 'axe');
  profile.SetPinnedRecipe(9, 'torch', 'torch_skin');
  profile.SetPinnedRecipe(1);
  profile.Save();
  const raw = storage.setItem.mock.calls[0][1];
  expect(JSON.parse(raw).pinned_pages['3']).toEqual({ '9': { recipe_name: 'torch', skin_name: 'torch_skin' } });
  storage.getItem.mockReturnValue(raw);
  const loaded = new CraftingMenuProfile();
  loaded.Load();
  expect(loaded.GetCurrentPage()).toBe(3);
  expect(loaded.GetPinnedRecipes().get(9)?.skin_name).toBe('torch_skin');
  expect(loaded.IsFavorite('torch')).toBe(true);
  expect(loaded.GetSortMode()).toBe(4);
  loaded.NextPage();
  expect(loaded.GetCurrentPage()).toBe(1);
  loaded.PrevPage();
  expect(loaded.GetCurrentPage()).toBe(3);
});

function pinMenu() {
  const profile = new CraftingMenuProfile();
  const torch = { id: 'torch', name: 'Torch', description: '', skins: [{ id: 'fire' }, { id: 'ice' }] };
  let open = false;
  let selected: readonly [string, string | undefined] = ['torch', 'fire'];
  const craft = vi.fn(() => true);
  const sound = vi.fn();
  const bar = new CraftingMenuPinBar<typeof torch>({
    profile,
    is_left_aligned: true,
    IsCraftingOpen: () => open,
    OpenCrafting: () => {
      open = true;
      bar.OnCraftingMenuOpen();
    },
    CloseCrafting: () => {
      open = false;
      bar.OnCraftingMenuClose();
      profile.Save();
    },
    GetRecipeState: name =>
      name === 'torch' ? { recipe: torch, meta: { can_build: true, build_state: 'has_ingredients' } } : undefined,
    GetCurrentRecipeName: () => selected,
    PopulateRecipeDetailPanel: (recipe, skin) => {
      selected = [recipe.id, skin];
    },
    DoRecipeClick: craft,
    GetPrototyperIcon: () => 'station_none.tex',
    createRecipeIcon: () => document.createElement('span'),
    createIngredients: () => [document.createElement('span')],
    PlaySound: sound,
  });
  bar.RefreshPinnedRecipes();
  return { bar, profile, craft, torch, selected: () => selected, sound };
}

it('pins the selected skin in an empty slot, selects before crafting and unpins without compacting the row', () => {
  const { bar, profile, craft, torch, selected } = pinMenu();
  expect(bar.pin_slots).toHaveLength(9);
  const first = bar.pin_slots[0];
  const sixth = bar.FindFirstUnpinnedSlot()!;
  expect(sixth.slot_num).toBe(6);
  expect(sixth.element.hidden).toBe(true);
  bar.open_menu_button.element.dispatchEvent(new Event('click'));
  expect(sixth.element.hidden).toBe(false);
  sixth.craft_button.dispatchEvent(new Event('click'));
  expect(profile.GetPinnedRecipes().get(6)).toEqual({ recipe_name: 'torch', skin_name: 'fire' });
  first.OnClick();
  expect(selected()).toEqual(['torch', undefined]);
  sixth.OnClick();
  expect(selected()).toEqual(['torch', 'fire']);
  expect(craft).not.toHaveBeenCalled();
  sixth.OnClick();
  expect(craft).toHaveBeenCalledWith(torch, 'fire');
  sixth.OnGainFocus();
  expect(sixth.unpin_button.hidden).toBe(false);
  sixth.unpin_button.dispatchEvent(new Event('click'));
  expect(profile.GetPinnedRecipes().has(6)).toBe(false);
  bar.open_menu_button.element.dispatchEvent(new Event('click'));
  expect(sixth.element.hidden).toBe(true);
  expect(craft).toHaveBeenCalledOnce();
  bar.dispose();
});

it('crafts directly when collapsed, cycles skins, and cancels a held press and its popup on page change', () => {
  const storage = { setItem: vi.fn() };
  vi.stubGlobal('localStorage', storage);
  const { bar, profile, craft, torch } = pinMenu();
  const first = bar.pin_slots[0];
  first.OnGainFocus();
  const popup = first.element.querySelector<HTMLElement>('.craft-pin-popup')!;
  expect(popup.hidden).toBe(false);
  first.ChangeSkin(-1);
  expect(profile.GetPinnedRecipes().get(1)?.skin_name).toBe('ice');
  first.ChangeSkin(1);
  expect(profile.GetPinnedRecipes().get(1)?.skin_name).toBeUndefined();
  bar.SelectPin(1);
  expect(craft).toHaveBeenCalledWith(torch, undefined);
  first.OnControl(true);
  const tick = vi.mocked(requestAnimationFrame).mock.calls.at(-1)![0];
  tick(10);
  expect(craft).toHaveBeenCalledTimes(2);
  bar.GoToPrevPage();
  expect(cancelAnimationFrame).toHaveBeenCalled();
  expect(popup.hidden).toBe(true);
  expect(first.element.hidden).toBe(true);
  expect(storage.setItem).toHaveBeenCalledOnce();
  first.OnControl(false);
  tick(20);
  expect(craft).toHaveBeenCalledTimes(2);
  bar.dispose();
});

it('navigates pins with the controller and hides empty slots again after placement', () => {
  const { bar, craft, profile } = pinMenu();
  bar.OnControl('OPEN_CRAFTING', true);
  expect(bar.GetFocusSlot()?.slot_num).toBe(1);
  bar.OnControl('MENU_MISC_1', true);
  expect(profile.GetPinnedRecipes().has(1)).toBe(false);
  bar.OnControl('MENU_MISC_1', true);
  expect(profile.GetPinnedRecipes().get(1)?.skin_name).toBe('fire');
  bar.OnControl('INV_ACTION_RIGHT', true);
  expect(profile.GetPinnedRecipes().get(1)?.skin_name).toBe('ice');
  craft.mockReturnValue(false);
  bar.OnControl('ACCEPT', true);
  bar.OnControl('ACCEPT', false);
  expect(craft).toHaveBeenCalledOnce();
  expect(bar.pin_slots[8].element.hidden).toBe(true);
  bar.dispose();
});
