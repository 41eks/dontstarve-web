import { flingLoot } from '@dontstarve-web/prefab/itemPrefabs';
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
import { createMoleHabitat, molehillRegistration } from '../../packages/prefab/src/molehill';
import { TUNING } from '../tuning';
import * as THREE from 'three';
import { beeQueenHiveRegistration } from '@dontstarve-web/prefab/beequeenhivegrown';
import { beeQueenRegistration } from '@dontstarve-web/prefab/beequeen';
import { dragonflyRegistration } from '@dontstarve-web/prefab/dragonfly';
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
import { slurtleRegistration } from '@dontstarve-web/prefab/slurtle';
import { wormRegistration } from '@dontstarve-web/prefab/worm';
import { wargletRegistration } from '@dontstarve-web/prefab/warglet';
import { IsPointNearHole } from '@dontstarve-web/prefab/mapEntities';
import { Hounded, WORM_SPAWN } from '../../packages/componets/src/hounded';
import { rookRegistration } from '@dontstarve-web/prefab/rook';
import { deerRegistration } from '@dontstarve-web/prefab/deer';
import { DeerHerding } from '../../packages/componets/src/deerherding';
import { DeerHerdSpawner } from '../../packages/componets/src/deerherdspawner';
import { UpdatingEnts, type UpdatingEntity } from '../../packages/prefab/src/update';
import type { SaveDocument } from '../save/types';
import { bishopRegistration } from '@dontstarve-web/prefab/bishop';
import { friendlyFruitFlyRegistration } from '@dontstarve-web/prefab/friendlyfruitfly';
import { lordFruitFlyRegistration, type LordFruitFlyWorld } from '@dontstarve-web/prefab/lordfruitfly';
import { glommerRegistration } from '@dontstarve-web/prefab/glommer';
import { lavaeRegistration } from '@dontstarve-web/prefab/lavae';
import { lunarThrallPlantRegistration, type LunarThrallPlantWorld } from '@dontstarve-web/prefab/lunarthrall_plant';
import { lunarThrallVineRegistration, type LunarThrallVineWorld } from '@dontstarve-web/prefab/lunarthrall_plant_vine';
import { shadowtentacleRegistration } from '@dontstarve-web/prefab/shadowtentacle';
import { tornadoRegistration } from '@dontstarve-web/prefab/tornado';
import { knightRegistration } from '@dontstarve-web/prefab/knight';
import { shadowThrallHandsRegistration } from '@dontstarve-web/prefab/shadowthrall_hands';
import { shadowThrallHornsRegistration } from '@dontstarve-web/prefab/shadowthrall_horns';
import { shadowLeechRegistration } from '@dontstarve-web/prefab/shadow_leech';
import { leifRegistration } from '@dontstarve-web/prefab/leif';
import { shadowCreatureRegistration } from '@dontstarve-web/prefab/shadowcreature';
import { fissureRegistration } from '@dontstarve-web/prefab/nightmarefissure';
import { NightmareCreatureInstance, nightmareCreatureRegistration } from '@dontstarve-web/prefab/nightmarecreature';
import { nightmareLightRegistration } from '@dontstarve-web/prefab/nightmarelight';
import { BEEFALO_BEHAVIOR, beefaloRegistration, type BeefaloWorld } from '@dontstarve-web/prefab/beefalo';
import {
  LIGHTNING_GOAT_RADIUS,
  lightningGoatRegistration,
  type LightningGoatWorld,
} from '@dontstarve-web/prefab/lightninggoat';
import { PREFAB_DEFINITIONS } from '../prefabDefinitions';
import { registerPrefabFamily, type ScenePrefabTarget } from './registry';
import type { ScenePrefabInputs } from './services';
import { TheWorld } from '@dontstarve-web/prefab/TheWorld';

export function registerMolehills(
  target: ScenePrefabTarget,
  { inventory, view }: ScenePrefabInputs<'inventory' | 'view'>,
) {
  const habitat = createMoleHabitat({
    cameraHeading: view.cameraHeading,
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
      flingLoot([{ itemId, count: 1 }], position);
    },
  });
  registerPrefabFamily(target, molehillRegistration, habitat);
  return habitat;
}

/** The rabbits' world, which the birds share: the camera heading the art follows. */
export function createRabbitWorld({ view }: ScenePrefabInputs<'view'>): RabbitWorld {
  return {
    cameraHeading: view.cameraHeading,
  };
}

/** lightflier_flower on the shared manager, and the lightfliers' world: their formations and SpawnPrefab("lightflier"). */
export function registerLightFlierFlowers(
  target: ScenePrefabTarget,
  { view, dstLighting }: ScenePrefabInputs<'view' | 'dstLighting'>,
  retain: (dispose: () => void) => void,
) {
  const { prefabs } = target;
  const dropLoot = (itemId: string, count: number, position: THREE.Vector3) => {
    flingLoot([{ itemId, count }], position);
  };
  const habitat = new LightFlierHabitat({
    maxMovementStep: MAX_PHYSICS_FRAME_TIME,
    cameraHeading: view.cameraHeading,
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
    getLightLevel: model => dstLighting.sampleLightLevel(model.position, model),
  });
  return habitat;
}

export function registerBeeQueenHives(target: ScenePrefabTarget) {
  registerPrefabFamily(target, beeQueenHiveRegistration);
}

/** beequeen.lua, beeguard.lua and honey_trail.lua: the queen, whom a hive or c_spawn calls, and what she spawns. */
export function registerBeeQueens(
  target: ScenePrefabTarget,
  { world, turfMap, followCamera, prefabFire }: ScenePrefabInputs<'world' | 'turfMap' | 'followCamera' | 'prefabFire'>,
) {
  registerPrefabFamily(target, beeQueenRegistration, {
    fire: prefabFire,
    physics: world,
    isOceanAtPoint: position => turfMap.IsOceanAtPoint(position.x, position.y, position.z),
    shakeCamera: (position, duration, speed, scale, radius) =>
      followCamera.shakeFullAt(position, duration, speed, scale, radius),
  });
}

export function registerDragonflies(
  target: ScenePrefabTarget,
  {
    world,
    turfMap,
    followCamera,
    prefabFire,
    inventory,
  }: ScenePrefabInputs<'world' | 'turfMap' | 'followCamera' | 'prefabFire' | 'inventory'>,
) {
  registerPrefabFamily(target, dragonflyRegistration, {
    fire: prefabFire,
    physics: world,
    isSurroundedByWater: (position, radius) => IsSurroundedByWater(turfMap, position.x, position.z, radius),
    dropItem: (item, position) => void inventory.DropItem(item, true, undefined, position),
    shakeCamera: (position, duration, speed, scale, radius) =>
      followCamera.shakeFullAt(position, duration, speed, scale, radius),
  });
}

export function registerDragonflySpawners(target: ScenePrefabTarget) {
  registerPrefabFamily(target, dragonflySpawnerRegistration);
}

export function registerBeefalos(
  target: ScenePrefabTarget,
  {
    worldState,
    inventory,
    mapHalfSize,
    groundCreep,
  }: ScenePrefabInputs<'worldState' | 'inventory' | 'mapHalfSize' | 'groundCreep'>,
) {
  const { prefabs, registry } = target;
  const edge = mapHalfSize - BEEFALO_BEHAVIOR.radius;
  const beefaloWorld: BeefaloWorld = {
    // The scheduler runs on world seconds (src/scene.ts), so the next boundary is the next multiple of the day length.
    secondsUntilNextDay: now => TUNING.TOTAL_DAY_TIME - (now % TUNING.TOTAL_DAY_TIME),
    clock: worldState.clock,
    // PlayFootstep's TheWorld.Map and TheWorld.GroundCreep.
    groundCreep,
    constrainPosition(position) {
      position.x = THREE.MathUtils.clamp(position.x, -edge, edge);
      position.z = THREE.MathUtils.clamp(position.z, -edge, edge);
    },
    spawnPrize(prefab, count, position) {
      flingLoot([{ itemId: prefab, count }], position);
    },
    // SpawnPrefab("poop") and Transform:SetPosition.
    spawnPoop(position) {
      inventory.entities.create({ itemId: 'poop', count: 1 }).setPosition(position.x, 0, position.z);
    },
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
  { worldState, mapHalfSize }: ScenePrefabInputs<'worldState' | 'mapHalfSize'>,
) {
  const { prefabs, registry } = target;
  const edge = mapHalfSize - LIGHTNING_GOAT_RADIUS;
  const goatWorld: LightningGoatWorld = {
    // The scheduler runs on world seconds (src/scene.ts), so the next boundary is the next multiple of the day length.
    secondsUntilNextDay: now => TUNING.TOTAL_DAY_TIME - (now % TUNING.TOTAL_DAY_TIME),
    clock: worldState.clock,
    constrainPosition(position) {
      position.x = THREE.MathUtils.clamp(position.x, -edge, edge);
      position.z = THREE.MathUtils.clamp(position.z, -edge, edge);
    },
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
  { world, prefabFire, dstLighting }: ScenePrefabInputs<'world' | 'prefabFire' | 'dstLighting'>,
) {
  registerPrefabFamily(target, stagehandRegistration, {
    fire: prefabFire,
    physics: world,
    getLightLevel: position => dstLighting.sampleLightLevel(position),
  });
}

export function registerPigmen(
  target: ScenePrefabTarget,
  {
    worldState,
    dstLighting,
    world,
    groundCreep,
    inventory,
  }: ScenePrefabInputs<'worldState' | 'dstLighting' | 'world' | 'groundCreep' | 'inventory'>,
) {
  registerPrefabFamily(target, pigmanRegistration, {
    isInLight: point => dstLighting.sampleLightLevel(point) > 0.1,
    worldClock: worldState.clock,
    groundCreep,

    physics: world,
    restoreItem(record) {
      const item = inventory.entities.restore(record);
      inventory.configureItem(item);
      return item;
    },
    dropItem: (item, position) => void inventory.DropItem(item, true, undefined, position),
  });
}

/** The herd prefabs, which herdmember makes and rockyherd breeds from. */
export function registerHerds(target: ScenePrefabTarget) {
  registerPrefabFamily(target, herdRegistration, {});
}

/** rocky.lua: SpawnPrefab, c_spawn, its herd and the save share its fn. */
export function registerRockies(
  target: ScenePrefabTarget,
  { world, inventory }: ScenePrefabInputs<'world' | 'inventory'>,
) {
  registerPrefabFamily(target, rockyRegistration, {
    physics: world,
    restoreItem(record) {
      const item = inventory.entities.restore(record);
      inventory.configureItem(item);
      return item;
    },
    dropItem: (item, position) => void inventory.DropItem(item, true, undefined, position),
  });
}

/** slurtle.lua's slurtle and snurtle: SpawnPrefab, c_spawn, their mound and the save share their fn. */
export function registerSlurtles(
  target: ScenePrefabTarget,
  { world, inventory, prefabFire }: ScenePrefabInputs<'world' | 'inventory' | 'prefabFire'>,
) {
  registerPrefabFamily(target, slurtleRegistration, {
    physics: world,
    fire: prefabFire,
    restoreItem(record) {
      const item = inventory.entities.restore(record);
      inventory.configureItem(item);
      return item;
    },
    dropItem: (item, position) => void inventory.DropItem(item, true, undefined, position),
  });
}

/** worm.lua's worm: SpawnPrefab, c_spawn, a warglet's howl in the caves and the save share its fn. */
export function registerWorms(
  target: ScenePrefabTarget,
  { world, inventory }: ScenePrefabInputs<'world' | 'inventory'>,
) {
  registerPrefabFamily(target, wormRegistration, {
    physics: world,
    restoreItem(record) {
      const item = inventory.entities.restore(record);
      inventory.configureItem(item);
      return item;
    },
    dropItem: (item, position) => void inventory.DropItem(item, true, undefined, position),
  });
}

/** spiderden.lua: the den's childspawner spawns the registered spiders. */
export function registerSpiderDens(
  target: ScenePrefabTarget,
  services: ScenePrefabInputs<'worldState' | 'groundCreep' | 'prefabFire' | 'turfMap'>,
) {
  registerPrefabFamily(target, spiderdenRegistration, {
    groundCreep: services.groundCreep,
    fire: services.prefabFire,
    isOcean: position => services.turfMap.IsOceanTileAtPoint(position.x, position.y, position.z),
  });
}

/** slurtlehole.lua: the mound's childspawner spawns the registered slurtles. */
export function registerSlurtleholes(target: ScenePrefabTarget, { prefabFire }: ScenePrefabInputs<'prefabFire'>) {
  registerPrefabFamily(target, slurtleholeRegistration, {
    fire: prefabFire,
  });
}

export function registerBunnymen(
  target: ScenePrefabTarget,
  { world, groundCreep, inventory }: ScenePrefabInputs<'world' | 'groundCreep' | 'inventory'>,
) {
  registerPrefabFamily(target, bunnymanRegistration, {
    groundCreep,

    physics: world,
    restoreItem(record) {
      const item = inventory.entities.restore(record);
      inventory.configureItem(item);
      return item;
    },
    dropItem: (item, position) => void inventory.DropItem(item, true, undefined, position),
  });
}

export function registerMonkeys(
  target: ScenePrefabTarget,
  {
    world,
    topology,
    turfMap,
    groundCreep,
    inventory,
  }: ScenePrefabInputs<'world' | 'topology' | 'turfMap' | 'groundCreep' | 'inventory'>,
) {
  const nodes = new WorldTopology(topology);
  registerPrefabFamily(target, monkeyRegistration, {
    groundCreep,

    physics: world,
    FindVisualNodeAtPoint: point => FindVisualNodeAtPoint(turfMap, nodes, point),
    restoreItem(record) {
      const item = inventory.entities.restore(record);
      inventory.configureItem(item);
      return item;
    },
    dropItem: (item, position) => void inventory.DropItem(item, true, undefined, position),
  });
}

/** grassgekko on the shared manager: SpawnPrefab, c_spawn and the save share its fn. */
export function registerGrassGekkos(
  target: ScenePrefabTarget,
  { world, groundCreep }: ScenePrefabInputs<'world' | 'groundCreep'>,
) {
  registerPrefabFamily(target, grassGekkoRegistration, {
    groundCreep,
    physics: world,
  });
}

/** mandrake_active on the shared manager: SpawnPrefab, c_spawn and the save share its fn. */
export function registerMandrakes(target: ScenePrefabTarget) {
  registerPrefabFamily(target, mandrakeActiveRegistration);
}

/** fruitdragon on the shared manager: SpawnPrefab, c_spawn and the save share its fn. */
export function registerFruitDragons(
  target: ScenePrefabTarget,
  { world, groundCreep }: ScenePrefabInputs<'world' | 'groundCreep'>,
) {
  registerPrefabFamily(target, fruitDragonRegistration, {
    groundCreep,
    physics: world,
  });
}

/**
 * forest.lua 651-652: TheWorld:AddComponent("deerherdspawner") and ("deerherding"), which updates as TheWorld does.
 * `postInit` is their LoadPostPass and OnPostInit, once the load's deer exist.
 */
export function createDeerHerd(
  { prefabs }: ScenePrefabTarget,
  { worldState }: ScenePrefabInputs<'worldState'>,
  systems: Pick<SaveDocument['world']['systems'], 'deerherding' | 'deerherdspawner'>,
) {
  const theWorld: UpdatingEntity = { updatecomponents: new Map(), StopUpdatingComponent_Deferred() {} };
  const deerherding = TheWorld.AddComponent(
    'deerherding',
    new DeerHerding({
      StartUpdatingComponent: cmp => {
        theWorld.updatecomponents!.set(cmp, 'deerherding');
        UpdatingEnts.add(theWorld);
      },
    }),
  );
  const deerherdspawner = TheWorld.AddComponent(
    'deerherdspawner',
    new DeerHerdSpawner({
      season: worldState.season,
      cycles: () => worldState.clock.value.cycles ?? 0,
    }),
  );
  deerherdspawner.OnLoad(systems.deerherdspawner);
  deerherding.OnLoad(systems.deerherding);
  return {
    postInit() {
      if (systems.deerherdspawner !== undefined) {
        deerherdspawner.LoadPostPass(id => prefabs.get(id), systems.deerherdspawner);
      }
      if (systems.deerherding !== undefined) {
        deerherding.LoadPostPass();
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
  { world, groundCreep, prefabFire }: ScenePrefabInputs<'world' | 'groundCreep' | 'prefabFire'>,
) {
  registerPrefabFamily(target, deerRegistration, {
    fire: prefabFire,
    physics: world,
    groundCreep,
  });
}

/** rook on the shared manager: SpawnPrefab, c_spawn and the save share its fn. */
export function registerRooks(
  target: ScenePrefabTarget,
  { world, followCamera, prefabFire }: ScenePrefabInputs<'world' | 'followCamera' | 'prefabFire'>,
) {
  registerPrefabFamily(target, rookRegistration, {
    fire: prefabFire,
    physics: world,
    shakeCamera: (position, duration, speed, scale, radius) =>
      followCamera.shakeFullAt(position, duration, speed, scale, radius),
  });
}

/** bishop on the shared manager: SpawnPrefab, c_spawn and the save share its fn. */
export function registerBishops(
  target: ScenePrefabTarget,
  { world, prefabFire }: ScenePrefabInputs<'world' | 'prefabFire'>,
) {
  registerPrefabFamily(target, bishopRegistration, {
    fire: prefabFire,
    physics: world,
  });
}

/** lavae and its trail on the shared manager: SpawnPrefab, c_spawn and the save share the lavae's fn. */
export function registerLavaes(
  target: ScenePrefabTarget,
  { world, prefabFire }: ScenePrefabInputs<'world' | 'prefabFire'>,
) {
  registerPrefabFamily(target, lavaeRegistration, {
    fire: prefabFire,
    physics: world,
  });
}

/**
 * fruitfly.lua's flies on the shared manager: the farming_manager, a lordfruitfly's buzz, a dug up weed, c_spawn and the
 * save share their fn.
 */
export function registerFruitFlies(
  target: ScenePrefabTarget,
  { world, prefabFire }: ScenePrefabInputs<'world' | 'prefabFire'>,
) {
  const fruitFlyWorld = {
    fire: prefabFire,
    physics: world,
  } satisfies LordFruitFlyWorld;
  registerPrefabFamily(target, friendlyFruitFlyRegistration, fruitFlyWorld);
  registerPrefabFamily(target, lordFruitFlyRegistration, fruitFlyWorld);
}

/** glommer.lua on the shared manager: the glommerflower's statue, c_spawn and the save share its fn. */
export function registerGlommers(target: ScenePrefabTarget) {
  registerPrefabFamily(target, glommerRegistration);
}

/** lunarthrall_plant.lua on the shared manager: c_spawn and the save share its fn. */
export function registerLunarThrallPlants(
  target: ScenePrefabTarget,
  { world, prefabFire }: ScenePrefabInputs<'world' | 'prefabFire'>,
) {
  const context = {
    fire: prefabFire,
    physics: world,
  } satisfies LunarThrallPlantWorld & LunarThrallVineWorld;
  registerPrefabFamily(target, lunarThrallPlantRegistration, context);
  registerPrefabFamily(target, lunarThrallVineRegistration, context);
}

/** shadowtentacle.lua, which ruins_bat.lua's blows raise. */
export function registerShadowtentacles(target: ScenePrefabTarget) {
  registerPrefabFamily(target, shadowtentacleRegistration);
}

/** staff_tornado.lua's tornado, which the staff's spell spawns. */
export function registerTornadoes(target: ScenePrefabTarget) {
  registerPrefabFamily(target, tornadoRegistration);
}

/** leif.lua's leif and leif_sparse: a tree woken by a chop, SpawnPrefab, c_spawn and the save share their fn. */
export function registerLeifs(
  target: ScenePrefabTarget,
  { world, prefabFire }: ScenePrefabInputs<'world' | 'prefabFire'>,
) {
  registerPrefabFamily(target, leifRegistration, {
    fire: prefabFire,
    physics: world,
  });
}

/** knight on the shared manager: SpawnPrefab, c_spawn and the save share its fn. */
export function registerKnights(
  target: ScenePrefabTarget,
  { world, prefabFire }: ScenePrefabInputs<'world' | 'prefabFire'>,
) {
  registerPrefabFamily(target, knightRegistration, {
    fire: prefabFire,
    physics: world,
  });
}

/** shadowthrall_horns on the shared manager: SpawnPrefab, c_spawn and the save share its fn. */
export function registerShadowThrallHorns(
  target: ScenePrefabTarget,
  { followCamera }: ScenePrefabInputs<'followCamera'>,
) {
  registerPrefabFamily(target, shadowThrallHornsRegistration, {
    shakeCamera: (position, duration, speed, scale, radius) =>
      followCamera.shakeFullAt(position, duration, speed, scale, radius),
  });
}

/** shadowthrall_hands on the shared manager: SpawnPrefab, c_spawn and the save share its fn. */
export function registerShadowThrallHands(target: ScenePrefabTarget) {
  registerPrefabFamily(target, shadowThrallHandsRegistration);
}

/**
 * shadow_leech.lua on the shared manager: c_spawn and the save share its fn. daywalker.lua, which spawns and flings the
 * leeches, is not ported.
 */
export function registerShadowLeeches(target: ScenePrefabTarget) {
  registerPrefabFamily(target, shadowLeechRegistration);
}

/**
 * hound, firehound, icehound, moonhound, mutatedhound, houndfire and warglet on the shared manager: SpawnPrefab,
 * c_spawn, the moon base, a warglet's howl and the save share their fn.
 */
export function registerHounds(
  target: ScenePrefabTarget,
  { worldState, world, prefabFire }: ScenePrefabInputs<'worldState' | 'world' | 'prefabFire'>,
) {
  const hounded = TheWorld.AddComponent(
    'hounded',
    new Hounded({
      has_ocean: !TheWorld.HasTag('cave'),
      getSeason: () => worldState.season.value.season,
      isPointNearHole: point => IsPointNearHole(point),
    }),
  );
  if (TheWorld.HasTag('cave')) {
    // prefabs/cave.lua 509-511: a howl in the caves summons worms.
    hounded.SetSpawnData(WORM_SPAWN);
  }
  const houndWorld: HoundWorld = {
    fire: prefabFire,
    physics: world,
  };
  registerPrefabFamily(target, houndRegistration, houndWorld);
  registerPrefabFamily(target, wargletRegistration, houndWorld);
}

/** crawlinghorror and terrorbeak on the shared manager: SpawnPrefab and c_spawn; they never persist. */
export function registerShadowCreatures(target: ScenePrefabTarget) {
  registerPrefabFamily(target, shadowCreatureRegistration, {
    has_ocean: !TheWorld.HasTag('cave'),
  });
}

/**
 * nightmarelight, the nightmare fissures and the crawlingnightmare / nightmarebeak they release in the wild and dawn
 * phases, and the ruinsnightmare, which a fissure also releases, with its horns. The creatures persist; the childspawner
 * that released them owns them, across saves.
 */
export function registerNightmareLights(target: ScenePrefabTarget) {
  registerPrefabFamily(target, nightmareCreatureRegistration);
  const spawnerWorld = {
    resolveChild: (entity: unknown) => (entity instanceof NightmareCreatureInstance ? entity : undefined),
  };
  registerPrefabFamily(target, nightmareLightRegistration, spawnerWorld);
  registerPrefabFamily(target, fissureRegistration, {
    ...spawnerWorld,
  });
}

export function registerChestCompanions(
  target: ScenePrefabTarget,
  {
    inventory,
    groundCreep,
    dstLighting,
    onBuildingInteraction,
  }: ScenePrefabInputs<'inventory' | 'groundCreep' | 'dstLighting' | 'onBuildingInteraction'>,
) {
  const world = {
    groundCreep,
    isInLight: point => dstLighting.sampleLightLevel(point) > 0.1,
    inventory,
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
