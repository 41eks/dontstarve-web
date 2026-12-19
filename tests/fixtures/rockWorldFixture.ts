import type * as THREE from 'three';
import { PrefabDisplayGroup } from '@dontstarve-web/display';
import type { HandEquipment, ReadonlySignal, TileStateQuery } from '@dontstarve-web/signals';
import { PrefabEntityManager, type PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { petrifiedTreePrefabs, rockPrefabs } from '../../packages/prefab/src/rocks';
import { caveinBoulderPrefabs } from '../../packages/prefab/src/cavein_boulder';
import { moonrockseedPrefabs } from '../../packages/prefab/src/moonrockseed';
import type { SpawnGroundItem } from '../../packages/prefab/src/groundPrefab';

/** One world's shared prefab manager with the rock, cave-in boulder and celestial orb prefabs registered. */
export function rockWorld(
  scene: THREE.Scene,
  options: {
    tickingarea?: TileStateQuery;
    spawnGroundItem?: SpawnGroundItem;
    handEquipment?: ReadonlySignal<HandEquipment | null>;
  } = {},
) {
  const spawnGroundItem = options.spawnGroundItem ?? (() => undefined);
  const displays = new PrefabDisplayGroup(scene);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: options.tickingarea,
  });
  prefabs.register(
    rockPrefabs({
      spawnGroundItem,
      spawnPrefab: (id, position) => prefabs.spawn(id, position),
    }),
  );
  prefabs.register(
    petrifiedTreePrefabs({
      spawnGroundItem,
      spawnPrefab: (id, position) => prefabs.spawn(id, position),
    }),
  );
  prefabs.register(caveinBoulderPrefabs({ spawnGroundItem }));
  prefabs.register(moonrockseedPrefabs());
  return {
    displays,
    prefabs,
    spawn: (id: string, position: THREE.Vector3, saved?: Parameters<typeof prefabs.spawn>[2]) =>
      prefabs.spawn(id, position, saved).transform.model,
    exportRecords: () => prefabs.exportRecords(),
    dispose() {
      prefabs.dispose();
      displays.dispose();
    },
  };
}
