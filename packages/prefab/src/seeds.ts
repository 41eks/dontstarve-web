import { addComponent } from './components';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { FarmPlantable } from '../../componets/src/farmplantable';
import { TOTAL_DAY_TIME } from '../../componets/src/perishable';
import { Plantable } from '../../componets/src/plantable';
import { weighted_random_choice } from './util';
import { SEED_WEIGHTS, VEGGIE_SEED_IDS } from './veggies';

// seeds.lua: CALORIES_TINY / 2, health 0, default edible sanity 0.
export const SEEDS_HUNGER = 4.6875;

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
