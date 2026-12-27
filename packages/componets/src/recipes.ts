import catalog from '../../animation/recipes.json' with { type: 'json' };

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
  const rawIngredients = 'ingredients' in entry ? entry.ingredients : entry.returnIngredients;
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
        : !!config.no_deconstruction,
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
