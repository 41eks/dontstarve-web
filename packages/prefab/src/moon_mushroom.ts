import type { ItemEntity } from '@dontstarve-web/inventory';
import { Cookable } from '../../componets/src/cookable';
import { Edible } from '../../componets/src/edible';
import { Fuel } from '../../componets/src/fuel';
import { PERISH_MED } from '../../componets/src/perishable';
import { bindBurnableItem } from './burnableItems';
import { addComponent } from './components';
import { CALORIES_SMALL, SANITY_SMALL, TINY_FUEL, type FoodPerish } from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import type { PrefabInstance } from './prefabInstance';
import { MakeHauntableLaunchAndPerish } from './standardcomponents';

/** tuning.lua MOON_MUSHROOM_SLEEPTIME. */
const MOON_MUSHROOM_SLEEPTIME = 3;
export const MOON_CAP_PERISH: FoodPerish = { perishTime: PERISH_MED, replacement: 'spoiled_food' };

/** Lua 25-49. */
function mooncap_oneaten(_inst: unknown, eater: unknown): void {
  const { components } = eater as PrefabInstance;
  // Lua 26-28. Not ported: pinnable and fossilizable.
  if (!components.freezable?.IsFrozen()) {
    // Not ported (Lua 32-40): a mount's ridersleep and Wormwood's sleepcloud_lunar.
    // Lua 41-42
    components.sleeper?.AddSleepiness(4, MOON_MUSHROOM_SLEEPTIME);
    // Not ported (Lua 43-47): the grogginess component, which every player has, so none is knocked out either.
    //   eater.components.grogginess:AddGrogginess(2, sleeptime)
  }
}

/** Lua 51-110: `local function capfn`. The item spec and tradable.ts add the inventory components. */
function capfn(inst: ItemEntity): void {
  // Lua 70-71
  inst.addTag('moonmushroom');
  inst.addTag('mushroom');
  // Lua 91-96
  const edible = addComponent(inst, 'edible', Edible);
  edible.healthvalue = 0;
  edible.hungervalue = CALORIES_SMALL;
  edible.sanityvalue = SANITY_SMALL;
  edible.foodtype = 'VEGGIE';
  edible.SetOnEatenFn(mooncap_oneaten);
  // Lua 98-101
  inst.components.perishable.SetPerishTime(MOON_CAP_PERISH.perishTime);
  inst.components.perishable.StartPerishing();
  inst.components.perishable.onperishreplacement = MOON_CAP_PERISH.replacement;
  // Lua 103
  MakeHauntableLaunchAndPerish(inst);
  // Lua 105-106
  addComponent(inst, 'cookable', Cookable<ItemEntity>).product = 'moon_cap_cooked';
}

/** Lua 118-168: `local function cookedfn`. The item spec and tradable.ts add the inventory components. */
function cookedfn(inst: ItemEntity): void {
  // Lua 145-146
  addComponent(inst, 'fuel', Fuel).fuelvalue = TINY_FUEL;
  // Lua 153
  MakeHauntableLaunchAndPerish(inst);
  // Lua 155-159
  const edible = addComponent(inst, 'edible', Edible);
  edible.healthvalue = 0;
  edible.hungervalue = -CALORIES_SMALL;
  edible.sanityvalue = -SANITY_SMALL;
  edible.foodtype = 'VEGGIE';
  // Not ported (Lua 160): mooncap_cooked_oneaten only resets grogginess, a component no entity has yet.
  //   inst.components.edible:SetOnEatenFn(mooncap_cooked_oneaten)
  // Lua 162-165
  inst.components.perishable.SetPerishTime(MOON_CAP_PERISH.perishTime);
  inst.components.perishable.StartPerishing();
  inst.components.perishable.onperishreplacement = MOON_CAP_PERISH.replacement;
}

/** Lua 170-171. */
export function moonMushroomPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  // Lua 86-87, 148-149
  const burn = (inst: ItemEntity) => bindBurnableItem(inst, world);
  return {
    moon_cap: constructedItemPrefab('moon_cap', world, capfn, burn),
    moon_cap_cooked: constructedItemPrefab('moon_cap_cooked', world, cookedfn, burn),
  };
}

// Not ported: the functions below, as their scaffold gives them.

// /** Lua 112-116: `local function mooncap_cooked_oneaten`. */
// export function mooncap_cooked_oneaten(inst: MoonCapCookedInstance, eater: PrefabInstance): void {
//   void [inst, eater];
//   if (
//     // Lua 113: eater:IsValid() and eater.components.grogginess ~= nil
//     // State: lifecycle call EntityScript.IsValid() → PrefabInstance.isValid(): boolean
//     eater.isValid() &&
//     // JS draft: (eater.components.grogginess !== undefined)
//     TODO<unknown>(113) !== undefined
//   ) {
//     // Lua 114: eater.components.grogginess:ResetGrogginess()
//     // State: no TS method grogginess:ResetGrogginess() [Lua ()] (component grogginess is not ported)
//     TODO<void>(114);
//   }
// }
