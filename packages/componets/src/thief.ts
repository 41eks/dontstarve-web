import type { ItemEntity } from '../../inventory/src/entity';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { Container } from './container';

/** thief.lua, the explicit item from a closed container selected by AnnoyLeader. */
export class Thief {
  private readonly inst: PrefabInstance;
  constructor(inst: PrefabInstance) {
    this.inst = inst;
  }
  StealItem(victim: PrefabInstance, itemtosteal: ItemEntity, attack = false) {
    // Lua 16
    if (!victim.isValid()) {
      return false;
    }
    // Not ported (Lua 20-37): stealing from a character inventory. Monkeys target containers.
    const container = 'container' in victim.components ? victim.components.container : undefined;
    if (container instanceof Container && !container.IsThiefProof() && !attack) {
      if (!container.DropItem(itemtosteal)) {
        return false;
      }
      victim.PushEvent('onitemstolen', { item: itemtosteal, thief: this.inst });
      return true;
    }
    return false;
  }
}
