import type { ItemEntity } from '@dontstarve-web/inventory';
import { Edible } from '../../componets/src/edible';
import { PERISH_FAST } from '../../componets/src/perishable';
import { addComponent } from './components';
import { CALORIES_LARGE, type FoodPerish, HEALING_MEDLARGE } from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunchAndPerish } from './standardcomponents';

export const TRUNK_PERISH: FoodPerish = { perishTime: PERISH_FAST, replacement: 'spoiled_food' };

/** Lua 12-63: `local function create_common`. The item spec and tradable.ts add the inventory components. */
function create_common(inst: ItemEntity, cookable?: boolean): Edible {
  // Lua 26-29
  if (cookable) {
    inst.addTag('cookable');
  }
  // Lua 48-50. Not ported (Lua 49): ismeat, which no Lua reads.
  const edible = addComponent(inst, 'edible', Edible);
  edible.foodtype = 'MEAT';
  // Not ported (Lua 52-55): the cookable component; its product, trunk_cooked, is not an item yet.
  //   inst.components.cookable.product = "trunk_cooked"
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

/** Lua 119-120. */
export function trunkPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  return {
    trunk_summer: constructedItemPrefab('trunk_summer', world, create_summer),
    trunk_winter: constructedItemPrefab('trunk_winter', world, create_summer),
  };
}

// Not ported: the functions below, as their scaffold gives them.

// /** Lua 101-117: `local function create_cooked`. `world` is TheWorld, a global in the Lua. */
// export function create_cooked(world: PrefabWorld): TrunkCookedInstance {
//   // Lua 102: local inst = create_common("cooked")
//   // State: unknown bind inst
//   // State: function call create_common("cooked") [Lua (anim, cookable): EntityScript]
//   let inst = create_common(world, 'cooked', undefined) as TrunkCookedInstance;
//   if (
//     // Lua 104: not TheWorld.ismastersim
//     // State: lua-retained read EntityScript.ismastersim: boolean
//     !TODO<boolean>(104)
//   ) {
//     // Lua 105: return inst
//     return inst;
//   }
//   // Lua 108: inst.components.tradable.goldvalue = TUNING.GOLD_VALUES.MEAT
//   // State: lua-retained write tradable.goldvalue: number
//   // State: constant TUNING.GOLD_VALUES.MEAT = 1
//   inst.components.tradable.goldvalue = 1;
//   // Lua 110: inst.components.edible.healthvalue = TUNING.HEALING_LARGE
//   // State: lua-retained write edible.healthvalue: number
//   // State: constant TUNING.HEALING_LARGE = 40
//   inst.components.edible.healthvalue = 40;
//   // Lua 111: inst.components.edible.hungervalue = TUNING.CALORIES_HUGE
//   // State: lua-retained write edible.hungervalue: number
//   // State: constant TUNING.CALORIES_HUGE = 75
//   inst.components.edible.hungervalue = 75;
//   // Lua 113: inst.components.perishable:SetPerishTime(TUNING.PERISH_SLOW)
//   // State: component call Perishable.SetPerishTime(number) → Perishable.SetPerishTime(time: number): void (packages/componets/src/perishable.ts)
//   // State: constant TUNING.PERISH_SLOW = 7200
//   inst.components.perishable.SetPerishTime(7200);
//   // Lua 114: inst.components.perishable:StartPerishing()
//   // State: component call Perishable.StartPerishing() → Perishable.StartPerishing(): void (packages/componets/src/perishable.ts)
//   inst.components.perishable.StartPerishing();
//   // Lua 116: return inst
//   return inst;
// }
