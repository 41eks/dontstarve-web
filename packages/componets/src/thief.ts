import type { ItemEntity } from '../../inventory/src/entity';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { Combat } from './combat';
import { Container } from './container';

/** thief.lua. The caller names the item. Not ported: item_is_stealable (Lua 11-13) and the FindItem that picks one. */
export class Thief {
  private readonly inst: PrefabInstance & { readonly components: { readonly combat?: Combat } };
  // Not ported (Lua 4, 7-9): onstolen, which no ported thief sets.
  constructor(inst: Thief['inst']) {
    this.inst = inst;
  }

  /** Lua 15-57. */
  StealItem(victim: PrefabInstance, itemtosteal: ItemEntity, attack = false): boolean {
    if (!victim.isValid()) {
      return false;
    }

    // Not ported (Lua 20): inventory:IsThiefProof(), which only SGwx78_common.lua sets.
    const inventory = victim.components.inventory;
    const container = 'container' in victim.components ? victim.components.container : undefined;
    if (inventory) {
      if (attack) {
        this.inst.components.combat?.DoAttack(victim);
      }

      // DropItem(item, false, direction): one of the stack. A direction only makes the throw a random one.
      const item = inventory.DropItem(itemtosteal, false, true);
      victim.PushEvent('onitemstolen', { item, thief: this.inst });
      return true;
    } else if (container instanceof Container && !container.IsThiefProof()) {
      const owner = victim.components.inventoryitem?.owner;
      if (attack && victim.components.equippable && owner) {
        this.inst.components.combat?.DoAttack(owner as PrefabInstance);
      }

      container.DropItem(itemtosteal);
      victim.PushEvent('onitemstolen', { item: itemtosteal, thief: this.inst });

      return true;
    }

    return false;
  }
}
