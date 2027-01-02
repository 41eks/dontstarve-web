import { batch, createRenderEffect, untrack, type ReadonlySignal } from '@dontstarve-web/signals';
import type { PrefabInstance } from './prefabInstance';

/**
 * inst:WatchWorldState(var, fn): `fn` runs as the value changes, until the returned stop or the entity's removal. Each
 * call watches once more, as in Lua.
 */
export function WatchWorldState<T>(inst: PrefabInstance, state: ReadonlySignal<T>, fn: (value: T) => void): () => void {
  let last = state.value;
  const stop = createRenderEffect(() => {
    const value = state.get();
    if (value !== last) {
      last = value;
      // In a batch, so that a signal `fn` writes does not run the next watcher before `fn` is done: Lua runs them in turn.
      batch(() => untrack(() => fn(value)));
    }
  });
  inst.onRemove(stop);
  return stop;
}
