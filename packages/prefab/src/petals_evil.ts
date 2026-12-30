import type { ItemEntity } from '@dontstarve-web/inventory';
import { Edible } from '../../componets/src/edible';
import { Fuel } from '../../componets/src/fuel';
import { PERISH_FAST } from '../../componets/src/perishable';
import { bindBurnableItem } from './burnableItems';
import { addComponent } from './components';
import { SANITY_TINY, TINY_FUEL, type FoodPerish } from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunchAndPerish } from './standardcomponents';
import { OnSpawnedFromHaunt } from './hauntedItem';

export const PETALS_EVIL_ID = 'petals_evil';
export const PETALS_EVIL_PERISH: FoodPerish = { perishTime: PERISH_FAST, replacement: 'spoiled_food' };

/**
 * Lua 17-81: `local function fn`. The ground art catalog holds its bank, build, clip and floater where it has art; the
 * item spec and tradable.ts add stackable, inspectable, inventoryitem and tradable.
 */
function fn(inst: ItemEntity): void {
  // Lua 35
  inst.addTag('dryable');
  // Lua 58-62
  const edible = addComponent(inst, 'edible', Edible);
  edible.foodtype = 'VEGGIE';
  edible.healthvalue = 0;
  edible.hungervalue = 0;
  edible.sanityvalue = -SANITY_TINY;
  // Lua 50-51
  addComponent(inst, 'fuel', Fuel).fuelvalue = TINY_FUEL;
  // Lua 64-67
  inst.components.perishable.SetPerishTime(PETALS_EVIL_PERISH.perishTime);
  inst.components.perishable.StartPerishing();
  inst.components.perishable.onperishreplacement = PETALS_EVIL_PERISH.replacement;
  // Not ported (Lua 69): the snowmandecor component; there are no snowmen.
  //   inst:AddComponent("snowmandecor")
  // Not ported (Lua 71-75): the dryable component; there are no drying racks.
  //   inst:AddComponent("dryable")
  //   inst.components.dryable:SetProduct("petals_evil_dried")
  //   inst.components.dryable:SetDryTime(TUNING.DRY_FAST)
  //   inst.components.dryable:SetBuildFile("meat_rack_food_petals")
  //   inst.components.dryable:SetDriedBuildFile("meat_rack_food_petals")
  // Lua 77
  MakeHauntableLaunchAndPerish(inst);
  // Lua 78
  inst.ListenForEvent('spawnedfromhaunt', (_inst, data) => OnSpawnedFromHaunt(inst, data));
}

export function petalsEvilPrefabs(world: ItemPrefabWorld): Record<typeof PETALS_EVIL_ID, ItemPrefabDefinition> {
  return {
    [PETALS_EVIL_ID]: constructedItemPrefab(PETALS_EVIL_ID, world, fn, inst => bindBurnableItem(inst, world)),
  };
}
