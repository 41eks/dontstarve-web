import * as THREE from 'three';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { FARM_PLOW_ID, FARM_PLOW_ITEM_ID, FARM_PLOW_USES, FarmPlowInstance } from './farm_plow';
import { type MapEntities } from './mapEntities';
import type { PrefabEntityManager, PrefabInstance } from './prefabInstance';
import { snapToTileCenter, TILE_SIZE } from './tile';
import { WORLD_TILES, type TurfMap } from './turfMap';

/** farm_plow.lua can_plow_tile's ignored tags. */
const PLOW_IGNORE_TAGS = ['NOBLOCK', 'locomotor', 'NOCLICK', 'FX', 'DECOR'];

/** The world's entities: TheSim:FindEntities, Map:GetEntitiesOnTileAtPoint and SpawnPrefab. */
export interface FarmEntities
  extends MapEntities,
    Pick<PrefabEntityManager<string, PrefabInstance>, 'spawn' | 'spawnAs'> {
  instances(prefabId: string): Iterable<PrefabInstance>;
}
export interface FarmMap {
  /** farm_plow_item's can_plow_tile; `inst` is the item being deployed. */
  canDeploy(point: THREE.Vector3, inst?: object): boolean;
  /** farm_plow_item's item_ondeploy. */
  deploy(point: THREE.Vector3, item: ItemEntity): boolean;
  dispose(): void;
}

function tileCenter(point: Pick<THREE.Vector3, 'x' | 'z'>): THREE.Vector3 {
  const center = snapToTileCenter(point);
  return new THREE.Vector3(center.x, 0, center.z);
}
const tileOf = (point: Pick<THREE.Vector3, 'x' | 'z'>) =>
  `${Math.floor(point.x / TILE_SIZE)},${Math.floor(point.z / TILE_SIZE)}`;

/** farm_plow_item's placement, and the collapse of the soil on a tile that is dug back up. */
export function createFarmMap({ turf, entities }: { turf: TurfMap; entities: FarmEntities }): FarmMap {
  const map: FarmMap = {
    canDeploy(point, inst) {
      if (!turf.canPlow(point) || turf.GetTileAtPoint(point.x, point.y, point.z) === WORLD_TILES.INVALID) {
        return false;
      }
      return !entities
        .GetEntitiesOnTileAtPoint(point)
        .some(ent => ent !== inst && !PLOW_IGNORE_TAGS.some(tag => ent.hasTag(tag)));
    },
    deploy(point, item) {
      if (!map.canDeploy(point)) {
        return false;
      }
      if (
        item.prefab !== FARM_PLOW_ITEM_ID ||
        item.isRemoved ||
        item.components.inventoryitem.owner ||
        item.components.stackable.stacksize !== 1
      ) {
        throw new Error('Deployment requires one detached farm_plow_item');
      }
      // item_ondeploy: SpawnPrefab("farm_plow") at the tile centre, finiteuses:Use(1), then the item's save record.
      const plow = entities.spawnAs(FarmPlowInstance, FARM_PLOW_ID, tileCenter(point));
      item.components.finiteuses.setMaxUses(FARM_PLOW_USES);
      item.components.finiteuses.use(1);
      if (!item.isRemoved) {
        plow.deploy_item_save_record = item.GetSaveRecord();
        item.remove();
      }
      return true;
    },
    dispose: () => stopDig(),
  };
  // Digging a farming tile back up collapses the soil on it.
  const stopDig = turf.onDig(point => {
    const tile = tileOf(point);
    for (const soil of [...entities.instances('farm_soil')]) {
      if (tileOf(soil.position) === tile) {
        soil.PushEvent('collapsesoil');
      }
    }
  });
  return map;
}
