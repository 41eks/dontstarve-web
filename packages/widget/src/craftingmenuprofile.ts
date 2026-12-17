const PROFILE_KEY = 'craftingmenuprofile';

/** craftingmenuprofile.lua 5-20. The menu only consumes sort mode and ordered favourites. */
export class CraftingMenuProfile {
  private favorites: string[] = [];
  private favorites_ordered = new Map<string, number>();
  private sort_mode?: number;
  private dirty = false;
  private save_enabled = true;

  Save(force_save = false): void {
    // Lua 22-44
    if (force_save || (this.save_enabled && this.dirty)) {
      const data = { version: 1, favorites: this.favorites, sort_mode: this.sort_mode };
      // Not ported (Lua 29-39): pinned pages belong to the separate pinbar.
      // pinned_page = self.pinned_page, data.pinned_pages[tostring(k)][tostring(kk)] = vv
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
      if (data && Array.isArray(data.favorites) && data.favorites.every((name: unknown) => typeof name === 'string')) {
        this.favorites = data.favorites;
        this.favorites_ordered = new Map(this.favorites.map((name, i) => [name, i + 1]));
        if (data.sort_mode != null) {
          this.sort_mode = Number(data.sort_mode);
        }
        // Not ported (Lua 58-69): self.pinned_recipes = self.pinned_pages[self.pinned_page]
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
}
