import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import type * as CANNON from 'cannon-es';
import * as THREE from 'three';
import type { ActionWorldContext } from '@dontstarve-web/stategraphs/actionContext';
import type { EventEmitter, WorldContentContext } from '@dontstarve-web/signals';
import type { SpellCastMap } from '../../componets/src/spellcaster';
import type { TerraformerMap } from '../../componets/src/terraformer';
import type { FarmTillerMap } from '../../componets/src/farmtiller';

/** Discrete requests emitted by prefabs; the running scene owns the handlers. */
export interface WorldEvents {
  ms_playerdespawnanddelete: import('./player_common').PlayerWithInventory;
  ms_newplayerspawned: import('./player_common').PlayerWithInventory;
  ms_playerjoined: import('./player_common').PlayerInstance;
  ms_newplayercharacterspawned: { player: import('./player_common').PlayerInstance };
  starvedtrapsouls: { numsouls: number; trap: import('../../inventory/src/entity').ItemEntity };
  atriumpowered: boolean;
  calling_moon_relics: { caller: { RegisterDevice(device: import('./prefabInstance').PrefabInstance): void } };
  /** dynamicmusic.lua OnEnableDynamicMusic. */
  enabledynamicmusic: boolean;
  spawnAsh: THREE.Vector3;
  resetruins: undefined;
  ms_sendlightningstrike: THREE.Vector3;
  /** weather.lua OnSetLightningMode: a LIGHTNING_MODE_NAMES name; any other keeps the mode. */
  ms_setlightningmode: string;
  /** weather.lua OnSetLightningDelay. */
  ms_setlightningdelay: { min?: number; max?: number };
  /** TheWorld.net's warnquake: monkeybarrel calls its children home before a quake. */
  warnquake: undefined;
  ms_deltamoisture: number;
  itemplanted: { doer: unknown; pos: THREE.Vector3 };
  plantkilled: { doer: import('@dontstarve-web/stategraphs/pick').PickActor | undefined; pos: THREE.Vector3 };
  /** farmsoildrinker.lua: a plant that drinks the soil's moisture, and one that stops, for the farming_manager. */
  ms_registersoildrinker: import('./prefabInstance').PrefabInstance;
  ms_unregistersoildrinker: import('./prefabInstance').PrefabInstance;
  /** farm_plants.lua: a plant that may call the lord of the fruit flies, for the farming_manager. */
  ms_fruitflyspawneractive: { plant: import('./prefabInstance').PrefabInstance; check_others: boolean };
  /** farm_plants.lua: a crop that has just rotted. */
  ms_oncroprotted: import('./prefabInstance').PrefabInstance;
  /** fruitfly.lua: the lord of the fruit flies died. */
  ms_lordfruitflykilled: undefined;
  /** farming_manager.lua: the lord of the fruit flies may come again. */
  ms_fruitflytimerfinished: undefined;
  /** map.lua Map:SetTile, from the TurfMap. */
  onterraform: import('./turfMap').TerraformEvent;
  /** lunarthrall_plant.lua infest, with the infested plant; only the unported lunarthrall_plantspawner listens. */
  lunarthrallplant_infested: import('./prefabInstance').PrefabInstance;
  /** riftspawner.lua: a rift opened, or closed. */
  ms_riftaddedtopool: { rift: import('./prefabInstance').PrefabInstance };
  ms_riftremovedfrompool: { rift: import('./prefabInstance').PrefabInstance };
  /** TheWorld.net's endquake: slurtlehole.lua starts spawning again after it. */
  endquake: undefined;
  /** oceantrawler.lua: a fish of the shoal was caught; without a shoal nearby its sleeping catch still says so. */
  ms_shoalfishhooked: import('./prefabInstance').PrefabInstance | undefined;
}
export type WorldEventEmitter = EventEmitter<WorldEvents>;

/** TheWorld.Map services read by item and action components. */
export interface PrefabWorldMap extends SpellCastMap, TerraformerMap, FarmTillerMap {
  isLandTileAtPoint(position: THREE.Vector3): boolean;
  isPassableAtPoint(position: THREE.Vector3): boolean;
}

/**
 * Application inputs for placement wiring. The scene is handed directly to display owners during
 * construction; retained prefab services and behavior callbacks use PrefabWorldContext without it.
 */
export interface WorldContext extends ActionWorldContext, Partial<WorldContentContext> {
  worldEvents?: WorldEventEmitter;
  map?: PrefabWorldMap;
  /**
   * TheWorld.Map's tiles: IsAboveGroundAtPoint and IsVisualGroundAtPoint of a placed building, and the GetTile,
   * GetTileCoordsAtPoint and GetTileCenterPoint of EntityScript:GetCurrentTileType.
   */
  groundMap?: Pick<
    import('./turfMap').TurfMap,
    'isLandTileAtPoint' | 'isVisualGroundAtPoint' | 'tileCoordsAtPoint' | 'tileIdAtCell' | 'tileCenter'
  >;
  /** TheWorld.components.farming_manager. */
  farming_manager?: import('../../componets/src/farming_manager').FarmingManager;
  /** TheWorld.components.riftspawner, which is not ported: no world has one yet. */
  riftspawner?: { IsShadowPortalActive(): boolean };
  /**
   * TheWorld.components.schoolspawner, which is not ported: no world has one yet. Map:CalcPercentOceanTilesAtPoint, an
   * engine function only its callers need, comes with it; its radius is in DST units.
   */
  schoolspawner?: {
    GetFishPrefabAtPoint(point: ReadonlyVector3): string | undefined;
    CalcPercentOceanTilesAtPoint(point: ReadonlyVector3, radius: number): number;
  };
  /** TheShard: this world's id, the other shards and ms_playerdespawnandmigrate. */
  shard?: import('../../componets/src/worldmigrator').WorldMigratorShard & { readonly worldid: string };
  topology?: import('./topology').TopologySave;
  /** SpawnPrefab(prefab, skinname) then Transform:SetPosition. */
  spawnPrefab?: (
    prefab: string,
    position: THREE.Vector3,
    skinId?: string,
  ) => import('./prefabInstance').PrefabInstance | undefined;
  reskinEffects?: import('@dontstarve-web/stategraphs/reskin_tool').ReskinEffectPresenter;
  /** FACING_* bit that the camera heading gives an eight-faced inst with rotation 0. */
  cameraFacing: import('@dontstarve-web/signals').ReadonlySignal<number>;
  /** TheCamera:GetHeading() in degrees. */
  cameraHeading: import('@dontstarve-web/signals').ReadonlySignal<number>;
  /** TheCamera's ground vectors: GetDownVec / GetRightVec. */
  TheCamera: import('./followcamera').TheCamera;
  /** TheFocalPoint, where the camera and the listener are. */
  TheFocalPoint?: import('./focalpoint').FocalPointInstance;
  /** TheWorld.Pathfinder. */
  pathfinder?: import('./pathfinder').Pathfinder;
  /** The host's physics world, for prefabs that own static obstacle bodies. */
  physics?: CANNON.World;
  itemEntities?: import('@dontstarve-web/inventory').ItemEntityRegistry;
  /** GetLocalTemperature at a DST ground position, in scene units. */
  getLocalTemperature?: (x: number, z: number) => number;
  dynamicMusic?: import('../../componets/src/dynamicmusic').DynamicMusic;
  registerContainer?: (id: string, container: import('./containers').BuildingContainer) => void;
  unregisterContainer?: (id: string, container: import('./containers').BuildingContainer) => void;
  /** The application's storage panel follows a building's onopen and onclose. */
  onContainerInteraction?: (change: {
    buildId: string;
    containerId?: string;
    isOpen: boolean;
    model: import('three').Group;
  }) => void;
  /** TheWorld:GetPocketDimensionContainer("shadow"). */
  getShadowContainer?: () => import('./chester').ShadowContainerInstance;
  /** TheWorld.state.israining / precipitationrate. */
  weather?: {
    readonly preciptype: import('@dontstarve-web/signals').ReadonlySignal<'none' | 'rain' | 'snow'>;
    readonly precipitationRate: import('@dontstarve-web/signals').ReadonlySignal<number>;
  };
  /** SpawnPrefab("fire") for what burns; the world's shared fire art and firefx updates. */
  fire?: import('./treeFire').FireFxHost;
  /** Seconds from `now` (scheduler time) to the next day boundary: the delay of a WatchWorldState("cycles") timer. */
  secondsUntilNextDay?: (now: number) => number;
  /** SpawnPrefab for transient fx.lua prefabs; their display loads the art. */
  fx?: Pick<import('./world_fx').WorldFx, 'spawn'> &
    Partial<Pick<import('./world_fx').WorldFx, 'attach' | 'collapse' | 'shatter'>>;
  /** SpawnPrefab for a ground item, such as the ash DefaultBurntFn leaves. */
  spawnGroundItem?: import('./groundPrefab').SpawnGroundItem;
  /** TheWorld.Map:IsOceanAtPoint. */
  isOcean?(position: ReadonlyVector3): boolean;
  /** TheWorld.components.hounded. */
  hounded?: import('../../componets/src/hounded').Hounded;
  /** TheWorld.GroundCreep. */
  groundCreep?: Pick<import('../../componets/src/groundcreep').GroundCreep, 'OnCreep'>;
  /** TheWorld:HasTag("cave"). */
  readonly isCave?: boolean;
  /** TheWorld.state.isnight. */
  isNight?: import('@dontstarve-web/signals').ReadonlySignal<boolean>;
  /** SpawnPrefab for an inventory item: a configured inst that nothing owns yet. */
  spawnItem?: (
    state: import('@dontstarve-web/inventory').InventoryStack,
  ) => import('@dontstarve-web/inventory').ItemEntity;
  /** SpawnSaveRecord of an item a container or inventory held: a configured inst that nothing owns yet. */
  restoreItem?: (record: import('./saveRecord').HeldEntityRecord) => import('@dontstarve-web/inventory').ItemEntity;
  /** SpawnPrefab for a planted crop; the farm prefab owner creates its logical instance and display. */
  spawnFarmPlant?: import('../../componets/src/farmplantable').FarmPlantWorld['spawnFarmPlant'];
  /** inventoryitem:OnDropped for an existing inst, placed on the ground at the position. */
  dropItem?: (entity: import('@dontstarve-web/inventory').ItemEntity, position: ReadonlyVector3) => void;
  /** Place destruction loot in the application's authoritative ground-item store. */
  dropLoot?: (
    items: readonly { itemId: string; count: number; skinId?: string }[],
    position: ReadonlyVector3,
    launch?: () => import('../../componets/src/inventoryphysics').LootLaunch,
  ) => void;
}

/** TheWorld and SpawnPrefab as the pickable plant prefabs' fns reach them. */
const PLANT_WORLD_SERVICES = new WeakMap<PlantPrefabWorld, Readonly<Partial<PrefabWorldContext>>>();

/**
 * TheWorld as the plant prefabs' callbacks and Make* helpers reach it: one frozen object per plant world, shared by all
 * its plants, with fire art, seasons, ash and loot spawning.
 */
export function plantWorldServices(world: PlantPrefabWorld): Readonly<Partial<PrefabWorldContext>> {
  let services = PLANT_WORLD_SERVICES.get(world);
  if (!services) {
    services = Object.freeze({
      fire: world.fire,
      getWatchWorldContent: world.getWatchWorldContent,
      tickingarea: world.tickingarea,
      physics: world.physics,
      spawnGroundItem: (...args: Parameters<PlantPrefabWorld['spawnGroundItem']>) => world.spawnGroundItem(...args),
      isOcean: world.isOcean && ((position: ReadonlyVector3) => world.isOcean!(position)),
      spawnItem: world.spawnItem && (state => world.spawnItem!(state)),
      dropItem: world.dropItem && ((entity, position) => world.dropItem!(entity, position)),
    } satisfies Partial<PrefabWorldContext>);
    PLANT_WORLD_SERVICES.set(world, services);
  }
  return services;
}

export interface PlantPrefabWorld {
  readonly fire: import('./treeFire').FireFxHost;
  readonly getWatchWorldContent?: import('@dontstarve-web/signals').GetWatchWorldContent;
  /** TheCamera heading in degrees, for two- and four-facing art. */
  readonly cameraHeading?: import('@dontstarve-web/signals').ReadonlySignal<number>;
  /** Rain belongs to the injected world. */
  rain?: import('@dontstarve-web/signals').ReadonlySignal<'none' | 'rain' | 'snow'>;
  /** Without it every plant is active. */
  tickingarea?: import('@dontstarve-web/signals').TileStateQuery;
  physics?: CANNON.World;
  getLocalTemperature?(position: ReadonlyVector3): number;
  /** Loot, ash and dug plants are spawned when they are produced; their displays load the art. */
  spawnGroundItem: import('./groundPrefab').SpawnGroundItem;
  isOcean?(position: ReadonlyVector3): boolean;
  /** SpawnPrefab for an inventory item a prefab hands to its picker. */
  spawnItem?(state: import('@dontstarve-web/inventory').InventoryStack): import('@dontstarve-web/inventory').ItemEntity;
  /** inventoryitem:DoDropPhysics at the plant, for pickers without an inventory. */
  dropItem?(entity: import('@dontstarve-web/inventory').ItemEntity, position: ReadonlyVector3): void;
}

/** The subset a prefab needs to turn raw pointer events into raycasts. */
export type PointerContext = Pick<WorldContext, 'camera' | 'renderer'>;

/** Long-lived prefab services exclude the application-owned scene. */
export type PrefabWorldContext = Omit<WorldContext, 'scene'>;

/** SpawnPrefab of an item a prefab loads or makes, in the inst's own world; an inst outside a world cannot hold one. */
export function spawnWorldItem(
  inst: { readonly prefab: string; readonly worldServices?: Pick<WorldContext, 'spawnItem'> },
  state: import('@dontstarve-web/inventory').InventoryStack,
): import('@dontstarve-web/inventory').ItemEntity {
  const spawn = inst.worldServices?.spawnItem;
  if (!spawn) {
    throw new Error(`${inst.prefab} has no world to spawn ${state.itemId} in`);
  }
  return spawn(state);
}

/** SpawnSaveRecord of an item a prefab loads into a container or inventory, in the inst's own world. */
export function restoreWorldItem(
  inst: { readonly prefab: string; readonly worldServices?: Pick<WorldContext, 'restoreItem'> },
  record: import('./saveRecord').HeldEntityRecord,
): import('@dontstarve-web/inventory').ItemEntity {
  const restore = inst.worldServices?.restoreItem;
  if (!restore) {
    throw new Error(`${inst.prefab} has no world to load ${record.prefab} in`);
  }
  return restore(record);
}

/** Point spells read the map bound to the casting item. */
export function spellCastMap(inst: { worldServices?: Pick<PrefabWorldContext, 'map'> }): SpellCastMap | undefined {
  return inst.worldServices?.map;
}
