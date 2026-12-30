import type * as THREE from 'three';
import type { ArchiveSpriteCommands } from '../../packages/display/src';
import { InventoryStore } from '../../packages/inventory/src';
import { createEmptyEntity, prefabInstance, type PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { addPlayer } from './mockAllPlayers';
import { trackInWorld } from './entsFixture';
import { entityOf } from './entityFixture';
import type { DeployMap } from '../../packages/componets/src/deployable';
import { createInventoryStore } from './testInventory';

/** A player entity as a test's act.doer: an entity tagged "player" that owns its inventory store. */
export type TestPlayer = PrefabInstance<ArchiveSpriteCommands> & {
  readonly components: PrefabInstance['components'] & { inventory: InventoryStore };
  /** TheWorld.Map, which the application puts on its player for ACTIONS.DEPLOY. */
  Map?: DeployMap;
  /** equippable:Equip(owner): the slot of the player's sprite each equipped inst draws on. */
  OpenEquipmentView?: import('../../packages/signals/src').EquipmentOwner['OpenEquipmentView'];
};

function ownsStore(inst: PrefabInstance<ArchiveSpriteCommands>): inst is TestPlayer {
  return inst.components.inventory instanceof InventoryStore;
}

export interface TestPlayerOptions {
  /** The entity that acts, when the test already has it. */
  readonly entity?: PrefabInstance<ArchiveSpriteCommands>;
  /** A player or entity model whose entity acts (a bare model gets one); a new entity at the origin otherwise. */
  readonly model?: THREE.Object3D;
  /** TheWorld.Map for the actions that read it. */
  readonly map?: DeployMap;
  /** The store the player owns; an empty one unless given. */
  readonly inventory?: InventoryStore;
  readonly position?: { readonly x: number; readonly y: number; readonly z: number };
  /** The character a new entity is, "wilson" unless given. */
  readonly prefab?: string;
  readonly tags?: readonly string[];
}

/**
 * The entity that acts in a test, as the application's player inst does: it is tagged "player", is in AllPlayers, owns `inventory`
 * (inventory.inst, the store's actor and its items' owner) and is every action's doer.
 */
export function testPlayer({
  entity,
  model,
  inventory = createInventoryStore([]),
  position,
  map,
  prefab = 'wilson',
  tags = [],
}: TestPlayerOptions = {}): TestPlayer {
  // A new player entity is in the world's Ents, as the scene tracks its player.
  const existing = entity ?? (model && prefabInstance(model));
  const inst: PrefabInstance<ArchiveSpriteCommands> =
    existing ?? trackInWorld(model ? entityOf(model, prefab) : createEmptyEntity(prefab).instance);
  for (const tag of ['player', ...tags]) {
    inst.addTag(tag);
  }
  if (position) {
    inst.setPosition(position.x, position.y, position.z);
  }
  addPlayer(inst);
  inst.components.inventory = inventory;
  inventory.bindActor(inst);
  if (!ownsStore(inst)) {
    throw new Error('A test player owns its inventory store');
  }
  if (map) {
    inst.Map = map;
  }
  return inst;
}
