import { VEGGIES, VEGGIE_SEED_IDS } from './veggies';

/** cookable.product of each raw food item whose source prefab adds the cookable component. */
export const COOKABLE_PRODUCTS: Readonly<Record<string, string>> = {
  // veggies.lua fn: name.."_cooked"; fn_seeds: seeds_cooked.
  ...Object.fromEntries(Object.keys(VEGGIES).map(name => [name, `${name}_cooked`])),
  ...Object.fromEntries(VEGGIE_SEED_IDS.map(id => [id, 'seeds_cooked'])),
  // seeds.lua raw: common("idle", true, true).
  seeds: 'seeds_cooked',
  // mushrooms.lua capfn: pickloot.."_cooked".
  red_cap: 'red_cap_cooked',
  green_cap: 'green_cap_cooked',
  blue_cap: 'blue_cap_cooked',
  rock_avocado_fruit_ripe: 'rock_avocado_fruit_ripe_cooked',
  bird_egg: 'bird_egg_cooked', // egg.lua 58
  froglegs: 'froglegs_cooked', // froglegs.lua 64
  moon_cap: 'moon_cap_cooked', // moon_mushroom.lua 106
  // trunk.lua 54
  trunk_summer: 'trunk_cooked',
  trunk_winter: 'trunk_cooked',
  // meats.lua: the cookable argument of each raw common(...).
  meat: 'cookedmeat',
  monstermeat: 'cookedmonstermeat',
  smallmeat: 'cookedsmallmeat',
  drumstick: 'drumstick_cooked',
  fishmeat_small: 'fishmeat_small_cooked',
  fishmeat: 'fishmeat_cooked',
  batwing: 'batwing_cooked',
  plantmeat: 'plantmeat_cooked',
  humanmeat: 'humanmeat_cooked',
  barnacle: 'barnacle_cooked',
  batnose: 'batnose_cooked',
  mitegland: 'mitegland_cooked',
};

/** Cookable items whose component is not configured from COOKABLE_PRODUCTS, by the file that adds the tag. */
const OTHER_COOKABLE_ITEMS = [
  'acorn', // acorn.lua 88
  'mandrake', // mandrake_inactive.lua 85
  // The live animals: carrat.lua, mole.lua, rabbit.lua and birds.lua 277 (birds.ts BIRD_IDS).
  'carrat',
  'mole',
  'rabbit',
  'crow',
  'robin',
  'robin_winter',
  'canary',
  // tallbirdegg.lua 174
  'tallbirdegg',
  'pondfish', // pondfish.lua 124
];

/** Whether an item has the `cookable` tag, by prefab. */
export const isCookableItem = (itemId: string) =>
  Object.hasOwn(COOKABLE_PRODUCTS, itemId) || OTHER_COOKABLE_ITEMS.includes(itemId);

/** spoiledfood.lua 90: the items with the `saltbox_valid` tag. */
const SALTBOX_VALID_ITEMS = ['spoiled_food', 'spoiled_fish', 'spoiled_fish_small'];

/**
 * containers.lua 1049-1055, params.saltbox.itemtestfn, by prefab: a perishable, cookable item that is not deployable, no
 * small creature and has no health, or one with the `saltbox_valid` tag. Of the cookable items, the seeds are deployable,
 * and of OTHER_COOKABLE_ITEMS the acorn is too, the mandrake and the tallbird egg do not perish and the animals are small creatures.
 */
export const isSaltBoxItem = (itemId: string) =>
  SALTBOX_VALID_ITEMS.includes(itemId) ||
  (Object.hasOwn(COOKABLE_PRODUCTS, itemId) && itemId !== 'seeds' && !VEGGIE_SEED_IDS.includes(itemId));
