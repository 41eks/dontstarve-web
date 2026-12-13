import type { ReadonlyVector3 } from '../../animation/src/transformRoot';

export interface LootRecipe {
  ingredients: readonly { type: string; amount: number; deconstruct?: boolean }[];
}

export interface LootInst {
  readonly prefab?: string;
  hasTag?(tag: string): boolean;
  readonly components?: {
    finiteuses?: { GetUses?(): number; GetPercent?(): number };
    health?: { readonly causeofdeath?: LuckyUser };
    workable?: { readonly lastworker?: LuckyUser };
    hauntable?: { IsHaunted(): boolean };
  };
  getPosition(): ReadonlyVector3;
  PushEvent?(name: string, data: unknown): void;
}
export interface LootEntity {
  PushEvent(name: string, data: unknown): void;
}
/** GetLuckyUser's result: the killer or the last worker. */
export interface LuckyUser {
  /** EntityScript:IsValid; entities without it are treated as valid. */
  IsValid?(): boolean;
}
interface WeightedLoot {
  readonly prefab: string;
  readonly weight: number;
}
export type ChanceLootTable = readonly (readonly [prefab: string, chance: number])[];
const sharedLootTables = new Map<string, ChanceLootTable>();
export function SetSharedLootTable(name: string, entries: ChanceLootTable): void {
  sharedLootTables.set(name, entries);
}

/** lootdropper.lua SpawnLootPrefab: the host prepares/creates and flings the actual loot inst. */
/** SpawnLootPrefab's world side: spawn the item at the position and return it, if it is an entity. */
export type LootSpawn = (
  prefab: string,
  position: ReturnType<LootInst['getPosition']>,
  skinId?: string,
) => LootEntity | undefined;

export class LootDropper {
  trappable = true; // Lua 13.
  droprecipeloot = true;
  /** y_speed: the upward fling speed of dropped loot; flinging is not ported. */
  y_speed?: number;
  private lootsetupfn?: (lootdropper: LootDropper) => void;
  private chanceLootTable?: string;
  private _loot?: readonly string[];
  /** lootdropper.loot: the fixed list SetLoot set, read by callers such as nightmarecreature.lua OnDeath. */
  get loot(): readonly string[] | undefined {
    return this._loot;
  }
  /** numrandomloot: how many PickRandomLoot draws GenerateLoot makes; SetLoot and ClearRandomLoot reset it. */
  numrandomloot?: number;
  /** chancerandomloot: the chance of making the random draws at all; nil is 1. */
  chancerandomloot?: number;
  /**
   * randomloot / randomhauntedloot. Lua's totalrandomweight / totalhauntedrandomweight are kept but never read:
   * PickRandomLoot sums the table again, so they are not ported.
   */
  private randomloot?: WeightedLoot[];
  private randomhauntedloot?: WeightedLoot[];
  private chanceLoot: { prefab: string; chance: number }[] = [];
  readonly inst: LootInst;
  private readonly spawn: LootSpawn;
  private readonly recipes?: ReadonlyMap<string, LootRecipe>;
  constructor(inst: LootInst, spawn: LootSpawn, recipes?: ReadonlyMap<string, LootRecipe>) {
    this.inst = inst;
    this.spawn = spawn;
    this.recipes = recipes;
  }
  /** SetChanceLootTable(nil) clears the shared table, as sculptures.lua MakeFixed does. */
  SetChanceLootTable(name: string | undefined): void {
    this.chanceLootTable = name;
  }
  /** lootdropper.chanceloottable: the shared table name callbacks read. */
  get chanceloottable(): string | undefined {
    return this.chanceLootTable;
  }
  AddChanceLoot(prefab: string, chance: number): void {
    this.chanceLoot.push({ prefab, chance });
  }
  ClearChanceLoot(): void {
    this.chanceLoot = [];
  }
  /** SetLoot also clears the chance and random loot, as in Lua; nil drops no fixed loot. */
  SetLoot(loot: readonly string[] | undefined): void {
    this._loot = loot && [...loot];
    this.chanceLoot = [];
    this.randomloot = undefined;
    this.numrandomloot = undefined;
  }
  AddRandomLoot(prefab: string, weight: number): void {
    this.randomloot ??= [];
    this.randomloot.push({ prefab, weight });
  }
  ClearRandomLoot(): void {
    this.randomloot = undefined;
    this.numrandomloot = undefined;
  }
  /** AddRandomHauntedLoot: replaces the random loot table while haunted. */
  AddRandomHauntedLoot(prefab: string, weight: number): void {
    this.randomhauntedloot ??= [];
    this.randomhauntedloot.push({ prefab, weight });
  }
  GetRandomLootTable(): readonly WeightedLoot[] | undefined {
    return this.inst.components?.hauntable?.IsHaunted() ? this.randomhauntedloot : this.randomloot;
  }
  /** PickRandomLoot: one weighted draw over the table's summed weights (WeightedRandomLootTotal). */
  PickRandomLoot(random = Math.random): string | undefined {
    const randomloot = this.GetRandomLootTable();
    if (!randomloot) {
      return undefined;
    }
    let rnd = random() * randomloot.reduce((total, { weight }) => total + weight, 0);
    for (const { prefab, weight } of randomloot) {
      rnd -= weight;
      if (rnd <= 0) {
        return prefab;
      }
    }
    return undefined;
  }
  /** GetLuckyUser: the valid killer, else the valid last worker. */
  GetLuckyUser(): LuckyUser | undefined {
    const valid = (user: LuckyUser | undefined) => (user && user.IsValid?.() !== false ? user : undefined);
    return valid(this.inst.components?.health?.causeofdeath) ?? valid(this.inst.components?.workable?.lastworker);
  }
  /**
   * GetChance: a chance below 1 goes through GetEntityLuckChance(GetLuckyUser(), chance, LuckFormulas.LootDropperChance).
   * This project has no luck stat, under which the formula returns the chance unchanged.
   */
  GetChance(chance: number): number {
    return chance;
  }
  /** SetLootSetupFn: runs before each roll, usually to SetLoot. */
  SetLootSetupFn(fn: ((lootdropper: LootDropper) => void) | undefined): void {
    this.lootsetupfn = fn;
  }
  GenerateLoot(random = Math.random): string[] {
    this.lootsetupfn?.(this);
    const loot: string[] = [];
    if (this.numrandomloot !== undefined && random() <= this.GetChance(this.chancerandomloot ?? 1)) {
      for (let k = 0; k < this.numrandomloot; k++) {
        const prefab = this.PickRandomLoot(random);
        if (prefab !== undefined) {
          loot.push(prefab);
        }
      }
    }
    loot.push(
      ...this.chanceLoot
        .filter(({ chance }) => chance >= 1 || random() <= this.GetChance(chance))
        .map(({ prefab }) => prefab),
      ...(sharedLootTables.get(this.chanceLootTable ?? '') ?? [])
        .filter(([, chance]) => chance >= 1 || random() <= this.GetChance(chance))
        .map(([prefab]) => prefab),
      ...(this._loot ?? []),
    );
    const burnt = this.inst.hasTag?.('burnt') === true;
    if (this.droprecipeloot && this.recipes && this.inst.prefab) {
      for (const { itemId, count } of GetRecipeLoot(
        this.recipes.get(this.inst.prefab),
        this.recipes,
        burnt,
        this.inst.components?.finiteuses?.GetPercent?.() ?? 1,
      )) {
        for (let i = 0; i < count; i++) {
          loot.push(itemId);
        }
      }
    }
    if (burnt && random() < 0.4) {
      loot.push('charcoal');
    }
    return loot;
  }
  DropLoot(position = this.inst.getPosition()): void {
    for (const prefab of this.GenerateLoot()) {
      this.SpawnLootPrefab(prefab, position);
    }
  }
  SpawnLootPrefab(prefab: string, position = this.inst.getPosition(), skinId?: string): LootEntity | undefined {
    const loot = this.spawn(prefab, position, skinId);
    if (loot) {
      loot.PushEvent('on_loot_dropped', { dropper: this.inst });
      this.inst.PushEvent?.('loot_prefab_spawned', { loot });
    }
    return loot;
  }
}

/** lootdropper.lua:GetRecipeLoot: recipe salvage scaled by burnt state and remaining uses. */
export function GetRecipeLoot(
  recipe: LootRecipe | undefined,
  recipes: ReadonlyMap<string, LootRecipe>,
  burnt = false,
  percent = 1,
): { itemId: string; count: number }[] {
  const loot: { itemId: string; count: number }[] = [];
  for (const ingredient of recipe?.ingredients ?? []) {
    const amount = Math.ceil(ingredient.amount * (burnt ? 0.25 : 0.5) * percent); // TUNING.(BURNT_)HAMMER_LOOT_PERCENT
    if (ingredient.deconstruct) {
      for (let i = 0; i < amount; i++) {
        loot.push(...GetRecipeLoot(recipes.get(ingredient.type), recipes, burnt, percent));
      }
    } else {
      loot.push({ itemId: ingredient.type, count: amount });
    }
  }
  return loot;
}
