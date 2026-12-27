import type { ItemEntity } from '../../inventory/src/entity';

// components/soul.lua 3-8
export class Soul {
  readonly inst: ItemEntity;
  constructor(inst: ItemEntity) {
    this.inst = inst;
    inst.addTag('soul');
  }
}
