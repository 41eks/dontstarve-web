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
import { dragonflyRegistration, DRAGONFLY_ID } from '@dontstarve-web/prefab/dragonfly';
import { dragonflySpawnerRegistration } from '@dontstarve-web/prefab/dragonfly_spawner';
import { stagehandRegistration } from '@dontstarve-web/prefab/stagehand';
import { grassGekkoRegistration } from '@dontstarve-web/prefab/grassgekko';
import { mandrakeActiveRegistration } from '@dontstarve-web/prefab/mandrake_active';
import { fruitDragonRegistration } from '@dontstarve-web/prefab/fruitdragon';
import { shadowCreatureRegistration } from '@dontstarve-web/prefab/shadowcreature';
import { NightmareCreatureInstance, nightmareCreatureRegistration } from '@dontstarve-web/prefab/nightmarecreature';
import { nightmareLightRegistration } from '@dontstarve-web/prefab/nightmarelight';
import {
  BEEFALO_BEHAVIOR,
  beefaloRegistration,
  findBeefaloSpawnPoint,
  type BeefaloWorld,
} from '@dontstarve-web/prefab/beefalo';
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
    itemSpecs: SAVE_CATALOG.items,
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
    dropItem: (entity, position) => inventory.DropItem(entity, position),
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
    scheduler: worldState.scheduler,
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
  // The formation leaders move every frame after physics.
  const stopFormations = worldState.componentUpdates.register({ OnUpdate: dt => habitat.update(dt) });
  retain(() => {
    stopFormations();
    habitat.dispose();
  });
  registerPrefabFamily(target, lightflierFlowerRegistration, {
    scheduler: worldState.scheduler,
    habitat,
    dropLoot,
    getWatchWorldContent: worldState.getWatchWorldContent,
    getLightLevel: model => dstLighting.sampleLightLevel(model.position, model),
  });
  return habitat;
}

export function registerBeeQueenHives(target: ScenePrefabTarget, { worldState }: ScenePrefabInputs<'worldState'>) {
  registerPrefabFamily(target, beeQueenHiveRegistration, {
    scheduler: worldState.scheduler,
  });
}

export function registerDragonflies(
  target: ScenePrefabTarget,
  { worldState, groundItems }: ScenePrefabInputs<'worldState' | 'groundItems'>,
) {
  registerPrefabFamily(target, dragonflyRegistration, {
    scheduler: worldState.scheduler,
    getWatchWorldContent: worldState.getWatchWorldContent,
    spawnGroundItem: groundItems.spawnGroundItem,
  });
}

export function registerDragonflySpawners(
  target: ScenePrefabTarget,
  { worldState, turfMap }: ScenePrefabInputs<'worldState' | 'turfMap'>,
) {
  const { prefabs } = target;
  registerPrefabFamily(target, dragonflySpawnerRegistration, {
    scheduler: worldState.scheduler,
    spawnDragonfly: position => prefabs.spawn(DRAGONFLY_ID, position).transform.model,
    // childspawner SpawnChild's FindWalkableOffset: Map:IsAboveGroundAtPoint, a land tile.
    isPassable: position => turfMap.isLandTileAtPoint(position),
  });
}

export function registerBeefalos(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    inventory,
    groundItems,
    mapHalfSize,
    turfMap,
    groundCreep,
    pathfinder,
    player,
  }: ScenePrefabInputs<
    | 'worldState'
    | 'world'
    | 'inventory'
    | 'groundItems'
    | 'mapHalfSize'
    | 'turfMap'
    | 'groundCreep'
    | 'pathfinder'
    | 'player'
  >,
) {
  const { prefabs, registry } = target;
  const edge = mapHalfSize - BEEFALO_BEHAVIOR.radius;
  const beefaloWorld: BeefaloWorld = {
    scheduler: worldState.scheduler,
    componentUpdates: worldState.componentUpdates,
    // The scheduler runs on world seconds (src/scene.ts), so the next boundary is the next multiple of the day length.
    secondsUntilNextDay: now => TUNING.TOTAL_DAY_TIME - (now % TUNING.TOTAL_DAY_TIME),
    clock: worldState.clock,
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
    debugSpawn: id => prefabs.spawn(id, findBeefaloSpawnPoint(world, beefaloWorld, player.position)),
    exportRecords: () => [],
    dispose: () => {},
  });
}

export function registerLightningGoats(
  target: ScenePrefabTarget,
  {
    worldState,
    world,
    groundItems,
    mapHalfSize,
    turfMap,
    pathfinder,
    player,
  }: ScenePrefabInputs<'worldState' | 'world' | 'groundItems' | 'mapHalfSize' | 'turfMap' | 'pathfinder' | 'player'>,
) {
  const { prefabs, registry } = target;
  const edge = mapHalfSize - LIGHTNING_GOAT_RADIUS;
  const goatWorld: LightningGoatWorld = {
    scheduler: worldState.scheduler,
    componentUpdates: worldState.componentUpdates,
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
    spawnLoot(prefab, position) {
      groundItems.flingLoot(
        [{ ...SAVE_CATALOG.items[prefab], itemId: prefab, count: 1 }],
        new THREE.Vector3(position.x, position.y, position.z),
      );
      return undefined;
    },
    spawnPrefab: (prefab, position) => prefabs.spawn(prefab, position),
  };
  prefabs.register(lightningGoatRegistration.create(goatWorld));
  registry.register(PREFAB_DEFINITIONS.lightningGoats, {
    restore: (id, record) => prefabs.restore(id, record),
    // The same clear ring search as c_spawn("beefalo"), for a goat-sized collider.
    debugSpawn: id => prefabs.spawn(id, findBeefaloSpawnPoint(world, goatWorld, player.position)),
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
    scheduler: worldState.scheduler,
    componentUpdates: worldState.componentUpdates,
    fire: prefabFire,
    fx: worldFx,
    physics: world,
    pathfinder,
    getWatchWorldContent: worldState.getWatchWorldContent,
    getLightLevel: position => dstLighting.sampleLightLevel(position),
    spawnLoot(id, position) {
      const item = SAVE_CATALOG.items[id];
      if (item) {
        groundItems.flingLoot([{ ...item, itemId: id, count: 1 }], position);
      }
      return undefined;
    },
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
    scheduler: worldState.scheduler,
    groundMap: turfMap,
    groundCreep,
    componentUpdates: worldState.componentUpdates,
    getWatchWorldContent: worldState.getWatchWorldContent,

    physics: world,
    pathfinder,
    itemSpecs: SAVE_CATALOG.items,
    restoreItem(record) {
      const item = inventory.entities.restore(record);
      inventory.configureItem(item);
      return item;
    },
    dropItem: (item, position) => inventory.DropItem(item, position),
    spawnItem(state) {
      const item = inventory.entities.create(state);
      inventory.configureItem(item);
      return item;
    },
    isWalkable: groundCreatureWalkable(mapHalfSize, turfMap),

    spawnLoot(id, position) {
      const item = SAVE_CATALOG.items[id];
      if (item) {
        groundItems.flingLoot([{ ...item, itemId: id, count: 1 }], position);
      }
      return undefined;
    },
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
    scheduler: worldState.scheduler,
    groundMap: turfMap,
    groundCreep,
    componentUpdates: worldState.componentUpdates,
    getWatchWorldContent: worldState.getWatchWorldContent,

    physics: world,
    pathfinder,
    FindVisualNodeAtPoint: point => FindVisualNodeAtPoint(turfMap, nodes, point),
    itemSpecs: SAVE_CATALOG.items,
    restoreItem(record) {
      const item = inventory.entities.restore(record);
      inventory.configureItem(item);
      return item;
    },
    dropItem: (item, position) => inventory.DropItem(item, position),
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

    spawnLoot(id, position) {
      const item = SAVE_CATALOG.items[id];
      if (item) {
        groundItems.flingLoot([{ ...item, itemId: id, count: 1 }], position);
      }
      return undefined;
    },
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
    scheduler: worldState.scheduler,
    groundMap: turfMap,
    groundCreep,
    componentUpdates: worldState.componentUpdates,
    getWatchWorldContent: worldState.getWatchWorldContent,
    fx: worldFx,
    physics: world,
    pathfinder,
    getPlayers: () => [playerInstance],
    isWalkable: groundCreatureWalkable(mapHalfSize, turfMap),
    spawnPrefab: (prefab, position) => target.prefabs.spawn(prefab, position),
    spawnLoot(id, position) {
      const item = SAVE_CATALOG.items[id];
      if (item) {
        groundItems.flingLoot([{ ...item, itemId: id, count: 1 }], position);
      }
      return undefined;
    },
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
    scheduler: worldState.scheduler,
    componentUpdates: worldState.componentUpdates,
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
    scheduler: worldState.scheduler,
    groundMap: turfMap,
    groundCreep,
    componentUpdates: worldState.componentUpdates,
    getWatchWorldContent: worldState.getWatchWorldContent,
    fx: worldFx,
    physics: world,
    pathfinder,
    isWalkable: groundCreatureWalkable(mapHalfSize, turfMap),
    spawnLoot(id, position) {
      const item = SAVE_CATALOG.items[id];
      if (item) {
        groundItems.flingLoot([{ ...item, itemId: id, count: 1 }], position);
      }
      return undefined;
    },
  });
}

/** crawlinghorror and terrorbeak on the shared manager: SpawnPrefab and c_spawn; they never persist. */
export function registerShadowCreatures(
  target: ScenePrefabTarget,
  {
    worldState,
    groundItems,
    mapHalfSize,
    turfMap,
    pathfinder,
    playerInstance,
  }: ScenePrefabInputs<'worldState' | 'groundItems' | 'mapHalfSize' | 'turfMap' | 'pathfinder' | 'playerInstance'>,
) {
  registerPrefabFamily(target, shadowCreatureRegistration, {
    scheduler: worldState.scheduler,
    componentUpdates: worldState.componentUpdates,
    pathfinder,
    getPlayers: () => [playerInstance],
    isPassableAtPoint: groundCreatureWalkable(mapHalfSize, turfMap),
    spawnLoot(id, position) {
      const item = SAVE_CATALOG.items[id];
      if (item) {
        groundItems.flingLoot([{ ...item, itemId: id, count: 1 }], position);
      }
      return undefined;
    },
  });
}

/**
 * nightmarelight and the crawlingnightmare / nightmarebeak it releases in the wild and dawn phases. The creatures
 * persist; the light's childspawner owns those it released, across saves.
 */
export function registerNightmareLights(
  target: ScenePrefabTarget,
  {
    worldState,
    groundItems,
    mapHalfSize,
    turfMap,
    pathfinder,
    playerInstance,
  }: ScenePrefabInputs<'worldState' | 'groundItems' | 'mapHalfSize' | 'turfMap' | 'pathfinder' | 'playerInstance'>,
) {
  const { prefabs } = target;
  const isPassableAtPoint = groundCreatureWalkable(mapHalfSize, turfMap);
  registerPrefabFamily(target, nightmareCreatureRegistration, {
    scheduler: worldState.scheduler,
    componentUpdates: worldState.componentUpdates,
    getWatchWorldContent: worldState.getWatchWorldContent,
    pathfinder,
    getPlayers: () => [playerInstance],
    isPassableAtPoint,
    spawnLoot(id, position) {
      const item = SAVE_CATALOG.items[id];
      if (item) {
        groundItems.flingLoot([{ ...item, itemId: id, count: 1 }], position);
      }
      return undefined;
    },
  });
  registerPrefabFamily(target, nightmareLightRegistration, {
    scheduler: worldState.scheduler,
    getWatchWorldContent: worldState.getWatchWorldContent,
    isPassableAtPoint,
    spawnChild: (prefab, position) => prefabs.spawnAs(NightmareCreatureInstance, prefab, position),
    resolveChild: entity => (entity instanceof NightmareCreatureInstance ? entity : undefined),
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
    scheduler: worldState.scheduler,
    componentUpdates: worldState.componentUpdates,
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
