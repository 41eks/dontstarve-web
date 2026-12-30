import type { ItemEntity } from '@dontstarve-web/inventory';
import { Edible } from '../../componets/src/edible';
import { Fuel } from '../../componets/src/fuel';
import { PERISH_FAST } from '../../componets/src/perishable';
import { bindBurnableItem } from './burnableItems';
import { addComponent } from './components';
import { HEALING_TINY, TINY_FUEL, type FoodPerish } from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunchAndIgnite } from './standardcomponents';

export const TILLWEED_ID = 'tillweed';
export const TILLWEED_PERISH: FoodPerish = { perishTime: PERISH_FAST, replacement: 'spoiled_food' };

/**
 * Lua 13-71: `local function fn`. The ground art catalog holds its bank, build, clip and floater where it has art; the
 * item spec and tradable.ts add stackable, inspectable, inventoryitem and tradable.
 */
function fn(inst: ItemEntity): void {
  // Lua 26
  inst.addTag('cattoy');
  // Lua 28
  inst.addTag('dryable');
  // Lua 43-46
  const edible = addComponent(inst, 'edible', Edible);
  edible.foodtype = 'VEGGIE';
  edible.healthvalue = HEALING_TINY;
  edible.hungervalue = 0;
  // Lua 51-52
  addComponent(inst, 'fuel', Fuel).fuelvalue = TINY_FUEL;
  // Lua 54-57
  inst.components.perishable.SetPerishTime(TILLWEED_PERISH.perishTime);
  inst.components.perishable.StartPerishing();
  inst.components.perishable.onperishreplacement = TILLWEED_PERISH.replacement;
  // Not ported (Lua 59-63): the dryable component; there are no drying racks.
  //   inst:AddComponent("dryable")
  //   inst.components.dryable:SetProduct("tillweed_dried")
  //   inst.components.dryable:SetDryTime(TUNING.DRY_FAST)
  //   inst.components.dryable:SetBuildFile("meat_rack_food_petals")
  //   inst.components.dryable:SetDriedBuildFile("meat_rack_food_petals")
  // Lua 68
  MakeHauntableLaunchAndIgnite(inst);
}

export function tillweedPrefabs(world: ItemPrefabWorld): Record<typeof TILLWEED_ID, ItemPrefabDefinition> {
  return {
    [TILLWEED_ID]: constructedItemPrefab(TILLWEED_ID, world, fn, inst => bindBurnableItem(inst, world)),
  };
}
