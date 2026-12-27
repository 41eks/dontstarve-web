import { SendLightningStrike } from '@dontstarve-web/prefab/lightning';
import { DynamicShadows, prefabDisplay, prewarmCachedBuilds, SpriteResources } from '@dontstarve-web/display';
import type { InventoryStore } from '@dontstarve-web/inventory';
import * as CANNON from 'cannon-es';
import { world, worldState } from './physics';
import CannonDebugger from 'cannon-es-debugger';
import * as THREE from 'three';
import { setOrdinarySprites, updateSpriteRenderOrders, type OrdinarySprites } from '@dontstarve-web/animation';
import { EventEmitter, scheduler } from '@dontstarve-web/signals';
import { PostUpdate, Update, WallUpdate } from '../packages/prefab/src/update';

import { animate, backTasks, middleTasks } from './animate';
import { prewarmThroughContextLoss } from '@dontstarve-web/animation/prewarmScene';
import { createAnimationUpdater } from './animation';
import { ground, groundDisplay, turfMap, pathfinder } from './building';
import { camera, followCamera, TheFocalPoint } from './camera';
import { createDeerHerd } from './scenePrefabs/creatures';
import { KlausSackLoot } from '../packages/componets/src/klaussackloot';
import type { FarmingManager } from '../packages/componets/src/farming_manager';
import { registerScenePrefabs } from './scenePrefabs.generated';
import { createScenePrefabRegistry } from './scenePrefabs/registry';
import { bindDugTurf, createGroundItems, type ScenePrefabServices } from './scenePrefabs/services';
import { createFarmingManager } from './scenePrefabs/plants';
import { createShardLink, registerRopeBridges } from './scenePrefabs/terrain';
import { PREFAB_BASE_URL, prefabDisplays, prefabs } from './prefabWorld';
import { FireFxHost } from '@dontstarve-web/prefab/treeFire';
import { worldFxSpawner } from '@dontstarve-web/prefab/world_fx';
import { DynamicMusic } from '../packages/componets/src/dynamicmusic';
import { createOceanLimits } from '../packages/prefab/src/oceanLimits';
import { WalkablePlatformManager } from '../packages/componets/src/walkableplatform';
import { createGroundCreep, groundCreepDeclaration } from './groundCreep';
import { WORLD_SCALE } from '../packages/prefab/src/standardcomponents';
import type { WorldEvents } from '@dontstarve-web/prefab/worldContext';
import { getPlayerStats, playerStats } from './playerStats';
import type { EntityRegistry } from './entityRegistry';
import { player, playerBody, playerInstance, disposePlayer } from './player';
import { bindPlayerLocomotor, GetSpeedMultiplier, PlayerLimitsAllow } from '@dontstarve-web/prefab/player_common';
import { IsPassableAtPoint } from '@dontstarve-web/prefab/walkablePlatformMap';
import { isManagedBuildingId, type PlaceableBuildingInteractionChange } from './placeableBuilding';
import { dstLighting, scene } from './universal';
import { updateMovement } from './updatePlayerMovement';
import { view } from './view';
import { input } from './InputManager';
import { bindActionCancellation } from '@dontstarve-web/stategraphs';
import { initialSave, shardSaveSearch } from './save/initialSave';
import { GetMigrationPortalLocation, readMigration, withMigration } from './migration';
import { CAVES_SHARD } from '@dontstarve-web/prefab/cave_entrance';
import { MASTER_SHARD } from '@dontstarve-web/prefab/cave_exit';
import { savePlayer, type PlayerSaveState, type RuntimeSaveState } from './save/serialize';
import { storeMigratedPlayer } from './save/migration';
import { createWorldClockUpdater } from './worldState';
import { Locomotor } from '@dontstarve-web/prefab/locomotor';
import { AddActivePlayerComponents, bindPlayerBuilder } from '@dontstarve-web/prefab/player_common';
import { removeComponent } from '../packages/prefab/src/components';
import { disposeTextureAssets } from '@dontstarve-web/animation/textureLoader';
import { preloadAnimationArchives } from '@dontstarve-web/animation/preloadArchives';
import { savedPrefabArchives } from './prefabDefinitions';
import { GetTileAreaAtPoint } from '../packages/componets/src/tileManager';
import { DisposeSounds, PrewarmSounds } from '@dontstarve-web/prefab/sound';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { GROUND_ITEM_DEFINITIONS, GroundItemAssets } from '@dontstarve-web/prefab/groundItems';
import { INVENTORY_RECIPES } from '@dontstarve-web/ui';
import { CanDeployRecipeAtPoint } from '../packages/prefab/src/mapEntities';

export { world, worldState };
export type DisposalEvents = { dispose: void };

groundDisplay.bindOceanClock(worldState.clock);

scene.background = new THREE.Color(initialSave.world.prefab === 'cave' ? 0x000000 : 0xbfd1e5);
scene.add(ground, groundDisplay.root, player);
const dynamicShadows = new DynamicShadows(scene);
const dynamicShadowsReady = dynamicShadows.load(`${import.meta.env.BASE_URL}dst/data`);

function disposeTerrain(): void {
  groundDisplay.dispose();
  dynamicShadows.dispose();
  turfMap.dispose();
  ground.removeFromParent();
  ground.geometry.dispose();
  ground.material.dispose();
}

const isGround = (x: number, z: number) => turfMap.isPassableAtPoint({ x, z });
const playerRadius = (playerBody.shapes[0] as CANNON.Sphere).radius;
export const locomotor = new Locomotor(playerBody, {
  footprintRadius: playerRadius,
  // The ground, and the player collision wall of the platform the player stands on, or of every platform otherwise.
  isPassable: (x, z) => PlayerLimitsAllow(playerInstance, turfMap, x, z),
  isDestinationPassable: (x, z) => IsPassableAtPoint(playerInstance.TheSim, isGround, x, z),
  pathfinder,
  // player_common_extensions.lua.
  pathcaps: { player: true, ignorecreep: true },
});
const updatePlayerMovement = updateMovement(followCamera, player, playerBody, locomotor);
const updateAnimation = createAnimationUpdater(player);
const cameraWorldQuaternion = new THREE.Quaternion();
const playerRenderEntries = [{ object: player, footPosition: player.position }];
/** The ordinary billboards written this frame, which the scene's batches are drawn around. */
const ordinarySprites: OrdinarySprites = { keys: [], groups: [] };

// Every shown entity writes its own key each frame, so one spawned, moved or given an effect (fire) orders itself
// even while the player and camera stand still.
function updateCharacterRenderOrder(registry: EntityRegistry) {
  ordinarySprites.keys.length = 0;
  ordinarySprites.groups.length = 0;
  updateSpriteRenderOrders(playerRenderEntries, camera.matrixWorldInverse, ordinarySprites);
  updateSpriteRenderOrders(registry.renderEntities, camera.matrixWorldInverse, ordinarySprites);
  setOrdinarySprites(scene, ordinarySprites);
}

/** The player's run speed, times locomotor:GetSpeedMultiplier (equipped items' walkspeedmult). */
function getVelocity(): number {
  // 16 is the living player's pace at locomotor.runspeed 6; a were form runs at its own.
  return (16 * GetSpeedMultiplier(playerInstance) * playerInstance.components.locomotor!.runspeed) / dstUnitsToWorld(6);
}

middleTasks.push((dt: number) => {
  pathfinder.update();
  updatePlayerMovement(getVelocity(), dt);
});
middleTasks.push(updateAnimation);

// The debugger adds a mesh per body shape (thousands in the Caves); opt in with ?physicsDebug.
if (
  !window.location.hostname.endsWith('github.io') &&
  new URLSearchParams(window.location.search).has('physicsDebug')
) {
  const cannonDebugger = CannonDebugger(scene, world, {
    color: 0x00ff00,
  });
  backTasks.push(() => cannonDebugger.update());
}

export async function startScene(
  onBuildingInteraction: ((change: PlaceableBuildingInteractionChange) => void) | undefined,
  inventory: InventoryStore,
  /** consolecommands.lua ConsoleWorldPosition: where c_spawn puts what it spawns. */
  ConsoleWorldPosition: () => THREE.Vector3 | undefined,
) {
  playerInstance.locomotor = locomotor;
  bindPlayerLocomotor(playerInstance, locomotor, {
    IsVisualGroundAtPoint: (x, z) => turfMap.isVisualGroundAtPoint({ x, z }),
  });
  const clockUpdater = createWorldClockUpdater(
    worldState,
    initialSave.world.elapsedSeconds,
    () => [player.position],
    playerInstance.physics.moved,
  );
  const registry = createScenePrefabRegistry(prefabs, ConsoleWorldPosition, prefabDisplays);
  const target = { prefabs, registry };
  const groundItems = createGroundItems(inventory);
  // The adapter only spawns on demand. Buildings can receive it before world_fx registers.
  const worldFx = worldFxSpawner(prefabs);
  const prefabDisposers: (() => void)[] = [];
  const sharedPrefabDisposers = [() => prefabDisplays.dispose()];
  let ropeBridges: ReturnType<typeof registerRopeBridges> | undefined;
  let stopDugTurf: (() => void) | undefined;
  const releaseResources = () => {
    const errors: unknown[] = [];
    for (const release of [
      stopDugTurf,
      () => clockUpdater.dispose(),
      ...prefabDisposers,
      () => ropeBridges?.dispose(),
      () => registry.dispose(),
      ...sharedPrefabDisposers,
      disposePlayer,
      () => world.dispose(),
      disposeTerrain,
      () => worldState.dispose(),
      DisposeSounds,
      () => dstLighting.dispose(),
      disposeTextureAssets,
    ]) {
      try {
        release?.();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) {
      throw new AggregateError(errors, 'Unable to dispose the scene');
    }
  };

  const worldEvents = new EventEmitter<WorldEvents>();
  let scenePrefabs: ReturnType<typeof registerScenePrefabs>;
  // world.lua:570: TheWorld:AddComponent("klaussackloot").
  const klaussackloot = new KlausSackLoot();
  klaussackloot.OnLoad(initialSave.world.systems.klaussackloot);
  let farming_manager: FarmingManager;
  let deerHerd: ReturnType<typeof createDeerHerd> | undefined;
  let walkableplatformmanager: WalkablePlatformManager;
  let worldsettingstimer: ReturnType<typeof createFarmingManager>['worldsettingstimer'];
  try {
    const prefabFire = FireFxHost.create(PREFAB_BASE_URL);
    sharedPrefabDisposers.push(() => prefabFire.dispose());
    const itemSprites = new SpriteResources(undefined, undefined, new GroundItemAssets());
    sharedPrefabDisposers.push(() => itemSprites.dispose());
    inventory.entities.bindPerishWorld({ perishClock: worldState.perishClock });
    inventory.entities.bindTemperatureWorld({
      temperature: worldState.temperature,
      clock: worldState.clock,
      unitScale: WORLD_SCALE,
      findHeaters: (position, radius, ignoredTags) =>
        prefabs.FindEntities(position, radius, ['HASHEATER'], ignoredTags),
    });
    const isCave = initialSave.world.prefab === 'cave';
    const dynamicMusic = new DynamicMusic(TheFocalPoint.SoundEmitter, isCave ? undefined : worldState.cycle);
    dynamicMusic.StartPlayerListeners(playerInstance);
    sharedPrefabDisposers.push(
      worldEvents.on('enabledynamicmusic', enable => dynamicMusic.OnEnableDynamicMusic(enable)),
      () => dynamicMusic.dispose(),
    );

    // world.lua AddGroundCreep: TheWorld.GroundCreep, fed by the GroundCreepEntity sources; AllPlayers wake its chunks.
    const groundCreep = createGroundCreep(turfMap, () => [playerInstance]);
    groundDisplay.declareCreep(groundCreepDeclaration(groundCreep, turfMap));
    // The player's locomotor reads TheWorld.GroundCreep in UpdateGroundSpeedMultiplier.
    const unbindPlayerCreep = locomotor.BindGroundCreep(groundCreep, playerInstance);
    sharedPrefabDisposers.push(() => {
      unbindPlayerCreep();
      groundDisplay.declareCreep(undefined);
      groundCreep.dispose();
    });
    prefabDisposers.push(
      worldEvents.on('ms_sendlightningstrike', position => {
        SendLightningStrike({ root: scene, fx: worldFx, sim: prefabs }, position);
      }),
      worldEvents.on('ms_deltamoisture', delta => worldState.weather.DeltaMoisture(delta)),
      // weather.lua 812 and 821-822, and its _world:PushEvent / SpawnPrefab for a strike or a thunder.
      worldEvents.on('ms_playerjoined', player => worldState.weather.OnPlayerJoined(player)),
      worldEvents.on('ms_setlightningmode', mode => worldState.weather.OnSetLightningMode(mode)),
      worldEvents.on('ms_setlightningdelay', data => worldState.weather.OnSetLightningDelay(data)),
      worldState.weather.BindWorld({
        PushEvent: (event, pos) => worldEvents.emit(event, pos),
        // SpawnPrefab without a position leaves the thunder at the origin; it plays at the listener.
        SpawnPrefab: prefab => worldFx.spawn(prefab, new THREE.Vector3()),
      }),
    );
    const farming = createFarmingManager(
      target,
      { turfMap, worldState, worldEvents, player },
      initialSave.world.systems,
    );
    prefabDisposers.push(farming.dispose);
    farming_manager = farming.farming_manager;
    worldsettingstimer = farming.worldsettingstimer;
    const shardLink = createShardLink(isCave ? CAVES_SHARD : MASTER_SHARD, (shard, migration) => {
      // SerializeUserSession: the player's record travels with it; the shard it leaves is not saved.
      if (migration) {
        storeMigratedPlayer(
          window.sessionStorage,
          migration,
          savePlayer(initialSave.players.local, getPlayerSaveState()),
        );
      }
      window.location.search = withMigration(shardSaveSearch(window.location.search, shard), migration);
    });
    // world.lua: TheWorld.components.walkableplatformmanager.
    walkableplatformmanager = new WalkablePlatformManager(turfMap, () => [playerInstance]);
    world.limits = createOceanLimits(turfMap);
    prefabDisposers.push(() => {
      world.limits = undefined;
    });
    // forest.lua:651-652.
    if (!isCave) {
      deerHerd = createDeerHerd(
        target,
        { worldState, turfMap, mapHalfSize: initialSave.world.map.generator.options.size / 2, player },
        initialSave.world.systems,
      );
      prefabDisposers.push(deerHerd.dispose);
    }
    const services: ScenePrefabServices = {
      world,
      worldState,
      inventory,
      worldEvents,
      worldFx,
      prefabFire,
      itemSprites,
      prefabBaseUrl: PREFAB_BASE_URL,
      dynamicMusic,
      groundCreep,
      walkableplatformmanager,
      farming_manager,
      deerherding: deerHerd?.deerherding,
      klaussackloot,
      groundItems,
      onBuildingInteraction,
      shardLink,
      isCave,
      topology: initialSave.world.map.topology,
      mapHalfSize: initialSave.world.map.generator.options.size / 2,
      camera,
      followCamera,
      groundDisplay,
      pathfinder,
      turfMap,
      view,
      player,
      playerInstance,
      playerStats,
      scene,
      dstLighting,
    };
    scenePrefabs = registerScenePrefabs(target, services, dispose => {
      prefabDisposers.unshift(dispose);
    });
    if (services.isCave) {
      ropeBridges = registerRopeBridges(target, services);
    } else {
      // weather.lua's weathertick light dims ambientlighting.lua's colour; caveweather.lua's light is always 1.
      prefabDisposers.unshift(dstLighting.bindWeatherLight(worldState.weather.light));
    }
    stopDugTurf = bindDugTurf(turfMap, groundItems);
    // The player is made outside SpawnPrefab but is in Ents for TheSim queries.
    playerInstance.BindWorld({
      ...playerInstance.worldServices,
      worldEvents,
      // TheCamera, which player_common.lua ShakeCamera shakes.
      TheCamera: followCamera,
      TheFocalPoint,
      isCave,
      shard: shardLink,
      groundMap: turfMap,
      spawnPrefab: (prefab, position, skinId) => target.registry.SpawnPrefab(prefab, position, skinId),
      spawnItem: state => inventory.entities.create(state),
      // What the player's states and callbacks SpawnPrefab at it or parented to it.
      fx: worldFx,
    });
    // The player outlives the scene: what a removed entity would have it spawn again (its warp markers) is not.
    prefabDisposers.unshift(() => playerInstance.BindWorld(undefined));
    const deactivatePlayer = playerInstance.OnPlayerActivated?.(playerInstance);
    if (deactivatePlayer) {
      prefabDisposers.unshift(deactivatePlayer);
    }
    prefabs.track(playerInstance);
    AddActivePlayerComponents(playerInstance);
    // Warm the shared archive cache for the player's starting area while the save restores.
    const inStartupArea = GetTileAreaAtPoint(player.position);
    const position = new THREE.Vector3();
    void preloadAnimationArchives(
      savedPrefabArchives(registry.prefabDefinitions, initialSave.world.entities, record =>
        inStartupArea(position.fromArray(record.transform.position)),
      ),
      `${import.meta.env.BASE_URL}dst/data/anim`,
    );
    await registry.restoreAll(initialSave.world.entities);
    deerHerd?.postInit();
    spawnMigratedPlayer();
    // groundcreep.lua OnPlayerActivated: the sources the load restored fill their creep on the next update.
    services.groundCreep.FastForward();
  } catch (error) {
    if (playerInstance.locomotor === locomotor) {
      delete playerInstance.locomotor;
    }
    try {
      releaseResources();
    } catch (releaseError) {
      throw new AggregateError([error, releaseError], 'Scene setup and cleanup failed');
    }
    throw error;
  }
  const builder = bindPlayerBuilder(player, {
    placement: {
      recipe: id => (isManagedBuildingId(id) ? INVENTORY_RECIPES[id] : undefined),
      CanDeployRecipeAtPoint: (point, recipe) => CanDeployRecipeAtPoint(prefabs, turfMap, point, recipe.minSpacing),
      SpawnPrefab: (prefab, point, skin) => registry.SpawnPrefab(prefab, point, skin),
    },
    findEntities: (position, radius, mustTags, cantTags) => prefabs.FindEntities(position, radius, mustTags, cantTags),
    entitiesChanged: prefabs.entitiesChanged,
    getWatchWorldContent: worldState.getWatchWorldContent,
  });
  const updateBeforePhysics = (dt: number) => registry.beforePhysics(dt);
  // Billboard displays turn to the world's camera rotation themselves.
  const publishCameraRotation = () => {
    camera.getWorldQuaternion(cameraWorldQuaternion);
    if (!worldState.camerarotation.value.equals(cameraWorldQuaternion)) {
      worldState.camerarotation.set(cameraWorldQuaternion.clone());
    }
  };
  const cameraDepth = { position: new THREE.Vector3(), down: new THREE.Vector3() };
  const updateEntities = (dt: number, wallDt = dt) => {
    WallUpdate(wallDt);
    groundDisplay.update(dt);
    // What was spawned or loaded between frames is aboard before its first tasks run, as mast.lua's reads its platform.
    walkableplatformmanager.PostUpdate();
    scheduler.advanceTo(clockUpdater.elapsedSeconds);
    Update(dt);
    publishCameraRotation();
    prefabDisplay(player)!.update(dt);
    camera.getWorldPosition(cameraDepth.position);
    cameraDepth.down.set(0, 0, 1).applyQuaternion(cameraWorldQuaternion);
    cameraDepth.down.y = 0;
    cameraDepth.down.normalize();
    registry.update(dt, cameraWorldQuaternion, cameraDepth);
    // update.lua PostPhysicsWallUpdate: before the next movement, with the tags this frame's states set.
    walkableplatformmanager.PostUpdate();
    PostUpdate();
    updateCharacterRenderOrder(registry);
  };
  middleTasks.push(updateBeforePhysics);
  backTasks.push(clockUpdater.update);
  backTasks.push(updateEntities);
  const getPlayerSaveState = (): PlayerSaveState => {
    const playerData = playerInstance.GetPersistData();
    return {
      // Physics may place the foot a fraction below the ground while settling.
      playerTransform: {
        position: [player.position.x, Math.max(0, player.position.y), player.position.z],
        rotationY: 0,
      },
      inventory: inventory.exportSaved(),
      playerData,
      playerStats: getPlayerStats(playerData),
    };
  };
  const getSaveState = (): RuntimeSaveState => {
    clockUpdater.flush();
    scheduler.advanceTo(clockUpdater.elapsedSeconds);
    return {
      entities: registry.exportRecords(),
      elapsedSeconds: clockUpdater.elapsedSeconds,
      tiles: turfMap.exportTiles(),
      worldtemperature: worldState.worldtemperature.OnSave(),
      weather: worldState.weather.OnSave(),
      nightmareclock: worldState.nightmareclock?.OnSave(),
      farming_manager: farming_manager.OnSave(),
      klaussackloot: klaussackloot.OnSave(),
      deerherding: deerHerd?.deerherding.OnSave(),
      deerherdspawner: deerHerd?.deerherdspawner.OnSave(),
      worldsettingstimer: worldsettingstimer.OnSave(),
      moon: { mooomphasecycle: worldState.moonPhaseCycle() },
      ...getPlayerSaveState(),
    };
  };
  const stopMovementEvents = bindActionCancellation(
    view,
    locomotor,
    () => locomotor.stop(),
    reason => reason === 'emote',
  );
  let animation: ReturnType<typeof animate> | undefined;
  let startPromise: Promise<void> | undefined;
  let disposed = false;
  let preparing = false;
  const preparation = new AbortController();
  const start = (): Promise<void> => {
    if (startPromise) {
      return startPromise;
    }
    startPromise = (async () => {
      if (disposed) {
        throw new Error('Cannot start a disposed scene');
      }
      const { width, height } = view.renderer.domElement.getBoundingClientRect();
      camera.aspect = width / Math.max(1, height);
      camera.updateProjectionMatrix();
      publishCameraRotation();
      updateCharacterRenderOrder(registry);
      preparing = true;
      // The art other prefabs spawn (their effects) downloads meanwhile, so that loading it as one of them wakes
      // waits on no request. Play does not wait for it.
      prefabs.prefetchDependentArt();
      // The player's character loads with its dependencies, the effects every player spawns, as its entities would.
      prefabs.loadDependentArt(initialSave.players.local.prefab);
      try {
        // Retain resources until every preparation settles, including on failure or disposal.
        const results = await Promise.allSettled([
          prewarmThroughContextLoss(
            view.renderer,
            () => dstLighting.prewarm(scene, camera, preparation.signal),
            preparation.signal,
          ),
          dynamicShadowsReady,
          PrewarmSounds(initialSave.world.prefab, initialSave.players.local.prefab),
          prewarmCachedBuilds(playerInstance.equipmentAssets, [
            'pan_flute.zip',
            ...Object.values(GROUND_ITEM_DEFINITIONS.panflute.skinArchives),
          ]),
        ]);
        for (const result of results) {
          if (result.status === 'rejected') {
            throw result.reason;
          }
        }
      } finally {
        preparing = false;
      }
      if (disposed) {
        throw new Error('Scene disposed while preparing');
      }
      animation = animate(world, camera, () => view.mouseActions?.pointer.updateHover(!input.isBlocked()));
      await animation.ready;
    })();
    return startPromise;
  };
  const disposalEvents = new EventEmitter<DisposalEvents>();
  const dispose = () => {
    if (disposed) {
      return;
    }
    disposed = true;
    preparation.abort();
    if (playerInstance.locomotor === locomotor) {
      delete playerInstance.locomotor;
    }
    animation?.stop();
    if (playerInstance.components.builder === builder) {
      removeComponent(playerInstance, 'builder');
    }
    clockUpdater.flush();
    scheduler.advanceTo(clockUpdater.elapsedSeconds);
    locomotor.stop();
    stopMovementEvents();
    try {
      disposalEvents.emit('dispose', undefined);
    } finally {
      for (const [tasks, task] of [
        [middleTasks, updateBeforePhysics],
        [backTasks, updateEntities],
        [backTasks, clockUpdater.update],
      ] as const) {
        const index = tasks.indexOf(task);
        if (index >= 0) {
          tasks.splice(index, 1);
        }
      }
      // compileAsync still polls its materials: retain them until the in-flight
      // batch settles, while aborting all subsequent uploads and scene startup.
      if (preparing) {
        void startPromise?.catch(() => undefined).then(releaseResources);
      } else {
        releaseResources();
      }
    }
  };
  return {
    ...scenePrefabs,
    farming_manager,
    worldEvents,
    registry,
    prefabs,
    groundItems,
    worldFx,
    byEntityId: registry.byEntityId,
    weather: worldState.weather,
    getWatchWorldContent: worldState.getWatchWorldContent,
    moon: { SetMoonPhase: worldState.SetMoonPhase },
    getSaveState,
    disposalEvents,
    start,
    dispose,
  };
}

export function scene_add(model: THREE.Object3D) {
  scene.add(model);
}

/**
 * playerspawner.lua SpawnAtLocation for a player arriving through a portal: player.migration (the page's query) names the
 * shard it left and the portal it took, and the player lands beside this world's matching portal. It is cleared once
 * used, so a reload spawns at the saved position. The spawn fx and the faded-in reveal are not ported.
 */
function spawnMigratedPlayer(): void {
  const migration = readMigration(window.location.search);
  if (!migration) {
    return;
  }
  window.history.replaceState(window.history.state, '', withMigration(window.location.search, undefined) || '?');
  // Back in the origin world from a failed migration: the saved position stands.
  if (migration.worldid === (initialSave.world.prefab === 'cave' ? CAVES_SHARD : MASTER_SHARD)) {
    return;
  }
  // x, y, z = GetMigrationPortalLocation(player, player.migration)
  const location = GetMigrationPortalLocation(playerInstance, migration);
  if (!location) {
    return;
  }
  const [x, , z] = location;
  // player.Physics:Teleport(x, y, z)
  playerInstance.setPosition(x, 0, z);
  playerInstance.tileTracker.sync();
  playerInstance.physics.Teleport();
  playerBody.velocity.set(0, 0, 0);
  followCamera.Snap();
}
