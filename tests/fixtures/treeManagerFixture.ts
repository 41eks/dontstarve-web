import { burnFxPrefabs } from '../../packages/prefab/src/burnFx';
import { mockDropLoot } from './mockSpawnPrefab';
import { PrefabDisplayGroup } from '@dontstarve-web/display';
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { vi } from 'vitest';
import type { TileStateQuery } from '@dontstarve-web/signals';
import {
  PrefabEntityManager,
  type PrefabEntityDefinition,
  type PrefabInstance,
} from '../../packages/prefab/src/prefabInstance';
import { worldFxPrefabs } from '../../packages/prefab/src/world_fx';

/** A test world's generic manager and the services the tree prefabs take from their world, including the fx they spawn. */
export function treeWorld<Extra extends object>(
  tickingarea: TileStateQuery,
  define: (
    world: ReturnType<typeof services> & Extra,
  ) => Readonly<Record<string, PrefabEntityDefinition<PrefabInstance>>>,
  extra: Extra,
  { scene = new THREE.Scene(), physics = new CANNON.World() }: { scene?: THREE.Scene; physics?: CANNON.World } = {},
) {
  const displays = new PrefabDisplayGroup(scene);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', { tickingarea, physics });
  prefabs.register(burnFxPrefabs());
  const world = { ...services(prefabs), ...extra };
  // The loot as SpawnPrefab is asked for it, one piece a call.
  mockDropLoot(world.dropLoot);
  prefabs.register(define(world));
  prefabs.register(worldFxPrefabs());
  let disposed = false;
  return {
    ...world,
    prefabs,
    displays,
    scene,
    physics,
    records: () => prefabs.exportRecords().map(({ record }) => record),
    dispose: () => {
      if (disposed) {
        return;
      }
      disposed = true;
      prefabs.dispose();
      displays.dispose();
    },
  };
}

function services(prefabs: PrefabEntityManager<string, PrefabInstance>) {
  return {
    camera: new THREE.PerspectiveCamera(),
    dropLoot: vi.fn(),
    spawnPrefab: (id: string, position: Parameters<typeof prefabs.spawn>[1]) => prefabs.spawn(id, position),
  };
}
