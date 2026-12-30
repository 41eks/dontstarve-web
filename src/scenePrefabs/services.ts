import type * as CANNON from 'cannon-es';
import type * as THREE from 'three';
import type { InventoryStore } from '@dontstarve-web/inventory';
import type { SpriteResources } from '@dontstarve-web/display';
import type { GroundCreep } from '../../packages/componets/src/groundcreep';
import { flingLoot } from '@dontstarve-web/prefab/itemPrefabs';
import { turfItemForTile } from '@dontstarve-web/prefab/turfs';
import type { TurfMap } from '@dontstarve-web/prefab/turfMap';
import type { WorldContext } from '@dontstarve-web/prefab/worldContext';
import type { FireFxHost } from '@dontstarve-web/prefab/treeFire';
import { Vector3 } from 'three';
import type { DynamicMusic } from '../../packages/componets/src/dynamicmusic';
import type { camera, followCamera } from '../camera';
import type { groundDisplay } from '../building';
import type { player, playerInstance } from '../player';
import type { playerStats } from '../playerStats';
import type { dstLighting } from '../universal';
import type { WorldState } from '../worldState';
import type { PlaceableBuildingInteractionChange } from '../placeableBuilding';

export interface ScenePrefabServices {
  readonly world: CANNON.World;
  readonly worldState: WorldState;
  readonly inventory: InventoryStore;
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
  readonly onBuildingInteraction?: (change: PlaceableBuildingInteractionChange) => void;
  readonly shardLink: import('./terrain').ShardLink;
  readonly topology: import('@dontstarve-web/prefab/topology').TopologySave | undefined;
  readonly mapHalfSize: number;
  readonly camera: typeof camera;
  readonly followCamera: typeof followCamera;
  readonly groundDisplay: typeof groundDisplay;
  readonly turfMap: TurfMap;
  readonly view: WorldContext;
  readonly player: typeof player;
  readonly playerInstance: typeof playerInstance;
  readonly playerStats: typeof playerStats;
  readonly scene: THREE.Scene;
  readonly dstLighting: typeof dstLighting;
}

export type ScenePrefabInputs<Keys extends keyof ScenePrefabServices> = Pick<ScenePrefabServices, Keys>;

export function bindDugTurf(turfMap: TurfMap): () => void {
  return turfMap.onDig((point, tileId) => {
    const itemId = turfItemForTile(tileId);
    if (itemId) {
      flingLoot([{ itemId, count: 1 }], new Vector3(point.x, 0, point.z));
    }
  });
}
