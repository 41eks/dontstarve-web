import { expect, it, vi } from 'vitest';
import { SpawnSaveRecord } from '../src/SpawnSaveRecord';
import { TheSim } from '../src/TheSim';
import { createEmptyEntity, type PrefabInstance } from '../src/prefabInstance';

it('makes a held record with the item registry, any other in the world at its place, and nothing for an unknown prefab', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const held = createEmptyEntity('test_relic').instance;
  const placed = createEmptyEntity('test_crop').instance;
  const spawn = vi.fn((_prefab: string, _position: unknown, _saved?: unknown): PrefabInstance => placed);
  // The relic is registered as a building too: its held record is still the item registry's.
  const ents = {
    isDisposed: false,
    FindEntities: () => [],
    FindFirstEntityWithTag: () => undefined,
    has: (prefab: string) => prefab === 'test_relic' || prefab === 'test_crop',
    spawn,
  };
  TheSim.BindEnts(ents);
  TheSim.BindItems({ hasItemSpec: prefab => prefab === 'test_relic', restore: () => held });

  expect(SpawnSaveRecord({ prefab: 'test_relic', id: 'a', components: {} })).toBe(held);
  expect(spawn).not.toHaveBeenCalled();

  expect(SpawnSaveRecord({ prefab: 'test_crop', id: 'b', components: {}, x: 3, z: -4 })).toBe(placed);
  expect(spawn).toHaveBeenCalledExactlyOnceWith(
    'test_crop',
    expect.objectContaining({ x: 3, y: 0, z: -4 }),
    expect.objectContaining({ id: 'b', components: {} }),
  );

  expect(SpawnSaveRecord({ prefab: 'test_unknown', id: 'c', components: {} })).toBeUndefined();
  expect(warn).toHaveBeenCalledOnce();

  // A world being torn down makes nothing.
  ents.isDisposed = true;
  expect(SpawnSaveRecord({ prefab: 'test_crop', id: 'd', components: {} })).toBeUndefined();
  expect(spawn).toHaveBeenCalledOnce();
});
