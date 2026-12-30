import type { ItemEntity, ItemEntityFactory } from '@dontstarve-web/inventory';
import { GROUND_ART_DEFINITIONS } from '@dontstarve-web/prefab/groundItems';
import type { PrefabWorldContext } from '@dontstarve-web/prefab/worldContext';
import type { ItemPrefabWorld } from '@dontstarve-web/prefab/groundPrefab';
import { BUNDLE_CONTAINER_ID, bundleContainerPrefab } from '@dontstarve-web/prefab/bundle';
import { SAVE_CATALOG } from '../save/catalog';
import { ITEM_PREFAB_REGISTRATION } from '../prefabDefinitions';
import { registerPrefabFamily, type ScenePrefabTarget } from './registry';
import type { ScenePrefabInputs } from './services';

type ItemCompanionWorlds = Required<
  Pick<ItemPrefabWorld, 'moleWorld' | 'lightflierWorld' | 'rabbitWorld' | 'birdWorld'>
>;

type ItemWorldInputs = ScenePrefabInputs<
  | 'worldState'
  | 'world'
  | 'inventory'
  | 'itemSprites'
  | 'prefabBaseUrl'
  | 'prefabFire'
  | 'turfMap'
  | 'shardLink'
  | 'topology'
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
  reskinEffects: PrefabWorldContext['reskinEffects'],
) {
  const world = createItemWorld(services, companions, reskinEffects);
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
      onContainerInteraction: onBuildingInteraction,
    }),
  });
}

/** TheWorld as the item prefabs reach it. */
function createItemWorld(
  {
    worldState,
    world,
    inventory,
    itemSprites,
    prefabBaseUrl,
    prefabFire,
    shardLink,
    topology,
    dstLighting,
  }: ItemWorldInputs,
  companions: ItemCompanionWorlds,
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
    isInventoryItem: prefab => inventory.hasItemSpec(prefab),
    configureItem: entity => {
      inventory.entities.adopt(entity);
      inventory.configureItem(entity);
    },
    sprites: itemSprites,
    animationBaseUrl: prefabBaseUrl,
    fire: prefabFire,
    getLightLevel: point => dstLighting.sampleLightLevel(point),
    topology,
    shard: shardLink,
    reskinEffects,
    physics: world,
    ...companions,
    firefliesWorld: { tickingarea: worldState.tickingarea },
  };
}
