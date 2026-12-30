import type { ItemEntity } from '@dontstarve-web/inventory';
import { Bait } from '../../componets/src/bait';
import { Cookable } from '../../componets/src/cookable';
import { Edible } from '../../componets/src/edible';
import { Fuel } from '../../componets/src/fuel';
import { PERISH_FAST, PERISH_MED } from '../../componets/src/perishable';
import { bindBurnableItem } from './burnableItems';
import { addComponent } from './components';
import { CALORIES_SMALL, CALORIES_TINY, type FoodPerish, SMALL_FUEL } from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunchAndIgnite, MakeHauntableLaunchAndPerish } from './standardcomponents';
import { configureFertilizerEntity } from './fertilizers';
import { SPOILED_HEALTH, SPOILED_HUNGER } from './spoiledfood';

/** prefabs/egg.lua. The catalog holds the art; the item spec and tradable.ts the inventory components. */
export const BIRD_EGG_PERISH: FoodPerish = { perishTime: PERISH_MED, replacement: 'rottenegg' };
export const BIRD_EGG_COOKED_PERISH: FoodPerish = { perishTime: PERISH_FAST, replacement: 'spoiled_food' };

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
  // Lua 56-59
  if (cookable) {
    addComponent(inst, 'cookable', Cookable<ItemEntity>).product = 'bird_egg_cooked';
  }
  // Lua 61-64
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

/** Lua 103-119: `local function cookedfn`. Its floater (Lua 115-116) is the catalog's. */
function cookedfn(inst: ItemEntity): void {
  const edible = commonfn(inst);
  // Lua 110-113
  edible.healthvalue = 0;
  edible.hungervalue = CALORIES_SMALL;
  inst.components.perishable.SetPerishTime(BIRD_EGG_COOKED_PERISH.perishTime);
  inst.components.perishable.onperishreplacement = BIRD_EGG_COOKED_PERISH.replacement;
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
    bird_egg_cooked: constructedItemPrefab('bird_egg_cooked', world, cookedfn),
    // Lua 185-186
    rottenegg: constructedItemPrefab('rottenegg', world, rottenfn, inst => bindBurnableItem(inst, world)),
  };
}

// Not ported: the functions below, as their scaffold gives them.

// /** Lua 129-132: `local function GetStatus`. */
// export function GetStatus<InstTypeUnknown>(inst: InstTypeUnknown, viewer: PrefabInstance): string | undefined {
//   void [inst, viewer];
//   // Lua 130-131: return (viewer.components.eater ~= nil and viewer.components.eater:IsSpoiledProcessor()) and "CAN_PROCESS"
//   //   or nil
//   // State: no TS method eater:IsSpoiledProcessor() [Lua (): boolean]
//   return TODO<string | undefined>(130);
// }
