import type { ItemEntity, ItemEntityFactory } from '@dontstarve-web/inventory';
import * as THREE from 'three';
import { GROUND_ART_DEFINITIONS } from '@dontstarve-web/prefab/groundItems';
import { WORLD_TILES } from '@dontstarve-web/prefab/turfMap';
import type { FarmMap } from '@dontstarve-web/prefab/farmMap';
import type { PrefabWorldContext } from '@dontstarve-web/prefab/worldContext';
import { IsGroundTargetBlocked } from '../../packages/prefab/src/mapEntities';
import { WORLD_SCALE } from '../../packages/prefab/src/standardcomponents';
import type { ItemPrefabWorld } from '@dontstarve-web/prefab/groundPrefab';
import { BERNIE_ITEM_ID, type BernieWorld } from '@dontstarve-web/prefab/bernie';
import { BUNDLE_CONTAINER_ID, bundleContainerPrefab } from '@dontstarve-web/prefab/bundle';
import { SAVE_CATALOG } from '../save/catalog';
import { ITEM_PREFAB_REGISTRATION } from '../prefabDefinitions';
import { registerPrefabFamily, type ScenePrefabTarget } from './registry';
import type { ScenePrefabInputs } from './services';

type ItemCompanionWorlds = Required<
  Pick<ItemPrefabWorld, 'moleWorld' | 'lightflierWorld' | 'rabbitWorld' | 'birdWorld' | 'bernieWorld'>
>;

type ItemWorldInputs = ScenePrefabInputs<
  | 'worldState'
  | 'world'
  | 'inventory'
  | 'worldFx'
  | 'itemSprites'
  | 'prefabBaseUrl'
  | 'groundItems'
  | 'prefabFire'
  | 'mapHalfSize'
  | 'turfMap'
  | 'isCave'
  | 'shardLink'
  | 'topology'
  | 'worldEvents'
  | 'farming_manager'
  | 'dstLighting'
>;

/**
 * The item prefabs on the shared manager, which the inventory's item registry spawns through (prefabWorld.ts): every
 * item inst is SpawnPrefab'd into this world, saved by the world while it lies in the scene and by its holder while held.
 */
export function registerItems(
  target: ScenePrefabTarget,
  services: ItemWorldInputs,
  companions: ItemCompanionWorlds,
  farmMap: FarmMap,
  reskinEffects: PrefabWorldContext['reskinEffects'],
) {
  const world = createItemWorld(target, services, companions, farmMap, reskinEffects);
  registerPrefabFamily(target, ITEM_PREFAB_REGISTRATION, world, noArtItemIds());
}

/** The inventory items without ground art: on the ground they are drawn as nothing. */
function noArtItemIds() {
  return Object.keys(SAVE_CATALOG.items).filter(id => !Object.hasOwn(GROUND_ART_DEFINITIONS, id));
}

/**
 * The registered item prefabs that have no art of their own and are drawn as nothing on the ground. Only their
 * definitions are made: no fn runs, so `world` is only handed to the definitions.
 */
export function noArtItemPrefabIds(world: ItemPrefabWorld): string[] {
  return Object.entries(ITEM_PREFAB_REGISTRATION.create(world, noArtItemIds()))
    .filter(([, definition]) => !('assets' in definition) || definition.assets === undefined)
    .map(([id]) => id)
    .sort();
}

/**
 * bundle.lua MakeContainer("bundle_container"): the bundler's SpawnPrefab of the wrap's bundling container. It never
 * persists, so it has no save family; its slots are an inventory container the storage panel opens.
 */
export function registerBundleContainer(
  { prefabs }: ScenePrefabTarget,
  { inventory, onBuildingInteraction }: ScenePrefabInputs<'inventory' | 'onBuildingInteraction'>,
) {
  prefabs.register({
    [BUNDLE_CONTAINER_ID]: bundleContainerPrefab({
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
      onContainerInteraction: onBuildingInteraction,
    }),
  });
}

/** TheWorld as the item prefabs reach it. */
function createItemWorld(
  { prefabs, registry }: ScenePrefabTarget,
  {
    worldState,
    world,
    inventory,
    worldFx,
    itemSprites,
    prefabBaseUrl,
    groundItems,
    prefabFire,
    mapHalfSize,
    turfMap,
    isCave,
    shardLink,
    topology,
    worldEvents,
    farming_manager,
    dstLighting,
  }: ItemWorldInputs,
  companions: ItemCompanionWorlds,
  farmMap: FarmMap,
  reskinEffects: PrefabWorldContext['reskinEffects'],
): ItemPrefabWorld {
  function newItem(prefab: string): ItemEntity;
  function newItem<Entity extends ItemEntity>(prefab: string, factory: ItemEntityFactory<Entity>): Entity;
  function newItem(prefab: string, factory?: ItemEntityFactory): ItemEntity {
    const state = { itemId: prefab, count: 1 };
    return factory ? inventory.entities.construct(state, factory) : inventory.entities.construct(state);
  }
  return {
    newItem,
    spawnItem: state => inventory.entities.create(state),
    restoreItem: record => inventory.entities.restore(record),
    isInventoryItem: prefab => inventory.hasItemSpec(prefab),
    findPrefab: prefab => {
      for (const inst of prefabs.instances(prefab)) {
        return inst;
      }
      return undefined;
    },
    configureItem: entity => {
      inventory.entities.adopt(entity);
      inventory.configureItem(entity);
    },
    dropItem: (entity, position, randomdir, speedmult) =>
      void inventory.DropItem(entity, true, randomdir, position, speedmult),
    sprites: itemSprites,
    animationBaseUrl: prefabBaseUrl,
    fire: prefabFire,
    getWatchWorldContent: worldState.getWatchWorldContent,
    getLightLevel: point => dstLighting.sampleLightLevel(point),
    map: {
      // map.lua IsPassableAtPointWithPlatformRadiusBias: land, the land's overhang, a platform, and the ocean when allowed.
      isPassableAtPoint: (point, allowWater) => turfMap.IsPassableAtPoint(point.x, point.y, point.z, allowWater),
      isOceanAtPoint: point => turfMap.IsOceanAtPoint(point.x, point.y, point.z),
      isVisualGroundAtPoint: point => turfMap.IsVisualGroundAtPoint(point.x, point.y, point.z),
    },
    actionMap: {
      isAboveGroundAtPoint: point => turfMap.GetTileAtPoint(point.x, point.y, point.z) !== WORLD_TILES.INVALID,
      isLandTileAtPoint: point => turfMap.IsLandTileAtPoint(point.x, point.y, point.z),
      isOceanAtPoint: point => turfMap.IsOceanAtPoint(point.x, point.y, point.z),
      isPassableAtPoint: point => turfMap.IsPassableAtPoint(point.x, point.y, point.z),
      isGroundTargetBlocked: point => IsGroundTargetBlocked(prefabs, point, 0.5 * WORLD_SCALE),
      canTerraform: point => turfMap.canTerraform(point),
      dig: point => turfMap.dig(point),
      canTill: farmMap.canTill,
      till: farmMap.till,
    },
    topology,
    isCave,
    shard: shardLink,
    worldEvents,
    farming_manager,
    spawnPrefab: (prefab, position, skinId) => registry.SpawnPrefab(prefab, position, skinId),
    reskinEffects,
    physics: world,
    fx: worldFx,
    ...companions,
    butterflyWorld: {
      getWatchWorldContent: worldState.getWatchWorldContent,
      constrainPosition: position => {
        const edge = mapHalfSize - 0.5;
        position.x = THREE.MathUtils.clamp(position.x, -edge, edge);
        position.z = THREE.MathUtils.clamp(position.z, -edge, edge);
      },
    },
    firefliesWorld: { getWatchWorldContent: worldState.getWatchWorldContent, tickingarea: worldState.tickingarea },
    dropLoot: groundItems.flingLoot,
    spawnGroundItem: groundItems.spawnGroundItem,
  };
}

/** AllPlayers and SpawnPrefab for bernie_inactive.lua's tryreanimate and the reanimated Bernies. */
export function createBernieWorld(
  target: ScenePrefabTarget,
  { groundItems, playerInstance }: ScenePrefabInputs<'worldState' | 'groundItems' | 'playerInstance'>,
): BernieWorld {
  const { prefabs } = target;
  return {
    getPlayers: () => [playerInstance],
    spawnPrefab: (prefab, position, skinId) =>
      prefabs.spawn(prefab, new THREE.Vector3(position.x, 0, position.z), undefined, skinId),
    spawnInactive: (position, skinId) =>
      groundItems.spawnGroundItem(
        {
          ...SAVE_CATALOG.items[BERNIE_ITEM_ID],
          itemId: BERNIE_ITEM_ID,
          count: 1,
          ...(skinId === undefined ? {} : { skinId }),
        },
        position,
      ),
  };
}
