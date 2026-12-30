import {
  InventorySlot,
  HandSlot,
  HeadSlot,
  BodySlot,
  inventorySlotAddress,
  equipmentSlotAddress,
} from '../../packages/inventory/src';
import { testInventoryStore } from './testInventory';
import { INVENTORY_ITEM_SPECS, INVENTORY_SKIN_SPECS } from '../../src/inventoryItems';

export function createPickupInventory() {
  return testInventoryStore(
    [
      ...Array.from({ length: 15 }, (_, index) => ({
        address: inventorySlotAddress(index),
        slot: new InventorySlot(),
      })),
      { address: equipmentSlotAddress('hand'), slot: new HandSlot() },
      { address: equipmentSlotAddress('head'), slot: new HeadSlot() },
      { address: equipmentSlotAddress('body'), slot: new BodySlot() },
    ],
    INVENTORY_ITEM_SPECS,
    INVENTORY_SKIN_SPECS,
  );
}
