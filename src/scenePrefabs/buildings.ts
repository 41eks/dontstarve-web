import { flingLoot } from '@dontstarve-web/prefab/itemPrefabs';
import { getShadowContainer } from '@dontstarve-web/prefab/chester';
import { ruinsRelicRegistration } from '@dontstarve-web/prefab/ruinsrelic';
import { TUNING } from '../tuning';
import { GetTemperatureAtXZ } from '../../packages/componets/src/temperatureoverrider';
import { archivePropsRegistration } from '@dontstarve-web/prefab/archive_props';
import { houndboneRegistration } from '@dontstarve-web/prefab/houndbone';
import { skeletonRegistration } from '@dontstarve-web/prefab/skeleton';
import { pigKingRegistration } from '@dontstarve-web/prefab/pigking';
import { atriumFenceRegistration } from '@dontstarve-web/prefab/atrium_fence';
import { atriumGateRegistration } from '@dontstarve-web/prefab/atrium_gate';
import { chessJunkRegistration } from '@dontstarve-web/prefab/chessjunk';
import { chesspieceRegistration } from '@dontstarve-web/prefab/chesspieces';
import { PlaceableBuildingPlacement } from '../placeableBuilding';
import { PREFAB_DEFINITIONS } from '../prefabDefinitions';
import { registerPrefabFamily, type ScenePrefabTarget } from './registry';
import type { ScenePrefabInputs } from './services';

export function registerBuildings(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    inventory,
    prefabFire,
    dynamicMusic,
    onBuildingInteraction,
    playerInstance,
    view,
  }: ScenePrefabInputs<
    | 'worldState'
    | 'world'
    | 'inventory'
    | 'prefabFire'
    | 'dynamicMusic'
    | 'onBuildingInteraction'
    | 'playerInstance'
    | 'view'
  >,
) {
  const { prefabs, registry } = target;
  const buildingPlacement = new PlaceableBuildingPlacement(
    {
      ...view,
      physics: world,
      fire: prefabFire,
      weather: worldState.weather,
      dynamicMusic,
      getLocalTemperature: (x, z) => GetTemperatureAtXZ(() => worldState.temperature.value, x, z),
      itemEntities: inventory.entities,
      cycle: worldState.cycle,
      tickingarea: worldState.tickingarea,
      perishClock: worldState.perishClock,
      secondsUntilNextDay: now => TUNING.TOTAL_DAY_TIME - (now % TUNING.TOTAL_DAY_TIME),
      getShadowContainer: () => getShadowContainer(prefabs),
      restoreItem: record => {
        const entity = inventory.entities.restore(record);
        inventory.configureItem(entity);
        return entity;
      },
      dropItem: (entity, position) => {
        inventory.DropItem(entity, true, undefined, position);
      },
      registerContainer: (id, container) => inventory.registerContainer(id, container),
      unregisterContainer: (id, container) => inventory.unregisterContainer(id, container),
      dropLoot: (items, position, launch) => {
        flingLoot(items, position, launch);
      },
    },
    (recipe, point, skin) => playerInstance.components.builder?.CanBuildAtPoint(recipe, point, skin) ?? false,
    onBuildingInteraction,
    prefabs,
  );
  registry.register(PREFAB_DEFINITIONS.buildings, {
    restore: (id, record) => buildingPlacement.spawnFromSave(id, record),
    debugSpawn: (id, position) => buildingPlacement.spawn(id, position),
    exportRecords: () => buildingPlacement.exportRecords(),
    update: dt => buildingPlacement.update(dt),
    renderEntities: () => buildingPlacement.renderEntities,
    dispose: () => buildingPlacement.dispose(),
  });
  return buildingPlacement;
}

export function registerArchiveProps(target: ScenePrefabTarget, { view }: ScenePrefabInputs<'view'>) {
  registerPrefabFamily(target, archivePropsRegistration, {
    cameraFacing: view.cameraFacing,
  });
}

export function registerHoundbones(target: ScenePrefabTarget) {
  registerPrefabFamily(target, houndboneRegistration);
}

export function registerSkeletons(target: ScenePrefabTarget) {
  registerPrefabFamily(target, skeletonRegistration);
}

export function registerPigKings(target: ScenePrefabTarget, { followCamera }: ScenePrefabInputs<'followCamera'>) {
  registerPrefabFamily(target, pigKingRegistration, {
    TheCamera: followCamera,
    dropLoot: (items, position, launch) => {
      flingLoot(items, position, launch);
    },
  });
}

export function registerAtriumFence(target: ScenePrefabTarget, { world }: ScenePrefabInputs<'world'>) {
  registerPrefabFamily(target, atriumFenceRegistration, { physics: world });
}

export function registerAtriumGate(target: ScenePrefabTarget) {
  registerPrefabFamily(target, atriumGateRegistration);
}

export function registerRuinsRelics(target: ScenePrefabTarget) {
  registerPrefabFamily(target, ruinsRelicRegistration, {
    dropLoot: (items, position) => flingLoot(items, position),
  });
}

export function registerChessJunk(target: ScenePrefabTarget) {
  registerPrefabFamily(target, chessJunkRegistration, {
    dropLoot: (items, position) => flingLoot(items, position),
  });
}

export function registerChesspieces(target: ScenePrefabTarget) {
  registerPrefabFamily(target, chesspieceRegistration);
}
