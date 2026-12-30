import type * as THREE from 'three';
import { vi } from 'vitest';
import type { ReadonlyVector3 } from '../../packages/animation/src/transformRoot';
import type * as CANNON from 'cannon-es';
import { PrefabDisplayGroup } from '@dontstarve-web/display';
import type { TileStateQuery } from '@dontstarve-web/signals';
import {
  nightmareRockPrefabs,
  type NightmareRockId,
  NightmareRockInstance,
  type NightmareRockWorld,
} from '../../packages/prefab/src/nightmarerock';
import { PrefabEntityManager, type PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { worldFxPrefabs } from '../../packages/prefab/src/world_fx';
import { mockSpawnPrefab } from './mockSpawnPrefab';

/**
 * nightmarerock.lua's sanityrock and insanityrock on one world's PrefabEntityManager, with the fx prefabs their stategraph
 * spawns. `spawnPrefab` is that manager's, observed so the tests can read what was spawned.
 */
export function nightmareRockWorld(
  scene: THREE.Scene,
  world: Omit<NightmareRockWorld, 'spawnPrefab'>,
  options: { physics?: CANNON.World; tickingarea?: TileStateQuery } = {},
) {
  const displays = new PrefabDisplayGroup(scene);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', options);
  const spawnPrefab = vi.fn((prefab: string, position: ReadonlyVector3) => prefabs.spawn(prefab, position));
  mockSpawnPrefab(spawnPrefab);
  prefabs.register(worldFxPrefabs({ AllPlayers: () => [] }));
  prefabs.register(nightmareRockPrefabs({ ...world }));
  return {
    prefabs,
    spawnPrefab,
    spawn: (id: NightmareRockId, position: THREE.Vector3) => prefabs.spawnAs(NightmareRockInstance, id, position),
    exportRecords: () => prefabs.exportRecords(),
    /** The display group advances the awake rocks' clips. */
    update: (dt: number) => displays.update(dt),
    dispose: () => {
      prefabs.dispose();
      displays.dispose();
    },
  };
}
