import { SpiderInstance } from '../../packages/prefab/src/spider';
import { spiderdenRegistration } from '@dontstarve-web/prefab/spiderden';
import { bunnymanRegistration } from '@dontstarve-web/prefab/bunnyman';
import { pigmanRegistration } from '@dontstarve-web/prefab/pigman';
import { monkeyRegistration } from '@dontstarve-web/prefab/monkey';
import { FindVisualNodeAtPoint, WorldTopology } from '@dontstarve-web/prefab/topology';
import { hutchRegistration, type HutchWorld } from '@dontstarve-web/prefab/hutch';
import { chesterRegistration, getShadowContainer } from '@dontstarve-web/prefab/chester';
import { LIGHTFLIER_FLOWER_ID, lightflierFlowerRegistration } from '@dontstarve-web/prefab/lightflier_flower';
import { LightFlierHabitat } from '../../packages/prefab/src/lightflier';
import type { RabbitWorld } from '../../packages/prefab/src/rabbit';
import { MAX_PHYSICS_FRAME_TIME } from '../physicsTiming';
import { createMoleHabitat, molehillRegistration, MolehillInstance } from '../../packages/prefab/src/molehill';
import { TUNING } from '../tuning';
import * as THREE from 'three';
import { beeQueenHiveRegistration } from '@dontstarve-web/prefab/beequeenhivegrown';
import { beeQueenRegistration } from '@dontstarve-web/prefab/beequeen';
import { dragonflyRegistration, DRAGONFLY_ID, type DragonflyInstance } from '@dontstarve-web/prefab/dragonfly';
import { IsSurroundedByWater } from '../../packages/prefab/src/deployMap';
import { dragonflySpawnerRegistration } from '@dontstarve-web/prefab/dragonfly_spawner';
import { stagehandRegistration } from '@dontstarve-web/prefab/stagehand';
import { grassGekkoRegistration } from '@dontstarve-web/prefab/grassgekko';
import { mandrakeActiveRegistration } from '@dontstarve-web/prefab/mandrake_active';
import { fruitDragonRegistration } from '@dontstarve-web/prefab/fruitdragon';
import { houndRegistration, type HoundWorld } from '@dontstarve-web/prefab/hound';
import { herdRegistration } from '@dontstarve-web/prefab/herds';
import { rockyRegistration } from '@dontstarve-web/prefab/rocky';
import { slurtleholeRegistration } from '@dontstarve-web/prefab/slurtlehole';
import { SlurtleInstance, slurtleRegistration } from '@dontstarve-web/prefab/slurtle';
import { wormRegistration } from '@dontstarve-web/prefab/worm';
import { wargletRegistration } from '@dontstarve-web/prefab/warglet';
import { IsPointNearHole } from '@dontstarve-web/prefab/mapEntities';
import { Hounded, WORM_SPAWN } from '../../packages/componets/src/hounded';
import { rookRegistration } from '@dontstarve-web/prefab/rook';
import { deerRegistration } from '@dontstarve-web/prefab/deer';
import { DeerHerding } from '../../packages/componets/src/deerherding';
import { DeerHerdSpawner } from '../../packages/componets/src/deerherdspawner';
import { FindPlayersInRange } from '../../packages/prefab/src/simutil';
import { UpdatingEnts, type UpdatingEntity } from '../../packages/prefab/src/update';
import type { SaveDocument } from '../save/types';
import { bishopRegistration } from '@dontstarve-web/prefab/bishop';
import { friendlyFruitFlyRegistration } from '@dontstarve-web/prefab/friendlyfruitfly';
import { lordFruitFlyRegistration, type LordFruitFlyWorld } from '@dontstarve-web/prefab/lordfruitfly';
import { glommerRegistration, type GlommerWorld } from '@dontstarve-web/prefab/glommer';
import { lavaeRegistration } from '@dontstarve-web/prefab/lavae';
import { lunarThrallPlantRegistration, type LunarThrallPlantWorld } from '@dontstarve-web/prefab/lunarthrall_plant';
import { lunarThrallVineRegistration, type LunarThrallVineWorld } from '@dontstarve-web/prefab/lunarthrall_plant_vine';
import { shadowtentacleRegistration } from '@dontstarve-web/prefab/shadowtentacle';
import { tornadoRegistration } from '@dontstarve-web/prefab/tornado';
import { knightRegistration } from '@dontstarve-web/prefab/knight';
import { shadowThrallHandsRegistration } from '@dontstarve-web/prefab/shadowthrall_hands';
import { shadowThrallHornsRegistration } from '@dontstarve-web/prefab/shadowthrall_horns';
import { shadowLeechRegistration, type ShadowLeechWorld } from '@dontstarve-web/prefab/shadow_leech';
import { leifRegistration } from '@dontstarve-web/prefab/leif';
import { shadowCreatureRegistration } from '@dontstarve-web/prefab/shadowcreature';
import { fissureRegistration } from '@dontstarve-web/prefab/nightmarefissure';
import { NightmareCreatureInstance, nightmareCreatureRegistration } from '@dontstarve-web/prefab/nightmarecreature';
import { nightmareLightRegistration } from '@dontstarve-web/prefab/nightmarelight';
import {
  RUINSNIGHTMARE_HORN_ATTACK_ID,
  RuinsNightmareHornAttackInstance,
} from '@dontstarve-web/prefab/ruinsnightmare_horn_attack';
import { BEEFALO_BEHAVIOR, beefaloRegistration, type BeefaloWorld } from '@dontstarve-web/prefab/beefalo';
import {
  LIGHTNING_GOAT_RADIUS,
  lightningGoatRegistration,
  type LightningGoatWorld,
} from '@dontstarve-web/prefab/lightninggoat';
import { WORLD_SCALE } from '../../packages/prefab/src/standardcomponents';
import { SAVE_CATALOG } from '../save/catalog';
import { PREFAB_DEFINITIONS } from '../prefabDefinitions';
import { registerPrefabFamily, type ScenePrefabTarget } from './registry';
import type { ScenePrefabInputs } from './services';
import { catalogLootSpawner, prefabLootSpawner } from './services';

/**
 * Map:IsAboveGroundAtPoint for walking creatures (mole, rabbit, bird, beefalo, lightninggoat): a land tile within
 * `halfSize` of the map centre. Their brains' Wander passes no check_los, so FindWalkableOffset asks nothing else,
 * and locomotor leaves obstacles to the character physics body.
 */
function groundCreatureWalkable(halfSize: number, turfMap: ScenePrefabInputs<'turfMap'>['turfMap']) {
  return (point: THREE.Vector3) =>
    Math.abs(point.x) <= halfSize && Math.abs(point.z) <= halfSize && turfMap.isLandTileAtPoint(point);
}

export function registerMolehills(
  target: ScenePrefabTarget,
  {
    worldState,
    inventory,
    worldFx,
    groundItems,
    mapHalfSize,
    turfMap,
    pathfinder,
    view,
  }: ScenePrefabInputs<
    'worldState' | 'inventory' | 'worldFx' | 'groundItems' | 'mapHalfSize' | 'turfMap' | 'pathfinder' | 'view'
  >,
) {
  const { prefabs } = target;
  const moleWalkable = groundCreatureWalkable(mapHalfSize, turfMap);
  const habitat = createMoleHabitat({
    getWatchWorldContent: worldState.getWatchWorldContent,
    cameraHeading: view.cameraHeading,
    isWalkable: moleWalkable,
    pathfinder,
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
    dropItem: (entity, position) => void inventory.DropItem(entity, true, undefined, position),
    // The spawned mole is set down where it comes out, as SpawnPrefab and Transform:SetPosition do.
    showMole: (entity, position) => {
      entity.setPosition(position.x, 0, position.z);
    },
    dropLoot: (itemId, position) => {
      groundItems.flingLoot([{ ...SAVE_CATALOG.items[itemId], itemId, count: 1 }], position);
    },
    spawnPrefab: (prefab, position) => prefabs.spawnAs(MolehillInstance, prefab, position),
    fx: worldFx,
  });
  registerPrefabFamily(target, molehillRegistration, habitat);
  return habitat;
}

/** The rabbits' world, which the birds share: the walkable ground, its pathfinder and the camera heading the art follows. */
export function createRabbitWorld({
  mapHalfSize,
  turfMap,
  pathfinder,
  view,
}: ScenePrefabInputs<'mapHalfSize' | 'turfMap' | 'pathfinder' | 'view'>): RabbitWorld {
  return {
    cameraHeading: view.cameraHeading,
    isWalkable: groundCreatureWalkable(mapHalfSize, turfMap),
    pathfinder,
  };
}

/** lightflier_flower on the shared manager, and the lightfliers' world: their formations and SpawnPrefab("lightflier"). */
export function registerLightFlierFlowers(
  target: ScenePrefabTarget,
  {
    worldState,
    inventory,
    worldFx,
    groundItems,
    view,
    player,
    playerInstance,
    playerStats,
    dstLighting,
  }: ScenePrefabInputs<
    | 'worldState'
    | 'inventory'
    | 'worldFx'
    | 'groundItems'
    | 'view'
    | 'player'
    | 'playerInstance'
    | 'playerStats'
    | 'dstLighting'
  >,
  retain: (dispose: () => void) => void,
) {
  const { prefabs } = target;
  const lightFlierPlayer = {
    position: player.position,
    isValid: () => !playerStats.health.IsDead(),
    hasLightFlier: () => inventory.Has('lightflier'),
    getFacing: () => playerInstance.worldHeading,
    getWalkSpeed: () => 4 * WORLD_SCALE,
    wantsToMove: () => playerInstance.wantsToMoveForward,
  };
  const dropLoot = (itemId: string, count: number, position: THREE.Vector3) => {
    groundItems.flingLoot([{ ...SAVE_CATALOG.items[itemId], itemId, count }], position);
  };
  const habitat = new LightFlierHabitat({
    maxMovementStep: MAX_PHYSICS_FRAME_TIME,
    getWatchWorldContent: worldState.getWatchWorldContent,
    cameraHeading: view.cameraHeading,
    getPlayers: () => [lightFlierPlayer],
    fx: worldFx,
    spawnItem: state => {
      const entity = inventory.entities.create(state);
      inventory.configureItem(entity);
      return entity;
    },
    dropLoot,
    getHomes: () =>
      prefabs.instances(LIGHTFLIER_FLOWER_ID) as Iterable<
        import('@dontstarve-web/prefab/lightflier_flower').LightFlierFlowerInstance
      >,
  });
  retain(() => habitat.dispose());
  registerPrefabFamily(target, lightflierFlowerRegistration, {
    habitat,
    dropLoot,
    getWatchWorldContent: worldState.getWatchWorldContent,
    getLightLevel: model => dstLighting.sampleLightLevel(model.position, model),
  });
  return habitat;
}

export function registerBeeQueenHives(
  target: ScenePrefabTarget,
  { worldFx, groundItems }: ScenePrefabInputs<'worldFx' | 'groundItems'>,
) {
  registerPrefabFamily(target, beeQueenHiveRegistration, {
    fx: worldFx,
    spawnGroundItem: groundItems.spawnGroundItem,
    spawnPrefab: (prefab, position) => target.prefabs.spawn(prefab, position),
  });
}

/** beequeen.lua, beeguard.lua and honey_trail.lua: the queen, whom a hive or c_spawn calls, and what she spawns. */
export function registerBeeQueens(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    worldFx,
    worldEvents,
    groundItems,
    turfMap,
    pathfinder,
    player,
    followCamera,
    prefabFire,
  }: ScenePrefabInputs<
    | 'worldState'
    | 'world'
    | 'worldFx'
    | 'worldEvents'
    | 'groundItems'
    | 'turfMap'
    | 'pathfinder'
    | 'player'
    | 'followCamera'
    | 'prefabFire'
  >,
) {
  registerPrefabFamily(target, beeQueenRegistration, {
    getWatchWorldContent: worldState.getWatchWorldContent,
    fx: worldFx,
    fire: prefabFire,
    physics: world,
    pathfinder,
    player,
    worldEvents,
    isPassableAtPoint: (position, allowWater) =>
      turfMap.isPassableAtPoint(position) || (allowWater === true && turfMap.isOceanAtPoint(position)),
    isOceanAtPoint: position => turfMap.isOceanAtPoint(position),
    spawnLoot: prefabLootSpawner(groundItems, target.prefabs),
    spawnPrefab: (prefab, position) => target.prefabs.spawn(prefab, position),
    shakeCamera: (position, duration, speed, scale, radius) =>
      followCamera.shakeFullAt(position, duration, speed, scale, radius),
  });
}

export function registerDragonflies(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    worldFx,
    worldEvents,
    groundItems,
    mapHalfSize,
    turfMap,
    pathfinder,
    player,
    followCamera,
    prefabFire,
    inventory,
  }: ScenePrefabInputs<
    | 'worldState'
    | 'world'
    | 'worldFx'
    | 'worldEvents'
    | 'groundItems'
    | 'mapHalfSize'
    | 'turfMap'
    | 'pathfinder'
    | 'player'
    | 'followCamera'
    | 'prefabFire'
    | 'inventory'
  >,
) {
  registerPrefabFamily(target, dragonflyRegistration, {
    getWatchWorldContent: worldState.getWatchWorldContent,
    fx: worldFx,
    fire: prefabFire,
    physics: world,
    pathfinder,
    player,
    worldEvents,
    isWalkable: groundCreatureWalkable(mapHalfSize, turfMap),
    isSurroundedByWater: (position, radius) => IsSurroundedByWater(turfMap, position.x, position.z, radius),
    spawnLoot: catalogLootSpawner(groundItems),
    spawnPrefab: (prefab, position) => target.prefabs.spawn(prefab, position),
    dropItem: (item, position) => void inventory.DropItem(item, true, undefined, position),
    spawnItem(state) {
      const item = inventory.entities.create(state);
      inventory.configureItem(item);
      return item;
    },
    shakeCamera: (position, duration, speed, scale, radius) =>
      followCamera.shakeFullAt(position, duration, speed, scale, radius),
  });
}

export function registerDragonflySpawners(
  target: ScenePrefabTarget,
  { turfMap }: ScenePrefabInputs<'worldState' | 'turfMap'>,
) {
  const { prefabs } = target;
  registerPrefabFamily(target, dragonflySpawnerRegistration, {
    spawnDragonfly: position => prefabs.spawn(DRAGONFLY_ID, position) as unknown as DragonflyInstance,
    // childspawner SpawnChild's FindWalkableOffset: Map:IsAboveGroundAtPoint, a land tile.
    isPassable: position => turfMap.isLandTileAtPoint(position),
  });
}

export function registerBeefalos(
  target: ScenePrefabTarget,
  {
    worldState,
    inventory,
    groundItems,
    mapHalfSize,
    turfMap,
    groundCreep,
    pathfinder,
    worldFx,
  }: ScenePrefabInputs<
    'worldState' | 'inventory' | 'groundItems' | 'mapHalfSize' | 'turfMap' | 'groundCreep' | 'pathfinder' | 'worldFx'
  >,
) {
  const { prefabs, registry } = target;
  const edge = mapHalfSize - BEEFALO_BEHAVIOR.radius;
  const beefaloWorld: BeefaloWorld = {
    // The scheduler runs on world seconds (src/scene.ts), so the next boundary is the next multiple of the day length.
    secondsUntilNextDay: now => TUNING.TOTAL_DAY_TIME - (now % TUNING.TOTAL_DAY_TIME),
    clock: worldState.clock,
    fx: worldFx,
    getWatchWorldContent: worldState.getWatchWorldContent,
    // PlayFootstep's TheWorld.Map and TheWorld.GroundCreep.
    groundMap: turfMap,
    groundCreep,
    pathfinder,
    isWalkable: groundCreatureWalkable(edge, turfMap),
    constrainPosition(position) {
      position.x = THREE.MathUtils.clamp(position.x, -edge, edge);
      position.z = THREE.MathUtils.clamp(position.z, -edge, edge);
    },
    spawnPrize(prefab, count, position) {
      groundItems.flingLoot([{ ...SAVE_CATALOG.items[prefab], itemId: prefab, count }], position);
    },
    *getPoopPositions() {
      for (const poop of prefabs.instances('poop')) {
        if (!poop.inlimbo) {
          yield poop.position;
        }
      }
    },
    // SpawnPrefab("poop") and Transform:SetPosition.
    spawnPoop(position) {
      inventory.entities.create({ itemId: 'poop', count: 1 }).setPosition(position.x, 0, position.z);
    },
    spawnPrefab: (prefab, position) => prefabs.spawn(prefab, position),
  };
  prefabs.register(beefaloRegistration.create(beefaloWorld));
  registry.register(PREFAB_DEFINITIONS.beefalos, {
    restore: (id, record) => prefabs.restore(id, record),
    debugSpawn: (id, position) => prefabs.spawn(id, position),
    exportRecords: () => [],
    dispose: () => {},
  });
}

export function registerLightningGoats(
  target: ScenePrefabTarget,
  {
    worldState,
    groundItems,
    mapHalfSize,
    turfMap,
    pathfinder,
  }: ScenePrefabInputs<'worldState' | 'groundItems' | 'mapHalfSize' | 'turfMap' | 'pathfinder'>,
) {
  const { prefabs, registry } = target;
  const edge = mapHalfSize - LIGHTNING_GOAT_RADIUS;
  const goatWorld: LightningGoatWorld = {
    // The scheduler runs on world seconds (src/scene.ts), so the next boundary is the next multiple of the day length.
    secondsUntilNextDay: now => TUNING.TOTAL_DAY_TIME - (now % TUNING.TOTAL_DAY_TIME),
    clock: worldState.clock,
    getWatchWorldContent: worldState.getWatchWorldContent,
    pathfinder,
    isWalkable: groundCreatureWalkable(edge, turfMap),
    constrainPosition(position) {
      position.x = THREE.MathUtils.clamp(position.x, -edge, edge);
      position.z = THREE.MathUtils.clamp(position.z, -edge, edge);
    },
    spawnLoot: catalogLootSpawner(groundItems),
    spawnPrefab: (prefab, position) => prefabs.spawn(prefab, position),
  };
  prefabs.register(lightningGoatRegistration.create(goatWorld));
  registry.register(PREFAB_DEFINITIONS.lightningGoats, {
    restore: (id, record) => prefabs.restore(id, record),
    debugSpawn: (id, position) => prefabs.spawn(id, position),
    exportRecords: () => [],
    dispose: () => {},
  });
}

export function registerStagehand(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    worldFx,
    prefabFire,
    groundItems,
    pathfinder,
    dstLighting,
  }: ScenePrefabInputs<
    'worldState' | 'world' | 'worldFx' | 'prefabFire' | 'groundItems' | 'pathfinder' | 'dstLighting'
  >,
) {
  registerPrefabFamily(target, stagehandRegistration, {
    fire: prefabFire,
    fx: worldFx,
    physics: world,
    pathfinder,
    getWatchWorldContent: worldState.getWatchWorldContent,
    getLightLevel: position => dstLighting.sampleLightLevel(position),
    spawnLoot: catalogLootSpawner(groundItems),
  });
}

export function registerPigmen(
  target: ScenePrefabTarget,
  {
    worldState,
    dstLighting,
    world,
    groundItems,
    mapHalfSize,
    turfMap,
    groundCreep,
    pathfinder,
    inventory,
  }: ScenePrefabInputs<
    | 'worldState'
    | 'dstLighting'
    | 'world'
    | 'groundItems'
    | 'mapHalfSize'
    | 'turfMap'
    | 'groundCreep'
    | 'pathfinder'
    | 'inventory'
  >,
) {
  registerPrefabFamily(target, pigmanRegistration, {
    isInLight: point => dstLighting.sampleLightLevel(point) > 0.1,
    worldClock: worldState.clock,
    groundMap: turfMap,
    groundCreep,
    getWatchWorldContent: worldState.getWatchWorldContent,

    physics: world,
    pathfinder,
    restoreItem(record) {
      const item = inventory.entities.restore(record);
      inventory.configureItem(item);
      return item;
    },
    dropItem: (item, position) => void inventory.DropItem(item, true, undefined, position),
    spawnItem(state) {
      const item = inventory.entities.create(state);
      inventory.configureItem(item);
      return item;
    },
    isWalkable: groundCreatureWalkable(mapHalfSize, turfMap),

    spawnLoot: catalogLootSpawner(groundItems),
  });
}

/** The herd prefabs, which herdmember makes and rockyherd breeds from. */
export function registerHerds(target: ScenePrefabTarget, { worldState }: ScenePrefabInputs<'worldState'>) {
  registerPrefabFamily(target, herdRegistration, {
    getWatchWorldContent: worldState.getWatchWorldContent,
    spawnPrefab: (prefab, position) => target.prefabs.spawn(prefab, position),
  });
}

/** rocky.lua: SpawnPrefab, c_spawn, its herd and the save share its fn. */
export function registerRockies(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    groundItems,
    mapHalfSize,
    turfMap,
    pathfinder,
    inventory,
    player,
  }: ScenePrefabInputs<
    'worldState' | 'world' | 'groundItems' | 'mapHalfSize' | 'turfMap' | 'pathfinder' | 'inventory' | 'player'
  >,
) {
  registerPrefabFamily(target, rockyRegistration, {
    getWatchWorldContent: worldState.getWatchWorldContent,
    groundMap: turfMap,
    physics: world,
    pathfinder,
    player,
    spawnPrefab: (prefab, position) => target.prefabs.spawn(prefab, position),
    restoreItem(record) {
      const item = inventory.entities.restore(record);
      inventory.configureItem(item);
      return item;
    },
    dropItem: (item, position) => void inventory.DropItem(item, true, undefined, position),
    spawnItem(state) {
      const item = inventory.entities.create(state);
      inventory.configureItem(item);
      return item;
    },
    isWalkable: groundCreatureWalkable(mapHalfSize, turfMap),
    spawnLoot: catalogLootSpawner(groundItems),
  });
}

/** slurtle.lua's slurtle and snurtle: SpawnPrefab, c_spawn, their mound and the save share their fn. */
export function registerSlurtles(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    groundItems,
    mapHalfSize,
    turfMap,
    pathfinder,
    inventory,
    player,
    worldFx,
    prefabFire,
  }: ScenePrefabInputs<
    | 'worldState'
    | 'world'
    | 'groundItems'
    | 'mapHalfSize'
    | 'turfMap'
    | 'pathfinder'
    | 'inventory'
    | 'player'
    | 'worldFx'
    | 'prefabFire'
  >,
) {
  registerPrefabFamily(target, slurtleRegistration, {
    getWatchWorldContent: worldState.getWatchWorldContent,
    groundMap: turfMap,
    physics: world,
    pathfinder,
    player,
    fx: worldFx,
    fire: prefabFire,
    restoreItem(record) {
      const item = inventory.entities.restore(record);
      inventory.configureItem(item);
      return item;
    },
    dropItem: (item, position) => void inventory.DropItem(item, true, undefined, position),
    spawnItem(state) {
      const item = inventory.entities.create(state);
      inventory.configureItem(item);
      return item;
    },
    *getSlimePositions() {
      for (const item of target.prefabs.instances('slurtleslime')) {
        if (!item.inlimbo) {
          yield item.getPosition();
        }
      }
    },
    isWalkable: groundCreatureWalkable(mapHalfSize, turfMap),
    spawnLoot: catalogLootSpawner(groundItems),
  });
}

/** worm.lua's worm: SpawnPrefab, c_spawn, a warglet's howl in the caves and the save share its fn. */
export function registerWorms(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    groundItems,
    mapHalfSize,
    turfMap,
    pathfinder,
    inventory,
    player,
  }: ScenePrefabInputs<
    'worldState' | 'world' | 'groundItems' | 'mapHalfSize' | 'turfMap' | 'pathfinder' | 'inventory' | 'player'
  >,
) {
  registerPrefabFamily(target, wormRegistration, {
    getWatchWorldContent: worldState.getWatchWorldContent,
    groundMap: turfMap,
    physics: world,
    pathfinder,
    player,
    restoreItem(record) {
      const item = inventory.entities.restore(record);
      inventory.configureItem(item);
      return item;
    },
    dropItem: (item, position) => void inventory.DropItem(item, true, undefined, position),
    spawnItem(state) {
      const item = inventory.entities.create(state);
      inventory.configureItem(item);
      return item;
    },
    isWalkable: groundCreatureWalkable(mapHalfSize, turfMap),
    spawnLoot: catalogLootSpawner(groundItems),
  });
}

/** spiderden.lua: the den's childspawner spawns the registered spiders. */
export function registerSpiderDens(
  target: ScenePrefabTarget,
  services: ScenePrefabInputs<
    'worldState' | 'groundCreep' | 'worldFx' | 'prefabFire' | 'player' | 'groundItems' | 'turfMap'
  >,
) {
  registerPrefabFamily(target, spiderdenRegistration, {
    getWatchWorldContent: services.worldState.getWatchWorldContent,
    groundCreep: services.groundCreep,
    fx: services.worldFx,
    fire: services.prefabFire,
    player: services.player,
    spawnGroundItem: services.groundItems.spawnGroundItem,
    isOcean: position => services.turfMap.isOceanAtWorld(position),
    spawnChild: (prefab, position) => target.prefabs.spawnAs(SpiderInstance, prefab, position),
    isWalkable: position => services.turfMap.isLandTileAtPoint(position),
  });
}

/** slurtlehole.lua: the mound's childspawner spawns the registered slurtles. */
export function registerSlurtleholes(
  target: ScenePrefabTarget,
  {
    worldEvents,
    prefabFire,
    worldFx,
    mapHalfSize,
    turfMap,
  }: ScenePrefabInputs<'worldEvents' | 'prefabFire' | 'worldFx' | 'mapHalfSize' | 'turfMap'>,
) {
  registerPrefabFamily(target, slurtleholeRegistration, {
    worldEvents,
    fire: prefabFire,
    fx: worldFx,
    spawnChild: (prefab, position) => target.prefabs.spawnAs(SlurtleInstance, prefab, position),
    isWalkable: groundCreatureWalkable(mapHalfSize, turfMap),
  });
}

export function registerBunnymen(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    groundItems,
    mapHalfSize,
    turfMap,
    groundCreep,
    pathfinder,
    inventory,
  }: ScenePrefabInputs<
    'worldState' | 'world' | 'groundItems' | 'mapHalfSize' | 'turfMap' | 'groundCreep' | 'pathfinder' | 'inventory'
  >,
) {
  registerPrefabFamily(target, bunnymanRegistration, {
    groundMap: turfMap,
    groundCreep,
    getWatchWorldContent: worldState.getWatchWorldContent,

    physics: world,
    pathfinder,
    restoreItem(record) {
      const item = inventory.entities.restore(record);
      inventory.configureItem(item);
      return item;
    },
    dropItem: (item, position) => void inventory.DropItem(item, true, undefined, position),
    spawnItem(state) {
      const item = inventory.entities.create(state);
      inventory.configureItem(item);
      return item;
    },
    isWalkable: groundCreatureWalkable(mapHalfSize, turfMap),

    spawnLoot: catalogLootSpawner(groundItems),
  });
}

export function registerMonkeys(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    topology,
    groundItems,
    mapHalfSize,
    turfMap,
    groundCreep,
    pathfinder,
    inventory,
  }: ScenePrefabInputs<
    | 'worldState'
    | 'world'
    | 'topology'
    | 'groundItems'
    | 'mapHalfSize'
    | 'turfMap'
    | 'groundCreep'
    | 'pathfinder'
    | 'inventory'
  >,
) {
  const nodes = new WorldTopology(topology);
  registerPrefabFamily(target, monkeyRegistration, {
    groundMap: turfMap,
    groundCreep,
    getWatchWorldContent: worldState.getWatchWorldContent,

    physics: world,
    pathfinder,
    FindVisualNodeAtPoint: point => FindVisualNodeAtPoint(turfMap, nodes, point),
    restoreItem(record) {
      const item = inventory.entities.restore(record);
      inventory.configureItem(item);
      return item;
    },
    dropItem: (item, position) => void inventory.DropItem(item, true, undefined, position),
    spawnItem(state) {
      const item = inventory.entities.create(state);
      inventory.configureItem(item);
      return item;
    },
    *getPoopPositions() {
      for (const item of target.prefabs.instances('poop')) {
        if (!item.inlimbo) {
          yield item.getPosition();
        }
      }
    },
    isWalkable: groundCreatureWalkable(mapHalfSize, turfMap),

    spawnLoot: catalogLootSpawner(groundItems),
  });
}

/** grassgekko on the shared manager: SpawnPrefab, c_spawn and the save share its fn. */
export function registerGrassGekkos(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    worldFx,
    groundItems,
    mapHalfSize,
    turfMap,
    groundCreep,
    pathfinder,
    playerInstance,
  }: ScenePrefabInputs<
    | 'worldState'
    | 'world'
    | 'worldFx'
    | 'groundItems'
    | 'mapHalfSize'
    | 'turfMap'
    | 'groundCreep'
    | 'pathfinder'
    | 'playerInstance'
  >,
) {
  registerPrefabFamily(target, grassGekkoRegistration, {
    groundMap: turfMap,
    groundCreep,
    getWatchWorldContent: worldState.getWatchWorldContent,
    fx: worldFx,
    physics: world,
    pathfinder,
    getPlayers: () => [playerInstance],
    isWalkable: groundCreatureWalkable(mapHalfSize, turfMap),
    spawnPrefab: (prefab, position) => target.prefabs.spawn(prefab, position),
    spawnLoot: catalogLootSpawner(groundItems),
  });
}

/** mandrake_active on the shared manager: SpawnPrefab, c_spawn and the save share its fn. */
export function registerMandrakes(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    worldFx,
    mapHalfSize,
    turfMap,
    pathfinder,
    playerInstance,
  }: ScenePrefabInputs<
    'worldState' | 'world' | 'worldFx' | 'mapHalfSize' | 'turfMap' | 'pathfinder' | 'playerInstance'
  >,
) {
  registerPrefabFamily(target, mandrakeActiveRegistration, {
    getWatchWorldContent: worldState.getWatchWorldContent,
    fx: worldFx,
    physics: world,
    pathfinder,
    getPlayers: () => [playerInstance],
    isWalkable: groundCreatureWalkable(mapHalfSize, turfMap),
    spawnPrefab: (prefab, position) => target.prefabs.spawn(prefab, position),
  });
}

/** fruitdragon on the shared manager: SpawnPrefab, c_spawn and the save share its fn. */
export function registerFruitDragons(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    worldFx,
    groundItems,
    mapHalfSize,
    turfMap,
    groundCreep,
    pathfinder,
  }: ScenePrefabInputs<
    'worldState' | 'world' | 'worldFx' | 'groundItems' | 'mapHalfSize' | 'turfMap' | 'groundCreep' | 'pathfinder'
  >,
) {
  registerPrefabFamily(target, fruitDragonRegistration, {
    groundMap: turfMap,
    groundCreep,
    getWatchWorldContent: worldState.getWatchWorldContent,
    fx: worldFx,
    physics: world,
    pathfinder,
    isWalkable: groundCreatureWalkable(mapHalfSize, turfMap),
    spawnLoot: catalogLootSpawner(groundItems),
  });
}

/**
 * forest.lua 651-652: TheWorld:AddComponent("deerherdspawner") and ("deerherding"), which updates as TheWorld does.
 * `postInit` is their LoadPostPass and OnPostInit, once the load's deer exist.
 */
export function createDeerHerd(
  { prefabs }: ScenePrefabTarget,
  { worldState, turfMap, mapHalfSize, player }: ScenePrefabInputs<'worldState' | 'turfMap' | 'mapHalfSize' | 'player'>,
  systems: Pick<SaveDocument['world']['systems'], 'deerherding' | 'deerherdspawner'>,
) {
  const isWalkable = groundCreatureWalkable(mapHalfSize, turfMap);
  const isAboveGroundAtPoint = (x: number, y: number, z: number) => isWalkable(new THREE.Vector3(x, y, z));
  const theWorld: UpdatingEntity = { updatecomponents: new Map(), StopUpdatingComponent_Deferred() {} };
  const deerherding = new DeerHerding({
    isAboveGroundAtPoint,
    StartUpdatingComponent: cmp => {
      theWorld.updatecomponents!.set(cmp, 'deerherding');
      UpdatingEnts.add(theWorld);
    },
    FindEntities: (position, radius, must, cant, oneOf) => prefabs.FindEntities(position, radius, must, cant, oneOf),
    FindPlayersInRange: (position, range) => FindPlayersInRange(position, range, undefined, { player }),
  });
  const deerherdspawner = new DeerHerdSpawner({
    isAboveGroundAtPoint,
    deerherding,
    season: worldState.season,
    cycles: () => worldState.clock.value.cycles ?? 0,
    IsAnyPlayerInRange: (position, range) => FindPlayersInRange(position, range, undefined, { player }).length > 0,
    SpawnPrefab: (prefab, position) => prefabs.spawn(prefab, position),
  });
  deerherdspawner.OnLoad(systems.deerherdspawner);
  deerherding.OnLoad(systems.deerherding);
  return {
    deerherding,
    deerherdspawner,
    postInit() {
      if (systems.deerherdspawner !== undefined) {
        deerherdspawner.LoadPostPass(id => prefabs.get(id), systems.deerherdspawner);
      }
      if (systems.deerherding !== undefined) {
        deerherding.LoadPostPass(deerherdspawner);
      }
      deerherdspawner.OnPostInit();
    },
    dispose() {
      UpdatingEnts.delete(theWorld);
      deerherdspawner.dispose();
    },
  };
}

/** deer and the fx of its growing antler on the shared manager: SpawnPrefab, c_spawn and the save share its fn. */
export function registerDeer(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    worldFx,
    groundItems,
    mapHalfSize,
    turfMap,
    groundCreep,
    pathfinder,
    player,
    prefabFire,
    deerherding,
  }: ScenePrefabInputs<
    | 'worldState'
    | 'world'
    | 'worldFx'
    | 'groundItems'
    | 'mapHalfSize'
    | 'turfMap'
    | 'groundCreep'
    | 'pathfinder'
    | 'player'
    | 'prefabFire'
    | 'deerherding'
  >,
) {
  registerPrefabFamily(target, deerRegistration, {
    getWatchWorldContent: worldState.getWatchWorldContent,
    fx: worldFx,
    fire: prefabFire,
    physics: world,
    pathfinder,
    player,
    groundMap: turfMap,
    groundCreep,
    isWalkable: groundCreatureWalkable(mapHalfSize, turfMap),
    spawnLoot: catalogLootSpawner(groundItems),
    spawnPrefab: (prefab, position) => target.prefabs.spawn(prefab, position),
    deerherding,
  });
}

/** rook on the shared manager: SpawnPrefab, c_spawn and the save share its fn. */
export function registerRooks(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    worldFx,
    worldEvents,
    groundItems,
    mapHalfSize,
    turfMap,
    pathfinder,
    player,
    followCamera,
    prefabFire,
  }: ScenePrefabInputs<
    | 'worldState'
    | 'world'
    | 'worldFx'
    | 'worldEvents'
    | 'groundItems'
    | 'mapHalfSize'
    | 'turfMap'
    | 'pathfinder'
    | 'player'
    | 'followCamera'
    | 'prefabFire'
  >,
) {
  registerPrefabFamily(target, rookRegistration, {
    getWatchWorldContent: worldState.getWatchWorldContent,
    fx: worldFx,
    fire: prefabFire,
    physics: world,
    pathfinder,
    player,
    worldEvents,
    isWalkable: groundCreatureWalkable(mapHalfSize, turfMap),
    spawnLoot: catalogLootSpawner(groundItems),
    spawnPrefab: (prefab, position) => target.prefabs.spawn(prefab, position),
    shakeCamera: (position, duration, speed, scale, radius) =>
      followCamera.shakeFullAt(position, duration, speed, scale, radius),
  });
}

/** bishop on the shared manager: SpawnPrefab, c_spawn and the save share its fn. */
export function registerBishops(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    worldFx,
    worldEvents,
    groundItems,
    mapHalfSize,
    turfMap,
    pathfinder,
    player,
    prefabFire,
  }: ScenePrefabInputs<
    | 'worldState'
    | 'world'
    | 'worldFx'
    | 'worldEvents'
    | 'groundItems'
    | 'mapHalfSize'
    | 'turfMap'
    | 'pathfinder'
    | 'player'
    | 'prefabFire'
  >,
) {
  registerPrefabFamily(target, bishopRegistration, {
    getWatchWorldContent: worldState.getWatchWorldContent,
    fx: worldFx,
    fire: prefabFire,
    physics: world,
    pathfinder,
    player,
    worldEvents,
    isWalkable: groundCreatureWalkable(mapHalfSize, turfMap),
    spawnLoot: catalogLootSpawner(groundItems),
    spawnPrefab: (prefab, position) => target.prefabs.spawn(prefab, position),
  });
}

/** lavae and its trail on the shared manager: SpawnPrefab, c_spawn and the save share the lavae's fn. */
export function registerLavaes(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    worldFx,
    worldEvents,
    groundItems,
    mapHalfSize,
    turfMap,
    pathfinder,
    player,
    prefabFire,
  }: ScenePrefabInputs<
    | 'worldState'
    | 'world'
    | 'worldFx'
    | 'worldEvents'
    | 'groundItems'
    | 'mapHalfSize'
    | 'turfMap'
    | 'pathfinder'
    | 'player'
    | 'prefabFire'
  >,
) {
  registerPrefabFamily(target, lavaeRegistration, {
    getWatchWorldContent: worldState.getWatchWorldContent,
    fx: worldFx,
    fire: prefabFire,
    physics: world,
    pathfinder,
    player,
    worldEvents,
    isWalkable: groundCreatureWalkable(mapHalfSize, turfMap),
    spawnLoot: prefabLootSpawner(groundItems, target.prefabs),
    spawnPrefab: (prefab, position) => target.prefabs.spawn(prefab, position),
  });
}

/**
 * fruitfly.lua's flies on the shared manager: the farming_manager, a lordfruitfly's buzz, a dug up weed, c_spawn and the
 * save share their fn.
 */
export function registerFruitFlies(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    worldFx,
    worldEvents,
    isCave,
    groundItems,
    mapHalfSize,
    turfMap,
    pathfinder,
    player,
    prefabFire,
  }: ScenePrefabInputs<
    | 'worldState'
    | 'world'
    | 'worldFx'
    | 'worldEvents'
    | 'isCave'
    | 'groundItems'
    | 'mapHalfSize'
    | 'turfMap'
    | 'pathfinder'
    | 'player'
    | 'prefabFire'
  >,
) {
  const isWalkable = groundCreatureWalkable(mapHalfSize, turfMap);
  const { prefabs } = target;
  const fruitFlyWorld = {
    getWatchWorldContent: worldState.getWatchWorldContent,
    fx: worldFx,
    fire: prefabFire,
    physics: world,
    pathfinder,
    player,
    worldEvents,
    isCave,
    isPassableAtPoint: (position, allowWater) =>
      isWalkable(position) || (allowWater === true && turfMap.isOceanAtPoint(position)),
    spawnLoot: catalogLootSpawner(groundItems),
    spawnPrefab: (prefab, position) => prefabs.spawn(prefab, position),
    TheSim: prefabs,
  } satisfies LordFruitFlyWorld;
  registerPrefabFamily(target, friendlyFruitFlyRegistration, fruitFlyWorld);
  registerPrefabFamily(target, lordFruitFlyRegistration, fruitFlyWorld);
}

/** glommer.lua on the shared manager: the glommerflower's statue, c_spawn and the save share its fn. */
export function registerGlommers(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    worldFx,
    isCave,
    groundItems,
    mapHalfSize,
    turfMap,
    pathfinder,
  }: ScenePrefabInputs<
    'worldState' | 'world' | 'worldFx' | 'isCave' | 'groundItems' | 'mapHalfSize' | 'turfMap' | 'pathfinder'
  >,
) {
  const isWalkable = groundCreatureWalkable(mapHalfSize, turfMap);
  registerPrefabFamily(target, glommerRegistration, {
    getWatchWorldContent: worldState.getWatchWorldContent,
    fx: worldFx,
    physics: world,
    pathfinder,
    isCave,
    spawnGroundItem: groundItems.spawnGroundItem,
    isPassableAtPoint: (position, allowWater) =>
      isWalkable(position) || (allowWater === true && turfMap.isOceanAtPoint(position)),
  } satisfies GlommerWorld);
}

/** lunarthrall_plant.lua on the shared manager: c_spawn and the save share its fn. */
export function registerLunarThrallPlants(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    worldFx,
    worldEvents,
    groundItems,
    turfMap,
    prefabFire,
    isCave,
  }: ScenePrefabInputs<
    'worldState' | 'world' | 'worldFx' | 'worldEvents' | 'groundItems' | 'turfMap' | 'prefabFire' | 'isCave'
  >,
) {
  const { prefabs } = target;
  const context = {
    getWatchWorldContent: worldState.getWatchWorldContent,
    fx: worldFx,
    fire: prefabFire,
    physics: world,
    worldEvents,
    groundMap: turfMap,
    isCave,
    spawnGroundItem: groundItems.spawnGroundItem,
    // Its vine and the vine's nubs; planarentity.lua also spawns planar_resist_fx, which is not ported, through it.
    spawnPrefab: (prefab, position) => (prefabs.has(prefab) ? prefabs.spawn(prefab, position) : undefined),
  } satisfies LunarThrallPlantWorld & LunarThrallVineWorld;
  registerPrefabFamily(target, lunarThrallPlantRegistration, context);
  registerPrefabFamily(target, lunarThrallVineRegistration, context);
}

/** shadowtentacle.lua, which ruins_bat.lua's blows raise. */
export function registerShadowtentacles(target: ScenePrefabTarget, { worldFx }: ScenePrefabInputs<'worldFx'>) {
  registerPrefabFamily(target, shadowtentacleRegistration, { fx: worldFx });
}

/** staff_tornado.lua's tornado, which the staff's spell spawns. */
export function registerTornadoes(
  target: ScenePrefabTarget,
  {
    worldFx,
    mapHalfSize,
    turfMap,
    pathfinder,
  }: ScenePrefabInputs<'worldFx' | 'mapHalfSize' | 'turfMap' | 'pathfinder'>,
) {
  registerPrefabFamily(target, tornadoRegistration, {
    fx: worldFx,
    pathfinder,
    isWalkable: groundCreatureWalkable(mapHalfSize, turfMap),
  });
}

/** leif.lua's leif and leif_sparse: a tree woken by a chop, SpawnPrefab, c_spawn and the save share their fn. */
export function registerLeifs(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    worldFx,
    worldEvents,
    groundItems,
    mapHalfSize,
    turfMap,
    pathfinder,
    player,
    prefabFire,
  }: ScenePrefabInputs<
    | 'worldState'
    | 'world'
    | 'worldFx'
    | 'worldEvents'
    | 'groundItems'
    | 'mapHalfSize'
    | 'turfMap'
    | 'pathfinder'
    | 'player'
    | 'prefabFire'
  >,
) {
  registerPrefabFamily(target, leifRegistration, {
    getWatchWorldContent: worldState.getWatchWorldContent,
    fx: worldFx,
    fire: prefabFire,
    physics: world,
    pathfinder,
    player,
    worldEvents,
    isWalkable: groundCreatureWalkable(mapHalfSize, turfMap),
    spawnLoot: catalogLootSpawner(groundItems),
  });
}

/** knight on the shared manager: SpawnPrefab, c_spawn and the save share its fn. */
export function registerKnights(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    worldFx,
    worldEvents,
    groundItems,
    mapHalfSize,
    turfMap,
    pathfinder,
    player,
    prefabFire,
  }: ScenePrefabInputs<
    | 'worldState'
    | 'world'
    | 'worldFx'
    | 'worldEvents'
    | 'groundItems'
    | 'mapHalfSize'
    | 'turfMap'
    | 'pathfinder'
    | 'player'
    | 'prefabFire'
  >,
) {
  registerPrefabFamily(target, knightRegistration, {
    getWatchWorldContent: worldState.getWatchWorldContent,
    fx: worldFx,
    fire: prefabFire,
    physics: world,
    pathfinder,
    player,
    worldEvents,
    isWalkable: groundCreatureWalkable(mapHalfSize, turfMap),
    spawnLoot: catalogLootSpawner(groundItems),
  });
}

/** shadowthrall_horns on the shared manager: SpawnPrefab, c_spawn and the save share its fn. */
export function registerShadowThrallHorns(
  target: ScenePrefabTarget,
  {
    worldState,
    groundItems,
    mapHalfSize,
    turfMap,
    pathfinder,
    player,
    followCamera,
  }: ScenePrefabInputs<
    'worldState' | 'groundItems' | 'mapHalfSize' | 'turfMap' | 'pathfinder' | 'player' | 'followCamera'
  >,
) {
  registerPrefabFamily(target, shadowThrallHornsRegistration, {
    getWatchWorldContent: worldState.getWatchWorldContent,
    pathfinder,
    player,
    isWalkable: groundCreatureWalkable(mapHalfSize, turfMap),
    spawnLoot: catalogLootSpawner(groundItems),
    shakeCamera: (position, duration, speed, scale, radius) =>
      followCamera.shakeFullAt(position, duration, speed, scale, radius),
  });
}

/** shadowthrall_hands on the shared manager: SpawnPrefab, c_spawn and the save share its fn. */
export function registerShadowThrallHands(
  target: ScenePrefabTarget,
  {
    worldState,
    groundItems,
    mapHalfSize,
    turfMap,
    pathfinder,
    player,
  }: ScenePrefabInputs<'worldState' | 'groundItems' | 'mapHalfSize' | 'turfMap' | 'pathfinder' | 'player'>,
) {
  registerPrefabFamily(target, shadowThrallHandsRegistration, {
    getWatchWorldContent: worldState.getWatchWorldContent,
    pathfinder,
    player,
    isWalkable: groundCreatureWalkable(mapHalfSize, turfMap),
    spawnLoot: catalogLootSpawner(groundItems),
  });
}

/**
 * shadow_leech.lua on the shared manager: c_spawn and the save share its fn. daywalker.lua, which spawns and flings the
 * leeches, is not ported.
 */
export function registerShadowLeeches(
  target: ScenePrefabTarget,
  {
    groundItems,
    mapHalfSize,
    turfMap,
    pathfinder,
    playerInstance,
  }: ScenePrefabInputs<'groundItems' | 'mapHalfSize' | 'turfMap' | 'pathfinder' | 'playerInstance'>,
) {
  registerPrefabFamily(target, shadowLeechRegistration, {
    pathfinder,
    getPlayer: () => playerInstance,
    isPassableAtPoint: groundCreatureWalkable(mapHalfSize, turfMap),
    spawnLoot: catalogLootSpawner(groundItems),
  } satisfies ShadowLeechWorld);
}

/**
 * hound, firehound, icehound, moonhound, mutatedhound, houndfire and warglet on the shared manager: SpawnPrefab,
 * c_spawn, the moon base, a warglet's howl and the save share their fn.
 */
export function registerHounds(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    worldFx,
    worldEvents,
    groundItems,
    mapHalfSize,
    turfMap,
    pathfinder,
    player,
    playerInstance,
    isCave,
    prefabFire,
  }: ScenePrefabInputs<
    | 'worldState'
    | 'world'
    | 'worldFx'
    | 'worldEvents'
    | 'groundItems'
    | 'mapHalfSize'
    | 'turfMap'
    | 'pathfinder'
    | 'player'
    | 'playerInstance'
    | 'isCave'
    | 'prefabFire'
  >,
) {
  const { prefabs } = target;
  const isWalkable = groundCreatureWalkable(mapHalfSize, turfMap);
  const hounded = new Hounded({
    has_ocean: !isCave,
    getSeason: () => worldState.season.value.season,
    getPlayers: () => [playerInstance],
    isAboveGroundAtPoint: (point, allow_water) => isWalkable(point) || (allow_water && turfMap.isOceanAtWorld(point)),
    isPointNearHole: point => IsPointNearHole(prefabs, point),
    spawnPrefab: (prefab, position) => (prefabs.has(prefab) ? prefabs.spawn(prefab, position) : undefined),
  });
  if (isCave) {
    // prefabs/cave.lua 509-511: a howl in the caves summons worms.
    hounded.SetSpawnData(WORM_SPAWN);
  }
  const houndWorld: HoundWorld = {
    getWatchWorldContent: worldState.getWatchWorldContent,
    fx: worldFx,
    fire: prefabFire,
    physics: world,
    pathfinder,
    player,
    worldEvents,
    isWalkable,
    groundMap: turfMap,
    hounded,
    spawnLoot: prefabLootSpawner(groundItems, prefabs),
    spawnPrefab: (prefab, position) => prefabs.spawn(prefab, position),
    spawnGroundItem: groundItems.spawnGroundItem,
  };
  registerPrefabFamily(target, houndRegistration, houndWorld);
  registerPrefabFamily(target, wargletRegistration, houndWorld);
}

/** crawlinghorror and terrorbeak on the shared manager: SpawnPrefab and c_spawn; they never persist. */
export function registerShadowCreatures(
  target: ScenePrefabTarget,
  {
    groundItems,
    isCave,
    worldFx,
    mapHalfSize,
    turfMap,
    pathfinder,
    playerInstance,
  }: ScenePrefabInputs<
    'groundItems' | 'isCave' | 'worldFx' | 'mapHalfSize' | 'turfMap' | 'pathfinder' | 'playerInstance'
  >,
) {
  registerPrefabFamily(target, shadowCreatureRegistration, {
    pathfinder,
    getPlayers: () => [playerInstance],
    isPassableAtPoint: groundCreatureWalkable(mapHalfSize, turfMap),
    has_ocean: !isCave,
    isVisualGroundAtPoint: position => turfMap.isVisualGroundAtPoint(position),
    fx: worldFx,
    // No spawnOceanHorror: prefabs/oceanshadowcreature.lua is not ported, so a terrorbeak stays on land.
    spawnLoot: catalogLootSpawner(groundItems),
  });
}

/**
 * nightmarelight, the nightmare fissures and the crawlingnightmare / nightmarebeak they release in the wild and dawn
 * phases, and the ruinsnightmare, which a fissure also releases, with its horns. The creatures persist; the childspawner
 * that released them owns them, across saves.
 */
export function registerNightmareLights(
  target: ScenePrefabTarget,
  {
    worldState,
    worldEvents,
    worldFx,
    groundItems,
    mapHalfSize,
    turfMap,
    pathfinder,
    playerInstance,
  }: ScenePrefabInputs<
    | 'worldState'
    | 'worldEvents'
    | 'worldFx'
    | 'groundItems'
    | 'mapHalfSize'
    | 'turfMap'
    | 'pathfinder'
    | 'playerInstance'
  >,
) {
  const { prefabs } = target;
  const isPassableAtPoint = groundCreatureWalkable(mapHalfSize, turfMap);
  registerPrefabFamily(target, nightmareCreatureRegistration, {
    // No riftspawner: components/riftspawner.lua is not ported, so no shadow rift ever opens.
    worldEvents,
    fx: worldFx,
    spawnHornAttack: position =>
      prefabs.spawnAs(RuinsNightmareHornAttackInstance, RUINSNIGHTMARE_HORN_ATTACK_ID, position),
    getWatchWorldContent: worldState.getWatchWorldContent,
    pathfinder,
    getPlayers: () => [playerInstance],
    isPassableAtPoint,
    spawnLoot: catalogLootSpawner(groundItems),
  });
  const spawnerWorld = {
    getWatchWorldContent: worldState.getWatchWorldContent,
    isPassableAtPoint,
    spawnChild: (prefab: string, position: THREE.Vector3) =>
      prefabs.spawnAs(NightmareCreatureInstance, prefab, position),
    resolveChild: (entity: unknown) => (entity instanceof NightmareCreatureInstance ? entity : undefined),
  };
  registerPrefabFamily(target, nightmareLightRegistration, spawnerWorld);
  registerPrefabFamily(target, fissureRegistration, {
    ...spawnerWorld,
    fx: worldFx,
    spawnLoot: catalogLootSpawner(groundItems),
  });
}

export function registerChestCompanions(
  target: ScenePrefabTarget,
  {
    worldState,
    inventory,
    mapHalfSize,
    turfMap,
    groundCreep,
    pathfinder,
    isCave,
    dstLighting,
    onBuildingInteraction,
  }: ScenePrefabInputs<
    | 'worldState'
    | 'inventory'
    | 'mapHalfSize'
    | 'turfMap'
    | 'groundCreep'
    | 'pathfinder'
    | 'isCave'
    | 'dstLighting'
    | 'onBuildingInteraction'
  >,
) {
  const world = {
    getWatchWorldContent: worldState.getWatchWorldContent,
    groundMap: turfMap,
    groundCreep,
    pathfinder,
    isWalkable: groundCreatureWalkable(mapHalfSize, turfMap),
    isPassable: point => turfMap.isPassableAtPoint(point),
    isCave,
    isInLight: point => dstLighting.sampleLightLevel(point) > 0.1,
    inventory,
    spawnItem(state) {
      const item = inventory.entities.create(state);
      inventory.configureItem(item);
      return item;
    },
    restoreItem(record) {
      const item = inventory.entities.restore(record);
      inventory.configureItem(item);
      return item;
    },
    mountFx: display => target.registry.mountPrefabDisplay(display),
    onContainerInteraction: onBuildingInteraction,
  } satisfies HutchWorld;
  registerPrefabFamily(target, hutchRegistration, world);
  registerPrefabFamily(target, chesterRegistration, {
    ...world,
    getShadowContainer: () => getShadowContainer(target.prefabs),
  });
}
