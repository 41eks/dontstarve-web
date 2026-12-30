import type { ItemEntity } from '@dontstarve-web/inventory';
import { Bait } from '../../componets/src/bait';
import { Edible } from '../../componets/src/edible';
import { PERISH_FAST } from '../../componets/src/perishable';
import { addComponent } from './components';
import { CALORIES_SMALL, type FoodPerish, SANITY_SMALL } from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunchAndPerish } from './standardcomponents';

export const FROGLEGS_PERISH: FoodPerish = { perishTime: PERISH_FAST, replacement: 'spoiled_food' };

/** Lua 11-82: `local function commonfn`. The item spec and tradable.ts add the inventory components. */
function commonfn(inst: ItemEntity, dryable?: boolean, cookable?: boolean): Edible {
  // Lua 26-38
  inst.addTag('smallmeat');
  inst.addTag('catfood');
  inst.addTag('rawmeat');
  if (dryable) {
    inst.addTag('dryable');
  }
  if (cookable) {
    inst.addTag('cookable');
  }
  // Lua 48-49
  const edible = addComponent(inst, 'edible', Edible);
  edible.foodtype = 'MEAT';
  // Lua 51-54
  inst.components.perishable.SetPerishTime(FROGLEGS_PERISH.perishTime);
  inst.components.perishable.StartPerishing();
  inst.components.perishable.onperishreplacement = FROGLEGS_PERISH.replacement;
  // Not ported (Lua 56-60): the dryable component; there are no drying racks.
  //   inst.components.dryable:SetProduct("smallmeat_dried")
  //   inst.components.dryable:SetDryTime(TUNING.DRY_FAST)
  // Not ported (Lua 62-65): the cookable component; its product, froglegs_cooked, is not an item yet.
  //   inst.components.cookable.product = "froglegs_cooked"
  // Lua 70
  addComponent(inst, 'bait', Bait);
  // Lua 76
  MakeHauntableLaunchAndPerish(inst);
  return edible;
}

/** Lua 84-97: `local function defaultfn`. */
function defaultfn(inst: ItemEntity): void {
  const edible = commonfn(inst, true, true);
  // Lua 91-94
  edible.healthvalue = 0;
  edible.hungervalue = CALORIES_SMALL;
  edible.sanityvalue = -SANITY_SMALL;
}

/** Lua 113. */
export function froglegsPrefabs(world: ItemPrefabWorld): Record<'froglegs', ItemPrefabDefinition> {
  return { froglegs: constructedItemPrefab('froglegs', world, defaultfn) };
}

// Not ported: the functions below, as their scaffold gives them.

// /** Lua 99-111: `local function cookedfn`. `world` is TheWorld, a global in the Lua. */
// export function cookedfn(world: PrefabWorld): FroglegsCookedInstance {
//   // Lua 100: local inst = commonfn("cooked")
//   // State: unknown bind inst
//   // State: function call commonfn("cooked") [Lua (anim, dryable, cookable): EntityScript]
//   let inst = commonfn(world, 'cooked', undefined, undefined) as FroglegsCookedInstance;
//   if (
//     // Lua 102: not TheWorld.ismastersim
//     // State: lua-retained read EntityScript.ismastersim: boolean
//     !TODO<boolean>(102)
//   ) {
//     // Lua 103: return inst
//     return inst;
//   }
//   // Lua 106: inst.components.edible.healthvalue = TUNING.HEALING_TINY
//   // State: lua-retained write edible.healthvalue: number
//   // State: constant TUNING.HEALING_TINY = 1
//   inst.components.edible.healthvalue = 1;
//   // Lua 107: inst.components.edible.hungervalue = TUNING.CALORIES_SMALL
//   // State: lua-retained write edible.hungervalue: number
//   // State: constant TUNING.CALORIES_SMALL = 12.5
//   inst.components.edible.hungervalue = 12.5;
//   // Lua 108: inst.components.perishable:SetPerishTime(TUNING.PERISH_MED)
//   // State: component call Perishable.SetPerishTime(number) → Perishable.SetPerishTime(time: number): void (packages/componets/src/perishable.ts)
//   // State: constant TUNING.PERISH_MED = 4800
//   inst.components.perishable.SetPerishTime(4800);
//   // Lua 110: return inst
//   return inst;
// }
