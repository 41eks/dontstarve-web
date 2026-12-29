import type { InventoryStore } from '../../packages/inventory/src';
import type { PickActor } from '../../packages/stategraphs/src/pick';

/** Whoever picks: the product goes into `inventory`, or stays at the plant when the picker has none. */
export function testPicker(inventory?: InventoryStore): PickActor {
  return { hasTag: () => false, components: { inventory } };
}
