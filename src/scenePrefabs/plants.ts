import { TUNING } from '../tuning';
import { GetTemperatureAtXZ } from '../../packages/componets/src/temperatureoverrider';
import * as THREE from 'three';
import { moonTreeRegistration } from '@dontstarve-web/prefab/moontree';
import { farmRegistration } from '@dontstarve-web/prefab/farm_plow';
import { createFarmMap, type FarmMap } from '@dontstarve-web/prefab/farmMap';
import { bulbPlantRegistration } from '@dontstarve-web/prefab/bulb_plant';
import { oceanTreeRegistration } from '@dontstarve-web/prefab/oceantree';
import { mushroomPlantRegistration } from '@dontstarve-web/prefab/mushroom_plant';
import { mushtreeRegistration } from '@dontstarve-web/prefab/mushtree';
import { marbleShrubRegistration, MarbleShrubInstance } from '@dontstarve-web/prefab/marbleshrub';
import { marbleBeanSaplingRegistration } from '@dontstarve-web/prefab/marblebean_sapling';
import { pineconeSaplingRegistration } from '@dontstarve-web/prefab/pinecone_sapling';
import { rockAvocadoSaplingRegistration } from '@dontstarve-web/prefab/rock_avocado_fruit_sprout_sapling';
import { rockAvocadoBushRegistration } from '@dontstarve-web/prefab/rock_avocado_bush';
import { berrybushRegistration } from '@dontstarve-web/prefab/berrybush';
import { monkeytailRegistration } from '@dontstarve-web/prefab/monkeytail';
import { grassRegistration } from '@dontstarve-web/prefab/grass';
import { caveFernRegistration } from '@dontstarve-web/prefab/cave_fern';
import { carrotPlantedRegistration } from '@dontstarve-web/prefab/carrot_planted';
import { monkeybarrelRegistration } from '@dontstarve-web/prefab/monkeybarrel';
import { caveBananaTreeRegistration } from '@dontstarve-web/prefab/cave_banana_tree';
import { lichenRegistration } from '@dontstarve-web/prefab/lichen';
import { cactusRegistration } from '@dontstarve-web/prefab/cactus';
import { farmPlotRegistration } from '@dontstarve-web/prefab/farmplot';
import { plantNormalRegistration } from '@dontstarve-web/prefab/plant_normal';
import { tumbleweedRegistration } from '@dontstarve-web/prefab/tumbleweed';
import { saplingRegistration } from '@dontstarve-web/prefab/sapling';
import { marshPlantRegistration } from '@dontstarve-web/prefab/marsh_plant';
import { flowerRegistration } from '@dontstarve-web/prefab/flower';
import { WORLD_SCALE } from '../../packages/prefab/src/standardcomponents';
import { SAVE_CATALOG } from '../save/catalog';
import { deciduousRegistration } from '@dontstarve-web/prefab/deciduoustrees';
import { livingTreeRegistration } from '@dontstarve-web/prefab/livingtree';
import { EvergreenInstance, evergreenRegistration } from '@dontstarve-web/prefab/evergreens';
import { registerPrefabFamily, type ScenePrefabTarget } from './registry';
import type { ScenePrefabInputs } from './services';
import { catalogLootSpawner } from './services';

export function registerFlowers(
  target: ScenePrefabTarget,
  { worldEvents, prefabFire, groundItems }: ScenePrefabInputs<'worldEvents' | 'prefabFire' | 'groundItems'>,
) {
  registerPrefabFamily(target, flowerRegistration, {
    fire: prefabFire,
    worldEvents,
    spawnGroundItem: groundItems.spawnGroundItem,
  });
}

export function registerBulbPlants(
  target: ScenePrefabTarget,
  { dstLighting }: ScenePrefabInputs<'worldState' | 'dstLighting'>,
) {
  registerPrefabFamily(target, bulbPlantRegistration, {
    getLightLevel: model => dstLighting.sampleLightLevel(model.position, model),
  });
}

export function registerMushroomPlants(
  target: ScenePrefabTarget,
  { worldState, prefabFire, groundItems }: ScenePrefabInputs<'worldState' | 'prefabFire' | 'groundItems'>,
) {
  registerPrefabFamily(target, mushroomPlantRegistration, {
    fire: prefabFire,
    getWatchWorldContent: worldState.getWatchWorldContent,
    spawnGroundItem: groundItems.spawnGroundItem,
    rain: worldState.weather.preciptype,
    tickingarea: worldState.tickingarea,
  });
}

export function registerMushtrees(
  target: ScenePrefabTarget,
  {
    worldState,
    worldEvents,
    prefabFire,
    itemSprites,
    groundItems,
  }: ScenePrefabInputs<'worldState' | 'worldEvents' | 'prefabFire' | 'itemSprites' | 'groundItems'>,
) {
  const { prefabs } = target;
  registerPrefabFamily(target, mushtreeRegistration, {
    fire: prefabFire,
    getWatchWorldContent: worldState.getWatchWorldContent,
    tickingarea: worldState.tickingarea,
    worldEvents,
    sprites: itemSprites,
    dropLoot: (items, position) => {
      groundItems.flingLoot(
        items.map(item => ({ ...SAVE_CATALOG.items[item.itemId], ...item })),
        position,
      );
    },
    spawnPrefab: (id, position) => prefabs.spawn(id, position),
  });
}

export function registerMarbleShrubs(
  target: ScenePrefabTarget,
  { groundItems }: ScenePrefabInputs<'worldState' | 'groundItems'>,
) {
  registerPrefabFamily(target, marbleShrubRegistration, {
    spawnGroundItem: groundItems.spawnGroundItem,
  });
}

export function registerMarbleBeanSaplings(
  target: ScenePrefabTarget,
  { groundItems }: ScenePrefabInputs<'worldState' | 'groundItems'>,
) {
  const { prefabs } = target;
  registerPrefabFamily(target, marbleBeanSaplingRegistration, {
    spawnPrefab: (id, position) => prefabs.spawnAs(MarbleShrubInstance, id, position),
    spawnGroundItem: groundItems.spawnGroundItem,
  });
}

export function registerRockAvocadoBushes(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    prefabFire,
    groundItems,
  }: ScenePrefabInputs<'worldState' | 'world' | 'prefabFire' | 'groundItems'>,
) {
  registerPrefabFamily(target, rockAvocadoBushRegistration, {
    fire: prefabFire,
    getWatchWorldContent: worldState.getWatchWorldContent,
    tickingarea: worldState.tickingarea,
    rain: worldState.weather.preciptype,
    physics: world,
    getLocalTemperature: position => GetTemperatureAtXZ(() => worldState.temperature.value, position.x, position.z),
    spawnGroundItem: groundItems.spawnGroundItem,
  });
}

export function registerRockAvocadoSaplings(
  target: ScenePrefabTarget,
  { prefabFire, groundItems }: ScenePrefabInputs<'worldState' | 'prefabFire' | 'groundItems'>,
) {
  const { prefabs } = target;
  registerPrefabFamily(target, rockAvocadoSaplingRegistration, {
    fire: prefabFire,
    spawnPrefab: (id, position) => prefabs.spawn(id, position),
    spawnGroundItem: groundItems.spawnGroundItem,
  });
}

export function registerBerrybushes(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    prefabFire,
    groundItems,
  }: ScenePrefabInputs<'worldState' | 'world' | 'prefabFire' | 'groundItems'>,
) {
  registerPrefabFamily(target, berrybushRegistration, {
    fire: prefabFire,
    getWatchWorldContent: worldState.getWatchWorldContent,
    tickingarea: worldState.tickingarea,
    rain: worldState.weather.preciptype,
    physics: world,
    getLocalTemperature: position => GetTemperatureAtXZ(() => worldState.temperature.value, position.x, position.z),
    spawnGroundItem: groundItems.spawnGroundItem,
  });
}

export function registerMonkeytails(
  target: ScenePrefabTarget,
  { worldState, prefabFire, groundItems }: ScenePrefabInputs<'worldState' | 'prefabFire' | 'groundItems'>,
) {
  registerPrefabFamily(target, monkeytailRegistration, {
    fire: prefabFire,
    getWatchWorldContent: worldState.getWatchWorldContent,
    tickingarea: worldState.tickingarea,
    rain: worldState.weather.preciptype,
    getLocalTemperature: position => GetTemperatureAtXZ(() => worldState.temperature.value, position.x, position.z),
    spawnGroundItem: groundItems.spawnGroundItem,
  });
}

export function registerGrasses(
  target: ScenePrefabTarget,
  { worldState, prefabFire, groundItems }: ScenePrefabInputs<'worldState' | 'prefabFire' | 'groundItems'>,
) {
  registerPrefabFamily(target, grassRegistration, {
    fire: prefabFire,
    getWatchWorldContent: worldState.getWatchWorldContent,
    tickingarea: worldState.tickingarea,
    spawnGroundItem: groundItems.spawnGroundItem,
  });
}

export function registerSaplings(
  target: ScenePrefabTarget,
  { worldState, prefabFire, groundItems }: ScenePrefabInputs<'worldState' | 'prefabFire' | 'groundItems'>,
) {
  registerPrefabFamily(target, saplingRegistration, {
    fire: prefabFire,
    getWatchWorldContent: worldState.getWatchWorldContent,
    tickingarea: worldState.tickingarea,
    spawnGroundItem: groundItems.spawnGroundItem,
  });
}

export function registerCaveBananaTrees(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    prefabFire,
    groundItems,
  }: ScenePrefabInputs<'worldState' | 'world' | 'prefabFire' | 'groundItems'>,
) {
  const { prefabs } = target;
  registerPrefabFamily(target, caveBananaTreeRegistration, {
    fire: prefabFire,
    getWatchWorldContent: worldState.getWatchWorldContent,
    tickingarea: worldState.tickingarea,
    physics: world,
    spawnGroundItem: groundItems.spawnGroundItem,
    spawnPrefab: (prefab, position) => prefabs.spawn(prefab, position),
  });
}

export function registerCaveFerns(
  target: ScenePrefabTarget,
  { worldState, prefabFire, groundItems }: ScenePrefabInputs<'worldState' | 'prefabFire' | 'groundItems'>,
) {
  registerPrefabFamily(target, caveFernRegistration, {
    fire: prefabFire,
    getWatchWorldContent: worldState.getWatchWorldContent,
    tickingarea: worldState.tickingarea,
    spawnGroundItem: groundItems.spawnGroundItem,
  });
}

export function registerCarrotPlants(
  target: ScenePrefabTarget,
  { worldState, prefabFire, groundItems }: ScenePrefabInputs<'worldState' | 'prefabFire' | 'groundItems'>,
) {
  registerPrefabFamily(target, carrotPlantedRegistration, {
    fire: prefabFire,
    tickingarea: worldState.tickingarea,
    spawnGroundItem: groundItems.spawnGroundItem,
  });
}

export function registerMonkeyBarrels(
  target: ScenePrefabTarget,
  {
    worldState,
    prefabFire,
    groundItems,
    worldEvents,
  }: ScenePrefabInputs<'worldState' | 'prefabFire' | 'groundItems' | 'worldEvents'>,
) {
  const { registry } = target;
  registerPrefabFamily(target, monkeybarrelRegistration, {
    fire: prefabFire,
    getWatchWorldContent: worldState.getWatchWorldContent,
    spawnGroundItem: groundItems.spawnGroundItem,
    spawnPrefab: (prefab, position) => registry.SpawnPrefab(prefab, position),
    worldEvents,
  });
}

export function registerLichens(
  target: ScenePrefabTarget,
  { worldState, prefabFire, groundItems }: ScenePrefabInputs<'worldState' | 'prefabFire' | 'groundItems'>,
) {
  registerPrefabFamily(target, lichenRegistration, {
    fire: prefabFire,
    getWatchWorldContent: worldState.getWatchWorldContent,
    tickingarea: worldState.tickingarea,
    spawnGroundItem: groundItems.spawnGroundItem,
  });
}

export function registerCacti(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    inventory,
    prefabFire,
    groundItems,
  }: ScenePrefabInputs<'worldState' | 'world' | 'inventory' | 'prefabFire' | 'groundItems'>,
) {
  registerPrefabFamily(target, cactusRegistration, {
    fire: prefabFire,
    getWatchWorldContent: worldState.getWatchWorldContent,
    tickingarea: worldState.tickingarea,
    physics: world,
    spawnGroundItem: groundItems.spawnGroundItem,
    spawnItem: state => {
      const entity = inventory.entities.create(state);
      inventory.configureItem(entity);
      return entity;
    },
    dropItem: (entity, position) => {
      inventory.DropItem(entity, position);
    },
  });
}

export function registerTumbleweeds(
  target: ScenePrefabTarget,
  {
    worldState,
    groundItems,
    mapHalfSize,
    turfMap,
  }: ScenePrefabInputs<'worldState' | 'groundItems' | 'mapHalfSize' | 'turfMap'>,
) {
  const { prefabs } = target;
  registerPrefabFamily(target, tumbleweedRegistration, {
    wind: worldState.worldwind,
    getWatchWorldContent: worldState.getWatchWorldContent,
    componentUpdates: worldState.componentUpdates,
    spawnPrefab: (prefab, position) => prefabs.spawn(prefab, position),
    // EntityScript:IsOnValidGround.
    isOnValidGround: position => turfMap.isVisualGroundAtPoint(position),
    constrainPosition: position => {
      const edge = mapHalfSize - WORLD_SCALE;
      position.x = THREE.MathUtils.clamp(position.x, -edge, edge);
      position.z = THREE.MathUtils.clamp(position.z, -edge, edge);
    },
    dropLoot: (items, position) => {
      // Prefabs this project cannot spawn yet (trinkets, creatures, blueprints) are not dropped.
      const counts = new Map<string, number>();
      for (const itemId of items) {
        if (Object.hasOwn(SAVE_CATALOG.items, itemId)) {
          counts.set(itemId, (counts.get(itemId) ?? 0) + 1);
        }
      }
      if (counts.size === 0) {
        return;
      }
      groundItems.flingLoot(
        [...counts].map(([itemId, count]) => ({ ...SAVE_CATALOG.items[itemId], itemId, count })),
        position,
      );
    },
  });
}

export function registerEvergreens(
  target: ScenePrefabTarget,
  {
    worldState,
    worldEvents,
    prefabFire,
    groundItems,
    camera,
  }: ScenePrefabInputs<'worldState' | 'worldEvents' | 'prefabFire' | 'groundItems' | 'camera'>,
) {
  const { prefabs } = target;
  registerPrefabFamily(target, evergreenRegistration, {
    camera,
    worldEvents,
    fire: prefabFire,
    spawnPrefab: (id, position) => prefabs.spawn(id, position),
    growthDuration: seconds => seconds * (worldState.season.value.season === 'spring' ? 0.75 : 1),
    dropLoot: (items, position) => {
      groundItems.flingLoot(
        items.map(item => ({ ...SAVE_CATALOG.items[item.itemId], ...item })),
        position,
      );
    },
  });
}

export function registerPineconeSaplings(
  target: ScenePrefabTarget,
  { groundItems, prefabFire, turfMap }: ScenePrefabInputs<'groundItems' | 'prefabFire' | 'turfMap'>,
) {
  registerPrefabFamily(target, pineconeSaplingRegistration, {
    fire: prefabFire,
    spawnPrefab: (id, position) => target.prefabs.spawnAs(EvergreenInstance, id, position),
    spawnGroundItem: groundItems.spawnGroundItem,
    dropLoot: (items, position) => {
      groundItems.flingLoot(
        items.map(item => ({ ...SAVE_CATALOG.items[item.itemId], ...item })),
        position,
      );
    },
    isOcean: position => turfMap.isOceanAtWorld(position),
  });
}

export function registerDeciduousTrees(
  target: ScenePrefabTarget,
  {
    worldState,
    worldEvents,
    prefabFire,
    groundItems,
    camera,
  }: ScenePrefabInputs<'worldState' | 'worldEvents' | 'prefabFire' | 'groundItems' | 'camera'>,
) {
  const { prefabs } = target;
  registerPrefabFamily(target, deciduousRegistration, {
    camera,
    worldEvents,
    fire: prefabFire,
    spawnPrefab: (id, position) => prefabs.spawn(id, position),
    growthDuration: seconds => seconds * (worldState.season.value.season === 'spring' ? 0.75 : 1),
    dropLoot: (items, position) => {
      groundItems.flingLoot(
        items.map(item => ({ ...SAVE_CATALOG.items[item.itemId], ...item })),
        position,
      );
    },
    season: worldState.season,
    secondsUntilNextDay: now => TUNING.TOTAL_DAY_TIME - (now % TUNING.TOTAL_DAY_TIME),
  });
}

export function registerLivingTrees(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    prefabFire,
    groundItems,
    turfMap,
    followCamera,
  }: ScenePrefabInputs<'worldState' | 'world' | 'prefabFire' | 'groundItems' | 'turfMap' | 'followCamera'>,
) {
  registerPrefabFamily(target, livingTreeRegistration, {
    fire: prefabFire,
    physics: world,
    TheCamera: followCamera,
    getWatchWorldContent: worldState.getWatchWorldContent,
    spawnGroundItem: groundItems.spawnGroundItem,
    // The browser world supports the offline skin catalog.
    supportsOfflineSkins: true,
    isOcean: position => turfMap.isOceanAtWorld(position),
    shakeCamera: (position, duration, speed, scale, radius) =>
      followCamera.shakeFullAt(position, duration, speed, scale, radius),
  });
}

export function prepareFarmMap(
  { prefabs }: ScenePrefabTarget,
  { turfMap }: ScenePrefabInputs<'turfMap'>,
  retain: (dispose: () => void) => void,
): FarmMap {
  const map = createFarmMap({ turf: turfMap, entities: prefabs });
  retain(() => map.dispose());
  return map;
}

/** farm_plow, farm_soil, farm_soil_debris and the sown seeds, with TheWorld.Map's soil functions they share. */
export function registerFarm(
  target: ScenePrefabTarget,
  { inventory, worldFx, groundItems, view }: ScenePrefabInputs<'inventory' | 'worldFx' | 'groundItems' | 'view'>,
  farmMap: FarmMap,
) {
  const { prefabs } = target;
  registerPrefabFamily(target, farmRegistration, {
    map: farmMap,
    fx: worldFx,
    worldEvents: view.worldEvents,
    spawnPrefab: (prefab, position) => prefabs.spawn(prefab, position),
    spawnSaveRecord: (position, item) => {
      inventory.entities.restore(item).setPosition(position.x, 0, position.z);
    },
    spawnLoot: (itemId, position) =>
      groundItems.flingLoot([{ ...SAVE_CATALOG.items[itemId], itemId, count: 1 }], position),
  });
}

export function registerMoonTrees(
  target: ScenePrefabTarget,
  {
    worldState,
    worldEvents,
    prefabFire,
    groundItems,
    camera,
  }: ScenePrefabInputs<'worldState' | 'worldEvents' | 'prefabFire' | 'groundItems' | 'camera'>,
) {
  const { prefabs } = target;
  registerPrefabFamily(target, moonTreeRegistration, {
    camera,
    worldEvents,
    fire: prefabFire,
    spawnPrefab: (id, position) => prefabs.spawn(id, position),
    growthDuration: seconds => seconds * (worldState.season.value.season === 'spring' ? 0.75 : 1),
    dropLoot: (items, position) => {
      groundItems.flingLoot(
        items.map(item => ({ ...SAVE_CATALOG.items[item.itemId], ...item })),
        position,
      );
    },
  });
}

export function registerOceanTrees(
  target: ScenePrefabTarget,
  { worldState, groundItems }: ScenePrefabInputs<'worldState' | 'groundItems'>,
) {
  registerPrefabFamily(target, oceanTreeRegistration, {
    getWatchWorldContent: worldState.getWatchWorldContent,
    growthDuration: seconds => seconds * (worldState.season.value.season === 'spring' ? 0.75 : 1),
    spawnLoot: catalogLootSpawner(groundItems),
  });
}

export function registerMarshPlants(
  target: ScenePrefabTarget,
  { worldState, prefabFire, groundItems }: ScenePrefabInputs<'worldState' | 'prefabFire' | 'groundItems'>,
) {
  registerPrefabFamily(target, marshPlantRegistration, {
    tickingarea: worldState.tickingarea,
    fire: prefabFire,
    spawnGroundItem: groundItems.spawnGroundItem,
  });
}

/** The item SpawnPrefab and inventoryitem:OnDropped the farm plot and its crops reach. */
function farmItems(inventory: ScenePrefabInputs<'inventory'>['inventory']) {
  return {
    spawnItem: (state: import('@dontstarve-web/inventory').InventoryStack) => {
      const entity = inventory.entities.create(state);
      inventory.configureItem(entity);
      return entity;
    },
    dropItem: (
      entity: import('@dontstarve-web/inventory').ItemEntity,
      position: import('@dontstarve-web/animation/transformRoot').ReadonlyVector3,
    ) => {
      inventory.DropItem(entity, position);
    },
  };
}

export function registerPlantNormal(
  target: ScenePrefabTarget,
  { worldState, inventory, prefabFire }: ScenePrefabInputs<'worldState' | 'inventory' | 'prefabFire'>,
) {
  const { prefabs } = target;
  registerPrefabFamily(target, plantNormalRegistration, {
    fire: prefabFire,
    rain: worldState.weather.preciptype,
    getLocalTemperature: position => GetTemperatureAtXZ(() => worldState.temperature.value, position.x, position.z),
    spawnPrefab: (id, position) => prefabs.spawn(id, position),
    ...farmItems(inventory),
  });
}

export function registerFarmPlots(
  target: ScenePrefabTarget,
  {
    inventory,
    prefabFire,
    worldEvents,
    worldFx,
  }: ScenePrefabInputs<'inventory' | 'prefabFire' | 'worldEvents' | 'worldFx'>,
) {
  const { prefabs } = target;
  registerPrefabFamily(target, farmPlotRegistration, {
    fire: prefabFire,
    worldEvents,
    fx: worldFx,
    spawnPrefab: (id, position) => prefabs.spawn(id, position),
    restorePrefab: (id, record) => prefabs.restore(id, record),
    ...farmItems(inventory),
  });
}
