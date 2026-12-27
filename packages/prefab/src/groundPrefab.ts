import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import type { ItemEntity, ItemEntityFactory, InventoryStack } from '@dontstarve-web/inventory';
import type { SpriteResources } from '@dontstarve-web/display';
import type { BernieWorld } from './bernie';
import type { ButterflyWorld } from './butterfly';
import type { FirefliesWorld } from './fireflies';
import { GROUND_ITEM_DEFINITIONS } from './groundItems';
import type { PrefabWorldContext } from './worldContext';

export interface GroundItemDefinition {
  mole?: import('@dontstarve-web/inventory').InventoryStack['mole'];
  lightflier?: InventoryStack['lightflier'];
  container?: import('@dontstarve-web/inventory').ItemContainerState;
  /** Live inst; the remaining fields are asset metadata or detached save/UI projections. */
  entity?: ItemEntity;
  entityId?: string;
  itemId: string;
  skinId?: string;
  variant?: string;
  name: string;
  icon: string;
  atlas?: string;
  count: number;
  remainingUses?: number;
  remainingFuel?: number;
  temperature?: InventoryStack['temperature'];
  armor?: InventoryStack['armor'];
  highTemp?: number;
  lowTemp?: number;
  freshnessPercent?: number;
  wet?: boolean;
  torchLit?: boolean;
  /** machine.ison of a ground lantern. */
  lanternOn?: boolean;
  phonographRecord?: string;
  inventory?: InventoryStack[];
  playbackRemaining?: number;
}

/** The transient fx spawner shared with the rest of the scene. */
export interface GroundFx {
  collapse?: import('./world_fx').WorldFx['collapse'];
  /** SpawnPrefab('shatter') for the Make*FreezableCharacter items (rabbit). */
  shatter?: import('./world_fx').WorldFx['shatter'];
  /** `scale`, `rotation` and `animScale` as WorldFx.spawn takes them. */
  spawn(
    prefab: import('./world_fx').WorldFxPrefab,
    position: ReadonlyVector3,
    scale?: readonly [number, number, number],
    rotation?: number,
    animScale?: readonly [number, number],
  ): void;
}

/**
 * TheWorld as the item prefabs reach it: the item registry that constructs an inst, the inventory metadata it is
 * configured with, the game-time services, and the spawns, fx and habitats its callbacks use.
 */
export interface ItemPrefabWorld
  extends Pick<
    PrefabWorldContext,
    'topology' | 'isCave' | 'shard' | 'worldEvents' | 'spawnPrefab' | 'reskinEffects' | 'farming_manager'
  > {
  /** TheWorld.Map as the item’s actions reach it, including passability and farm soil. */
  actionMap?: PrefabWorldContext['map'];
  /**
   * The item registry's construction of a new inst of `prefab`, bound to its worlds; the item prefab's fn calls it,
   * with its own ItemEntity subclass when it has one.
   */
  newItem(prefab: string): ItemEntity;
  newItem<Entity extends ItemEntity>(prefab: string, factory: ItemEntityFactory<Entity>): Entity;
  /** The first entity of a prefab in this world, as TheSim:FindFirstEntityWithTag finds one. */
  findPrefab?: (prefab: string) => import('./prefabInstance').PrefabInstance | undefined;
  /** SpawnPrefab of an item from its runtime stack. */
  spawnItem(state: InventoryStack): ItemEntity;
  /** SpawnSaveRecord of an item a holder saved, as a container's or inventory's OnLoad makes its contents. */
  restoreItem(record: import('./saveRecord').HeldEntityRecord): ItemEntity;
  /** inventoryitem:OnDropped of an inst a holder lets go of, at `position`, with its randomdir and speedmult. */
  dropItem?(entity: ItemEntity, position: ReadonlyVector3, randomdir?: boolean, speedmult?: number): void;
  /** Whether `prefab` is an inventory item; ground art alone is never picked up. */
  isInventoryItem(prefab: string): boolean;
  /** The inventory item metadata's components (stack size, perish time, uses, equip slot). */
  configureItem(entity: ItemEntity): void;
  /** Sprite sources of the effects an item spawns as its children (fire, flies); the application disposes them. */
  sprites: SpriteResources;
  animationBaseUrl: string;
  /** TheWorld.Map for ocean_util.lua ShouldEntitySink; without it no item sinks. */
  map?: import('./ocean_util').OceanMap;
  fire?: import('./treeFire').FireFxHost;
  getWatchWorldContent?: import('@dontstarve-web/signals').GetWatchWorldContent;
  /** TheSim:GetLightAtPoint: the light at a ground point, which EntityScript:IsLightGreaterThan compares. */
  getLightLevel?: (point: import('three').Vector3) => number;
  physics?: import('cannon-es').World;
  moleWorld?: import('./molehill').MoleHabitat;
  lightflierWorld?: import('./lightflier').LightFlierHabitat;
  /** The rabbits' walkable ground, pathfinder and camera heading. */
  rabbitWorld?: import('./rabbit').RabbitWorld;
  /** The birds' ground under a hop and camera heading. */
  birdWorld?: import('./birds').BirdWorld;
  fx?: GroundFx;
  /** AllPlayers and SpawnPrefab for the Bernie item's tryreanimate; without it the item never reanimates. */
  bernieWorld?: BernieWorld;
  butterflyWorld: ButterflyWorld;
  firefliesWorld: FirefliesWorld;
  /** lootdropper.lua DropLoot: each piece is spawned now and flung; the displays load the art. */
  dropLoot?: PrefabWorldContext['dropLoot'];
  /** SpawnPrefab of a ground stack at `position`, synchronously; its display loads the art. */
  spawnGroundItem?: SpawnGroundItem;
}

/** lootdropper.lua FlingItem scatters the stack (`fling`), or `launch` gives its exact flight; otherwise it is placed. */
export interface GroundSpawnOptions {
  fling?: boolean;
  launch?: import('../../componets/src/inventoryphysics').LootLaunch;
}

/** lootdropper:SpawnLootPrefab's SpawnPrefab: a ground item at the point, which the lootdropper flings. */
export function groundLootSpawner(world: {
  readonly spawnGroundItem: SpawnGroundItem;
}): import('../../componets/src/lootdropper').LootSpawn {
  return (prefab, point, skinId) =>
    world.spawnGroundItem(
      { ...GROUND_ITEM_DEFINITIONS[prefab], itemId: prefab, count: 1, ...(skinId ? { skinId } : {}) },
      point,
    );
}

/**
 * A lootdropper's SpawnPrefab for an item inst its prefab configures before the inst reaches a world: the ground item of
 * the world it is in when it drops loot, nothing outside one.
 */
export function instLootSpawner(inst: {
  readonly worldServices?: { readonly spawnGroundItem?: SpawnGroundItem };
}): import('../../componets/src/lootdropper').LootSpawn {
  return (prefab, point, skinId) => {
    const spawnGroundItem = inst.worldServices?.spawnGroundItem;
    return spawnGroundItem ? groundLootSpawner({ spawnGroundItem })(prefab, point, skinId) : undefined;
  };
}

/** Creates the inst and its display now; returns undefined when the world can no longer spawn. */
export type SpawnGroundItem = (
  definition: GroundItemDefinition,
  position: ReadonlyVector3,
  options?: GroundSpawnOptions,
) => ItemEntity | undefined;
