export interface TrackedEntity {
  readonly entityId?: string;
  readonly isRemoved: boolean;
  onRemove(fn: () => void): () => void;
}

export interface EntityTrackerSave {
  entities: { name: string; GUID: string | number }[];
}

/**
 * Hold the saved references until the world has indexed all entities in the load. `E` is what the owner tracks, so
 * GetEntity hands back the entity it was given.
 */
export class EntityTracker<E extends TrackedEntity = TrackedEntity> {
  private readonly entities = new Map<
    string,
    { readonly guid: string | number; readonly entity?: E; readonly stop?: () => void }
  >();

  constructor(_inst: object) {}

  TrackEntity(name: string, entity: E): void {
    if (entity.entityId === undefined || entity.isRemoved || this.GetEntity(name) === entity) {
      return;
    }
    this.ForgetEntity(name);
    this.entities.set(name, {
      guid: entity.entityId,
      entity,
      stop: entity.onRemove(() => this.ForgetEntity(name)),
    });
  }

  ForgetEntity(name: string): void {
    this.entities.get(name)?.stop?.();
    this.entities.delete(name);
  }

  GetEntity(name: string): E | undefined {
    return this.entities.get(name)?.entity;
  }

  HasReference(name: string): boolean {
    return this.entities.has(name);
  }

  OnSave(): EntityTrackerSave | undefined {
    if (this.entities.size > 0) {
      return { entities: [...this.entities].map(([name, entry]) => ({ name, GUID: entry.guid })) };
    }
    return undefined;
  }

  OnLoad(data: EntityTrackerSave): void {
    this.OnRemoveFromEntity();
    for (const { name, GUID } of data.entities) {
      this.entities.set(name, { guid: GUID });
    }
  }

  LoadPostPass(find: (id: string) => E | undefined, data: EntityTrackerSave): void {
    for (const { name, GUID } of data.entities) {
      const entity = find(String(GUID));
      if (entity) {
        this.TrackEntity(name, entity);
      }
    }
  }

  OnRemoveFromEntity(): void {
    for (const name of this.entities.keys()) {
      this.ForgetEntity(name);
    }
  }
}
