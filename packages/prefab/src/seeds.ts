import { addComponent } from './components';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { FarmPlantable } from '../../componets/src/farmplantable';
import { Bait } from '../../componets/src/bait';
import { Cookable } from '../../componets/src/cookable';
import { Edible } from '../../componets/src/edible';
import { PERISH_MED, TOTAL_DAY_TIME } from '../../componets/src/perishable';
import { Plantable } from '../../componets/src/plantable';
import { bindBurnableItem } from './burnableItems';
import { CALORIES_TINY, HEALING_TINY, PERISH_SUPERSLOW, type FoodPerish } from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunchAndPerish } from './standardcomponents';
import { weighted_random_choice } from './util';
import { SEED_WEIGHTS, VEGGIE_SEED_IDS } from './veggies';

export const SEEDS_PERISH = {
  seeds: { perishTime: PERISH_SUPERSLOW, replacement: 'spoiled_food' },
  seeds_cooked: { perishTime: PERISH_MED, replacement: 'spoiled_food' },
} as const satisfies Readonly<Record<string, FoodPerish>>;

/** TUNING.SEEDS_GROW_TIME: day_time * 6, a day_time of seg_time 30 * day_segs 10. */
export const SEEDS_GROW_TIME = (TOTAL_DAY_TIME / 16) * 10 * 6;

/** seeds.lua pickproduct: a veggie drawn by its seed weight. */
export function pickproduct(): string {
  return weighted_random_choice(SEED_WEIGHTS);
}

/**
 * seeds.lua fn / veggies.lua fn_seeds: each seed declares its farmplantable product, and the deprecated plantable a
 * crafted farm plot grows it with.
 */
export function configureSeedEntity(inst: ItemEntity): void {
  if (inst.prefab !== 'seeds' && !VEGGIE_SEED_IDS.some(known => known === inst.prefab)) {
    return;
  }
  if (!inst.components.farmplantable) {
    const plantable = addComponent(inst, 'farmplantable', FarmPlantable);
    plantable.plant = inst.prefab === 'seeds' ? 'farm_plant_randomseed' : `farm_plant_${inst.prefab.slice(0, -6)}`;
  }
  if (!inst.components.plantable) {
    const plantable = addComponent(inst, 'plantable', Plantable<ItemEntity>);
    plantable.growtime = SEEDS_GROW_TIME;
    plantable.product = inst.prefab === 'seeds' ? () => pickproduct() : inst.prefab.slice(0, -6);
  }
}

/** Lua 64-129: `local function common`. The catalog holds the art and tags; the item spec the inventory components. */
function common(inst: ItemEntity, perish: FoodPerish, cookable?: boolean): Edible {
  // Lua 104-105
  const edible = addComponent(inst, 'edible', Edible);
  edible.foodtype = 'SEEDS';
  // Lua 107-110
  if (cookable) {
    addComponent(inst, 'cookable', Cookable<ItemEntity>).product = 'seeds_cooked';
  }
  // Lua 117
  MakeHauntableLaunchAndPerish(inst);
  // Lua 119-122
  inst.components.perishable.SetPerishTime(perish.perishTime);
  inst.components.perishable.StartPerishing();
  inst.components.perishable.onperishreplacement = perish.replacement;
  // Not ported (Lua 124): the snowmandecor component; there are no snowmen.
  return edible;
}

/** Lua 145-176: `local function raw`. configureSeedEntity adds farmplantable and plantable (Lua 159-160, 171-173). */
function raw(inst: ItemEntity): void {
  const edible = common(inst, SEEDS_PERISH.seeds, true);
  // Lua 154-155
  edible.healthvalue = 0;
  edible.hungervalue = CALORIES_TINY / 2;
  // Lua 157
  addComponent(inst, 'bait', Bait);
  // Not ported (Lua 162-168): oceanfishingtackle, and deployable with OnDeploy and can_plant_seed (Lua 131-143).
}

/** Lua 178-192: `local function cooked`. */
function cooked(inst: ItemEntity): void {
  const edible = common(inst, SEEDS_PERISH.seeds_cooked);
  // Lua 187-188
  edible.healthvalue = HEALING_TINY;
  edible.hungervalue = CALORIES_TINY / 2;
}

/** Lua 216-217. */
export function seedPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  // Lua 115-116
  const burn = (inst: ItemEntity) => bindBurnableItem(inst, world);
  return {
    seeds: constructedItemPrefab('seeds', world, raw, burn),
    seeds_cooked: constructedItemPrefab('seeds_cooked', world, cooked, burn),
  };
}
