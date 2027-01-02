import catalog from '../../animation/recipes.json' with { type: 'json' };
import { TECH, type TechTree } from './techtree';

export interface DeconstructionRecipe {
  /** `deconstruct` (Ingredient's 5th argument) salvages the ingredient's own recipe instead of the ingredient. */
  readonly ingredients: readonly { type: string; amount: number; deconstruct?: boolean }[];
  readonly numtogive: number;
  /** FunctionOrValue(recipe.no_deconstruction, inst) */
  readonly noDeconstruction: boolean | ((inst: { hasTag(tag: string): boolean }) => boolean);
  readonly ignoresFiniteUses: boolean;
}

/** recipes.lua 360: `local function pocketwatch_nodecon`. */
function pocketwatch_nodecon(inst: { hasTag(tag: string): boolean }): boolean {
  return !inst.hasTag('pocketwatch_inactive');
}

// AllRecipes is keyed by recipe name, including DeconstructRecipe entries.
const recipes = new Map<string, DeconstructionRecipe>();
for (const entry of [...catalog.recipes, ...catalog.deconstructionRecipes]) {
  const config = entry.config as Record<string, unknown>;
  // Recipe keeps what the builder pays of itself in character_ingredients and tech_ingredients: neither is salvaged.
  const rawIngredients = ('ingredients' in entry ? entry.ingredients : entry.returnIngredients).filter(
    ({ type }) => typeof type === 'string' || !/^(CHARACTER|TECH)_INGREDIENT\./.test(type.lua),
  );
  // Runtime Lua ingredient functions belong to prefabs outside the supported source branches.
  if (rawIngredients.some(ingredient => typeof ingredient.type !== 'string' || typeof ingredient.amount !== 'number')) {
    continue;
  }
  recipes.set(entry.name, {
    ingredients: rawIngredients as DeconstructionRecipe['ingredients'],
    numtogive: typeof config.numtogive === 'number' ? config.numtogive : 1,
    noDeconstruction:
      (config.no_deconstruction as { lua?: string } | undefined)?.lua === 'pocketwatch_nodecon'
        ? pocketwatch_nodecon
        : !!configField(config, 'no_deconstruction'),
    ignoresFiniteUses: config.decon_ignores_finiteuses === true,
  });
}
/**
 * Recipe(name, ..., { placer }): products the builder places in the world (builder.lua MakeRecipeAtPoint) rather than
 * gives. They have no inventoryitem, so inventory:GiveItem refuses them.
 */
const placedProducts = new Set(
  catalog.recipes.flatMap(entry => {
    const config = entry.config as Record<string, unknown>;
    return typeof config.placer === 'string' ? [typeof config.product === 'string' ? config.product : entry.name] : [];
  }),
);
export function isPlacedRecipeProduct(prefab: string): boolean {
  return placedProducts.has(prefab);
}

/** recipe.lua `Recipe`: what blueprints and the builder read of an AllRecipes entry. */
export interface Recipe {
  readonly name: string;
  readonly product: string;
  readonly level: Readonly<TechTree>;
  readonly nounlock: boolean;
  readonly builder_tag?: string;
  readonly no_builder_tag?: string;
}

/** A field of a recipe's config. The catalog keeps a config that holds a Lua function as its source text, `lua`. */
function configField(config: Readonly<Record<string, unknown>>, name: string): unknown {
  if (typeof config.lua !== 'string') {
    return config[name];
  }
  const match = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|(true)\\b)`).exec(config.lua);
  return match ? (match[1] ?? true) : undefined;
}
const stringField = (config: Readonly<Record<string, unknown>>, name: string): string | undefined => {
  const value = configField(config, name);
  return typeof value === 'string' ? value : undefined;
};

/** recipes.lua comments this recipe out; the catalog's older source still had it. */
const REMOVED_RECIPE = 'chesspiece_anchor_sketch';

/** recipe.lua AllRecipes, without the DeconstructRecipe entries, which GetValidRecipe refuses. */
export const AllRecipes: ReadonlyMap<string, Recipe> = new Map(
  catalog.recipes
    .filter(({ name }) => name !== REMOVED_RECIPE)
    .map(({ name, tech, config }): [string, Recipe] => {
      const level = TECH[tech];
      if (!level) {
        throw new Error(`Recipe ${name} names an unknown TECH.${tech}`);
      }
      return [
        name,
        {
          name,
          product: stringField(config, 'product') ?? name,
          level,
          nounlock: configField(config, 'nounlock') === true,
          builder_tag: stringField(config, 'builder_tag'),
          no_builder_tag: stringField(config, 'no_builder_tag'),
        },
      ];
    }),
);

/** recipe.lua 211-217. No recipe is limited to a special event, and the survival game mode refuses none. */
export function GetValidRecipe(recname: string): Recipe | undefined {
  return AllRecipes.get(recname);
}

/** recipe.lua 219-221. */
export function IsRecipeValid(recname: string): boolean {
  return GetValidRecipe(recname) !== undefined;
}

/** AllRecipes[name]: the recipe as recipes.lua declares it, with its ingredients. */
export function getRecipe(name: string): DeconstructionRecipe | undefined {
  return recipes.get(name);
}
/** AllRecipes[target.prefab], unless FunctionOrValue(recipe.no_deconstruction, target). */
export function getDeconstructionRecipe(target: {
  readonly prefab: string;
  hasTag(tag: string): boolean;
}): DeconstructionRecipe | undefined {
  const recipe = recipes.get(target.prefab);
  const no_deconstruction =
    typeof recipe?.noDeconstruction === 'function' ? recipe.noDeconstruction(target) : recipe?.noDeconstruction;
  return no_deconstruction ? undefined : recipe;
}
