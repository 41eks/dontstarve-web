import type { ItemEntity } from '../../inventory/src/entity';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { PlayerWithInventory } from '../../prefab/src/player_common';

export type OfferingResult = readonly [success: boolean, reason?: 'NOMOON'];
type CanAccept<T> = (inst: T, item: ItemEntity, giver: PlayerWithInventory) => OfferingResult;
type OnAccept<T> = (inst: T, giver: PlayerWithInventory, item: ItemEntity) => void;

/** components/moontrader.lua 1-8. */
export class MoonTrader<T extends PrefabInstance> {
  private canaccept?: CanAccept<T>;
  private onaccept?: OnAccept<T>;
  readonly inst: T;
  constructor(inst: T) {
    this.inst = inst;
    // Lua 7
    inst.addTag('moontrader');
  }
  // Lua 10-12
  SetCanAcceptFn(fn: CanAccept<T>): void {
    this.canaccept = fn;
  }
  // Lua 14-16
  SetOnAcceptFn(fn: OnAccept<T>): void {
    this.onaccept = fn;
  }
  // Lua 18-39
  AcceptOffering(giver: PlayerWithInventory, item: ItemEntity): OfferingResult {
    if (this.canaccept) {
      const [success, reason] = this.canaccept(this.inst, item, giver);
      if (!success) {
        return [false, reason];
      }
    }
    // Lua 26-30. The player's InventoryStore owns the slot, including the cursor.
    const inventory = giver.components.inventory;
    if (!inventory.CanAccessItem(item)) {
      return [false];
    }
    if (item.components.stackable.IsStack()) {
      item = item.components.stackable.Get();
    } else if (!inventory.RemoveItem(item, item.components.stackable.stacksize)) {
      return [false];
    }
    // Lua 32-38
    this.onaccept?.(this.inst, giver, item);
    item.remove();
    return [true];
  }
}
