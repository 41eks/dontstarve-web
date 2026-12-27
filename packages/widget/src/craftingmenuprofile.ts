const PROFILE_KEY = 'craftingmenuprofile';

// tuning.lua 3505-3507
export const MAX_PINNED_RECIPES = 9;
const DEFAULT_PINNED_RECIPES = ['torch', 'campfire', 'axe', 'pickaxe', 'researchlab'];
const DEFAULT_PINNED_RECIPES_2 = ['rope', 'boards', 'cutstone', 'transistor', 'papyrus'];

export interface PinnedRecipe {
  recipe_name: string;
  skin_name?: string;
}
type Page = Map<number, PinnedRecipe>;

/** craftingmenuprofile.lua 5-20. Both keys are one-based. Empty slots stay empty. */
export class CraftingMenuProfile {
  private favorites: string[] = [];
  private favorites_ordered = new Map<string, number>();
  private pinned_pages = new Map<number, Page>();
  private pinned_page = 1;
  private readonly num_pinned_pages: number;
  private sort_mode?: number;
  private dirty = false;
  private save_enabled = true;

  // PlayerProfile:GetCraftingNumPinnedPages (Lua 601-607), optionsscreen.lua 1775.
  constructor(num_pinned_pages = 3) {
    this.num_pinned_pages = num_pinned_pages;
    this.MakeDefaultPinnedRecipes();
  }

  Save(force_save = false): void {
    // Lua 22-44
    if (force_save || (this.save_enabled && this.dirty)) {
      const data = {
        version: 1,
        favorites: this.favorites,
        sort_mode: this.sort_mode,
        pinned_page: this.pinned_page,
        pinned_pages: Object.fromEntries(
          Array.from(this.pinned_pages, ([page, pins]) => [String(page), Object.fromEntries(pins)]),
        ),
      };
      try {
        localStorage.setItem(PROFILE_KEY, JSON.stringify(data));
        this.dirty = false;
      } catch {
        // Storage may be disabled. Keep the session profile dirty for a later save.
      }
    }
  }

  Load(): void {
    // Lua 46-75
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      if (raw === null) {
        return;
      }
      const data = JSON.parse(raw);
      if (data && typeof data === 'object') {
        this.favorites = Array.isArray(data.favorites)
          ? data.favorites.filter((name: unknown) => typeof name === 'string')
          : [];
        this.favorites_ordered = new Map(this.favorites.map((name, i) => [name, i + 1]));
        if (data.sort_mode != null) {
          this.sort_mode = Number(data.sort_mode);
        }
        // Lua 58-69. JSON object keys preserve holes on each page.
        if (data.pinned_pages && typeof data.pinned_pages === 'object') {
          this.pinned_pages.clear();
          for (const [page, entries] of Object.entries(data.pinned_pages)) {
            const n = Number(page);
            if (!Number.isInteger(n) || n < 1 || n > 9 || !entries || typeof entries !== 'object') {
              continue;
            }
            const pins: Page = new Map();
            for (const [key, pin] of Object.entries(entries)) {
              const slot = Number(key);
              if (
                Number.isInteger(slot) &&
                slot >= 1 &&
                slot <= MAX_PINNED_RECIPES &&
                typeof pin?.recipe_name === 'string'
              ) {
                pins.set(slot, {
                  recipe_name: pin.recipe_name,
                  skin_name: typeof pin.skin_name === 'string' ? pin.skin_name : undefined,
                });
              }
            }
            this.pinned_pages.set(n, pins);
          }
        }
        this.pinned_page = this.pinned_pages.has(data.pinned_page) ? data.pinned_page : 1;
        if (!this.pinned_pages.has(this.pinned_page)) {
          this.pinned_pages.set(this.pinned_page, new Map());
        }
        if (this.pinned_page > this.num_pinned_pages) {
          this.NextPage();
        }
      }
    } catch {
      // Lua pcall: retain defaults for an inaccessible or corrupt profile.
    }
  }

  // Lua 77-86
  SetSortMode(mode: number): void {
    if (this.sort_mode !== mode) {
      this.sort_mode = mode;
      this.dirty = true;
    }
  }

  GetSortMode(): number | undefined {
    return this.sort_mode;
  }

  // Lua 88-98
  GetFavorites(): readonly string[] {
    return this.favorites;
  }

  GetFavoritesOrder(): ReadonlyMap<string, number> {
    return this.favorites_ordered;
  }

  IsFavorite(recipe_name: string): boolean {
    return this.favorites_ordered.has(recipe_name);
  }

  AddFavorite(recipe_name: string): void {
    // Lua 100-111
    if (!this.favorites_ordered.has(recipe_name)) {
      this.favorites.push(recipe_name);
      this.favorites_ordered.set(recipe_name, this.favorites.length);
      this.dirty = true;
    }
  }

  RemoveFavorite(recipe_name: string): void {
    // Lua 113-120
    const cur_size = this.favorites.length;
    this.favorites = this.favorites.filter(name => name !== recipe_name);
    if (cur_size !== this.favorites.length) {
      this.favorites_ordered = new Map(this.favorites.map((name, i) => [name, i + 1]));
      this.dirty = true;
    }
  }

  // Lua 124-135
  SetPinnedRecipe(slot: number, recipe_name?: string, skin_name?: string): void {
    const pins = this.pinned_pages.get(this.pinned_page)!;
    const pin = pins.get(slot);
    if (recipe_name === undefined) {
      pins.delete(slot);
    } else if (pin) {
      pin.recipe_name = recipe_name;
      pin.skin_name = skin_name;
    } else {
      pins.set(slot, { recipe_name, skin_name });
    }
    this.dirty = true;
  }

  // Lua 137-151
  GetPinnedRecipes(): ReadonlyMap<number, Readonly<PinnedRecipe>> {
    return this.pinned_pages.get(this.pinned_page)!;
  }

  GetCurrentPage(): number {
    return this.pinned_page;
  }

  SetCurrentPage(page_num: number): void {
    this.pinned_page = page_num;
    if (!this.pinned_pages.has(page_num)) {
      this.pinned_pages.set(page_num, new Map());
    }
    this.dirty = true;
  }

  // Lua 154-162
  NextPage(): void {
    const next_page = this.pinned_page + 1;
    this.SetCurrentPage(next_page <= this.num_pinned_pages ? next_page : 1);
  }

  PrevPage(): void {
    const prev_page = this.pinned_page - 1;
    this.SetCurrentPage(prev_page >= 1 ? prev_page : this.num_pinned_pages);
  }

  // Lua 164-175
  MakeDefaultPinnedRecipes(): void {
    this.pinned_pages.clear();
    this.pinned_pages.set(1, new Map(DEFAULT_PINNED_RECIPES.map((recipe_name, i) => [i + 1, { recipe_name }])));
    this.pinned_pages.set(2, new Map(DEFAULT_PINNED_RECIPES_2.map((recipe_name, i) => [i + 1, { recipe_name }])));
    this.pinned_page = 1;
  }
}
