import type { ItemEntity } from '@dontstarve-web/inventory';
import { Edible } from '../../componets/src/edible';
import { PERISH_FAST } from '../../componets/src/perishable';
import { addComponent } from './components';
import { CALORIES_SMALL, HEALING_SMALL, SANITY_SMALL, type FoodPerish } from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunch } from './standardcomponents';

export const GOATMILK_ID = 'goatmilk';
export const GOATMILK_PERISH: FoodPerish = { perishTime: PERISH_FAST, replacement: 'spoiled_food' };

/**
 * Lua 11-58: `local function fn`. The ground art catalog holds its bank, build, clip and floater where it has art; the
 * item spec and tradable.ts add stackable, inspectable, inventoryitem and tradable.
 */
function fn(inst: ItemEntity): void {
  // Lua 24
  inst.addTag('catfood');
  // Lua 25
  inst.addTag('fooddrink');
  // Lua 35-38
  const edible = addComponent(inst, 'edible', Edible);
  edible.healthvalue = HEALING_SMALL;
  edible.hungervalue = CALORIES_SMALL;
  edible.sanityvalue = SANITY_SMALL;
  // Not ported (Lua 39): inst.components.edible.chargevalue = TUNING.WX78_CHARGE_SMALL; there is no WX-78.
  // Lua 43-46
  inst.components.perishable.SetPerishTime(GOATMILK_PERISH.perishTime);
  inst.components.perishable.StartPerishing();
  inst.components.perishable.onperishreplacement = GOATMILK_PERISH.replacement;
  // Lua 55
  MakeHauntableLaunch(inst);
}

export function goatmilkPrefabs(world: ItemPrefabWorld): Record<typeof GOATMILK_ID, ItemPrefabDefinition> {
  return {
    [GOATMILK_ID]: constructedItemPrefab(GOATMILK_ID, world, fn),
  };
}
