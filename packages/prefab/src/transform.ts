import { Group, MathUtils, type Vector3Like } from 'three';
import { markTransformDirty, TransformRoot, type ReadonlyVector3 } from '@dontstarve-web/animation/transformRoot';
import { FacingState } from '@dontstarve-web/display';
import type { Memo, TileStateQuery } from '@dontstarve-web/signals';
import { TileTracker } from '../../componets/src/tileManager';

export type { ReadonlyVector3 };

export type TransformDirtyHandler = (model: Group) => void;

/** Entity-owned transform. Display borrows the root and owns the visuals attached beneath it. */
export class Transform {
  readonly #model: Group;
  readonly #onDirty: TransformDirtyHandler;
  #tracker?: TileTracker;
  /** Transform:Set*Faced and the heading its views are of; the display picks the view of it from the camera. */
  readonly facing = new FacingState();
  /** No map until the first getTileActivity with a query. */
  #areas?: Map<TileStateQuery, { area: Memo<boolean> | undefined; owners: number }>;
  readonly #syncTile = () => {
    this.#tracker?.sync();
  };

  constructor(onDirty: TransformDirtyHandler = markTransformDirty, model: Group = new TransformRoot()) {
    this.#model = model;
    this.#onDirty = onDirty;
    this.#model.addEventListener('added', this.#syncTile);
  }

  /** Root passed to display; logical code uses the transform methods. */
  get model(): Group {
    return this.#model;
  }
  get position(): ReadonlyVector3 {
    return this.#model.position;
  }
  get scale(): ReadonlyVector3 {
    return this.#model.scale;
  }
  get tileTracker(): TileTracker {
    return (this.#tracker ??= new TileTracker(() => this.position));
  }
  /** Lua Transform rotation is a heading in degrees. */
  get rotation(): number {
    return MathUtils.radToDeg(this.#model.rotation.y);
  }

  setPosition(x: number, y: number, z: number): void {
    this.#model.position.set(x, y, z);
    // TileTracker.moved: the key refreshes once per interval, so a jump settles within the writes that follow it.
    this.#tracker?.moved();
    this.#moved?.();
    this.markDirty();
  }

  /** Parenting changes the world position of a carried item without writing its local Transform. */
  parentMoved(): void {
    this.#moved?.();
  }

  #moved?: () => void;
  /**
   * Called synchronously after every position write, without a signal: the world's spatial query index keeps
   * the entity's cell current with it. One index owns an entity, so a second watcher is an error.
   */
  onMoved(listener: () => void): () => void {
    if (this.#moved) {
      throw new Error('Transform position already has a watcher');
    }
    this.#moved = listener;
    return () => {
      if (this.#moved === listener) {
        this.#moved = undefined;
      }
    };
  }

  /** Transform:SetPosition(pt:Get()). */
  copyPosition(point: Vector3Like): void {
    this.setPosition(point.x, point.y, point.z);
  }

  offsetPosition(dx: number, dy: number, dz: number): void {
    const position = this.position;
    this.setPosition(position.x + dx, position.y + dy, position.z + dz);
  }

  setRotation(degrees: number): void {
    this.#model.rotation.y = MathUtils.degToRad(degrees);
    this.facing.turn(degrees);
    this.markDirty();
  }

  /** A save record's heading, which it holds in radians: no round trip through degrees, so a reload saves it unchanged. */
  setSavedRotation(radians: number): void {
    this.#model.rotation.y = radians;
    this.facing.turn(this.rotation);
    this.markDirty();
  }

  setScale(x: number, y = x, z = x): void {
    this.#model.scale.set(x, y, z);
    this.markDirty();
  }

  /** Shared entry for logical writes and display-local transform changes. */
  markDirty(): void {
    this.#model.matrixWorldNeedsUpdate = true;
    this.#onDirty(this.#model);
  }

  /** One query per transform/world, shared by display residency, actions and world-input gates. */
  getTileActivity(
    query: TileStateQuery | undefined,
    registerCleanup: (stop: () => void) => void,
  ): Memo<boolean> | undefined {
    if (!query) {
      return undefined;
    }
    const areas = (this.#areas ??= new Map());
    let entry = areas.get(query);
    if (!entry) {
      entry = { area: query(this.tileTracker.tile), owners: 0 };
      areas.set(query, entry);
    }
    entry.owners++;
    const owned = entry;
    let released = false;
    registerCleanup(() => {
      if (released) {
        return;
      }
      released = true;
      if (--owned.owners === 0 && areas.get(query) === owned) {
        owned.area?.dispose();
        areas.delete(query);
      }
    });
    return entry.area;
  }

  dispose(): void {
    this.#model.removeEventListener('added', this.#syncTile);
    for (const { area } of this.#areas?.values() ?? []) {
      area?.dispose();
    }
    this.#areas?.clear();
  }
}
