import { SpriteState } from '@dontstarve-web/display';
import type { Vector3 } from 'three';
import { vi, type Mock } from 'vitest';
import { PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { TheSim } from '../../packages/prefab/src/TheSim';
import { CollapseFxInstance, isWorldFx, ShatterFxInstance } from '../../packages/prefab/src/world_fx';

type Spawner = (prefab: string, position: Vector3, skinId?: string) => unknown;

/** What answers the test's SpawnPrefab: `fx` the effects of world_fx.ts, and `spawn` the rest, or both. */
let answers: { spawn?: Spawner; fx?: Spawner } = {};
const isFx = (prefab: string) => prefab.startsWith('collapse_') || isWorldFx(prefab);

/** Puts one mock on TheSim, which resetTheWorld.ts takes away before the next test. */
function answer(given: typeof answers): void {
  if (vi.isMockFunction(TheSim.SpawnPrefab)) {
    Object.assign(answers, given);
    return;
  }
  const real = TheSim.SpawnPrefab.bind(TheSim);
  const current = (answers = { ...given });
  vi.spyOn(TheSim, 'SpawnPrefab').mockImplementation(((prefab: string, position: Vector3, skinId?: string) => {
    const spawn = (isFx(prefab) && current.fx) || current.spawn || real;
    // The arguments the caller leaves out are left out.
    return skinId === undefined ? spawn(prefab, position) : spawn(prefab, position, skinId);
  }) as never);
}

/**
 * Answers the global SpawnPrefab with `spawn` for the rest of the test, for one that watches what is spawned or hands in
 * stand-ins.
 */
export function mockSpawnPrefab(spawn: Spawner): void {
  answer({ spawn });
}

/** Answers SpawnPrefab of the effects of world_fx.ts with `spawn`, such as another manager's. */
export function mockFxSpawner(spawn: Spawner): void {
  answer({ fx: spawn });
}

/** What a test watches of the effects: each call has what the spawner does to the effect as further arguments. */
interface WorldFxMock {
  /** SpawnPrefab(prefab) at the position, then its Transform:SetScale(...) as an array. */
  spawn?(prefab: string, position: Vector3, scale?: readonly number[]): unknown;
  /** SpawnPrefab("collapse_" .. size), then fx:SetMaterial(material). */
  collapse?(size: string, position: Vector3, material?: string): unknown;
  /** SpawnPrefab("shatter"), then shatterfx:SetLevel(level). */
  shatter?(position: Vector3, level: number): unknown;
}

/** Hands the test's `fx` every effect spawned, in place of the entities; the spawners get stand-ins without art. */
export function mockWorldFx(fx: WorldFxMock): void {
  const sprite = () => new SpriteState({ name: '', none: true });
  /** Adds to a call what follows it, for a plain vi.fn(). */
  const extend = (mock: unknown, value: unknown) => {
    if (vi.isMockFunction(mock)) {
      (mock as Mock).mock.lastCall?.push(value);
    }
  };
  mockFxSpawner((prefab, position) => {
    if (prefab.startsWith('collapse_')) {
      const size = prefab.slice('collapse_'.length);
      const { collapse } = fx;
      const handler = (vi.isMockFunction(collapse) ? collapse.getMockImplementation() : collapse) ?? collapse;
      // A function that takes the material is called once it is known.
      const waits = handler !== undefined && handler.length > 2;
      const inst = new CollapseFxInstance(prefab, sprite());
      inst.SetMaterial = material => (waits ? collapse?.(size, position, material) : extend(collapse, material));
      if (!waits) {
        collapse?.(size, position);
      }
      return inst;
    }
    if (prefab === 'shatter') {
      const inst = new ShatterFxInstance(prefab, sprite());
      inst.SetLevel = level => void fx.shatter?.(position, level);
      return inst;
    }
    const inst = new PrefabInstance(prefab, sprite());
    fx.spawn?.(prefab, position);
    inst.setScale = ((...scale: number[]) => extend(fx.spawn, scale)) as never;
    return inst;
  });
}

/** The last entity SpawnPrefab gave for the prefab, under any of the mocks above. */
export function spawnedFx(prefab: string): PrefabInstance | undefined {
  const { calls, results } = vi.mocked(TheSim.SpawnPrefab).mock;
  return results[calls.findLastIndex(([name]) => name === prefab)]?.value;
}
