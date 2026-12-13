import { Vector3 } from 'three';
import type { HeldEntityRecord } from '../../prefab/src/saveRecord';
import type { LuaFn } from './luaFn';

/** A point in scene units. */
export interface UnwrapPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** An item the bundle wraps or releases: its GetSaveRecord, and what Unwrap does with it once it is spawned. */
export interface UnwrappableItem {
  GetSaveRecord(): HeldEntityRecord;
  PushEvent(name: string, data?: unknown): void;
  isValid(): boolean;
  remove(): unknown;
}

export interface UnwrappableInst {
  addTag(tag: string): void;
  removeTag(tag: string): void;
  PushEvent(name: string, data?: unknown): void;
  /** Transform:GetWorldPosition: a held bundle is at its holder. */
  GetWorldPosition(): UnwrapPoint;
  readonly components: {
    readonly inventoryitem?: { GetGrandOwner(): unknown };
  };
}

/** The doer as Unwrap reads it: its position and Transform:GetRotation in degrees, for the walkable offset beside it. */
export interface UnwrapDoer {
  getPosition(): UnwrapPoint;
  readonly rotation: number;
}

/**
 * What Unwrap reaches through TheWorld: SpawnPrefab of a saved record with SetPersistData, the released item's
 * Physics:Teleport and inventoryitem:OnDropped(true, .5), and FindWalkableOffset with NoHoles.
 */
export interface UnwrappableWorld<Item extends UnwrappableItem> {
  /** SpawnPrefab(v.prefab, v.skinname, v.skin_id, creator) and item:SetPersistData(v.data). */
  restoreItem(record: HeldEntityRecord): Item | undefined;
  /** item.Physics:Teleport(pos:Get()) (or Transform:SetPosition), then inventoryitem:OnDropped(true, .5). */
  dropAt(item: Item, position: Vector3): void;
  /**
   * FindWalkableOffset(pos, angle, radius, attempts, false, true, NoHoles), `radius` in DST units and the offset in
   * scene units; undefined when none is found.
   */
  findWalkableOffset?(position: UnwrapPoint, angle: number, radius: number, attempts: number): UnwrapPoint | undefined;
  /** SpawnPrefab(v) of a prefab name WrapItems is given, so its save record can be taken. */
  spawnItem?(prefab: string): Item | undefined;
}

/** components/unwrappable.lua OnSave: the wrapped items' save records and the session that wrapped them. */
export interface UnwrappableSave {
  items: HeldEntityRecord[];
  origin?: string;
}

export type UnwrappableOnWrappedFn<Inst, Doer> = LuaFn<[inst: Inst, num: number, doer: Doer | undefined]>;
export type UnwrappableOnUnwrappedFn<Inst, Doer> = LuaFn<[inst: Inst, pos: Vector3, doer: Doer | undefined]>;

const DEGREES = Math.PI / 180;

/**
 * components/unwrappable.lua. `canbeunwrapped` and SetPeekContainer write the `unwrappable` and `canpeek` tags as the
 * Lua setters do. The unwrap delay (SetUnwrapDelayFn, the gift's jiggle), the pocket-dimension owner branch, the
 * creator session and PeekInContainer have no ported user.
 */
export class Unwrappable<
  Inst extends UnwrappableInst = UnwrappableInst,
  Item extends UnwrappableItem = UnwrappableItem,
  Doer extends UnwrapDoer = UnwrapDoer,
> {
  itemdata?: HeldEntityRecord[];
  origin?: string;
  peekcontainer?: string;
  onwrappedfn?: UnwrappableOnWrappedFn<Inst, Doer>;
  onunwrappedfn?: UnwrappableOnUnwrappedFn<Inst, Doer>;
  private canbeunwrappedValue = true;
  private readonly inst: Inst;
  private readonly world: UnwrappableWorld<Item>;

  constructor(inst: Inst, world: UnwrappableWorld<Item>) {
    this.inst = inst;
    this.world = world;
    // The constructor's canbeunwrapped = true adds the tag.
    inst.addTag('unwrappable');
  }

  get canbeunwrapped(): boolean {
    return this.canbeunwrappedValue;
  }
  set canbeunwrapped(value: boolean) {
    this.canbeunwrappedValue = value;
    if (value) {
      this.inst.addTag('unwrappable');
    } else {
      this.inst.removeTag('unwrappable');
    }
  }

  SetOnWrappedFn(fn: UnwrappableOnWrappedFn<Inst, Doer> | undefined): void {
    this.onwrappedfn = fn;
  }
  SetOnUnwrappedFn(fn: UnwrappableOnUnwrappedFn<Inst, Doer> | undefined): void {
    this.onunwrappedfn = fn;
  }
  SetPeekContainer(peekcontainer: string | undefined): void {
    this.peekcontainer = peekcontainer;
    if (peekcontainer) {
      this.inst.addTag('canpeek');
    } else {
      this.inst.removeTag('canpeek');
    }
  }

  /**
   * Each item's save record and `wrappeditem` on it; a prefab name is spawned for its record and removed. The caller
   * removes the wrapped insts, as bundler.lua's container does.
   */
  WrapItems(items: readonly (Item | string)[], doer?: Doer): void {
    if (items.length === 0) {
      return;
    }
    // self.origin = TheWorld.meta.session_identifier: no session identifier is modelled.
    this.itemdata = [];
    for (const v of items) {
      const item = typeof v === 'string' ? this.world.spawnItem?.(v) : v;
      if (item === undefined) {
        throw new Error(`SpawnPrefab(${String(v)}) made nothing to wrap`);
      }
      this.itemdata.push(item.GetSaveRecord());
      item.PushEvent('wrappeditem', { bundle: this.inst, doer });
      if (typeof v === 'string') {
        item.remove();
      }
    }
    this.onwrappedfn?.(this.inst, this.itemdata.length, doer);
  }

  Unwrap(doer?: Doer, _nodelay?: boolean): void {
    // local pos = self.inst:GetPosition(); pos.y = 0
    const at = this.inst.GetWorldPosition();
    const pos = new Vector3(at.x, 0, at.z);
    if (this.itemdata !== undefined) {
      if (doer !== undefined && this.inst.components.inventoryitem !== undefined) {
        const owner = this.inst.components.inventoryitem.GetGrandOwner();
        // The pocketdimension_container owner is not ported.
        if (owner !== null && owner === doer) {
          const doerpos = doer.getPosition();
          const offset = this.world.findWalkableOffset?.(doerpos, doer.rotation * DEGREES, 1, 8);
          pos.set(doerpos.x + (offset?.x ?? 0), doerpos.y + (offset?.y ?? 0), doerpos.z + (offset?.z ?? 0));
        }
      }
      for (const v of this.itemdata) {
        const item = this.world.restoreItem(v);
        if (item !== undefined && item.isValid()) {
          this.world.dropAt(item, pos);
          item.PushEvent('unwrappeditem', { bundle: this.inst, doer });
        }
      }
      this.itemdata = undefined;
    }
    this.inst.PushEvent('unwrapped', { doer });
    this.onunwrappedfn?.(this.inst, pos, doer);
  }

  OnSave(): UnwrappableSave | undefined {
    return this.itemdata !== undefined
      ? { items: this.itemdata, ...(this.origin === undefined ? {} : { origin: this.origin }) }
      : undefined;
  }

  OnLoad(data: UnwrappableSave): void {
    if (data.items.length > 0) {
      this.itemdata = data.items;
      this.origin = data.origin;
      this.onwrappedfn?.(this.inst, this.itemdata.length, undefined);
    }
  }
}
