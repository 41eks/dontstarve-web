/** prefabs/oceanfishdef.lua, as far as it is ported: what each fish eats, which the ocean trawler's bait asks. */

/** eater.lua's caneat: a FOODTYPE, or a FOODGROUP with its types. */
type CanEat = string | { readonly types: readonly string[] };

/** constants.lua FOODGROUP.OMNI and FOODGROUP.VEGETARIAN. */
const OMNI: CanEat = { types: ['MEAT', 'VEGGIE', 'INSECT', 'SEEDS', 'GENERIC', 'GOODIES'] };
const VEGETARIAN: CanEat = { types: ['VEGGIE', 'SEEDS', 'GENERIC', 'GOODIES'] };

/** Lua 156-161: `local DIET`. */
const DIET = {
  OMNI: { caneat: [OMNI] },
  VEGGIE: { caneat: [VEGETARIAN] },
  MEAT: { caneat: ['MEAT'] },
  BERRY: { caneat: ['BERRY'] },
} as const satisfies Record<string, { readonly caneat: readonly CanEat[] }>;

export interface OceanFishDef {
  readonly diet: { readonly caneat: readonly CanEat[] };
}

/** Lua 186-1019: `local FISH_DEFS`, which the module returns as `fish`. */
export const OCEAN_FISH: Readonly<Record<string, OceanFishDef>> = {
  oceanfish_small_1: { diet: DIET.OMNI },
  oceanfish_small_2: { diet: DIET.OMNI },
  oceanfish_small_3: { diet: DIET.MEAT },
  oceanfish_small_4: { diet: DIET.OMNI },
  oceanfish_small_5: { diet: DIET.VEGGIE },
  oceanfish_small_6: { diet: DIET.VEGGIE },
  oceanfish_small_7: { diet: DIET.VEGGIE },
  oceanfish_small_8: { diet: DIET.MEAT },
  oceanfish_small_9: { diet: DIET.VEGGIE },
  oceanfish_medium_1: { diet: DIET.OMNI },
  oceanfish_medium_2: { diet: DIET.MEAT },
  oceanfish_medium_3: { diet: DIET.MEAT },
  oceanfish_medium_4: { diet: DIET.OMNI },
  oceanfish_medium_5: { diet: DIET.VEGGIE },
  oceanfish_medium_6: { diet: DIET.OMNI },
  oceanfish_medium_7: { diet: DIET.OMNI },
  oceanfish_medium_8: { diet: DIET.OMNI },
  oceanfish_medium_9: { diet: DIET.BERRY },
};

/** The caught fish, `<fish>_inv`, which carry the `oceanfish` tag (oceanfish.lua). */
export const isOceanFishItem = (itemId: string) =>
  itemId.endsWith('_inv') && Object.hasOwn(OCEAN_FISH, itemId.slice(0, -'_inv'.length));
