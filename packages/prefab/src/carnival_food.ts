import type { ItemEntity } from '@dontstarve-web/inventory';
import { Edible } from '../../componets/src/edible';
import { PERISH_SUPERFAST } from '../../componets/src/perishable';
import { bindBurnableItem } from './burnableItems';
import { addComponent } from './components';
import { CALORIES_TINY, type FoodPerish, SANITY_TINY } from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunch } from './standardcomponents';

export const CORNTEA_ID = 'carnivalfood_corntea';
export const CORNTEA_PERISH: FoodPerish = { perishTime: PERISH_SUPERFAST, replacement: 'spoiled_food' };

/** Lua 8-71: MakeFood's `local function fn` with food_defs' only entry (Lua 4). */
function fn(inst: ItemEntity): void {
  // Lua 23-28
  inst.addTag('fooddrink');
  inst.addTag('pre-preparedfood');
  // Lua 43-47
  const edible = addComponent(inst, 'edible', Edible);
  edible.foodtype = 'VEGGIE';
  edible.hungervalue = CALORIES_TINY;
  edible.healthvalue = 0;
  edible.sanityvalue = SANITY_TINY;
  // Not ported (Lua 48-49): the food's temperature.
  //   inst.components.edible.temperaturedelta = def.temperature or 0
  //   inst.components.edible.temperatureduration = def.temperatureduration or 0
  // Lua 51-56
  inst.components.perishable.SetPerishTime(CORNTEA_PERISH.perishTime);
  inst.components.perishable.StartPerishing();
  inst.components.perishable.onperishreplacement = CORNTEA_PERISH.replacement;
  // Lua 68
  MakeHauntableLaunch(inst);
}

export function carnivalFoodPrefabs(world: ItemPrefabWorld): Record<typeof CORNTEA_ID, ItemPrefabDefinition> {
  // Lua 65-66
  return { [CORNTEA_ID]: constructedItemPrefab(CORNTEA_ID, world, fn, inst => bindBurnableItem(inst, world)) };
}
