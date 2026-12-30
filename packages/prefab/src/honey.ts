import type { ItemEntity } from '@dontstarve-web/inventory';
import { Edible } from '../../componets/src/edible';
import { addComponent } from './components';
import { CALORIES_TINY, HEALING_SMALL, PERISH_SUPERSLOW, type FoodPerish } from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunchAndPerish } from './standardcomponents';

export const HONEY_ID = 'honey';
export const HONEY_PERISH: FoodPerish = { perishTime: PERISH_SUPERSLOW, replacement: 'spoiled_food' };

/**
 * Lua 11-55: `local function fn`. The ground art catalog holds its bank, build, clip and floater where it has art; the
 * item spec and tradable.ts add stackable, inspectable, inventoryitem and tradable.
 */
function fn(inst: ItemEntity): void {
  // Lua 24
  inst.addTag('honeyed');
  // Lua 34-36
  const edible = addComponent(inst, 'edible', Edible);
  edible.healthvalue = HEALING_SMALL;
  edible.hungervalue = CALORIES_TINY;
  // Lua 45-48
  inst.components.perishable.SetPerishTime(HONEY_PERISH.perishTime);
  inst.components.perishable.StartPerishing();
  inst.components.perishable.onperishreplacement = HONEY_PERISH.replacement;
  // Lua 52
  MakeHauntableLaunchAndPerish(inst);
}

export function honeyPrefabs(world: ItemPrefabWorld): Record<typeof HONEY_ID, ItemPrefabDefinition> {
  return {
    [HONEY_ID]: constructedItemPrefab(HONEY_ID, world, fn),
  };
}
