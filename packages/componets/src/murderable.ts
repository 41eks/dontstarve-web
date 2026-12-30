import type { ItemEntity } from '../../inventory/src/entity';

/** components/murderable.lua 1-7: an item without health that the MURDER action (not ported) and incinerators kill. */
export class Murderable {
  readonly inst: ItemEntity;
  /** Lua 4. */
  murdersound?: string;

  constructor(inst: ItemEntity) {
    // Lua 2
    this.inst = inst;
    // Lua 6
    inst.addTag('murderable');
  }

  /** Lua 9-11. */
  OnRemoveFromEntity(): void {
    // Lua 10
    this.inst.removeTag('murderable');
  }
}
