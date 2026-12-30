import { addComponent } from './components';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { Edible } from '../../componets/src/edible';
import { Cookable } from '../../componets/src/cookable';
import { COOKABLE_PRODUCTS } from './cookableItems';
import { PERISH_FAST, PERISH_SUPERFAST } from '../../componets/src/perishable';
import { foods, type PreparedFoodId } from '../../componets/src/preparedfoods';
import { SEEDS_PERISH, configureSeedEntity } from './seeds';
import { TRUNK_COOKED_PERISH, TRUNK_PERISH } from './trunk';
import { BOATPATCH_KELP_PERISH } from './boatpatch';
import { CORNTEA_PERISH } from './carnival_food';
import { CUTLICHEN_PERISH } from './cutlichen';
import { BIRD_EGG_COOKED_PERISH, BIRD_EGG_PERISH } from './egg';
import { FOLIAGE_PERISH } from './foliage';
import { FORGETMELOTS_PERISH } from './forgetmelots';
import { FROGLEGS_COOKED_PERISH, FROGLEGS_PERISH } from './froglegs';
import { GOATMILK_PERISH } from './goatmilk';
import { HAMBAT_PERISH } from './hambat';
import { HONEY_PERISH } from './honey';
import { MILKYWHITES_PERISH } from './milkywhites';
import { MOON_CAP_PERISH } from './moon_mushroom';
import { MOONGLASS_CHARGED_PERISH } from './moonglass';
import { PETALS_PERISH } from './petals';
import { PETALS_EVIL_PERISH } from './petals_evil';
import { ROYAL_JELLY_PERISH } from './royal_jelly';
import { SUCCULENT_PICKED_PERISH } from './succulent_plant';
import { TILLWEED_PERISH } from './tillweed';
import { WORMLIGHT_PERISH } from './wormlight';
import { MEAT_PERISH } from './meats';
import { MUSHROOM_PERISH } from './mushrooms';
import { YOTP_FOOD_PERISH } from './yotp_food';
import { YOTR_FOOD_PERISH } from './yotr_food';
import { MOONBUTTERFLY_PERISH_TIME } from './moonbutterflyTuning';
import { BUTTERFLY_PERISH_TIME } from './butterfly';
import { BIRD_IDS, BIRD_PERISH_TIME } from './birds';
import { configureVeggieEntity, VEGGIE_FOOD_EFFECTS, VEGGIE_PERISH_TIMES } from './veggies';

export const BANANAJUICE_ID = 'bananajuice';

export interface FoodEffects {
  readonly health: number;
  readonly hunger: number;
  readonly sanity: number;
  readonly foodDrink?: boolean;
}

/** Source prefab declarations used to configure each food's edible component; foodtype defaults to VEGGIE. */
export const FOOD_EFFECTS: Readonly<
  Record<string, FoodEffects & { readonly foodtype?: string; readonly secondaryfoodtype?: string }>
> = {
  butterflywings: { health: 8, hunger: 9.375, sanity: 0 },
  butter: { health: 40, hunger: 25, sanity: 0, foodtype: 'GENERIC' },
  // lightbulb.lua: HEALING_TINY, zero hunger, default zero sanity, VEGGIE.
  rock_avocado_fruit_ripe: { health: 1, hunger: 12.5, sanity: 0 },
  rock_avocado_fruit_ripe_cooked: { health: 3, hunger: 12.5, sanity: 0 },
  lightbulb: { health: 1, hunger: 0, sanity: 0 },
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
  // prefabs/moontree_blossom.lua: HEALING_TINY, no hunger, VEGGIE.
  moon_tree_blossom: { health: 1, hunger: 0, sanity: 0 },
  // prefabs/cactus.lua cactusflowerfn: HEALING_MEDSMALL, CALORIES_SMALL, SANITY_TINY, VEGGIE.
  cactus_flower: { health: 8, hunger: 12.5, sanity: 5 },
  // prefabs/moonbutterflywings.lua: HEALING_MEDSMALL, CALORIES_TINY, SANITY_MED.
  moonbutterflywings: { health: 8, hunger: 9.375, sanity: 15 },
  // prefabs/pondfish.lua pondfish_data: HEALING_TINY, CALORIES_SMALL, no sanity, MEAT.
  pondfish: { health: 1, hunger: 12.5, sanity: 0, foodtype: 'MEAT' },
};

/** SetPerishTime, StartPerishing and spoiled_food replacement from the owning prefab file. */
export const PERISHABLE_FOODS: Readonly<
  Record<string, { readonly perishTime: number; readonly replacement?: string }>
> = {
  // The foods whose modules port their fn, which sets the same; a saved time is bounded by it.
  boatpatch_kelp: BOATPATCH_KELP_PERISH,
  carnivalfood_corntea: CORNTEA_PERISH,
  cutlichen: CUTLICHEN_PERISH,
  bird_egg: BIRD_EGG_PERISH,
  bird_egg_cooked: BIRD_EGG_COOKED_PERISH,
  foliage: FOLIAGE_PERISH,
  forgetmelots: FORGETMELOTS_PERISH,
  froglegs: FROGLEGS_PERISH,
  froglegs_cooked: FROGLEGS_COOKED_PERISH,
  goatmilk: GOATMILK_PERISH,
  hambat: HAMBAT_PERISH,
  honey: HONEY_PERISH,
  milkywhites: MILKYWHITES_PERISH,
  moon_cap: MOON_CAP_PERISH,
  moon_cap_cooked: MOON_CAP_PERISH,
  moonglass_charged: MOONGLASS_CHARGED_PERISH,
  petals: PETALS_PERISH,
  petals_evil: PETALS_EVIL_PERISH,
  royal_jelly: ROYAL_JELLY_PERISH,
  succulent_picked: SUCCULENT_PICKED_PERISH,
  tillweed: TILLWEED_PERISH,
  wormlight: WORMLIGHT_PERISH,
  trunk_summer: TRUNK_PERISH,
  trunk_winter: TRUNK_PERISH,
  trunk_cooked: TRUNK_COOKED_PERISH,
  ...MEAT_PERISH,
  ...MUSHROOM_PERISH,
  ...SEEDS_PERISH,
  ...YOTP_FOOD_PERISH,
  ...YOTR_FOOD_PERISH,
  butterfly: { perishTime: BUTTERFLY_PERISH_TIME },
  butterflywings: { perishTime: PERISH_FAST, replacement: 'spoiled_food' },
  butter: { perishTime: 40 * 480, replacement: 'spoiled_food' },
  rock_avocado_fruit_ripe: { perishTime: PERISH_SUPERFAST, replacement: 'spoiled_food' },
  rock_avocado_fruit_ripe_cooked: { perishTime: 2 * 480, replacement: 'spoiled_food' },
  lightbulb: { perishTime: PERISH_FAST, replacement: 'spoiled_food' },
  // prefabs/moontree_blossom.lua: PERISH_FAST, spoiled_food.
  moon_tree_blossom: { perishTime: PERISH_FAST, replacement: 'spoiled_food' },
  // prefabs/cactus.lua cactusflowerfn: PERISH_SUPERFAST, spoiled_food.
  cactus_flower: { perishTime: PERISH_SUPERFAST, replacement: 'spoiled_food' },
  // prefabs/moonbutterflywings.lua: PERISH_FAST, spoiled_food.
  moonbutterflywings: { perishTime: PERISH_FAST, replacement: 'spoiled_food' },
  // prefabs/pondfish.lua pondfish_data: PERISH_SUPERFAST into fishmeat_small.
  pondfish: { perishTime: PERISH_SUPERFAST, replacement: 'fishmeat_small' },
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

/** The supported prefab branches install edible on the food inst, as in Lua. */
export function configureFoodEntity(entity: ItemEntity): void {
  configureVeggieEntity(entity);
  configureSeedEntity(entity);
  const product = COOKABLE_PRODUCTS[entity.prefab];
  if (product !== undefined && !entity.components.cookable) {
    // The product is SpawnPrefab'd in the item's world; ACTIONS.COOK gives it to the cook.
    addComponent(entity, 'cookable', Cookable<ItemEntity>).product = product;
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
    const edible = addComponent(entity, 'edible', Edible);
    edible.healthvalue = values.health;
    edible.hungervalue = values.hunger;
    edible.sanityvalue = values.sanity;
    edible.foodtype = values.foodtype ?? 'VEGGIE';
    edible.secondaryfoodtype = values.secondaryfoodtype ?? recipe?.secondaryfoodtype;
    if (recipe?.oneatenfn) {
      // preparedfoods.lua 122-124
      edible.SetOnEatenFn(recipe.oneatenfn);
    }
  }
}

/** Read the food's existing edible component, including its current perish stage. */
export function getFoodEffects(entity: Pick<ItemEntity, 'components'>): FoodEffects | undefined {
  const edible = entity.components.edible;
  return edible && { health: edible.GetHealth(), hunger: edible.GetHunger(), sanity: edible.GetSanity() };
}
