import type { ItemEntity } from '@dontstarve-web/inventory';
import { Cookable } from '../../componets/src/cookable';
import { Edible } from '../../componets/src/edible';
import { PERISH_FAST, PERISH_SLOW } from '../../componets/src/perishable';
import { addComponent } from './components';
import { CALORIES_HUGE, CALORIES_LARGE, type FoodPerish, HEALING_LARGE, HEALING_MEDLARGE } from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunchAndPerish } from './standardcomponents';

export const TRUNK_PERISH: FoodPerish = { perishTime: PERISH_FAST, replacement: 'spoiled_food' };
export const TRUNK_COOKED_PERISH: FoodPerish = { perishTime: PERISH_SLOW, replacement: 'spoiled_food' };

/** Lua 12-63: `local function create_common`. The item spec and tradable.ts add the inventory components. */
function create_common(inst: ItemEntity, cookable?: boolean): Edible {
  // Lua 26-29
  if (cookable) {
    inst.addTag('cookable');
  }
  // Lua 48-50. Not ported (Lua 49): ismeat, which no Lua reads.
  const edible = addComponent(inst, 'edible', Edible);
  edible.foodtype = 'MEAT';
  // Lua 52-55
  if (cookable) {
    addComponent(inst, 'cookable', Cookable<ItemEntity>).product = 'trunk_cooked';
  }
  // Lua 57-58
  inst.components.perishable.onperishreplacement = TRUNK_PERISH.replacement;
  // Lua 60
  MakeHauntableLaunchAndPerish(inst);
  return edible;
}

/** Lua 65-81: `local function create_summer`; create_winter (Lua 83-99) differs only in its clip. */
function create_summer(inst: ItemEntity): void {
  const edible = create_common(inst, true);
  // Lua 74-75
  edible.healthvalue = HEALING_MEDLARGE;
  edible.hungervalue = CALORIES_LARGE;
  // Lua 77-78
  inst.components.perishable.SetPerishTime(TRUNK_PERISH.perishTime);
  inst.components.perishable.StartPerishing();
}

/** Lua 101-117: `local function create_cooked`; tradable.ts sets its gold (Lua 108). */
function create_cooked(inst: ItemEntity): void {
  const edible = create_common(inst);
  // Lua 110-114
  edible.healthvalue = HEALING_LARGE;
  edible.hungervalue = CALORIES_HUGE;
  inst.components.perishable.SetPerishTime(TRUNK_COOKED_PERISH.perishTime);
  inst.components.perishable.StartPerishing();
}

/** Lua 119-121. */
export function trunkPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  return {
    trunk_summer: constructedItemPrefab('trunk_summer', world, create_summer),
    trunk_winter: constructedItemPrefab('trunk_winter', world, create_summer),
    trunk_cooked: constructedItemPrefab('trunk_cooked', world, create_cooked),
  };
}
