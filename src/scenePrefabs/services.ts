import { RENAMED_ITEM_IDS } from '@dontstarve-web/prefab/renamedItems';
import { SAVE_CATALOG } from '../save/catalog';
import type * as CANNON from 'cannon-es';
import type * as THREE from 'three';
import type { InventoryStack, InventoryStore } from '@dontstarve-web/inventory';
import type { SpriteResources } from '@dontstarve-web/display';
import type { ReadonlyVector3 } from '@dontstarve-web/animation/transformRoot';
import type { GroundCreep } from '../../packages/componets/src/groundcreep';
import { flingLoot, spawnGroundStack } from '@dontstarve-web/prefab/itemPrefabs';
import { GROUND_ITEM_DISPLAY_SPECS } from '@dontstarve-web/prefab/groundItems';
import {
  groundLootSpawner,
  type GroundItemDefinition,
  type GroundSpawnOptions,
} from '@dontstarve-web/prefab/groundPrefab';
import type { LootEntity, LootSpawn } from '../../packages/componets/src/lootdropper';
import type { PrefabEntityManager, PrefabInstance } from '@dontstarve-web/prefab/prefabInstance';
import { turfItemForTile } from '@dontstarve-web/prefab/turfs';
import type { TurfMap } from '@dontstarve-web/prefab/turfMap';
import type { WorldContext, WorldEventEmitter } from '@dontstarve-web/prefab/worldContext';
import type { FireFxHost } from '@dontstarve-web/prefab/treeFire';
import type { WorldFx } from '@dontstarve-web/prefab/world_fx';
import { Vector3 } from 'three';
import type { DynamicMusic } from '../../packages/componets/src/dynamicmusic';
import type { LootLaunch } from '../../packages/componets/src/inventoryphysics';
import type { camera, followCamera } from '../camera';
import type { groundDisplay, pathfinder } from '../building';
import type { player, playerInstance } from '../player';
import type { playerStats } from '../playerStats';
import type { dstLighting } from '../universal';
import type { WorldState } from '../worldState';
import type { PlaceableBuildingInteractionChange } from '../placeableBuilding';

export interface ScenePrefabServices {
  readonly world: CANNON.World;
  readonly worldState: WorldState;
  readonly inventory: InventoryStore;
  readonly worldEvents: WorldEventEmitter;
  readonly worldFx: WorldFx;
  readonly prefabFire: FireFxHost;
  readonly itemSprites: SpriteResources;
  readonly prefabBaseUrl: string;
  readonly dynamicMusic: DynamicMusic;
  /** TheWorld.GroundCreep. */
  readonly groundCreep: GroundCreep;
  /** TheWorld.components.walkableplatformmanager. */
  readonly walkableplatformmanager: import('../../packages/componets/src/walkableplatform').WalkablePlatformManager;
  /** TheWorld.components.farming_manager. */
  readonly farming_manager: import('../../packages/componets/src/farming_manager').FarmingManager;
  /** TheWorld.components.deerherding, which only a forest has. */
  readonly deerherding: import('../../packages/componets/src/deerherding').DeerHerding | undefined;
  /** TheWorld.components.klaussackloot. */
  readonly klaussackloot: import('../../packages/componets/src/klaussackloot').KlausSackLoot;
  readonly groundItems: ReturnType<typeof createGroundItems>;
  readonly onBuildingInteraction?: (change: PlaceableBuildingInteractionChange) => void;
  readonly shardLink: import('./terrain').ShardLink;
  readonly isCave: boolean;
  readonly topology: import('@dontstarve-web/prefab/topology').TopologySave | undefined;
  readonly mapHalfSize: number;
  readonly camera: typeof camera;
  readonly followCamera: typeof followCamera;
  readonly groundDisplay: typeof groundDisplay;
  readonly pathfinder: typeof pathfinder;
  readonly turfMap: TurfMap;
  readonly view: WorldContext;
  readonly player: typeof player;
  readonly playerInstance: typeof playerInstance;
  readonly playerStats: typeof playerStats;
  readonly scene: THREE.Scene;
  readonly dstLighting: typeof dstLighting;
}

export type ScenePrefabInputs<Keys extends keyof ScenePrefabServices> = Pick<ScenePrefabServices, Keys>;

export function createGroundItems(inventory: InventoryStore) {
  const spawner = { spawnItem: (state: InventoryStack) => inventory.entities.create(state) };
  return {
    spawnGroundItem: (definition: GroundItemDefinition, position: ReadonlyVector3, options?: GroundSpawnOptions) =>
      spawnGroundStack(spawner, definition, position, options),
    flingLoot: (definitions: Parameters<typeof flingLoot>[1], position: ReadonlyVector3, launch?: () => LootLaunch) =>
      flingLoot(spawner, definitions, position, launch),
  };
}

/** lootdropper:SpawnLootPrefab's SpawnPrefab of the items in the save catalog, and of the specific blueprints and
 * sketches; it finds no other prefab. */
export function catalogLootSpawner(
  groundItems: Pick<ScenePrefabServices['groundItems'], 'spawnGroundItem'>,
): LootSpawn {
  const spawn = groundLootSpawner(groundItems);
  return (prefab, position, skinId) =>
    SAVE_CATALOG.items[prefab] || RENAMED_ITEM_IDS.includes(prefab) ? spawn(prefab, position, skinId) : undefined;
}

/** lootdropper:SpawnLootPrefab's SpawnPrefab of an item, or of a world prefab with a body, such as houndfire. */
export function prefabLootSpawner(
  groundItems: Pick<ScenePrefabServices['groundItems'], 'spawnGroundItem'>,
  prefabs: PrefabEntityManager<string, PrefabInstance>,
): LootSpawn {
  const spawn = catalogLootSpawner(groundItems);
  return (prefab, position, skinId) =>
    spawn(prefab, position, skinId) ??
    (prefabs.has(prefab) ? (prefabs.spawn(prefab, position) as unknown as LootEntity) : undefined);
}

export function bindDugTurf(turfMap: TurfMap, groundItems: ScenePrefabServices['groundItems']): () => void {
  return turfMap.onDig((point, tileId) => {
    const itemId = turfItemForTile(tileId);
    if (!itemId) {
      return;
    }
    const spec = GROUND_ITEM_DISPLAY_SPECS[itemId];
    groundItems.flingLoot(
      [{ itemId, count: 1, name: spec.name, icon: spec.icon, atlas: spec.atlas }],
      new Vector3(point.x, 0, point.z),
    );
  });
}
