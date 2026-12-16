import { expect, it } from 'vitest';
import { InventorySlot, cursorSlotAddress, inventoryItemMaxStack, inventorySlotAddress } from '../src';
import { inventorySlot, testInventoryStore } from './testItems';

const [a, b] = [inventorySlotAddress(0), inventorySlotAddress(1)];

it('stacks to what the prefab sets, and to MEDITEM where it sets nothing', () => {
  expect(
    ['slingshotammo_rock', 'twigs', 'log', 'boards', 'amulet', 'unlisted_item'].map(inventoryItemMaxStack),
  ).toEqual([120, 40, 20, 10, 1, 20]);
});

it('keeps a saved stack above its maxsize, moves it whole and adds nothing to it', () => {
  const store = testInventoryStore(
    [
      { address: a, slot: inventorySlot({ itemId: 'boards', count: 35 }) },
      { address: b, slot: new InventorySlot() },
      { address: cursorSlotAddress(), slot: new InventorySlot() },
    ],
    { boards: { name: 'boards', icon: 'boards.tex', maxStack: 10 } },
  );
  const boards = store.getEntity(a)!;
  expect(store.transfer(a, cursorSlotAddress(), 35)).toBe(true);
  expect(store.GetActiveItem()).toBe(boards);
  expect(store.returnCursor()).toBe(true);
  expect(boards.components.stackable.IsOverStacked()).toBe(true);

  expect(store.add('boards', 11)).toBe(false);
  expect(store.add('boards', 10)).toBe(true);
  expect(store.getEntity(a)!.components.stackable.stacksize).toBe(35);
  expect(store.getEntity(b)!.components.stackable.stacksize).toBe(10);
});
