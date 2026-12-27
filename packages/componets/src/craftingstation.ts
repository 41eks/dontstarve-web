/** CraftingStation:OnSave. */
export interface CraftingStationSave {
  items: string[];
  recipes: string[];
  recipecraftinglimit: Record<string, number>;
}

/**
 * Lua 1-7: components/craftingstation.lua `CraftingStation`: the items a station was taught, and the recipe each opens.
 * `nosave` (Lua 6) is not ported: no ported station sets it.
 */
export class CraftingStation {
  readonly inst: object;
  items: string[];
  recipes: string[];
  recipecraftinglimit: Record<string, number>;

  constructor(inst: object) {
    // Lua 2-5
    this.inst = inst;
    this.items = [];
    this.recipes = [];
    this.recipecraftinglimit = {};
  }

  /** Lua 9-14. */
  LearnItem(itemname: string, recipetouse: string): void {
    // Lua 10
    if (!this.items.includes(itemname)) {
      // Lua 11
      this.items.push(itemname);
      // Lua 12
      this.recipes.push(recipetouse);
    }
  }

  /** Lua 16-18. */
  KnowsItem(itemname: string): boolean {
    return this.items.includes(itemname);
  }

  // Not ported (Lua 20-22, 28-55): KnowsRecipe, GetRecipes, the crafting limits and RecipeCrafted. Builder's
  // station_recipes, prototyper.lua and the traders that call them are not ported.

  /** Lua 24-26. */
  GetItems(): readonly string[] {
    return this.items;
  }

  // Not ported (Lua 57-84): ForgetItem, ForgetRecipe and ForgetAllItems; the sculpting table, their one ported station,
  // calls the last when it burns, which it does not here.

  /** Lua 86-92. */
  OnSave(): CraftingStationSave {
    return {
      items: [...this.items],
      recipes: [...this.recipes],
      recipecraftinglimit: { ...this.recipecraftinglimit },
    };
  }

  /** Lua 94-104. */
  OnLoad(data: Partial<CraftingStationSave>): void {
    // Lua 96-98
    this.items = data.items ?? this.items;
    this.recipes = data.recipes ?? this.recipes;
    this.recipecraftinglimit = data.recipecraftinglimit ?? this.recipecraftinglimit;
    // Lua 100-102: ForgetAllItems
    if (this.items.length !== this.recipes.length) {
      this.items = [];
      this.recipes = [];
      this.recipecraftinglimit = {};
    }
  }
}
