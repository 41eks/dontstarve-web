import { expect, it, vi } from 'vitest';
import { createInventoryStore, testItem } from '../../../tests/fixtures/testInventory';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import { inventorySlotAddress, type ItemEntity } from '../../inventory/src';
import { addComponent, removeComponent } from '../../prefab/src/components';
import { createEmptyEntity } from '../../prefab/src/prefabInstance';
import { FurnitureDecor } from '../src/furnituredecor';
import { FurnitureDecorTaker } from '../src/furnituredecortaker';

function table() {
  const inst = createEmptyEntity('wood_table_round').instance;
  const taker = addComponent(inst, 'furnituredecortaker', FurnitureDecorTaker);
  const ondecorgiven = vi.fn(),
    ondecortaken = vi.fn();
  taker.ondecorgiven = ondecorgiven;
  taker.ondecortaken = ondecortaken;
  const tags = () => ['furnituredecortaker', 'hasfurnituredecoritem'].map(tag => inst.hasTag(tag));
  return { inst, taker, tags, ondecorgiven, ondecortaken };
}

function decor(count = 1): ItemEntity {
  const item = testItem({ itemId: 'decor_lamp', count });
  addComponent(item, 'furnituredecor', FurnitureDecor<ItemEntity>);
  return item;
}

it('takes the held item off its owner, refuses a second one and gives it back', () => {
  const { inst, taker, tags, ondecorgiven, ondecortaken } = table();
  const inventory = createInventoryStore([{ slot_index: 0, id: 'twigs', num: 1 }]);
  const giver = testPlayer({ inventory });
  const item = inventory.getEntity(inventorySlotAddress(0))!;
  addComponent(item, 'furnituredecor', FurnitureDecor<ItemEntity>);
  expect(item.components.inventoryitem.owner).toBe(giver);
  expect(tags()).toEqual([true, false]);
  expect(taker.AbleToAcceptDecor(undefined, giver)).toEqual([false]);
  expect(taker.AbleToAcceptDecor(item, giver)).toEqual([true]);

  expect(taker.AcceptDecor(item, giver)).toBe(true);
  expect(item.components.inventoryitem.owner).toBeNull();
  expect(inventory.CanAccessItem(item)).toBe(false);
  expect(inventory.getEntity(inventorySlotAddress(0))).toBeNull();
  expect(ondecorgiven).toHaveBeenCalledWith(inst, item, giver);
  expect(item.components.furnituredecor!.IsOnFurniture()).toBe(true);
  expect(tags()).toEqual([false, true]);
  expect(taker.AbleToAcceptDecor(decor(), giver)).toEqual([false]);

  expect(taker.TakeItem()).toBe(item);
  expect(ondecortaken).toHaveBeenCalledExactlyOnceWith(inst, item);
  expect(item.components.furnituredecor!.IsOnFurniture()).toBe(false);
  expect(tags()).toEqual([true, false]);
  item.remove();
  expect(ondecortaken).toHaveBeenCalledOnce();
  expect(taker.TakeItem()).toBeUndefined();
});

it('places one of a stack and asks the prefab whether it is accepted', () => {
  const { inst, taker } = table();
  const stack = decor(3);
  taker.abletoaccepttest = vi.fn(() => [false, 'BUSY'] as const);
  expect(taker.AbleToAcceptDecor(stack)).toEqual([false, 'BUSY']);
  expect(taker.abletoaccepttest).toHaveBeenCalledWith(inst, stack, undefined);

  taker.AcceptDecor(stack);
  expect(taker.decor_item).not.toBe(stack);
  expect([stack, taker.decor_item!].map(item => item.components.stackable.stacksize)).toEqual([2, 1]);
});

it('frees the furniture when the decor is picked up or removed', () => {
  const { inst, taker, tags, ondecortaken } = table();
  const item = decor();
  taker.AcceptDecor(item);
  item.components.inventoryitem.OnPickup(testPlayer());
  expect(ondecortaken).toHaveBeenCalledExactlyOnceWith(inst, item);
  expect(item.components.furnituredecor!.IsOnFurniture()).toBe(false);
  expect(tags()).toEqual([true, false]);
  // The later onputininventory of the same pickup no longer reaches the table.
  item.PushEvent('onputininventory', undefined);
  expect(ondecortaken).toHaveBeenCalledOnce();

  taker.AcceptDecor(item);
  item.remove();
  expect(ondecortaken).toHaveBeenLastCalledWith(inst, undefined);
  expect(taker.decor_item).toBeUndefined();
  expect(tags()).toEqual([true, false]);
});

it('saves the decor by its entity ID and accepts it again in the post pass', () => {
  const { taker } = table();
  expect(taker.OnSave()).toBeUndefined();
  const item = decor();
  taker.AcceptDecor(item);
  const saved = taker.OnSave()!;
  expect(saved).toEqual({ item_guid: item.id });

  const loaded = table(),
    restored = decor();
  loaded.inst.LoadPostPass(id => (id === item.id ? restored : undefined), { furnituredecortaker: saved });
  expect(loaded.taker.decor_item).toBe(restored);
  expect(loaded.ondecorgiven).toHaveBeenCalledWith(loaded.inst, restored, undefined);
  expect(loaded.tags()).toEqual([false, true]);

  const missing = table();
  missing.inst.LoadPostPass(() => undefined, { furnituredecortaker: saved });
  expect(missing.tags()).toEqual([true, false]);

  // OnRemoveFromEntity removes only its own tag.
  loaded.taker.SetEnabled(true);
  removeComponent(loaded.inst, 'furnituredecortaker');
  expect(loaded.tags()).toEqual([false, true]);
});
