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
import type { Vector3 } from 'three';
import { FindValidPositionByFan } from '../../behaviours/src/simutil';
import type { ChildSpawner, ChildSpawnerChild } from '../../componets/src/childspawner';
import type { PrefabInstance } from './prefabInstance';
import { WORLD_SCALE } from './tile';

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

/** What followNightmarePhase watches: TheWorld.state.nightmarephase and inst:StopWatchingWorldState. */
export interface FollowedNightmarePhase {
  readonly phase: WorldContentSignal<WorldNightmarePhase>;
  StopWatchingWorldState(): void;
}

/**
 * inst:WatchWorldState("nightmarephase", fn) for what the save depends on (childspawner): it runs asleep too, where the
 * sources' `inst:IsAsleep()` branch applies the phase at once.
 */
export function followNightmarePhase<T extends PrefabInstance>(
  inst: T,
  getWatchWorldContent: GetWatchWorldContent | undefined,
  fn: (inst: T, phase: WorldNightmarePhase, instant: boolean) => void,
): FollowedNightmarePhase | undefined {
  const phase = getWatchWorldContent?.(WorldContentKey.NightmarePhase, stop => inst.onRemove(stop));
  if (!phase) {
    return undefined;
  }
  let previous = phase.value;
  const StopWatchingWorldState = createRenderEffect(() => {
    const next = phase.get();
    if (next !== previous) {
      previous = next;
      untrack(() => fn(inst, next, false));
    }
  });
  inst.onRemove(StopWatchingWorldState);
  return { phase, StopWatchingWorldState };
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
    readonly childspawner: Pick<ChildSpawner<{ getPosition(): Vector3 }, NightmareChild<unknown>>, Spawner>;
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

/** The world a nightmarelight or a fissure releases its children into. */
export interface NightmareChildWorld<Child> {
  /** SpawnPrefab(childname) at a point; undefined for a prefab the world does not have. */
  readonly spawnChild?: (prefab: string, position: Vector3) => Child | undefined;
  /** The ground FindWalkableOffset tests. */
  readonly isPassableAtPoint?: (position: Vector3) => boolean;
  /** The saved entity a childrenoutside id names, if it is a child the spawner can own. */
  readonly resolveChild?: (entity: unknown) => Child | undefined;
}

/**
 * childspawner.lua DoSpawnChild: SpawnPrefab(prefab) at a walkable point 0.5 past the spawner's physics radius (1 for
 * both), in one of 8 directions from a random start.
 */
export function spawnNightmareChild<Child>(
  inst: PrefabInstance,
  { spawnChild, isPassableAtPoint }: NightmareChildWorld<Child>,
  prefab: string,
): Child | undefined {
  if (!spawnChild) {
    return undefined;
  }
  const pos = inst.getPosition();
  const at = (offset: { x: number; z: number }) => pos.clone().set(pos.x + offset.x, 0, pos.z + offset.z);
  // FindWalkableOffset(Vector3(x, 0, z), math.random() * TWOPI, 0.5 + inst:GetPhysicsRadius(0), 8, false, true, NoHoles).
  const found = FindValidPositionByFan(
    Math.random() * 2 * Math.PI,
    (0.5 + 1) * WORLD_SCALE,
    8,
    offset => isPassableAtPoint?.(at(offset)) ?? true,
  );
  return found ? spawnChild(prefab, at(found.offset)) : undefined;
}
