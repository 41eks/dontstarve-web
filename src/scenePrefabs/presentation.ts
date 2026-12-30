import type { ReadonlyVector3 } from '@dontstarve-web/animation/transformRoot';
import { createForest } from '@dontstarve-web/prefab/forest';
import type { PrefabInstance } from '@dontstarve-web/prefab/prefabInstance';
import { WAVE_SHIMMER_IDS, waveShimmerRegistration, type WaveShimmerId } from '@dontstarve-web/prefab/wave_shimmer';
import { WAVE_SHORE_ID, WaveShoreInstance, waveShoreRegistration } from '@dontstarve-web/prefab/wave_shore';
import { staffCastingLightRegistration } from '@dontstarve-web/prefab/staff_castinglight';
import { staffLightRegistration } from '@dontstarve-web/prefab/stafflight';
import { ReskinEffects } from '@dontstarve-web/prefab/reskin_tool';
import { CAVE_UMBRELLA_RAIN_SOUND, RainEffect, UMBRELLA_RAIN_SOUND } from '@dontstarve-web/prefab/rain';
import { SnowEffect } from '@dontstarve-web/prefab/snow';
import { WORLD_SCALE } from '../../packages/prefab/src/standardcomponents';
import { PREFAB_DEFINITIONS } from '../prefabDefinitions';
import { registerPrefabFamily, type ScenePrefabTarget } from './registry';
import type { ScenePrefabInputs } from './services';
import { TheWorld } from '@dontstarve-web/prefab/TheWorld';

export function registerReskinEffects(target: ScenePrefabTarget, { scene }: ScenePrefabInputs<'scene'>) {
  const { registry } = target;
  const reskinEffects = new ReskinEffects(scene);
  registry.register(PREFAB_DEFINITIONS.reskinEffects, {
    exportRecords: () => [],
    update: dt => reskinEffects.update(dt),
    renderEntities: () => reskinEffects.renderEntities,
    dispose: () => reskinEffects.dispose(),
  });
  return reskinEffects;
}

export function registerRain(
  target: ScenePrefabTarget,
  {
    worldState,
    inventory,
    camera,
    player,
    playerInstance,
    scene,
  }: ScenePrefabInputs<'worldState' | 'inventory' | 'camera' | 'player' | 'playerInstance' | 'scene'>,
) {
  const { registry } = target;
  const rain = new RainEffect({
    scene,
    dataBaseUrl: `${import.meta.env.BASE_URL}dst/data`,
    animationBaseUrl: `${import.meta.env.BASE_URL}dst/data/anim`,
    getFocus: () => player.position,
    camera,
    rate: worldState.weather.rainRate,
    player: playerInstance,
    inventory,
    umbrellaSound: TheWorld.HasTag('cave') ? CAVE_UMBRELLA_RAIN_SOUND : UMBRELLA_RAIN_SOUND,
  });
  registry.register(PREFAB_DEFINITIONS.rain, {
    exportRecords: () => [],
    update: (dt, quaternion) => rain.update(dt, quaternion),
    renderEntities: () => rain.renderEntities,
    dispose: () => rain.dispose(),
  });
}

export function registerSnow(
  target: ScenePrefabTarget,
  {
    worldState,
    groundDisplay,
    camera,
    player,
    scene,
  }: ScenePrefabInputs<'worldState' | 'groundDisplay' | 'camera' | 'player' | 'scene'>,
) {
  const { registry } = target;
  const snow = new SnowEffect({
    scene,
    dataBaseUrl: `${import.meta.env.BASE_URL}dst/data`,
    getFocus: () => player.position,
    camera,
    rate: worldState.weather.snowRate,
    cover: worldState.weather.snowCover,
    groundOverlay: groundDisplay,
  });
  registry.register(PREFAB_DEFINITIONS.snow, {
    exportRecords: () => [],
    update: (dt, quaternion) => snow.update(dt, quaternion),
    dispose: () => snow.dispose(),
  });
}

/** The waves' prefabs, and the forest's wavemanager that spawns them; cave.lua adds none. */
export function registerOceanWaves(
  target: ScenePrefabTarget,
  { turfMap, followCamera, playerInstance }: ScenePrefabInputs<'turfMap' | 'followCamera' | 'playerInstance'>,
  retain: (dispose: () => void) => void,
) {
  const { prefabs } = target;
  registerPrefabFamily(target, waveShimmerRegistration);
  registerPrefabFamily(target, waveShoreRegistration);
  if (TheWorld.HasTag('cave')) {
    return;
  }
  // forest.lua's `prefabs` name the waves, whose art the engine loads with the world.
  for (const prefab of [...WAVE_SHIMMER_IDS, WAVE_SHORE_ID]) {
    void prefabs.preloadArt(prefab);
  }
  function SpawnPrefab(prefab: WaveShimmerId, position: ReadonlyVector3): PrefabInstance;
  function SpawnPrefab(prefab: typeof WAVE_SHORE_ID, position: ReadonlyVector3): WaveShoreInstance;
  function SpawnPrefab(prefab: WaveShimmerId | typeof WAVE_SHORE_ID, position: ReadonlyVector3): PrefabInstance {
    return prefab === WAVE_SHORE_ID
      ? prefabs.spawnAs(WaveShoreInstance, prefab, position)
      : prefabs.spawn(prefab, position);
  }
  const forest = createForest({
    Map: turfMap,
    ThePlayer: () => playerInstance,
    TheCamera: { GetDistance: () => followCamera.getDistance() / WORLD_SCALE },
    SpawnPrefab,
  });
  retain(() => forest.remove());
}

export function registerStaffLights(target: ScenePrefabTarget, { worldState }: ScenePrefabInputs<'worldState'>) {
  registerPrefabFamily(target, staffLightRegistration, {
    tickingarea: worldState.tickingarea,
    getWatchWorldContent: worldState.getWatchWorldContent,
  });
}

/** No renderEntities: these prefabs have nothing to draw, only a light their displays list. */
export function registerStaffCastingLights(target: ScenePrefabTarget) {
  registerPrefabFamily(target, staffCastingLightRegistration);
}
