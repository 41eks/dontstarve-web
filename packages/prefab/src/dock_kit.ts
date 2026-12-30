import { addComponent } from './components';
import { IsDeployPointClear, IsNearOther, type MapEntities, type NearOther } from './mapEntities';
import * as THREE from 'three';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { Deployable } from '../../componets/src/deployable';
import type { DockMap } from '../../componets/src/dockmanager';
import { PlaySound } from './sound';
import { snapToTileCenter, TILE_SIZE } from './tile';
import { TurfMap, WORLD_TILES, isLandTile } from './turfMap';
import { TheWorld } from './TheWorld';

export const DOCK_KIT_ID = 'dock_kit';
/** TUNING.STACK_SIZE_MEDITEM, the stackable default dock_kit.lua sets. */
export const DOCK_KIT_MAX_STACK = 20;
const SCALE = TILE_SIZE / 4;
/** (TILE_SCALE / 2) + 1.2 in DST units: CanDeployDockAtPoint's min_distance_from_entities. */
const MIN_DISTANCE_FROM_ENTITIES = (4 / 2 + 1.2) * SCALE;
const DOCK_DEPLOY_SOUND = 'dontstarve/common/together/boat/damage' as const;

/** tilegroups.lua classification: void tiles are neither land nor ocean. */
export const dockMapOf = (turf: TurfMap): DockMap => ({
  cellRange: () => turf.cellRange(),
  tileCoordsAtPoint: point => turf.GetTileCoordsAtPoint(point.x, point.y, point.z),
  getTile: (col, row) => turf.GetTile(col, row),
  setTile: (col, row, tile, under) => turf.SetTile(col, row, tile as never, under as never),
  cellsOfTile: tile => turf.cellsOfTile(tile),
  isLandTile,
  isTemporaryTile: tile => tile === WORLD_TILES.FARMING_SOIL || tile === WORLD_TILES.MONKEY_DOCK,
});

const cellOf = (point: Pick<THREE.Vector3, 'x' | 'z'>): [number, number] => [
  Math.floor(point.x / TILE_SIZE),
  Math.floor(point.z / TILE_SIZE),
];

/** TheWorld.Map:CanDeployDockAtPoint, as dock_kit.lua reaches it. */
export function createDockMap(turf: TurfMap, ents: MapEntities) {
  const map = dockMapOf(turf);
  const isDockNearOtherOnOcean = dockNearOtherOnOcean(turf);
  return {
    /**
     * CLIENT_CanDeployDockKit followed by Map:CanDeployDockAtPoint: an ocean tile touching permanent land or a dock,
     * with no dockjammer on it and nothing standing in the water within the dock's footprint.
     */
    canDeployDock(point: THREE.Vector3): boolean {
      const [col, row] = cellOf(point),
        snapped = snapToTileCenter(point);
      const center = new THREE.Vector3(snapped.x, 0, snapped.z);
      if (turf.GetTile(col, row) !== WORLD_TILES.OCEAN_COASTAL) {
        return false;
      }
      let adjacent = false;
      for (let dx = -1; dx <= 1 && !adjacent; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          if ((dx !== 0 || dz !== 0) && map.isLandTile(map.getTile(col + dx, row + dz))) {
            adjacent = true;
            break;
          }
        }
      }
      if (!adjacent) {
        return false;
      }
      if (ents.GetEntitiesOnTileAtPoint(center).some(entity => entity.hasTag('dockjammer'))) {
        return false;
      }
      return IsDeployPointClear(center, undefined, MIN_DISTANCE_FROM_ENTITIES, isDockNearOtherOnOcean);
    },
  };
}

/** dock_kit.lua: tags, deployable(CUSTOM) with its gridplacer, and on_deploy consuming one kit. */
export function configureDockKitEntity(entity: ItemEntity): void {
  if (entity.prefab !== DOCK_KIT_ID || entity.components.deployable) {
    return;
  }
  for (const tag of ['groundtile', 'deploykititem', 'usedeployspacingasoffset', 'deployable']) {
    entity.addTag(tag);
  }
  addComponent(
    entity,
    'deployable',
    Deployable,
    (point, deployer) => {
      // PlaySoundWithParams("turnoftides/common/together/boat/damage", { intensity = 0.8 }) on the deployer.
      PlaySound(DOCK_DEPLOY_SOUND, deployer.position).setParameter?.('intensity', 0.8);
      // Lua 39-42: a deployable tile always touches land or a connected dock.
      TheWorld.components.dockmanager!.CreateDockAtPoint(point, WORLD_TILES.MONKEY_DOCK);
      TheWorld.components.dockmanager!.ResolveDockSafetyAtPoint(point);
      entity.remove();
    },
    { mode: 'CUSTOM', spacing: 2 * SCALE, usegridplacer: true, candeploy: (point, map) => map.canDeployDock(point) },
  );
}

/** map.lua IsDockNearOtherOnOcean: IsNearOther, for entities not standing on visual ground. */
function dockNearOtherOnOcean(turf: TurfMap): NearOther {
  return (other, pt, minSpacing) => {
    const position = other.getPosition();
    return IsNearOther(other, pt, minSpacing) && !isLandTile(turf.GetTile(...cellOf(position)));
  };
}
