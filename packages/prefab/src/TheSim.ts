import type { PrefabInstance } from './prefabInstance';
import { Vector3 } from 'three';
import type { SpawnedRecord } from './prefabInstance';
import type { SaveRecord } from './SpawnSaveRecord';
import type { ReadonlyVector3 } from './transform';

/** The queries of TheSim over the world's Ents, answered by its PrefabEntityManager. Coordinates and radius are world units. */
export interface EntityQuery {
  FindEntities(
    x: number,
    y: number,
    z: number,
    radius: number,
    musttags?: readonly string[],
    canttags?: readonly string[],
    mustoneoftags?: readonly string[],
  ): PrefabInstance[];
  FindFirstEntityWithTag(tag: string): PrefabInstance | undefined;
  /** Whether Prefabs has the name, and SpawnPrefab of one that does, at its position. */
  has?(prefab: string): boolean;
  /** Its world is going: its entities are being removed, and none is spawned. */
  readonly isDisposed?: boolean;
  spawn?(prefab: string, position: ReadonlyVector3, saved?: SpawnedRecord, skinId?: string): PrefabInstance;
  /** Puts an entity made without SpawnPrefab in the Ents until it is removed. */
  track?(inst: PrefabInstance): void;
  /** The animation archive a registered prefab's definition draws from, which GetVisualHeight reads its frames by. */
  animationArchive?(prefab: string): string | undefined;
}

/** The world's inventory items, which its item registry keeps track of. */
export interface ItemRecords {
  /** Whether `prefab` is held as an item, a building or relic that has not been placed included. */
  hasItemSpec(prefab: string): boolean;
  /** SpawnPrefab of the item and SetPersistData of its record. */
  restore(record: SaveRecord): PrefabInstance;
}

/**
 * The Lua's global TheSim, of which only the entity queries and SpawnPrefab are ported here; its clock is GetTick() and GetTickTime()
 * of gameTimeScheduler.ts. There is one, as there is one `TheWorld`: the PrefabEntityManager that is built last holds
 * the world's Ents.
 */
class Sim {
  private ents?: EntityQuery;
  private items?: ItemRecords;

  private get Ents(): EntityQuery {
    if (!this.ents) {
      throw new Error('TheSim is asked for entities before a world has any Ents');
    }
    return this.ents;
  }

  /** The Ents that TheSim searches from now on. */
  BindEnts(ents: EntityQuery): void {
    this.ents = ents;
  }

  /** The items SpawnSaveRecord makes held records with from now on. */
  BindItems(items: ItemRecords): void {
    this.items = items;
  }

  /**
   * TheSim:FindEntities(x, y, z, radius, musttags, canttags, mustoneoftags): every valid entity, awake or asleep,
   * within `radius`, nearest first. The querying entity and INLIMBO entities are among them unless the caller leaves
   * them out. `Found` is what the caller reads of the entities that have its tags.
   */
  FindEntities<Found = PrefabInstance>(
    x: number,
    y: number,
    z: number,
    radius: number,
    musttags?: readonly string[],
    canttags?: readonly string[],
    mustoneoftags?: readonly string[],
  ): Found[] {
    return this.Ents.FindEntities(x, y, z, radius, musttags, canttags, mustoneoftags) as Found[];
  }

  /** TheSim:CountEntities(x, y, z, radius, musttags, canttags, mustoneoftags): how many FindEntities gives. */
  CountEntities(
    x: number,
    y: number,
    z: number,
    radius: number,
    musttags?: readonly string[],
    canttags?: readonly string[],
    mustoneoftags?: readonly string[],
  ): number {
    return this.Ents.FindEntities(x, y, z, radius, musttags, canttags, mustoneoftags).length;
  }

  /** TheSim:FindFirstEntityWithTag: an entity anywhere in the world, awake or asleep. */
  FindFirstEntityWithTag(tag: string): PrefabInstance | undefined {
    return this.Ents.FindFirstEntityWithTag(tag);
  }

  /** TheSim:SpawnPrefab with its position, for the global SpawnPrefab: undefined for a prefab that is not registered. */
  SpawnPrefab(prefab: string, position: ReadonlyVector3, skinId?: string): PrefabInstance | undefined {
    const { Ents } = this;
    if (Ents.isDisposed) {
      // What an entity's removal spawns in its place (a warp marker's) does not outlive the world.
      return undefined;
    }
    if (!Ents.has?.(prefab)) {
      // SpawnPrefabFromSim prints it and returns nil.
      console.warn(`Can't find prefab ${prefab}`);
      return undefined;
    }
    return Ents.spawn!(prefab, position, undefined, skinId);
  }

  /**
   * For the global SpawnSaveRecord. A held item is the item registry's: a building or relic held under its own prefab ID
   * would otherwise be made as the placed structure.
   */
  SpawnSaveRecord(saved: SaveRecord): PrefabInstance | undefined {
    const { Ents, items } = this;
    if (Ents.isDisposed) {
      return undefined;
    }
    const { x = 0, z = 0, prefab, ...record } = saved;
    if (items?.hasItemSpec(prefab)) {
      const item = items.restore(saved);
      item.setPosition(x, 0, z);
      return item;
    }
    if (!Ents.has?.(prefab)) {
      console.warn(`SpawnSaveRecord [${saved.id}, ${prefab}] FAILED`);
      return undefined;
    }
    return Ents.spawn!(prefab, new Vector3(x, 0, z), record);
  }

  /** CreateEntity: an entity its prefab makes outside the manager's SpawnPrefab enters the Ents too. */
  track(inst: PrefabInstance): void {
    this.Ents.track?.(inst);
  }

  animationArchive(prefab: string): string | undefined {
    return this.Ents.animationArchive?.(prefab);
  }
}

export const TheSim = new Sim();
