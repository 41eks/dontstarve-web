import type { ItemEntity } from '@dontstarve-web/inventory';
import { Fueled } from '../../componets/src/fueled';
import { ShadowLevel } from '../../componets/src/shadowlevel';
import { addComponent } from './components';

export const ONEMANBAND_ID = 'onemanband';
/** TUNING.ONEMANBAND_PERISHTIME = 6 * seg_time. */
export const ONEMANBAND_FUEL = 180;

/** onemanband.lua's ground and stored form, including the fuel Hutch consumes. */
export function configureOneManBandEntity(inst: ItemEntity): void {
  inst.addTag('band');
  inst.addTag('shadowlevel');
  if (!inst.components.fueled) {
    const fueled = addComponent(inst, 'fueled', Fueled<ItemEntity>);
    fueled.fueltype = 'ONEMANBAND';
    fueled.InitializeFuelLevel(ONEMANBAND_FUEL);
    fueled.SetDepletedFn(item => item.remove());
  }
  addComponent(inst, 'shadowlevel', ShadowLevel).SetDefaultLevel(1);
}
