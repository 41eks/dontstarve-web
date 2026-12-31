import { TUNING } from '../tuning';
import { GetTemperatureAtXZ } from '../../packages/componets/src/temperatureoverrider';
import { moonTreeRegistration } from '@dontstarve-web/prefab/moontree';
import { farmPlantRegistration } from '@dontstarve-web/prefab/farm_plants';
import { farmRegistration } from '@dontstarve-web/prefab/farm_plow';
import { forgetmelotsRegistration } from '@dontstarve-web/prefab/forgetmelots';
import { weighted_seed_table } from '@dontstarve-web/prefab/weed_defs';
import { weedPlantRegistration, type WeedWorld } from '@dontstarve-web/prefab/weed_plants';
import { createFarmMap, type FarmMap } from '@dontstarve-web/prefab/farmMap';
import {
  NUTRIENTS_OVERLAY_ID,
  NUTRIENTS_OVERLAY_PREFABS,
  NutrientsOverlayInstance,
} from '@dontstarve-web/prefab/nutrients_overlay';
import { FarmingManager } from '../../packages/componets/src/farming_manager';
import { WorldSettingsTimer } from '../../packages/componets/src/worldsettingstimer';
import { LORDFRUITFLY_ID, LordFruitFlyInstance } from '@dontstarve-web/prefab/lordfruitfly';
import type { SaveDocument } from '../save/types';
import { TILE_SIZE } from '../../packages/prefab/src/tile';
import { WORLD_TILES } from '@dontstarve-web/prefab/turfMap';
import { bulbPlantRegistration } from '@dontstarve-web/prefab/bulb_plant';
import { oceanTreeRegistration } from '@dontstarve-web/prefab/oceantree';
import { mushroomPlantRegistration } from '@dontstarve-web/prefab/mushroom_plant';
import { mushtreeRegistration } from '@dontstarve-web/prefab/mushtree';
import { marbleShrubRegistration } from '@dontstarve-web/prefab/marbleshrub';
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
import { flowerEvilRegistration } from '@dontstarve-web/prefab/flower_evil';
import { deciduousRegistration } from '@dontstarve-web/prefab/deciduoustrees';
import { livingTreeRegistration } from '@dontstarve-web/prefab/livingtree';
import { evergreenRegistration } from '@dontstarve-web/prefab/evergreens';
import { registerPrefabFamily, type ScenePrefabTarget } from './registry';
import type { ScenePrefabInputs } from './services';
import { TheWorld } from '@dontstarve-web/prefab/TheWorld';

export function registerFlowers(target: ScenePrefabTarget) {
  registerPrefabFamily(target, flowerRegistration, {});
}

export function registerBulbPlants(target: ScenePrefabTarget, { dstLighting }: ScenePrefabInputs<'dstLighting'>) {
  registerPrefabFamily(target, bulbPlantRegistration, {
    getLightLevel: model => dstLighting.sampleLightLevel(model.position, model),
  });
}

export function registerMushroomPlants(target: ScenePrefabTarget, { worldState }: ScenePrefabInputs<'worldState'>) {
  registerPrefabFamily(target, mushroomPlantRegistration, {
    rain: worldState.weather.preciptype,
    tickingarea: worldState.tickingarea,
  });
}

export function registerMushtrees(
  target: ScenePrefabTarget,
  { worldState, itemSprites }: ScenePrefabInputs<'worldState' | 'itemSprites'>,
) {
  registerPrefabFamily(target, mushtreeRegistration, {
    tickingarea: worldState.tickingarea,
    sprites: itemSprites,
  });
}

export function registerMarbleShrubs(target: ScenePrefabTarget) {
  registerPrefabFamily(target, marbleShrubRegistration);
}

export function registerMarbleBeanSaplings(target: ScenePrefabTarget) {
  registerPrefabFamily(target, marbleBeanSaplingRegistration);
}

export function registerRockAvocadoBushes(
  target: ScenePrefabTarget,
  { worldState, world }: ScenePrefabInputs<'worldState' | 'world'>,
) {
  registerPrefabFamily(target, rockAvocadoBushRegistration, {
    tickingarea: worldState.tickingarea,
    rain: worldState.weather.preciptype,
    physics: world,
    getLocalTemperature: position => GetTemperatureAtXZ(() => worldState.temperature.value, position.x, position.z),
  });
}

export function registerRockAvocadoSaplings(target: ScenePrefabTarget) {
  registerPrefabFamily(target, rockAvocadoSaplingRegistration, {});
}

export function registerBerrybushes(
  target: ScenePrefabTarget,
  { worldState, world }: ScenePrefabInputs<'worldState' | 'world'>,
) {
  registerPrefabFamily(target, berrybushRegistration, {
    tickingarea: worldState.tickingarea,
    rain: worldState.weather.preciptype,
    physics: world,
    getLocalTemperature: position => GetTemperatureAtXZ(() => worldState.temperature.value, position.x, position.z),
  });
}

export function registerMonkeytails(target: ScenePrefabTarget, { worldState }: ScenePrefabInputs<'worldState'>) {
  registerPrefabFamily(target, monkeytailRegistration, {
    tickingarea: worldState.tickingarea,
    rain: worldState.weather.preciptype,
    getLocalTemperature: position => GetTemperatureAtXZ(() => worldState.temperature.value, position.x, position.z),
  });
}

export function registerGrasses(target: ScenePrefabTarget, { worldState }: ScenePrefabInputs<'worldState'>) {
  registerPrefabFamily(target, grassRegistration, {
    tickingarea: worldState.tickingarea,
  });
}

export function registerSaplings(target: ScenePrefabTarget, { worldState }: ScenePrefabInputs<'worldState'>) {
  registerPrefabFamily(target, saplingRegistration, {
    tickingarea: worldState.tickingarea,
  });
}

export function registerCaveBananaTrees(
  target: ScenePrefabTarget,
  { worldState, world }: ScenePrefabInputs<'worldState' | 'world'>,
) {
  registerPrefabFamily(target, caveBananaTreeRegistration, {
    tickingarea: worldState.tickingarea,
    physics: world,
  });
}

export function registerCaveFerns(target: ScenePrefabTarget, { worldState }: ScenePrefabInputs<'worldState'>) {
  registerPrefabFamily(target, caveFernRegistration, {
    tickingarea: worldState.tickingarea,
  });
}

export function registerCarrotPlants(target: ScenePrefabTarget, { worldState }: ScenePrefabInputs<'worldState'>) {
  registerPrefabFamily(target, carrotPlantedRegistration, {
    tickingarea: worldState.tickingarea,
  });
}

export function registerEvilFlowers(target: ScenePrefabTarget, { worldState }: ScenePrefabInputs<'worldState'>) {
  registerPrefabFamily(target, flowerEvilRegistration, {
    tickingarea: worldState.tickingarea,
  });
}

export function registerMonkeyBarrels(target: ScenePrefabTarget) {
  registerPrefabFamily(target, monkeybarrelRegistration, {});
}

export function registerLichens(target: ScenePrefabTarget, { worldState }: ScenePrefabInputs<'worldState'>) {
  registerPrefabFamily(target, lichenRegistration, {
    tickingarea: worldState.tickingarea,
  });
}

export function registerCacti(
  target: ScenePrefabTarget,
  { worldState, world }: ScenePrefabInputs<'worldState' | 'world'>,
) {
  registerPrefabFamily(target, cactusRegistration, {
    tickingarea: worldState.tickingarea,
    physics: world,
  });
}

export function registerTumbleweeds(target: ScenePrefabTarget) {
  registerPrefabFamily(target, tumbleweedRegistration, {});
}

export function registerEvergreens(target: ScenePrefabTarget, { camera }: ScenePrefabInputs<'camera'>) {
  registerPrefabFamily(target, evergreenRegistration, {
    camera,
  });
}

export function registerPineconeSaplings(target: ScenePrefabTarget) {
  registerPrefabFamily(target, pineconeSaplingRegistration, {});
}

export function registerDeciduousTrees(
  target: ScenePrefabTarget,
  { worldState, camera }: ScenePrefabInputs<'worldState' | 'camera'>,
) {
  registerPrefabFamily(target, deciduousRegistration, {
    camera,
    season: worldState.season,
    secondsUntilNextDay: now => TUNING.TOTAL_DAY_TIME - (now % TUNING.TOTAL_DAY_TIME),
  });
}

export function registerLivingTrees(
  target: ScenePrefabTarget,
  { world, followCamera }: ScenePrefabInputs<'world' | 'followCamera'>,
) {
  registerPrefabFamily(target, livingTreeRegistration, {
    physics: world,
    TheCamera: followCamera,
    // The browser world supports the offline skin catalog.
    supportsOfflineSkins: true,
    shakeCamera: (position, duration, speed, scale, radius) =>
      followCamera.shakeFullAt(position, duration, speed, scale, radius),
  });
}

/**
 * world.lua: TheWorld:AddComponent("farming_manager") of a forest and of a cave, with the tiles' `onterraform` as a world
 * event, and the worldsettingstimer it times the lord of the fruit flies with. A save without the component starts its
 * farming soil without nutrients, as an empty grid loads, and the lord's first timer.
 */
export function createFarmingManager(
  { prefabs }: ScenePrefabTarget,
  { turfMap, worldState }: ScenePrefabInputs<'turfMap' | 'worldState'>,
  systems: Pick<SaveDocument['world']['systems'], 'farming_manager' | 'worldsettingstimer'>,
): { dispose(): void } {
  prefabs.register(NUTRIENTS_OVERLAY_PREFABS);
  const stopTerraform = turfMap.onTerraform(data => TheWorld.PushEvent('onterraform', data));
  const worldsettingstimer = TheWorld.AddComponent('worldsettingstimer', new WorldSettingsTimer({}));
  const farming_manager = new FarmingManager({
    map: turfMap,
    farmingSoilTile: WORLD_TILES.FARMING_SOIL,
    tileSize: TILE_SIZE,
    state: worldState,
    GetTemperatureAtXZ: (x, z) => GetTemperatureAtXZ(() => worldState.temperature.value, x, z),
    spawnOverlay: position => prefabs.spawnAs(NutrientsOverlayInstance, NUTRIENTS_OVERLAY_ID, position),
    spawnLordFruitFly: position => prefabs.spawnAs(LordFruitFlyInstance, LORDFRUITFLY_ID, position),
  });
  TheWorld.AddComponent('farming_manager', farming_manager);
  farming_manager.OnLoad(
    systems.farming_manager ?? { nutrientgrid: [], moisturegrid: [], lordfruitfly_queued_spawn: false },
  );
  if (systems.worldsettingstimer) {
    worldsettingstimer.OnLoad(systems.worldsettingstimer);
  }
  return {
    dispose() {
      stopTerraform();
      worldsettingstimer.dispose();
      farming_manager.dispose();
    },
  };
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

/** farm_plow, farm_soil, farm_soil_debris and the sown seeds. */
export function registerFarm(target: ScenePrefabTarget) {
  registerPrefabFamily(target, farmRegistration, {});
}

/** farm_plants.lua: the sown seeds, the crops and the weeds an unknown seed may turn out to be. */
export function registerFarmPlants(target: ScenePrefabTarget) {
  const { prefabs } = target;
  registerPrefabFamily(target, farmPlantRegistration, {
    GetEntitiesOnTileAtPoint: position => prefabs.GetEntitiesOnTileAtPoint(position),
    weighted_seed_table,
  });
}

/** weed_plants.lua's weeds and forgetmelots.lua's respawner, on the farm's soil. */
export function registerWeeds(target: ScenePrefabTarget, { worldState }: ScenePrefabInputs<'worldState'>) {
  const world: WeedWorld = {
    tickingarea: worldState.tickingarea,
  };
  registerPrefabFamily(target, weedPlantRegistration, world);
  registerPrefabFamily(target, forgetmelotsRegistration);
}

export function registerMoonTrees(target: ScenePrefabTarget, { camera }: ScenePrefabInputs<'camera'>) {
  registerPrefabFamily(target, moonTreeRegistration, {
    camera,
  });
}

export function registerOceanTrees(target: ScenePrefabTarget) {
  registerPrefabFamily(target, oceanTreeRegistration);
}

export function registerMarshPlants(target: ScenePrefabTarget) {
  registerPrefabFamily(target, marshPlantRegistration);
}

export function registerPlantNormal(target: ScenePrefabTarget, { worldState }: ScenePrefabInputs<'worldState'>) {
  registerPrefabFamily(target, plantNormalRegistration, {
    rain: worldState.weather.preciptype,
    getLocalTemperature: position => GetTemperatureAtXZ(() => worldState.temperature.value, position.x, position.z),
  });
}

export function registerFarmPlots(target: ScenePrefabTarget) {
  registerPrefabFamily(target, farmPlotRegistration, {});
}
