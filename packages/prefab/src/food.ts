import { addComponent } from './components';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { Edible } from '../../componets/src/edible';
import { Cookable } from '../../componets/src/cookable';
import { spawnWorldItem } from './worldContext';
import { PERISH_FAST, PERISH_MED, PERISH_SUPERFAST } from '../../componets/src/perishable';
import { foods, type PreparedFoodId } from '../../componets/src/preparedfoods';
import { SEEDS_HUNGER, configureSeedEntity } from './seeds';
import { MOONBUTTERFLY_PERISH_TIME } from './moonbutterflyTuning';
import { BUTTERFLY_PERISH_TIME } from './butterfly';
import { BIRD_IDS, BIRD_PERISH_TIME } from './birds';
import { configureVeggieEntity, VEGGIES, VEGGIE_FOOD_EFFECTS, VEGGIE_PERISH_TIMES, VEGGIE_SEED_IDS } from './veggies';

export const BANANAJUICE_ID = 'bananajuice';
export const MUSHROOM_ITEM_IDS = [
  'red_cap',
  'red_cap_cooked',
  'green_cap',
  'green_cap_cooked',
  'blue_cap',
  'blue_cap_cooked',
] as const;

export interface FoodEffects {
  readonly health: number;
  readonly hunger: number;
  readonly sanity: number;
  readonly foodDrink?: boolean;
}

/** Source prefab declarations used to configure each food's edible component; foodtype defaults to VEGGIE. */
export const FOOD_EFFECTS: Readonly<Record<string, FoodEffects & { readonly foodtype?: string }>> = {
  butterflywings: { health: 8, hunger: 9.375, sanity: 0 },
  butter: { health: 40, hunger: 25, sanity: 0, foodtype: 'GENERIC' },
  // lightbulb.lua: HEALING_TINY, zero hunger, default zero sanity, VEGGIE.
  rock_avocado_fruit_ripe: { health: 1, hunger: 12.5, sanity: 0 },
  rock_avocado_fruit_ripe_cooked: { health: 3, hunger: 12.5, sanity: 0 },
  lightbulb: { health: 1, hunger: 0, sanity: 0 },
  // prefabs/seeds.lua: raw seeds → health 0, hunger CALORIES_TINY / 2, default sanity 0.
  seeds: { health: 0, hunger: SEEDS_HUNGER, sanity: 0, foodtype: 'SEEDS' },
  // prefabs/veggies.lua: raw, cooked, dried and seed items.
  ...VEGGIE_FOOD_EFFECTS,
  ...Object.fromEntries(
    Object.values(foods).map(({ name, health, hunger, sanity, foodtype, tags }) => [
      name,
      {
        health,
        hunger,
        sanity,
        foodtype: foodtype ?? 'GENERIC',
        ...(tags?.includes('fooddrink') && { foodDrink: true }),
      },
    ]),
  ),
  // prefabs/mushrooms.lua's data table, resolved against tuning.lua.
  // prefabs/moontree_blossom.lua: HEALING_TINY, no hunger, VEGGIE.
  moon_tree_blossom: { health: 1, hunger: 0, sanity: 0 },
  // prefabs/cactus.lua cactusflowerfn: HEALING_MEDSMALL, CALORIES_SMALL, SANITY_TINY, VEGGIE.
  cactus_flower: { health: 8, hunger: 12.5, sanity: 5 },
  // prefabs/moonbutterflywings.lua: HEALING_MEDSMALL, CALORIES_TINY, SANITY_MED.
  moonbutterflywings: { health: 8, hunger: 9.375, sanity: 15 },
  // prefabs/pondfish.lua pondfish_data: HEALING_TINY, CALORIES_SMALL, no sanity, MEAT.
  pondfish: { health: 1, hunger: 12.5, sanity: 0, foodtype: 'MEAT' },
  // prefabs/meats.lua raw: HEALING_TINY, CALORIES_MED, -SANITY_SMALL; common() sets FOODTYPE.MEAT.
  meat: { health: 1, hunger: 25, sanity: -10, foodtype: 'MEAT' },
  // prefabs/meats.lua smallmeat: 0, CALORIES_SMALL, -SANITY_SMALL, MEAT.
  smallmeat: { health: 0, hunger: 12.5, sanity: -10, foodtype: 'MEAT' },
  red_cap: { health: -20, hunger: 12.5, sanity: 0 },
  red_cap_cooked: { health: 1, hunger: 0, sanity: -10 },
  green_cap: { health: 0, hunger: 12.5, sanity: -50 },
  green_cap_cooked: { health: -1, hunger: 0, sanity: 15 },
  blue_cap: { health: 20, hunger: 12.5, sanity: -15 },
  blue_cap_cooked: { health: -3, hunger: 0, sanity: 10 },
};

/** SetPerishTime, StartPerishing and spoiled_food replacement from the owning prefab file. */
export const PERISHABLE_FOODS: Readonly<
  Record<string, { readonly perishTime: number; readonly replacement?: string }>
> = {
  // petals.lua: PERISH_FAST, StartPerishing, spoiled_food replacement.
  petals: { perishTime: PERISH_FAST, replacement: 'spoiled_food' },
  butterfly: { perishTime: BUTTERFLY_PERISH_TIME },
  butterflywings: { perishTime: PERISH_FAST, replacement: 'spoiled_food' },
  butter: { perishTime: 40 * 480, replacement: 'spoiled_food' },
  rock_avocado_fruit_ripe: { perishTime: PERISH_SUPERFAST, replacement: 'spoiled_food' },
  rock_avocado_fruit_ripe_cooked: { perishTime: 2 * 480, replacement: 'spoiled_food' },
  lightbulb: { perishTime: PERISH_FAST, replacement: 'spoiled_food' },
  // prefabs/mushrooms.lua capcommonfn.
  red_cap: { perishTime: PERISH_MED, replacement: 'spoiled_food' },
  // prefabs/moontree_blossom.lua: PERISH_FAST, spoiled_food.
  moon_tree_blossom: { perishTime: PERISH_FAST, replacement: 'spoiled_food' },
  // prefabs/cactus.lua cactusflowerfn: PERISH_SUPERFAST, spoiled_food.
  cactus_flower: { perishTime: PERISH_SUPERFAST, replacement: 'spoiled_food' },
  // prefabs/moonbutterflywings.lua: PERISH_FAST, spoiled_food.
  moonbutterflywings: { perishTime: PERISH_FAST, replacement: 'spoiled_food' },
  // prefabs/meats.lua raw: PERISH_FAST, spoiled_food (common() sets the replacement).
  meat: { perishTime: PERISH_FAST, replacement: 'spoiled_food' },
  // prefabs/meats.lua smallmeat: PERISH_FAST, spoiled_food.
  smallmeat: { perishTime: PERISH_FAST, replacement: 'spoiled_food' },
  // prefabs/pondfish.lua pondfish_data: PERISH_SUPERFAST into fishmeat_small.
  pondfish: { perishTime: PERISH_SUPERFAST, replacement: 'fishmeat_small' },
  // prefabs/egg.lua: bird_egg spoils in PERISH_MED into rottenegg.
  bird_egg: { perishTime: PERISH_MED, replacement: 'rottenegg' },
  // prefabs/birds.lua MakeFeedableSmallLivestock(BIRD_PERISH_TIME): a starved bird is replaced by its loot, not a goop prefab.
  ...Object.fromEntries(BIRD_IDS.map(id => [id, { perishTime: BIRD_PERISH_TIME }])),
  // prefabs/moonbutterfly.lua: MOONBUTTERFLY_PERISH_TIME; no replacement (removed in an inventory, dies on the ground).
  moonbutterfly: { perishTime: MOONBUTTERFLY_PERISH_TIME },
  // prefabs/inv_rocks_ice.lua: PERISH_SUPERFAST with SetOnPerishFn (no replacement prefab).
  ice: { perishTime: PERISH_SUPERFAST },
  // MakePreparedFood starts perishing only when the recipe declares a positive perishtime.
  ...Object.fromEntries(
    Object.values(foods).flatMap(({ name, perishtime = 0 }) =>
      perishtime > 0 ? [[name, { perishTime: perishtime, replacement: 'spoiled_food' }]] : [],
    ),
  ),
  // prefabs/veggies.lua sets perishable with spoiled_food on every raw, cooked, dried and seed item.
  ...Object.fromEntries(
    Object.entries(VEGGIE_PERISH_TIMES).map(([id, perishTime]) => [id, { perishTime, replacement: 'spoiled_food' }]),
  ),
};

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

/** The supported prefab branches install edible on the food inst, as in Lua. */
export function configureFoodEntity(entity: ItemEntity): void {
  configureVeggieEntity(entity);
  configureSeedEntity(entity);
  const product = COOKABLE_PRODUCTS[entity.prefab];
  if (product !== undefined && !entity.components.cookable) {
    // The product is SpawnPrefab'd in the item's world; ACTIONS.COOK gives it to the cook.
    addComponent(entity, 'cookable', Cookable<ItemEntity>, prefab =>
      spawnWorldItem(entity, { itemId: prefab, count: 1 }),
    ).product = product;
  }
  const recipe = Object.hasOwn(foods, entity.prefab) ? foods[entity.prefab as PreparedFoodId] : undefined;
  if (recipe) {
    entity.addTag('preparedfood');
    for (const tag of recipe.tags ?? []) {
      entity.addTag(tag);
    }
  }
  const values = FOOD_EFFECTS[entity.prefab];
  if (!values) {
    return;
  }
  if (!entity.components.edible) {
    const perishable = entity.components.perishable;
    const edible = addComponent(entity, 'edible', Edible, () =>
      perishable.perishtime.value === undefined ? undefined : perishable.stage.value,
    );
    edible.healthvalue = values.health;
    edible.hungervalue = values.hunger;
    edible.sanityvalue = values.sanity;
    edible.foodtype = values.foodtype ?? 'VEGGIE';
    edible.secondaryfoodtype = recipe?.secondaryfoodtype;
  }
}

/** Read the food's existing edible component, including its current perish stage. */
export function getFoodEffects(entity: Pick<ItemEntity, 'components'>): FoodEffects | undefined {
  const edible = entity.components.edible;
  return edible && { health: edible.GetHealth(), hunger: edible.GetHunger(), sanity: edible.GetSanity() };
}
