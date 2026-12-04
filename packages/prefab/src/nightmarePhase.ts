import {
  createEffect,
  createMemo,
  untrack,
  WorldContentKey,
  type GetWatchWorldContent,
  type WorldContentSignal,
  type WorldNightmarePhase,
} from '@dontstarve-web/signals';
import type { PrefabInstance } from './prefabInstance';

/**
 * inst:WatchWorldState("nightmarephase", fn) for an appearance nothing saves: fn runs when the phase changes while the
 * entity is awake. A change it slept through reaches fn once as it wakes, with `instant`, which is what the sources'
 * `instant or inst:IsAsleep()` branch has shown by then.
 */
export function watchNightmarePhase<T extends PrefabInstance>(
  inst: T,
  getWatchWorldContent: GetWatchWorldContent | undefined,
  fn: (inst: T, phase: WorldNightmarePhase, instant: boolean) => void,
): WorldContentSignal<WorldNightmarePhase> | undefined {
  if (!getWatchWorldContent) {
    return undefined;
  }
  const awake = createMemo(() => inst.status.get() === 'active');
  const phase = getWatchWorldContent(WorldContentKey.NightmarePhase, stop => inst.onRemove(stop), { active: awake });
  let previous = phase.value,
    wasAwake = awake.value;
  const stop = createEffect(() => {
    const isAwake = awake.get(),
      next = phase.get(),
      waking = isAwake && !wasAwake;
    wasAwake = isAwake;
    if (next !== previous) {
      previous = next;
      untrack(() => fn(inst, next, waking));
    }
  });
  inst.onRemove(() => {
    stop();
    awake.dispose();
  });
  return phase;
}
