import type { ItemEntity } from '@dontstarve-web/inventory';
import { Edible } from '../../componets/src/edible';
import { PERISH_SLOW } from '../../componets/src/perishable';
import { addComponent } from './components';
import {
  CALORIES_HUGE,
  CALORIES_SUPERHUGE,
  type FoodPerish,
  HEALING_SMALL,
  SANITY_SUPERTINY,
  SANITY_TINY,
} from './foodTuning';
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

/** Lua 7-12: `local foodinfo`, by prefab. Not ported: its floaters, for the items have no ground art yet. */
const foodinfo: Readonly<Record<string, FoodInfo>> = {
  yotp_food1: {
    food: 'MEAT',
    hunger: CALORIES_SUPERHUGE,
    health: HEALING_SMALL * 4,
    sanity: SANITY_TINY,
    perishtime: PERISH_SLOW,
  },
  yotp_food2: { food: 'HORRIBLE', hunger: CALORIES_SUPERHUGE, health: 0, sanity: 0 },
  yotp_food3: {
    food: 'MEAT',
    hunger: CALORIES_HUGE,
    health: HEALING_SMALL * 2,
    sanity: SANITY_SUPERTINY,
    perishtime: PERISH_SLOW,
  },
};

export const YOTP_FOOD_PERISH: Readonly<Record<string, FoodPerish>> = Object.fromEntries(
  Object.entries(foodinfo).flatMap(([id, { perishtime }]) =>
    perishtime === undefined ? [] : [[id, { perishTime: perishtime, replacement: 'spoiled_food' }]],
  ),
);

/** Lua 17-89: MakeFood's `local function fn`. The item spec and tradable.ts add the inventory components. */
function fn(inst: ItemEntity, data: FoodInfo): void {
  // Lua 38
  inst.addTag('pre-preparedfood');
  // Lua 58-64. Not ported: temperaturedelta and temperatureduration, both 0.
  const edible = addComponent(inst, 'edible', Edible);
  edible.foodtype = data.food;
  edible.hungervalue = data.hunger;
  edible.healthvalue = data.health;
  edible.sanityvalue = data.sanity;
  // Lua 66-71
  if (data.perishtime !== undefined && data.perishtime > 0) {
    inst.components.perishable.SetPerishTime(data.perishtime);
    inst.components.perishable.StartPerishing();
    inst.components.perishable.onperishreplacement = 'spoiled_food';
  }
  // Lua 86
  MakeHauntableLaunch(inst);
}

export function yotpFoodPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  return Object.fromEntries(
    Object.entries(foodinfo).map(([id, data]) => [id, constructedItemPrefab(id, world, inst => fn(inst, data))]),
  );
}
