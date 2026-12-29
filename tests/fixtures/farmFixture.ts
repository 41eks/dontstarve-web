import { EventEmitter } from '@dontstarve-web/signals';
import type { WorldEvents } from '../../packages/prefab/src/worldContext';
import * as THREE from 'three';
import type { ReadonlyVector3 } from '@dontstarve-web/animation/transformRoot';
import type { HeldEntityRecord } from '../../packages/prefab/src/saveRecord';
import { PrefabDisplayGroup } from '@dontstarve-web/display';
import { scheduler } from '../../packages/componets/src/gameTimeScheduler';
import { farmPrefabs, FARM_DECOR_IDS, FARM_PLOW_ID, type FarmWorld } from '../../packages/prefab/src/farm_plow';
import { FARM_PLANT_IDS, farmPlantPrefabs, type FarmPlantWorld } from '../../packages/prefab/src/farm_plants';
import { herdPrefabs } from '../../packages/prefab/src/herds';
import {
  getBoundWatchWorldContent,
  getWatchWorldContent as watchWorldContent,
  type GetWatchWorldContent,
} from '@dontstarve-web/signals';
import { createTestWorldSources } from './worldContentFixture';
import { createFarmMap } from '../../packages/prefab/src/farmMap';
import {
  LoadPostPass,
  PrefabEntityManager,
  type NewEnt,
  type PrefabInstance,
} from '../../packages/prefab/src/prefabInstance';
import type { EntityPersistData } from '../../packages/prefab/src/saveRecord';
import { newEntityId } from '../../packages/prefab/src/saveRecord';
import type { TurfMap } from '../../packages/prefab/src/turfMap';
import { TheWorld } from '../../packages/prefab/src/TheWorld';

/** The farm prefabs on a shared manager with TheWorld.Map's soil functions, as the scene registers them. */
export function farmFixture(
  scene: THREE.Scene,
  turf: TurfMap,
  options: {
    random?: () => number;
    spawnSaveRecord?: (position: THREE.Vector3, item: HeldEntityRecord) => void;
    spawnLoot?: (itemId: string, position: THREE.Vector3) => void;
    fx?: FarmWorld['fx'];
    plants?: Partial<FarmPlantWorld>;
  } = {},
) {
  const displays = new PrefabDisplayGroup(scene);
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {});
  TheWorld.BindMap(turf);
  const map = createFarmMap({ turf, entities: prefabs });
  prefabs.register(
    farmPrefabs({
      map,
      fx: options.fx,
      random: options.random,
      spawnPrefab: (prefab, position) => prefabs.spawn(prefab, position),
      spawnSaveRecord: options.spawnSaveRecord ?? (() => {}),
      spawnLoot: options.spawnLoot,
    }),
  );
  const sources = createTestWorldSources();
  const getWatchWorldContent: GetWatchWorldContent =
    getBoundWatchWorldContent() ?? ((key, cleanup) => watchWorldContent(key, cleanup, sources));
  const spawnPrefab = (prefab: string, position: ReadonlyVector3) =>
    prefabs.has(prefab) ? prefabs.spawn(prefab, position) : undefined;
  prefabs.register(herdPrefabs({ getWatchWorldContent, spawnPrefab }));
  prefabs.register(
    farmPlantPrefabs({
      getWatchWorldContent,
      worldEvents: new EventEmitter<WorldEvents>(),
      fx: options.fx as FarmPlantWorld['fx'],
      spawnLoot: () => undefined,
      spawnPrefab,
      GetEntitiesOnTileAtPoint: position => prefabs.GetEntitiesOnTileAtPoint(position),
      ...options.plants,
    }),
  );
  const records = (ids: readonly string[]) => prefabs.exportRecords().filter(({ prefabId }) => ids.includes(prefabId));
  return {
    displays,
    prefabs,
    map,
    /** SpawnPrefab, or SpawnSaveRecord when components or an id are given. */
    spawn: (prefab: string, position: THREE.Vector3, components?: EntityPersistData, id?: string) =>
      prefabs.spawn(
        prefab,
        position,
        components || id ? { id: id ?? newEntityId(), components: components ?? {} } : undefined,
      ),
    /**
     * One load, as EntityRegistry.restoreAll runs PopulateWorld: SpawnSaveRecord of each record in order, then the post
     * pass over every entity it restored.
     */
    load(saved: readonly { prefab: string; position: THREE.Vector3; id: string; components: EntityPersistData }[]) {
      const newents = new Map<string, NewEnt>();
      for (const { prefab, position, id, components } of saved) {
        newents.set(id, { entity: prefabs.spawn(prefab, position, { id, components }), data: components });
      }
      LoadPostPass(newents);
    },
    plows: () => records([FARM_PLOW_ID]).map(({ record }) => record),
    plants: () => records(FARM_PLANT_IDS),
    decor: () => records(FARM_DECOR_IDS),
    /** Game time and the displays' clips, a tenth of a second at a time. */
    async advance(seconds: number) {
      for (let i = 0; i < Math.ceil(seconds / 0.1 - 1e-9); i++) {
        scheduler.advance(0.1);
        displays.update(0.1);
        await new Promise<void>(resolve => setTimeout(resolve, 0));
      }
    },
    dispose() {
      map.dispose();
      prefabs.dispose();
      displays.dispose();
    },
  };
}
