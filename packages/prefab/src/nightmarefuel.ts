import type { ItemEntity } from '@dontstarve-web/inventory';
import { Fuel } from '../../componets/src/fuel';
import { addComponent } from './components';

export const NIGHTMAREFUEL_ID = 'nightmarefuel' as const;
/** tuning.lua LARGE_FUEL = seg_time * 6. */
const NIGHTMAREFUEL_FUEL = 30 * 6;

/** nightmarefuel.lua's fuel component; its WX-78 socket and its repairer are not ported. */
export function configureNightmareFuelEntity(entity: ItemEntity): void {
  if (entity.components.fuel) {
    return;
  }
  const fuel = addComponent(entity, 'fuel', Fuel);
  fuel.fueltype = 'NIGHTMARE';
  fuel.fuelvalue = NIGHTMAREFUEL_FUEL;
}
