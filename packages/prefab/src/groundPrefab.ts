import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import type { ItemEntity, ItemEntityFactory, InventoryStack } from '@dontstarve-web/inventory';
import type { SpriteResources } from '@dontstarve-web/display';
import type { ButterflyWorld } from './butterfly';
import type { FirefliesWorld } from './fireflies';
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

/**
 * TheWorld as the item prefabs reach it: the item registry that constructs an inst, the inventory metadata it is
 * configured with, the game-time services, and the spawns, fx and habitats its callbacks use.
 */
export interface ItemPrefabWorld
  extends Pick<PrefabWorldContext, 'topology' | 'shard' | 'reskinEffects' | 'farming_manager'> {
  /** TheWorld.Map as the item’s actions reach it, including passability and farm soil. */
  actionMap?: PrefabWorldContext['map'];
  /**
   * The item registry's construction of a new inst of `prefab`, bound to its worlds; the item prefab's fn calls it,
   * with its own ItemEntity subclass when it has one.
   */
  newItem(prefab: string): ItemEntity;
  newItem<Entity extends ItemEntity>(prefab: string, factory: ItemEntityFactory<Entity>): Entity;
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
  /** TheSim:GetLightAtPoint: the light at a ground point, which EntityScript:IsLightGreaterThan compares. */
  getLightLevel?: (point: import('three').Vector3) => number;
  physics?: import('cannon-es').World;
  moleWorld?: import('./molehill').MoleHabitat;
  lightflierWorld?: import('./lightflier').LightFlierHabitat;
  /** The rabbits' camera heading. */
  rabbitWorld?: import('./rabbit').RabbitWorld;
  /** The birds' ground under a hop and camera heading. */
  birdWorld?: import('./birds').BirdWorld;
  butterflyWorld: ButterflyWorld;
  firefliesWorld: FirefliesWorld;
  /** lootdropper.lua DropLoot: each piece is spawned now and flung; the displays load the art. */
  dropLoot?: PrefabWorldContext['dropLoot'];
}
