import type { ItemEntity } from '@dontstarve-web/inventory';
import { Edible } from '../../componets/src/edible';
import { PERISH_MED } from '../../componets/src/perishable';
import { addComponent } from './components';
import { CALORIES_SMALL, HEALING_MEDSMALL, SANITY_MEDLARGE, type FoodPerish } from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunchAndPerish } from './standardcomponents';

export const MILKYWHITES_ID = 'milkywhites';
export const MILKYWHITES_PERISH: FoodPerish = { perishTime: PERISH_MED, replacement: 'spoiled_food' };

/**
 * Lua 9-53: `local function fn`. The ground art catalog holds its bank, build, clip and floater where it has art; the
 * item spec and tradable.ts add stackable, inspectable, inventoryitem and tradable.
 */
function fn(inst: ItemEntity): void {
  // Lua 24
  inst.addTag('catfood');
  // Lua 31-34
  const edible = addComponent(inst, 'edible', Edible);
  edible.healthvalue = HEALING_MEDSMALL;
  edible.hungervalue = CALORIES_SMALL;
  edible.sanityvalue = -SANITY_MEDLARGE;
  // Lua 40-43
  inst.components.perishable.SetPerishTime(MILKYWHITES_PERISH.perishTime);
  inst.components.perishable.StartPerishing();
  inst.components.perishable.onperishreplacement = MILKYWHITES_PERISH.replacement;
  // Lua 50
  MakeHauntableLaunchAndPerish(inst);
}

export function milkywhitesPrefabs(world: ItemPrefabWorld): Record<typeof MILKYWHITES_ID, ItemPrefabDefinition> {
  return {
    [MILKYWHITES_ID]: constructedItemPrefab(MILKYWHITES_ID, world, fn),
  };
}
