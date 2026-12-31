import type { ItemEntity } from '@dontstarve-web/inventory';
import { Repairer } from '../../componets/src/repairer';
import { addComponent } from './components';

export const GEARS_ID = 'gears';

/**
 * prefabs/gears.lua fn, after what every item has. Not ported: edible (Lua 81-85), useabletargeteditem with
 * OnUsedOnChess (Lua 17-36, 92-93), by which gears befriend a clockwork, and snowmandecor (Lua 95).
 */
export function configureGearsEntity(inst: ItemEntity): void {
  // Lua 87-90: TUNING.REPAIR_GEARS_WORK and REPAIR_GEARS_HEALTH.
  addComponent(inst, 'repairer', Repairer, 'gears', 1, 75);
}
