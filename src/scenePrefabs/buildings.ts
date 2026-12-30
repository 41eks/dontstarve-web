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
import { SAVE_CATALOG } from '../save/catalog';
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
    groundItems,
    dynamicMusic,
    onBuildingInteraction,
    pathfinder,
    view,
    playerInstance,
  }: ScenePrefabInputs<
    | 'worldState'
    | 'world'
    | 'inventory'
    | 'prefabFire'
    | 'groundItems'
    | 'dynamicMusic'
    | 'onBuildingInteraction'
    | 'pathfinder'
    | 'view'
    | 'playerInstance'
  >,
) {
  const { prefabs, registry } = target;
  const buildingPlacement = new PlaceableBuildingPlacement(
    {
      ...view,
      physics: world,
      pathfinder,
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
      spawnGroundItem: groundItems.spawnGroundItem,
      spawnItem: state => {
        const entity = inventory.entities.create(state);
        inventory.configureItem(entity);
        return entity;
      },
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
        groundItems.flingLoot(
          items.map(item => ({ ...SAVE_CATALOG.items[item.itemId], ...item })),
          position,
          launch,
        );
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

export function registerArchiveProps(
  target: ScenePrefabTarget,
  { groundItems, view }: ScenePrefabInputs<'groundItems' | 'view'>,
) {
  registerPrefabFamily(target, archivePropsRegistration, {
    cameraFacing: view.cameraFacing,
    spawnGroundItem: groundItems.spawnGroundItem,
  });
}

export function registerHoundbones(target: ScenePrefabTarget, { groundItems }: ScenePrefabInputs<'groundItems'>) {
  registerPrefabFamily(target, houndboneRegistration, {
    spawnGroundItem: groundItems.spawnGroundItem,
  });
}

export function registerSkeletons(target: ScenePrefabTarget, { groundItems }: ScenePrefabInputs<'groundItems'>) {
  registerPrefabFamily(target, skeletonRegistration, {
    spawnGroundItem: groundItems.spawnGroundItem,
  });
}

export function registerPigKings(
  target: ScenePrefabTarget,
  { groundItems, followCamera }: ScenePrefabInputs<'groundItems' | 'followCamera'>,
) {
  registerPrefabFamily(target, pigKingRegistration, {
    TheCamera: followCamera,
    dropLoot: (items, position, launch) => {
      groundItems.flingLoot(
        items.map(item => ({ ...SAVE_CATALOG.items[item.itemId], ...item })),
        position,
        launch,
      );
    },
  });
}

export function registerAtriumFence(
  target: ScenePrefabTarget,
  { world, playerInstance }: ScenePrefabInputs<'world' | 'playerInstance'>,
) {
  registerPrefabFamily(target, atriumFenceRegistration, {
    physics: world,
    getPlayers: () => [playerInstance],
  });
}

export function registerAtriumGate(
  target: ScenePrefabTarget,
  { pathfinder, groundItems }: ScenePrefabInputs<'pathfinder' | 'groundItems'>,
) {
  registerPrefabFamily(target, atriumGateRegistration, {
    pathfinder,
    spawnGroundItem: groundItems.spawnGroundItem,
  });
}

export function registerRuinsRelics(target: ScenePrefabTarget, { groundItems }: ScenePrefabInputs<'groundItems'>) {
  registerPrefabFamily(target, ruinsRelicRegistration, {
    dropLoot: (items, position) =>
      groundItems.flingLoot(
        items.map(item => ({ ...SAVE_CATALOG.items[item.itemId], ...item })),
        position,
      ),
  });
}

export function registerChessJunk(target: ScenePrefabTarget, { groundItems }: ScenePrefabInputs<'groundItems'>) {
  registerPrefabFamily(target, chessJunkRegistration, {
    dropLoot: (items, position) =>
      groundItems.flingLoot(
        items.map(item => ({ ...SAVE_CATALOG.items[item.itemId], ...item })),
        position,
      ),
  });
}

export function registerChesspieces(target: ScenePrefabTarget, { groundItems }: ScenePrefabInputs<'groundItems'>) {
  registerPrefabFamily(target, chesspieceRegistration, {
    spawnGroundItem: groundItems.spawnGroundItem,
  });
}
