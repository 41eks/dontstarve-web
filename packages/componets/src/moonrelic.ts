import type { ItemEntity } from '../../inventory/src/entity';

/** components/moonrelic.lua 1-3. USEITEM is collected from this component. */
export class MoonRelic {
  readonly inst: ItemEntity;
  constructor(inst: ItemEntity) {
    this.inst = inst;
  }
}
