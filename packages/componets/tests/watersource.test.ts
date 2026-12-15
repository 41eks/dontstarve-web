import { expect, it } from 'vitest';
import { WaterSource } from '../src/watersource';

it('runs the available setter from the constructor on, also over the tag the prefab added', () => {
  const tags = new Set<string>();
  const inst = { addTag: (tag: string) => void tags.add(tag), removeTag: (tag: string) => void tags.delete(tag) };
  const watersource = new WaterSource(inst);
  expect([watersource.available, tags.has('watersource')]).toEqual([true, true]);
  inst.addTag('watersource');
  watersource.available = false;
  expect(tags.has('watersource')).toBe(false);
  watersource.available = true;
  watersource.OnRemoveFromEntity();
  expect(tags.has('watersource')).toBe(false);
});
