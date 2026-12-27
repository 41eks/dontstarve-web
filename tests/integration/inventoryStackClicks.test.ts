import { afterEach, expect, it, vi } from 'vitest';
import {
  InventorySlot,
  InventoryStore,
  StorageSlot,
  cursorSlotAddress,
  inventorySlotAddress,
} from '@dontstarve-web/inventory';
import { createSlot } from '../../packages/ui/src/slot/slot-model';
import { SlotTransferController } from '../../packages/ui/src/slot/slot-transfer';
import { createInventorySlotItem } from '../../src/inventorySlotItem';
import { testItemRegistry } from '../fixtures/testInventory';

const source = inventorySlotAddress(0);
const second = inventorySlotAddress(1);
const cursor = cursorSlotAddress();
const chest = { containerId: 'chest:stack-clicks', slotKey: '0' };

function setup() {
  vi.stubGlobal('document', new EventTarget());
  const store = new InventoryStore(
    [
      ...[source, second, cursor].map(address => ({ address, slot: new InventorySlot() })),
      { address: chest, slot: new StorageSlot() },
    ],
    { red_cap: { name: '红蘑菇', icon: 'red_cap.tex', maxStack: 40, perishTime: 600 } },
    {},
    testItemRegistry(),
  );
  const controller = new SlotTransferController();
  const cursorSlot = createSlot({ address: cursor });
  const toItem = createInventorySlotItem(store);
  const stopCursor = controller.bindCursor(
    cursorSlot,
    () => {},
    to => store.getActiveItemPlacement(to),
  );

  return {
    store,
    click(address: typeof source) {
      const held = store.getEntity(cursor);
      cursorSlot.setItem(held ? toItem(held) : null);
      const slot = createSlot({ address });
      const target = store.getEntity(address);
      slot.setItem(target ? toItem(target) : null);
      return controller.click({ button: 0, detail: 1, clientX: 0, clientY: 0 } as MouseEvent, slot).request;
    },
    dispose() {
      stopCursor();
      store.dispose();
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

it('clicks compatible stacks together up to the limit and keeps the cursor remainder', () => {
  const { store, click, dispose } = setup();
  try {
    const held = store.entities.create({ itemId: 'red_cap', count: 8, freshnessPercent: 0.4 });
    const target = store.entities.create({ itemId: 'red_cap', count: 35, freshnessPercent: 0.8 });
    const last = store.entities.create({ itemId: 'red_cap', count: 2, freshnessPercent: 0.6 });
    expect(store.receiveAt(source, held)).toBe(true);
    expect(store.receiveAt(chest, target)).toBe(true);
    expect(store.receiveAt(second, last)).toBe(true);

    const pickUp = click(source)!;
    expect(pickUp).toMatchObject({ from: source, to: cursor, amount: 8, entityId: held.id });
    expect(store.transfer(pickUp.from, pickUp.to, pickUp.amount, pickUp)).toBe(true);

    const merge = click(chest)!;
    expect(merge).toMatchObject({ from: cursor, to: chest, amount: 5, entityId: held.id });
    expect(merge.swapWith).toBeUndefined();
    expect(store.transfer(merge.from, merge.to, merge.amount, merge)).toBe(true);
    expect(store.getEntity(chest)).toBe(target);
    expect(store.get(chest)?.count).toBe(40);
    expect(store.get(chest)?.freshnessPercent).toBeCloseTo(0.75);
    expect(store.getEntity(cursor)).toBe(held);
    expect(store.get(cursor)?.count).toBe(3);
    expect(click(chest)).toBeNull();

    const finish = click(second)!;
    expect(store.transfer(finish.from, finish.to, finish.amount, finish)).toBe(true);
    expect(store.getEntity(second)).toBe(last);
    expect(store.get(second)?.count).toBe(5);
    expect(store.getEntity(cursor)).toBeNull();
    expect(held.isRemoved).toBe(true);
  } finally {
    dispose();
  }
});

it('exchanges same-prefab items when the target prefab vetoes stacking', () => {
  const { store, click, dispose } = setup();
  try {
    const held = store.entities.create({ itemId: 'red_cap', count: 8 });
    const target = store.entities.create({ itemId: 'red_cap', count: 2 });
    expect(store.receiveAt(cursor, held)).toBe(true);
    expect(store.receiveAt(chest, target)).toBe(true);
    const compatible = vi.fn(() => false);
    target.stackable_CanStackWithFn = compatible;

    expect(store.transfer(cursor, chest, 1)).toBe(false);
    const placement = click(chest)!;
    expect(compatible).toHaveBeenCalledWith(target, held);
    expect(placement).toMatchObject({ from: cursor, to: chest, amount: 8, swapWith: { entityId: target.id } });
    expect(
      store.swap(placement.from, placement.to, {
        from: { ...placement, count: placement.amount },
        to: placement.swapWith!,
      }),
    ).toBe(true);
    expect(store.getEntity(chest)).toBe(held);
    expect(store.getEntity(cursor)).toBe(target);
  } finally {
    dispose();
  }
});
