import { afterEach, expect, it, vi } from 'vitest';
import { InventoryItem } from '../src/inventoryitem';
import type { LootLaunch } from '../src/inventoryphysics';
import { createEmptyEntity } from '../../prefab/src/prefabInstance';

afterEach(() => vi.restoreAllMocks());

function setup() {
  const inst = createEmptyEntity('log').instance;
  const Launch = vi.fn<(launch?: LootLaunch) => void>();
  Reflect.set(inst.components, 'inventoryphysics', { flying: false, Launch });
  inst.setPosition(4, 0, 6);
  return { inst, item: new InventoryItem(inst), Launch };
}

it('DoDropPhysics throws an inst dropped in a random direction, by its weight, bounce and speed multiplier', () => {
  const { inst, item, Launch } = setup();
  vi.spyOn(Math, 'random').mockReturnValue(0.25);
  item.OnDropped();
  expect(Launch).not.toHaveBeenCalled();
  expect(inst.getPosition()).toMatchObject({ x: 4, y: 0, z: 6 });

  const angle = -Math.PI / 2;
  item.OnDropped(true);
  expect(Launch).toHaveBeenLastCalledWith({
    angle,
    height: 1,
    speed: { min: 2.25, range: 0 },
    ySpeed: { min: 6.75, range: 0 },
  });
  inst.addTag('heavy');
  item.OnDropped(true, 0.5);
  expect(Launch).toHaveBeenLastCalledWith({
    angle,
    height: 0.5,
    speed: { min: 0.625, range: 0 },
    ySpeed: { min: 1.875, range: 0 },
  });
  item.nobounce = true;
  item.OnDropped(true);
  expect(Launch).toHaveBeenLastCalledWith({
    angle,
    height: 0,
    speed: { min: 1.25, range: 0 },
    ySpeed: { min: 0, range: 0 },
  });
  item.dispose();
  inst.remove();
});
