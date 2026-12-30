import { Update } from '../../packages/prefab/src/update';
import { publishTestCamera } from './worldContentFixture';
import * as THREE from 'three';
import { PrefabDisplayGroup, SpriteResources } from '../../packages/display/src';
import {
  ItemEntity,
  type InventoryStack,
  type InventoryStore,
  type ItemEntityFactory,
  type ItemEntityRegistry,
} from '../../packages/inventory/src';
import { scheduler } from '../../packages/componets/src/gameTimeScheduler';
import type { LootLaunch } from '../../packages/componets/src/inventoryphysics';
import type { ReadonlyVector3 } from '../../packages/animation/src/transformRoot';
import { GROUND_ART_DEFINITIONS, GroundItemAssets } from '../../packages/prefab/src/groundItems';
import type { GroundItemDefinition, ItemPrefabWorld } from '../../packages/prefab/src/groundPrefab';
import { flingLoot, itemPrefabs, type FlungLoot } from '../../packages/prefab/src/itemPrefabs';
import { PrefabEntityManager, prefabInstance, type PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import type { EntitySaveRecord } from '../../packages/prefab/src/saveRecord';
import { ITEM_PREFAB_IDS } from '../../src/prefabDefinitions';
import { RENAMED_ITEM_IDS } from '../../packages/prefab/src/renamedItems';
import { SAVE_CATALOG } from '../../src/save/catalog';

import type { EntityRegistration } from '../../src/entityRegistry';
import { LootDropper } from '../../packages/componets/src/lootdropper';
import { TheSim } from '../../packages/prefab/src/TheSim';
import { WORLD_SCALE } from '../../packages/animation/src/units';
import { bindTestItemWorld } from './testInventory';
import { TheWorld } from '../../packages/prefab/src/TheWorld';

const ORIGIN = new THREE.Vector3();

/** A stack a test puts on the ground, optionally with its item definition. */
export type GroundStack = Omit<GroundItemDefinition, 'name' | 'icon'> &
  Partial<Pick<GroundItemDefinition, 'name' | 'icon'>>;

/** The inventory stack of a definition, apart from its display metadata and the records its prefab saves. */
function definitionParts(definition: GroundStack) {
  const {
    entity: _entity,
    name: _name,
    icon: _icon,
    atlas: _atlas,
    torchLit,
    lanternOn,
    playbackRemaining,
    ...stack
  } = definition;
  return { torchLit, lanternOn, playbackRemaining, stack };
}

/**
 * The application's item wiring in a test scene: the item prefabs on a PrefabEntityManager of their own, the
 * inventory's registry spawning through it, the components' frame updates and the displays. Its methods are the
 * spawns and queries the scene's callers use.
 */
export class ItemWorldFixture {
  readonly prefabs: PrefabEntityManager<string, PrefabInstance>;
  readonly displays: PrefabDisplayGroup;
  readonly world: ItemPrefabWorld;
  private readonly inventory: InventoryStore;
  private readonly sprites = new SpriteResources(undefined, undefined, new GroundItemAssets());
  private readonly stopAsh?: () => void;

  private readonly itemWorld: Parameters<typeof bindTestItemWorld>[1];

  constructor(
    scene: THREE.Scene,
    _camera: THREE.Camera,
    _renderer: unknown,
    inventory: InventoryStore,
    animationBaseUrl: string,
    _player: THREE.Object3D,
    butterflyWorld: ItemPrefabWorld['butterflyWorld'] = {},
    firefliesWorld: ItemPrefabWorld['firefliesWorld'] = {},
    _bernieWorld?: unknown,
    _entities?: ItemEntityRegistry,
    _fx?: unknown,
    moleWorld?: ItemPrefabWorld['moleWorld'],
    _worldEvents?: unknown,
    _mouseActions?: unknown,
    lightflierWorld?: ItemPrefabWorld['lightflierWorld'],
    tickingarea?: import('../../packages/signals/src').TileStateQuery,
    physics?: import('cannon-es').World,
    _map?: undefined,
    rabbitWorld?: ItemPrefabWorld['rabbitWorld'],
    getLightLevel?: ItemPrefabWorld['getLightLevel'],
  ) {
    this.inventory = inventory;
    this.displays = new PrefabDisplayGroup(scene);
    // The scene has one ticking area: the manager's tile activity and the fireflies' world read the same one.
    this.prefabs = new PrefabEntityManager(this.displays, animationBaseUrl, {
      tickingarea: tickingarea ?? firefliesWorld.tickingarea,
      physics,
    });
    function newItem(prefab: string): ItemEntity;
    function newItem<Entity extends ItemEntity>(prefab: string, factory: ItemEntityFactory<Entity>): Entity;
    function newItem(prefab: string, factory?: ItemEntityFactory): ItemEntity {
      const state = { itemId: prefab, count: 1 };
      return factory ? inventory.entities.construct(state, factory) : inventory.entities.construct(state);
    }
    this.world = {
      newItem,
      restoreItem: record => inventory.entities.restore(record),
      isInventoryItem: prefab => inventory.hasItemSpec(prefab),
      configureItem: entity => {
        inventory.entities.adopt(entity);
        inventory.configureItem(entity);
      },
      sprites: this.sprites,
      animationBaseUrl,
      physics,
      getLightLevel,
      moleWorld,
      lightflierWorld,
      rabbitWorld,
      birdWorld: rabbitWorld,
      butterflyWorld,
      firefliesWorld,
    };
    const noArtIds = Object.keys(SAVE_CATALOG.items).filter(id => !Object.hasOwn(GROUND_ART_DEFINITIONS, id));
    const ids = new Set([...ITEM_PREFAB_IDS, ...RENAMED_ITEM_IDS]);
    this.prefabs.register(
      Object.fromEntries(Object.entries(itemPrefabs(this.world, noArtIds)).filter(([id]) => ids.has(id))),
    );
    this.itemWorld = {
      isItemPrefab: prefab => ids.has(prefab),
      SpawnPrefab: (prefab, saved) => this.prefabs.spawnAs(ItemEntity, prefab, ORIGIN, saved),
    };
    bindTestItemWorld(inventory.entities, this.itemWorld);
    // DefaultBurntFn's ash.
    this.stopAsh = TheWorld.ListenForEvent('spawnAsh', position => {
      this.spawnGroundItem({ ...SAVE_CATALOG.items.ash, itemId: 'ash', count: 1 }, position);
    });
  }

  get entities(): ItemEntityRegistry {
    return this.inventory.entities;
  }

  /** The archive owner the manager's sprites draw from, so a rendering test can compose its instance atlases at once. */
  get archives(): SpriteResources['archives'] {
    return (this.prefabs as unknown as { readonly resources: SpriteResources }).resources.archives;
  }

  /** SpawnSaveRecord of an item record, as the registry restores it: the stack and the prefab's own records. */
  spawnFromSave(id: string, definition: GroundItemDefinition, position: ReadonlyVector3): THREE.Group {
    const { torchLit, lanternOn, playbackRemaining, stack } = definitionParts(definition);
    const record: EntitySaveRecord = {
      id,
      transform: { position: [position.x, position.y, position.z], rotationY: 0 },
      components: {
        stack: { ...stack, entityId: undefined } as InventoryStack,
        ...(torchLit ? { torch: { lit: true } } : {}),
        ...(lanternOn === undefined ? {} : { lantern: { ison: lanternOn } }),
        ...(playbackRemaining === undefined ? {} : { phonograph: { remainingSeconds: playbackRemaining } }),
      },
    };
    const inst = this.prefabs.spawn(definition.itemId, position, record);
    this.inventory.entities.adopt(inst as unknown as ItemEntity);
    return inst.transform.model;
  }

  /**
   * Puts a stack with the state the test gives it on the ground, set down as inventoryitem:OnDropped does, then flung or
   * thrown along `launch`. A given `entity` is that inst itself.
   */
  spawnGroundItem(
    definition: GroundStack,
    position: ReadonlyVector3,
    { fling = false, launch }: { fling?: boolean; launch?: LootLaunch } = {},
  ): ItemEntity {
    const inst = definition.entity ?? this.inventory.entities.create(definitionParts(definition).stack);
    inst.setPosition(position.x, 0, position.z);
    inst.components.inventoryitem.OnDropped();
    if (launch) {
      inst.components.inventoryphysics?.Launch(launch);
    } else if (fling) {
      new LootDropper({ getPosition: () => position, getPhysicsRadius: () => 0.4 * WORLD_SCALE }).FlingItem(
        inst,
        position,
      );
    }
    return inst;
  }

  /** Makes this the running world of a test that built another: SpawnPrefab puts its items here. */
  bind(): void {
    bindTestItemWorld(this.inventory.entities, this.itemWorld, true);
    // Another item world's manager may be the one TheSim searches; a manager of other prefabs stays.
    const { ents } = TheSim as unknown as { ents?: { has?(prefab: string): boolean } };
    if (ents?.has?.('ash')) {
      TheSim.BindEnts(this.prefabs);
    }
  }

  /** lootdropper DropLoot of pieces in this world, which may not be the last one built. */
  flingLoot(loots: readonly FlungLoot[], position: ReadonlyVector3): void {
    this.bind();
    flingLoot(loots, position);
  }

  /** DROP: the inst the holder lets go of is set down at `position`, or a stack the definition describes is spawned there. */
  drop(definition: GroundItemDefinition, position: ReadonlyVector3, take: () => boolean | ItemEntity): boolean {
    const taken = take();
    if (!taken) {
      return false;
    }
    if (taken === true) {
      this.spawnGroundItem(definition, position);
      return true;
    }
    taken.setPosition(position.x, 0, position.z);
    taken.components.inventoryitem.OnDropped();
    return true;
  }

  /** The item records Ents saves: insts in the scene, not held. */
  exportRecords(): EntitySaveRecord[] {
    return this.prefabs.exportRecords().map(({ record }) => record);
  }

  /** What lies on the ground as the inventory sees it: each saved item inst's runtime stack, in save order. */
  groundStacks(): InventoryStack[] {
    return this.prefabs
      .exportRecords()
      .map(({ record }) => (this.prefabs.get(record.id) as unknown as ItemEntity).snapshot());
  }

  /** The same records as a save's `world.entities` holds them, by prefab. */
  exportEntities(): Record<string, EntitySaveRecord[]> {
    const entities: Record<string, EntitySaveRecord[]> = {};
    for (const { prefabId, record } of this.prefabs.exportRecords()) {
      (entities[prefabId] ??= []).push(record);
    }
    return entities;
  }

  /** SpawnSaveRecord of one saved item record, as the scene's registry restores it. */
  restore(prefabId: string, record: EntitySaveRecord): THREE.Group {
    return this.prefabs.restore(prefabId, record).transform.model;
  }

  /** Restore every item record among a saved world's entities. */
  restoreEntities(entities: Readonly<Record<string, readonly EntitySaveRecord[]>>): THREE.Group[] {
    const ids = new Set([...ITEM_PREFAB_IDS, ...RENAMED_ITEM_IDS]);
    return Object.entries(entities)
      .filter(([id]) => ids.has(id))
      .flatMap(([id, records]) => records.map(record => this.restore(id, record)));
  }

  /**
   * The item prefabs' registration with an EntityRegistry, as the scene registers them on its shared manager.
   * `c_spawn` puts an item at the registry's ConsoleWorldPosition, under `spawnId`'s entity ID when the test names one.
   */
  registration(spawnId?: (prefab: string) => string): EntityRegistration<string> {
    return {
      restore: (id, record) => this.restore(id, record),
      debugSpawn: (id, position) =>
        this.prefabs.spawn(id, position, spawnId && { id: spawnId(id), components: {} }).transform.model,
      exportRecords: () => this.prefabs.exportRecords(),
      dispose: () => this.dispose(),
    };
  }

  /** The items lying in the world, in spawn order: the entities the reskin tool casts on. */
  get reskinTargets(): ItemEntity[] {
    return [...this.inventory.entities.values()].filter(
      inst => !inst.isRemoved && !inst.inlimbo && this.prefabs.get(inst.id) === (inst as unknown),
    );
  }

  *iteratePrefabPositions(prefab: string): IterableIterator<ReadonlyVector3> {
    for (const inst of this.prefabs.instances(prefab)) {
      if (!inst.inlimbo) {
        yield inst.position;
      }
    }
  }

  get renderEntities() {
    return this.displays.renderEntities;
  }

  /** A scene frame: game time and components, the camera published as the scene does, then the displays. */
  update(dt: number, cameraQuaternion?: THREE.Quaternion): void {
    if (dt > 0) {
      scheduler.advance(dt);
    }
    Update(dt);
    if (cameraQuaternion) {
      publishTestCamera(cameraQuaternion);
    }
    this.displays.update(dt);
  }

  private disposed = false;
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.stopAsh?.();
    bindTestItemWorld(this.inventory.entities, undefined);
    this.prefabs.dispose();
    this.displays.dispose();
    this.sprites.dispose();
  }
}

/** The item inst a ground model draws. */
export function itemAt(model: THREE.Object3D): ItemEntity {
  const inst = prefabInstance<ItemEntity>(model);
  if (!inst) {
    throw new Error('No item inst draws this model');
  }
  return inst;
}

/** The item prefabs' records among a world's saved entities, by prefab as `exportEntities` lists them. */
export function itemEntities<Record_>(
  entities: Readonly<Record<string, readonly Record_[]>>,
): Record<string, Record_[]> {
  const ids = new Set([...ITEM_PREFAB_IDS, ...RENAMED_ITEM_IDS]);
  return Object.fromEntries(
    Object.entries(entities)
      .filter(([id, records]) => ids.has(id) && records.length)
      .map(([id, records]) => [id, [...records]]),
  );
}

/** The item world of an inventory test that needs no scene: its items are made by their prefabs' fn. */
export function inventoryItemWorld(inventory: InventoryStore): ItemWorldFixture {
  const camera = new THREE.PerspectiveCamera();
  return new ItemWorldFixture(new THREE.Scene(), camera, {}, inventory, '', new THREE.Object3D());
}
