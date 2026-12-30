import type { ItemEntity } from '@dontstarve-web/inventory';
import { Edible } from '../../componets/src/edible';
import { Fuel } from '../../componets/src/fuel';
import { PERISH_FAST } from '../../componets/src/perishable';
import { bindBurnableItem } from './burnableItems';
import { addComponent } from './components';
import { HEALING_TINY, TINY_FUEL, type FoodPerish } from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { AddHauntableCustomReaction, MakeHauntableLaunchAndPerish } from './standardcomponents';
import { morphHauntedItem } from './hauntedItem';

export const PETALS_ID = 'petals';
export const PETALS_PERISH: FoodPerish = { perishTime: PERISH_FAST, replacement: 'spoiled_food' };

/** tuning.lua HAUNT_CHANCE_HALF and HAUNT_SMALL. */
const HAUNT_CHANCE_HALF = 0.5;
const HAUNT_SMALL = 3;

/** Lua 14-56: `local function OnHaunt`. */
function OnHaunt(inst: ItemEntity, haunter: object): boolean {
  // Lua 15-17
  if (Math.random() > HAUNT_CHANCE_HALF) {
    return false;
  }
  // Lua 19-52
  morphHauntedItem(inst, 'petals_evil', haunter);
  // Lua 54-55
  inst.components.hauntable!.SetHauntValueForHaunt(HAUNT_SMALL);
  return true;
}

/**
 * Lua 58-136: `local function fn`. The ground art catalog holds its bank, build, clip and floater where it has art; the
 * item spec and tradable.ts add stackable, inspectable, inventoryitem and tradable.
 */
function fn(inst: ItemEntity): void {
  // Lua 73
  inst.addTag('cattoy');
  // Lua 74
  inst.addTag('vasedecoration');
  // Lua 76
  inst.addTag('dryable');
  // Lua 86-89
  const edible = addComponent(inst, 'edible', Edible);
  edible.foodtype = 'VEGGIE';
  edible.healthvalue = HEALING_TINY;
  edible.hungervalue = 0;
  // Lua 92-93
  addComponent(inst, 'fuel', Fuel).fuelvalue = TINY_FUEL;
  // Lua 102-105
  inst.components.perishable.SetPerishTime(PETALS_PERISH.perishTime);
  inst.components.perishable.StartPerishing();
  inst.components.perishable.onperishreplacement = PETALS_PERISH.replacement;
  // Not ported (Lua 115-119): the upgrader (UPGRADETYPES.GRAVESTONE) and vasedecoration components.
  //   local upgrader = inst:AddComponent("upgrader")
  //   upgrader.upgradetype = UPGRADETYPES.GRAVESTONE
  //   inst:AddComponent("vasedecoration")
  // Not ported (Lua 124): the snowmandecor component; there are no snowmen.
  //   inst:AddComponent("snowmandecor")
  // Not ported (Lua 126-130): the dryable component; there are no drying racks.
  //   inst:AddComponent("dryable")
  //   inst.components.dryable:SetProduct("petals_dried")
  //   inst.components.dryable:SetDryTime(TUNING.DRY_FAST)
  //   inst.components.dryable:SetBuildFile("meat_rack_food_petals")
  //   inst.components.dryable:SetDriedBuildFile("meat_rack_food_petals")
  // Lua 132
  MakeHauntableLaunchAndPerish(inst);
  // Lua 133
  AddHauntableCustomReaction(inst, (_inst, haunter) => OnHaunt(inst, haunter), false, true, false);
}

export function petalsPrefabs(world: ItemPrefabWorld): Record<typeof PETALS_ID, ItemPrefabDefinition> {
  return {
    [PETALS_ID]: constructedItemPrefab(PETALS_ID, world, fn, inst => bindBurnableItem(inst, world)),
  };
}
