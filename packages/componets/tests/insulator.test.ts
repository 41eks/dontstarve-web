import { expect, it } from 'vitest';
import { ItemEntity } from '../../inventory/src';
import { addComponent } from '../../prefab/src/components';
import { Insulator } from '../src/insulator';

it('insulates against winter by nothing until its item sets the amount and season', () => {
  const item = new ItemEntity({ itemId: 'eyebrellahat', count: 1 }, undefined, () => {
    throw new Error('The hat spawns no item');
  });
  const insulator = addComponent(item, 'insulator', Insulator);
  expect(item.components.insulator).toBe(insulator);
  expect(insulator.GetInsulation()).toEqual([0, 'winter']);

  // hats.lua 1357-1359: fns.eyebrella.
  insulator.SetInsulation(240);
  insulator.SetSummer();
  expect(insulator.GetInsulation()).toEqual([240, 'summer']);
  expect([insulator.IsType('summer'), insulator.IsType('winter')]).toEqual([true, false]);

  insulator.SetWinter();
  expect(insulator.GetInsulation()).toEqual([240, 'winter']);
});
