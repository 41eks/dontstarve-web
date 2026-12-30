import type { ItemEntity } from '@dontstarve-web/inventory';
import { Bait } from '../../componets/src/bait';
import { Cookable } from '../../componets/src/cookable';
import { Edible } from '../../componets/src/edible';
import { PERISH_FAST, PERISH_MED } from '../../componets/src/perishable';
import { addComponent } from './components';
import { CALORIES_SMALL, type FoodPerish, HEALING_TINY, SANITY_SMALL } from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunchAndPerish } from './standardcomponents';

export const FROGLEGS_PERISH: FoodPerish = { perishTime: PERISH_FAST, replacement: 'spoiled_food' };
export const FROGLEGS_COOKED_PERISH: FoodPerish = { perishTime: PERISH_MED, replacement: 'spoiled_food' };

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
  // Lua 62-65
  if (cookable) {
    addComponent(inst, 'cookable', Cookable<ItemEntity>).product = 'froglegs_cooked';
  }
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

/** Lua 99-111: `local function cookedfn`. */
function cookedfn(inst: ItemEntity): void {
  const edible = commonfn(inst);
  // Lua 106-108
  edible.healthvalue = HEALING_TINY;
  edible.hungervalue = CALORIES_SMALL;
  inst.components.perishable.SetPerishTime(FROGLEGS_COOKED_PERISH.perishTime);
}

/** Lua 113-114. */
export function froglegsPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  return {
    froglegs: constructedItemPrefab('froglegs', world, defaultfn),
    froglegs_cooked: constructedItemPrefab('froglegs_cooked', world, cookedfn),
  };
}
