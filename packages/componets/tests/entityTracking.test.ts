import { expect, it, vi } from 'vitest';
import { EntityTracker } from '../src/entitytracker';
import { GroupTargeter } from '../src/grouptargeter';
import { ObjectSpawner } from '../src/objectspawner';

function entity(entityId: string) {
  const callbacks = new Set<() => void>();
  return {
    entityId,
    isRemoved: false,
    onRemove(fn: () => void) {
      callbacks.add(fn);
      return () => callbacks.delete(fn);
    },
    remove() {
      this.isRemoved = true;
      for (const fn of callbacks) {
        fn();
      }
    },
  };
}

it('resolves tracked and spawned entities only after loading and drops replaced subscriptions', () => {
  const first = entity('first'),
    replacement = entity('replacement');
  const tracker = new EntityTracker({});
  tracker.TrackEntity('child', first);
  tracker.TrackEntity('child', replacement);
  first.remove();
  expect(tracker.GetEntity('child')).toBe(replacement);

  const saved = tracker.OnSave()!;
  const restored = new EntityTracker({});
  restored.OnLoad(saved);
  const get = (id: string) => (id === replacement.entityId ? replacement : undefined);
  restored.LoadPostPass(get, saved);
  expect(restored.GetEntity('child')).toBe(replacement);

  const spawner = new ObjectSpawner({}, () => replacement);
  spawner.SpawnObject('item');
  const loaded = new ObjectSpawner({}, () => undefined);
  loaded.onnewobjectfn = vi.fn();
  loaded.LoadPostPass(get, spawner.OnSave()!);
  expect(loaded.objects).toEqual([replacement]);
  expect(loaded.onnewobjectfn).toHaveBeenCalledTimes(1);

  replacement.remove();
  expect(restored.OnSave()).toBeUndefined();
});

it('rebalances the group when a target is chosen or removed', () => {
  const first = entity('first'),
    second = entity('second');
  const group = new GroupTargeter({}, () => 0.25);
  group.AddTarget(first);
  group.AddTarget(second);
  const selected = group.SelectTarget();
  expect(selected).toBe(first);
  group.OnPickTarget(selected);
  expect([...group.GetTargets().values()]).toEqual([0.4, 0.6]);
  first.remove();
  expect([...group.GetTargets()]).toEqual([[second, 1]]);
  group.OnRemoveFromEntity();
  expect(group.num_targets).toBe(0);
});
