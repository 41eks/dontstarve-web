import type { ItemEntity } from '@dontstarve-web/inventory';
import { Edible } from '../../componets/src/edible';
import { PERISH_MED } from '../../componets/src/perishable';
import { addComponent } from './components';
import { CALORIES_SMALL, HEALING_LARGE, SANITY_MED, type FoodPerish } from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunch } from './standardcomponents';

export const ROYAL_JELLY_ID = 'royal_jelly';
export const ROYAL_JELLY_PERISH: FoodPerish = { perishTime: PERISH_MED, replacement: 'spoiled_food' };

/**
 * Lua 11-55: `local function fn`. The ground art catalog holds its bank, build, clip and floater where it has art; the
 * item spec and tradable.ts add stackable, inspectable, inventoryitem and tradable.
 */
function fn(inst: ItemEntity): void {
  // Lua 24
  inst.addTag('honeyed');
  // Lua 34-37
  const edible = addComponent(inst, 'edible', Edible);
  edible.healthvalue = HEALING_LARGE;
  edible.hungervalue = CALORIES_SMALL;
  edible.sanityvalue = SANITY_MED;
  // Lua 42-45
  inst.components.perishable.SetPerishTime(ROYAL_JELLY_PERISH.perishTime);
  inst.components.perishable.StartPerishing();
  inst.components.perishable.onperishreplacement = ROYAL_JELLY_PERISH.replacement;
  // Lua 52
  MakeHauntableLaunch(inst);
}

export function royalJellyPrefabs(world: ItemPrefabWorld): Record<typeof ROYAL_JELLY_ID, ItemPrefabDefinition> {
  return {
    [ROYAL_JELLY_ID]: constructedItemPrefab(ROYAL_JELLY_ID, world, fn),
  };
}
