import { expect, it, vi } from 'vitest';
import { testItem } from '../../../tests/fixtures/testInventory';

const DAY = 480;

function perishing(count: number, percent: number) {
  const item = testItem({ itemId: 'carrot', count });
  item.components.perishable.SetPerishTime(10 * DAY);
  item.components.perishable.SetPercent(percent);
  return item;
}

it('limits a stack by maxsize and keeps the limit set while it is ignored', () => {
  const { stackable } = testItem({ itemId: 'twigs', count: 19 }).components;
  stackable.maxsize = 20;
  expect([stackable.IsFull(), stackable.RoomLeft(), stackable.IsOverStacked()]).toEqual([false, 1, false]);

  stackable.SetIgnoreMaxSize(true);
  stackable.SetStackSize(25);
  expect([stackable.maxsize, stackable.originalmaxsize]).toEqual([Infinity, 20]);
  expect([stackable.IsFull(), stackable.IsOverStacked()]).toEqual([false, true]);
  stackable.maxsize = 10;
  expect([stackable.maxsize, stackable.originalmaxsize]).toEqual([Infinity, 10]);

  stackable.SetIgnoreMaxSize(false);
  expect([stackable.maxsize, stackable.originalmaxsize, stackable.IsFull()]).toEqual([10, undefined, true]);
});

it('Put fills the stack, dilutes its freshness and returns what does not fit', () => {
  const stack = perishing(10, 1),
    item = perishing(15, 0.5);
  stack.components.stackable.maxsize = 20;
  const changed = vi.fn();
  stack.ListenForEvent('stacksizechange', (_inst, data) => changed(data));

  expect(stack.components.stackable.Put(item)).toBe(item);
  expect([stack.components.stackable.stacksize, item.components.stackable.stacksize]).toEqual([20, 5]);
  expect(stack.components.perishable.GetPercent()).toBeCloseTo(0.75);
  expect(changed).toHaveBeenCalledWith({ stacksize: 20, oldstacksize: 10, src_pos: undefined });

  const other = testItem({ itemId: 'twigs', count: 1 });
  expect(stack.components.stackable.Put(other)).toBeUndefined();
  expect(other.isRemoved).toBe(false);

  stack.components.stackable.SetStackSize(1);
  expect(stack.components.stackable.Put(item)).toBeUndefined();
  expect(item.isRemoved).toBe(true);
  expect(stack.components.stackable.stacksize).toBe(6);
});

it('Get splits a new inst with the wetness, and gives the inst itself for the last ones', () => {
  const stack = testItem({ itemId: 'twigs', count: 3 });
  stack.setWet(true);
  const ondestack = vi.fn();
  stack.components.stackable.SetOnDeStack(ondestack);

  const part = stack.components.stackable.Get(2);
  expect(part).not.toBe(stack);
  expect([part.components.stackable.stacksize, stack.components.stackable.stacksize]).toEqual([2, 1]);
  expect(part.GetIsWet()).toBe(true);
  expect(ondestack).toHaveBeenCalledWith(part, stack);
  expect(stack.components.stackable.Get()).toBe(stack);
});
