import {
  createEffect,
  createMemo,
  createRenderEffect,
  untrack,
  WorldContentKey,
  type GetWatchWorldContent,
  type WorldContentSignal,
  type WorldNightmarePhase,
} from '@dontstarve-web/signals';
import type { ChildSpawner, ChildSpawnerChild } from '../../componets/src/childspawner';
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

/**
 * inst:WatchWorldState("nightmarephase", fn) for what the save depends on (childspawner): it runs asleep too, where the
 * sources' `inst:IsAsleep()` branch applies the phase at once.
 */
export function followNightmarePhase<T extends PrefabInstance>(
  inst: T,
  getWatchWorldContent: GetWatchWorldContent | undefined,
  fn: (inst: T, phase: WorldNightmarePhase, instant: boolean) => void,
): WorldContentSignal<WorldNightmarePhase> | undefined {
  const phase = getWatchWorldContent?.(WorldContentKey.NightmarePhase, stop => inst.onRemove(stop));
  if (!phase) {
    return undefined;
  }
  let previous = phase.value;
  inst.onRemove(
    createRenderEffect(() => {
      const next = phase.get();
      if (next !== previous) {
        previous = next;
        untrack(() => fn(inst, next, false));
      }
    }),
  );
  return phase;
}

/** A crawlingnightmare or nightmarebeak outside, as ReturnChildren reaches its components. */
export interface NightmareChild<Home> extends ChildSpawnerChild<Home> {
  readonly components: {
    readonly combat?: { SetTarget(target: undefined): void };
    readonly lootdropper?: { SetLoot(loot: readonly string[]): void; SetChanceLootTable(name: undefined): void };
    readonly health?: { Kill(): void };
  };
}

type Spawner = 'StartSpawning' | 'StopSpawning' | 'StartRegen' | 'StopRegen' | 'childrenoutside';
interface SpawnsNightmares {
  readonly components: {
    readonly childspawner: Pick<ChildSpawner<unknown, NightmareChild<unknown>>, Spawner>;
  };
}

/** The wild and dawn phases' StartSpawning and StopRegen. */
export function spawnNightmares(inst: SpawnsNightmares): void {
  inst.components.childspawner.StartSpawning();
  inst.components.childspawner.StopRegen();
}

/** nightmarelight.lua / nightmarefissure.lua ReturnChildren: each child outside drops its target and dies without loot. */
function ReturnChildren(inst: SpawnsNightmares): void {
  for (const child of [...inst.components.childspawner.childrenoutside]) {
    child.components.combat?.SetTarget(undefined);
    if (child.components.lootdropper !== undefined) {
      child.components.lootdropper.SetLoot([]);
      child.components.lootdropper.SetChanceLootTable(undefined);
    }
    child.components.health?.Kill();
  }
}

/** The calm phase's StopSpawning, StartRegen and ReturnChildren. */
export function returnNightmares(inst: SpawnsNightmares): void {
  inst.components.childspawner.StopSpawning();
  inst.components.childspawner.StartRegen();
  ReturnChildren(inst);
}
