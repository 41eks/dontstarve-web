import type { PrefabInstance } from './prefabInstance';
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
  spawn?(prefab: string, position: ReadonlyVector3, saved?: undefined, skinId?: string): PrefabInstance;
  /** Puts an entity made without SpawnPrefab in the Ents until it is removed. */
  track?(inst: PrefabInstance): void;
  /** The animation archive a registered prefab's definition draws from, which GetVisualHeight reads its frames by. */
  animationArchive?(prefab: string): string | undefined;
}

/**
 * The Lua's global TheSim, of which only the entity queries and SpawnPrefab are ported here; its clock is GetTick() and GetTickTime()
 * of gameTimeScheduler.ts. There is one, as there is one `TheWorld`: the PrefabEntityManager that is built last holds
 * the world's Ents.
 */
class Sim {
  private ents?: EntityQuery;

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

  /** CreateEntity: an entity its prefab makes outside the manager's SpawnPrefab enters the Ents too. */
  track(inst: PrefabInstance): void {
    this.Ents.track?.(inst);
  }

  animationArchive(prefab: string): string | undefined {
    return this.Ents.animationArchive?.(prefab);
  }
}

export const TheSim = new Sim();
