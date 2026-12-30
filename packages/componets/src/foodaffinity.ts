/** The food the affinities are looked up for. */
export interface FoodAffinityFood {
  readonly prefab?: string;
  hasTag?(tag: string): boolean;
  readonly components: { readonly edible?: { readonly foodtype?: string } };
}

/** Lua 4-10: components/foodaffinity.lua `FoodAffinity`, a hunger bonus from eating a specific item or foodtype. */
export class FoodAffinity {
  readonly inst: object;
  // Not ported (Lua 8): prefab_affinites, a typo kept for mods.
  private readonly tag_affinities = new Map<string, number>();
  private readonly prefab_affinities = new Map<string, number>();
  private readonly foodtype_affinities = new Map<string, number>();

  constructor(inst: object) {
    this.inst = inst;
  }

  // Not ported (Lua 12-14, 28-59): SortAffinitiesByBonus, Remove*Affinity, HasAffinity; nothing ported calls them.

  /** Lua 16-18. */
  AddTagAffinity(tag: string, bonus: number): void {
    this.tag_affinities.set(tag, bonus);
  }

  /** Lua 20-22. */
  AddPrefabAffinity(prefab: string, bonus: number): void {
    this.prefab_affinities.set(prefab, bonus);
  }

  /** Lua 24-26. */
  AddFoodtypeAffinity(foodtype: string, bonus: number): void {
    this.foodtype_affinities.set(foodtype, bonus);
  }

  /** Lua 61-64. Not ported: spicedfoods; no spiced food is ported, so a food is its own base. */
  GetFoodBasePrefab(food: FoodAffinityFood): string | undefined {
    return food.prefab;
  }

  /** Lua 66-72. */
  HasPrefabAffinity(food: FoodAffinityFood): boolean {
    const basefood = this.GetFoodBasePrefab(food);
    return basefood !== undefined && this.prefab_affinities.has(basefood);
  }

  /** Lua 74-105: the biggest bonus that applies to the food. */
  GetAffinity(food: FoodAffinityFood): number | undefined {
    const found_affinities: number[] = [];
    const add = (bonus: number | undefined) => {
      if (bonus !== undefined) {
        found_affinities.push(bonus);
      }
    };
    add(this.prefab_affinities.get(this.GetFoodBasePrefab(food) ?? ''));
    add(this.foodtype_affinities.get(food.components.edible?.foodtype ?? ''));
    for (const [tag, bonus] of this.tag_affinities) {
      if (food.hasTag?.(tag)) {
        add(bonus);
      }
    }
    return found_affinities.length > 0 ? Math.max(...found_affinities) : undefined;
  }
}
