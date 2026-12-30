import type { ItemEntity } from '@dontstarve-web/inventory';
import { Edible } from '../../componets/src/edible';
import { addComponent } from './components';
import { CALORIES_SMALL, HEALING_SMALL, PERISH_TWO_DAY, SANITY_TINY, type FoodPerish } from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunchAndPerish } from './standardcomponents';

export const CUTLICHEN_ID = 'cutlichen';
export const CUTLICHEN_PERISH: FoodPerish = { perishTime: PERISH_TWO_DAY, replacement: 'spoiled_food' };

/**
 * Lua 6-52: `local function fn`. The ground art catalog holds its bank, build, clip and floater where it has art; the
 * item spec and tradable.ts add stackable, inspectable, inventoryitem and tradable.
 */
function fn(inst: ItemEntity): void {
  // Lua 38-42
  const edible = addComponent(inst, 'edible', Edible);
  edible.foodtype = 'VEGGIE';
  edible.healthvalue = HEALING_SMALL;
  edible.hungervalue = CALORIES_SMALL;
  edible.sanityvalue = -SANITY_TINY;
  // Lua 44-47
  inst.components.perishable.SetPerishTime(CUTLICHEN_PERISH.perishTime);
  inst.components.perishable.StartPerishing();
  inst.components.perishable.onperishreplacement = CUTLICHEN_PERISH.replacement;
  // Lua 49
  MakeHauntableLaunchAndPerish(inst);
}

export function cutlichenPrefabs(world: ItemPrefabWorld): Record<typeof CUTLICHEN_ID, ItemPrefabDefinition> {
  return {
    [CUTLICHEN_ID]: constructedItemPrefab(CUTLICHEN_ID, world, fn),
  };
}
