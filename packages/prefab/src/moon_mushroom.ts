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
    if (components.sleeper) {
      // Lua 41-42
      components.sleeper.AddSleepiness(4, MOON_MUSHROOM_SLEEPTIME);
    } else if (components.grogginess) {
      // Lua 43-44
      components.grogginess.AddGrogginess(2, MOON_MUSHROOM_SLEEPTIME);
    } else {
      // Lua 46
      (eater as PrefabInstance).PushEvent('knockedout');
    }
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

/** Lua 112-116: `local function mooncap_cooked_oneaten`. */
function mooncap_cooked_oneaten(_inst: unknown, eater: unknown): void {
  const inst = eater as PrefabInstance;
  // Lua 113
  if (inst.isValid() && inst.components.grogginess !== undefined) {
    // Lua 114
    inst.components.grogginess.ResetGrogginess();
  }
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
  // Lua 160
  edible.SetOnEatenFn(mooncap_cooked_oneaten);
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
