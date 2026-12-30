import { addComponent } from './components';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { Fertilizer } from '../../componets/src/fertilizer';

// poop.lua, guano.lua, spoiledfood.lua: TUNING.*_WITHEREDCYCLES.
export const FERTILIZER_CYCLES: Readonly<Record<string, number>> = {
  poop: 1,
  guano: 1,
  spoiled_food: 0.5,
  rottenegg: 0.5,
  spoiled_fish: 0.5,
  spoiled_fish_small: 0.5,
};
/** The same files' TUNING.*_FERTILIZE (day_time = 300) and TUNING.*_SOILCYCLES. */
const FERTILIZER_VALUES: Readonly<Record<string, { fertilizervalue: number; soil_cycles: number }>> = {
  poop: { fertilizervalue: 300, soil_cycles: 10 },
  guano: { fertilizervalue: 300 * 1.5, soil_cycles: 12 },
  spoiled_food: { fertilizervalue: 300 / 4, soil_cycles: 2 },
  rottenegg: { fertilizervalue: 300 / 4, soil_cycles: 2 },
  spoiled_fish: { fertilizervalue: 300 / 4, soil_cycles: 2 },
  spoiled_fish_small: { fertilizervalue: 300 / 4, soil_cycles: 2 },
};
export function configureFertilizerEntity(entity: ItemEntity): void {
  if (!entity.components.fertilizer) {
    const fertilizer = addComponent(entity, 'fertilizer', Fertilizer, FERTILIZER_CYCLES[entity.prefab]);
    const values = FERTILIZER_VALUES[entity.prefab];
    if (values) {
      fertilizer.fertilizervalue = values.fertilizervalue;
      fertilizer.soil_cycles = values.soil_cycles;
    }
  }
}
