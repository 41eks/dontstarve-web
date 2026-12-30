import type { ItemEntity } from '@dontstarve-web/inventory';
import { Bait } from '../../componets/src/bait';
import { Edible } from '../../componets/src/edible';
import { Fuel } from '../../componets/src/fuel';
import { PERISH_MED } from '../../componets/src/perishable';
import { bindBurnableItem } from './burnableItems';
import { addComponent } from './components';
import { CALORIES_TINY, type FoodPerish, SMALL_FUEL } from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunchAndIgnite, MakeHauntableLaunchAndPerish } from './standardcomponents';
import { configureFertilizerEntity } from './fertilizers';
import { SPOILED_HEALTH, SPOILED_HUNGER } from './spoiledfood';

/** prefabs/egg.lua. The catalog holds the art; the item spec and tradable.ts the inventory components. */
export const BIRD_EGG_PERISH: FoodPerish = { perishTime: PERISH_MED, replacement: 'rottenegg' };

/** Lua 25-81: `local function commonfn`. */
function commonfn(inst: ItemEntity, cookable?: boolean): Edible {
  // Lua 38-43
  inst.addTag('catfood');
  if (cookable) {
    inst.addTag('cookable');
  }
  // Lua 53-54
  const edible = addComponent(inst, 'edible', Edible);
  edible.foodtype = 'MEAT';
  // Not ported (Lua 56-59): the cookable component; its product, bird_egg_cooked, is not an item yet.
  //   inst.components.cookable.product = "bird_egg_cooked"
  // Lua 61-64, with the time defaultfn sets (Lua 93).
  inst.components.perishable.SetPerishTime(BIRD_EGG_PERISH.perishTime);
  inst.components.perishable.StartPerishing();
  inst.components.perishable.onperishreplacement = BIRD_EGG_PERISH.replacement;
  // Lua 66
  MakeHauntableLaunchAndPerish(inst);
  // Lua 71
  addComponent(inst, 'bait', Bait);
  return edible;
}

/** Lua 83-101: `local function defaultfn`. Not ported (Lua 95): tradable.rocktribute. */
function defaultfn(inst: ItemEntity): void {
  const edible = commonfn(inst, true);
  // Lua 90-92
  edible.healthvalue = 0;
  edible.sanityvalue = 0;
  edible.hungervalue = CALORIES_TINY;
}

/** Lua 134-199: `local function rottenfn`. Its tags are the catalog's. */
function rottenfn(inst: ItemEntity): void {
  // Not ported (Lua 152, 158, 166-167, 176, 188): deployable fertilizer, its research and GetStatus.
  // Lua 169-172
  configureFertilizerEntity(inst);
  // Lua 183-184
  addComponent(inst, 'fuel', Fuel).fuelvalue = SMALL_FUEL;
  // Lua 189
  MakeHauntableLaunchAndIgnite(inst);
  // Lua 193-196
  const edible = addComponent(inst, 'edible', Edible);
  edible.SetForceSpoiledFood(true);
  edible.healthvalue = SPOILED_HEALTH;
  edible.hungervalue = SPOILED_HUNGER;
}

/** Lua 201-203. */
export function eggPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  return {
    bird_egg: constructedItemPrefab('bird_egg', world, defaultfn),
    // Lua 185-186
    rottenegg: constructedItemPrefab('rottenegg', world, rottenfn, inst => bindBurnableItem(inst, world)),
  };
}

// Not ported: the functions below, as their scaffold gives them.

// /** Lua 103-119: `local function cookedfn`. `world` is TheWorld, a global in the Lua. */
// export function cookedfn(world: PrefabWorld): BirdEggCookedInstance {
//   // Lua 104: local inst = commonfn("cooked")
//   // State: unknown bind inst
//   // State: function call commonfn("cooked") [Lua (anim, cookable): EntityScript]
//   let inst = commonfn(world, 'cooked', undefined) as BirdEggCookedInstance;
//   if (
//     // Lua 106: not TheWorld.ismastersim
//     // State: lua-retained read EntityScript.ismastersim: boolean
//     !TODO<boolean>(106)
//   ) {
//     // Lua 107: return inst
//     return inst;
//   }
//   // Lua 110: inst.components.edible.healthvalue = 0
//   // State: lua-retained write edible.healthvalue: number
//   inst.components.edible.healthvalue = 0;
//   // Lua 111: inst.components.edible.hungervalue = TUNING.CALORIES_SMALL
//   // State: lua-retained write edible.hungervalue: number
//   // State: constant TUNING.CALORIES_SMALL = 12.5
//   inst.components.edible.hungervalue = 12.5;
//   // Lua 112: inst.components.perishable:SetPerishTime(TUNING.PERISH_FAST)
//   // State: component call Perishable.SetPerishTime(number) → Perishable.SetPerishTime(time: number): void (packages/componets/src/perishable.ts)
//   // State: constant TUNING.PERISH_FAST = 2880
//   inst.components.perishable.SetPerishTime(2880);
//   // Lua 113: inst.components.perishable.onperishreplacement = "spoiled_food"
//   // State: lua-retained write perishable.onperishreplacement: string | undefined = "spoiled_food"
//   inst.components.perishable.onperishreplacement = 'spoiled_food';
//   // Lua 115: inst.components.floater:SetSize("med")
//   // State: component call Floater.SetSize("med") → Floater.SetSize(size: FloaterSize): void (packages/componets/src/floater.ts)
//   inst.components.floater.SetSize('med');
//   // Lua 116: inst.components.floater:SetScale(0.65)
//   // State: component call Floater.SetScale(number) → Floater.SetScale(scale: number | readonly [number, number, number] | undefined): void (packages/componets/src/floater.ts)
//   inst.components.floater.SetScale(0.65);
//   // Lua 118: return inst
//   return inst;
// }

// /** Lua 129-132: `local function GetStatus`. */
// export function GetStatus<InstTypeUnknown>(inst: InstTypeUnknown, viewer: PrefabInstance): string | undefined {
//   void [inst, viewer];
//   // Lua 130-131: return (viewer.components.eater ~= nil and viewer.components.eater:IsSpoiledProcessor()) and "CAN_PROCESS"
//   //   or nil
//   // State: no TS method eater:IsSpoiledProcessor() [Lua (): boolean]
//   return TODO<string | undefined>(130);
// }
