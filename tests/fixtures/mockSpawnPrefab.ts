import type { Vector3 } from 'three';
import { vi } from 'vitest';
import { TheSim } from '../../packages/prefab/src/TheSim';

/**
 * Answers the global SpawnPrefab with `spawn` for the rest of the test, for one that watches what is spawned or hands in
 * stand-ins. The arguments the caller leaves out are left out; resetTheWorld.ts takes it away before the next test.
 */
export function mockSpawnPrefab(spawn: (prefab: string, position: Vector3, skinId?: string) => unknown): void {
  vi.spyOn(TheSim, 'SpawnPrefab').mockImplementation(((prefab: string, position: Vector3, skinId?: string) =>
    skinId === undefined ? spawn(prefab, position) : spawn(prefab, position, skinId)) as never);
}
