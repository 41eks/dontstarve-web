import { mockItemSpawner } from '../../../tests/fixtures/mockSpawnPrefab';
import { expect, it, vi } from 'vitest';
import { Cookable, type CookProduct } from '../src/cookable';

function host(tags: string[], percent: number) {
  const set = new Set(tags);
  return {
    addTag: (tag: string) => set.add(tag),
    removeTag: (tag: string) => set.delete(tag),
    hasTag: (tag: string) => set.has(tag),
    components: { perishable: { GetPercent: () => percent } },
    tags: set,
  };
}

it('cooks through oncooked, then the product function, keeping half the lost freshness except on small creatures', () => {
  const calls: string[] = [];
  const SetPercent = vi.fn();
  const spawn = vi.fn((prefab: string): CookProduct => {
    calls.push(`spawn ${prefab}`);
    return { components: { perishable: { SetPercent } } };
  });
  mockItemSpawner(spawn);
  const inst = host([], 0.5);
  const cookable = new Cookable(inst);
  expect(inst.tags.has('cookable')).toBe(true);
  expect(cookable.Cook('fire', 'chef')).toBeUndefined();
  expect(spawn).not.toHaveBeenCalled();

  cookable.SetOnCookedFn((_inst, cooker, chef) => calls.push(`oncooked ${String(cooker)} ${String(chef)}`));
  cookable.product = (_inst, _cooker, chef) => (chef === 'crazy' ? 'cookedmonstermeat' : 'cookedsmallmeat');
  cookable.Cook('fire', 'crazy');
  expect(calls).toEqual(['oncooked fire crazy', 'spawn cookedmonstermeat']);
  expect(SetPercent).toHaveBeenCalledWith(0.75);

  const creature = new Cookable(host(['smallcreature'], 0.5));
  creature.product = 'cookedsmallmeat';
  SetPercent.mockClear();
  expect(creature.Cook('fire', undefined)).toBeDefined();
  expect(SetPercent).not.toHaveBeenCalled();

  cookable.OnRemoveFromEntity();
  expect(inst.tags.has('cookable')).toBe(false);
});
