import type { ItemEntity } from '@dontstarve-web/inventory';
import { Edible } from '../../componets/src/edible';
import { PERISH_SLOW } from '../../componets/src/perishable';
import { addComponent } from './components';
import { CALORIES_HUGE, type FoodPerish, HEALING_HUGE, SANITY_LARGE } from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunch } from './standardcomponents';

interface FoodInfo {
  readonly food: string;
  readonly hunger: number;
  readonly health: number;
  readonly sanity: number;
  readonly perishtime?: number;
}

/** Lua 6-40: `local foodinfo`, by prefab. Not ported: its floaters, for the items have no ground art yet. */
const foodinfo: Readonly<Record<string, FoodInfo>> = {
  yotr_food1: {
    food: 'GOODIES',
    hunger: CALORIES_HUGE,
    health: HEALING_HUGE / 4,
    sanity: SANITY_LARGE / 4,
    perishtime: PERISH_SLOW,
  },
  yotr_food2: {
    food: 'GOODIES',
    hunger: CALORIES_HUGE / 4,
    health: HEALING_HUGE,
    sanity: SANITY_LARGE / 4,
    perishtime: PERISH_SLOW,
  },
  yotr_food3: {
    food: 'GOODIES',
    hunger: CALORIES_HUGE / 4,
    health: HEALING_HUGE / 4,
    sanity: SANITY_LARGE,
    perishtime: PERISH_SLOW,
  },
  yotr_food4: {
    food: 'GOODIES',
    hunger: CALORIES_HUGE / 2,
    health: HEALING_HUGE / 2,
    sanity: SANITY_LARGE / 2,
    perishtime: PERISH_SLOW,
  },
};

export const YOTR_FOOD_PERISH: Readonly<Record<string, FoodPerish>> = Object.fromEntries(
  Object.entries(foodinfo).flatMap(([id, { perishtime }]) =>
    perishtime === undefined ? [] : [[id, { perishTime: perishtime, replacement: 'spoiled_food' }]],
  ),
);

/** Lua 45-117: MakeFood's `local function fn`. The item spec and tradable.ts add the inventory components. */
function fn(inst: ItemEntity, data: FoodInfo): void {
  // Lua 66
  inst.addTag('pre-preparedfood');
  // Lua 86-92. Not ported: temperaturedelta and temperatureduration, both 0.
  const edible = addComponent(inst, 'edible', Edible);
  edible.foodtype = data.food;
  edible.hungervalue = data.hunger;
  edible.healthvalue = data.health;
  edible.sanityvalue = data.sanity;
  // Lua 94-99
  if (data.perishtime !== undefined && data.perishtime > 0) {
    inst.components.perishable.SetPerishTime(data.perishtime);
    inst.components.perishable.StartPerishing();
    inst.components.perishable.onperishreplacement = 'spoiled_food';
  }
  // Lua 114
  MakeHauntableLaunch(inst);
}

export function yotrFoodPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  return Object.fromEntries(
    Object.entries(foodinfo).map(([id, data]) => [id, constructedItemPrefab(id, world, inst => fn(inst, data))]),
  );
}
