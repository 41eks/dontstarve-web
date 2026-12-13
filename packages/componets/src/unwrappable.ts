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
 * Physics:Teleport and inventoryitem:OnDropped(true, .5), and FindWalkableOffset.
 */
export interface UnwrappableWorld<Item extends UnwrappableItem> {
  /** SpawnPrefab(v.prefab, v.skinname, v.skin_id, creator) and item:SetPersistData(v.data). */
  restoreItem(record: HeldEntityRecord): Item | undefined;
  /** item.Physics:Teleport(pos:Get()) (or Transform:SetPosition), then inventoryitem:OnDropped(true, .5). */
  dropAt(item: Item, position: Vector3): void;
  /**
   * FindWalkableOffset(pos, angle, radius, attempts, false, true), `radius` in DST units and the offset in scene units;
   * undefined when none is found.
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

/** Lua 1-7. */
function oncanbeunwrapped(self: { readonly inst: UnwrappableInst }, canbeunwrapped: boolean): void {
  if (canbeunwrapped) {
    self.inst.addTag('unwrappable');
  } else {
    self.inst.removeTag('unwrappable');
  }
}

// Not ported (Lua 72-74): TheWorld.Map:IsPointNearHole is not modelled; FindWalkableOffset runs without it.
// /** Lua 72-74. */
// function NoHoles(pt: unknown): unknown {
//   // Lua 73: return not TheWorld.Map:IsPointNearHole(pt)
// }

// Not ported (Lua 76-78): only the gift's SetUnwrapDelayFn schedules it, and no gift is ported.
// /** Lua 76-78. */
// function DoUnwrap(inst: unknown, self: unknown, doer: unknown): void {
//   // Lua 77: self:Unwrap(doer and doer:IsValid() and doer or nil, true)
// }

/**
 * Lua 9-24: components/unwrappable.lua `Unwrappable`, from `pnpm extract:lua --scaffold components/unwrappable.lua`.
 * The `canbeunwrapped` setter runs `oncanbeunwrapped` on each assignment, the constructor's first one included.
 */
export class Unwrappable<
  Inst extends UnwrappableInst = UnwrappableInst,
  Item extends UnwrappableItem = UnwrappableItem,
  Doer extends UnwrapDoer = UnwrapDoer,
> {
  readonly inst: Inst;
  itemdata?: HeldEntityRecord[];
  onwrappedfn?: UnwrappableOnWrappedFn<Inst, Doer>;
  onunwrappedfn?: UnwrappableOnUnwrappedFn<Inst, Doer>;
  origin?: string;
  peekcontainer?: string;
  private canbeunwrappedValue = true;
  private readonly world: UnwrappableWorld<Item>;

  constructor(inst: Inst, world: UnwrappableWorld<Item>) {
    // Lua 10: self.inst = inst
    this.inst = inst;
    this.world = world;
    // Lua 12: self.canbeunwrapped = true
    this.canbeunwrapped = true;
    // Not ported (Lua 15): self.unwrapdelayfn = nil; no ported bundle sets a delay.
  }

  get canbeunwrapped(): boolean {
    return this.canbeunwrappedValue;
  }
  set canbeunwrapped(value: boolean) {
    this.canbeunwrappedValue = value;
    oncanbeunwrapped(this, value);
  }

  /** Lua 26-28. */
  SetOnWrappedFn(fn: UnwrappableOnWrappedFn<Inst, Doer> | undefined): void {
    this.onwrappedfn = fn;
  }

  /** Lua 30-32. */
  SetOnUnwrappedFn(fn: UnwrappableOnUnwrappedFn<Inst, Doer> | undefined): void {
    this.onunwrappedfn = fn;
  }

  // Not ported (Lua 34-36): only the gift sets an unwrap delay, and no gift is ported.
  // /** Lua 34-36. */
  // SetUnwrapDelayFn(fn: unknown): void {
  //   // Lua 35: self.unwrapdelayfn = fn
  // }

  /** Lua 38-45. */
  SetPeekContainer(peekcontainer: string | undefined): void {
    this.peekcontainer = peekcontainer;
    if (this.peekcontainer) {
      this.inst.addTag('canpeek');
    } else {
      this.inst.removeTag('canpeek');
    }
  }

  /**
   * Lua 47-70. Each item's save record and `wrappeditem` on it; a prefab name is spawned for its record and removed.
   * The caller removes the wrapped insts, as bundler.lua's container does.
   */
  WrapItems(items: readonly (Item | string)[], doer?: Doer): void {
    if (items.length > 0) {
      // Not ported (Lua 49): self.origin = TheWorld.meta.session_identifier; no session identifier is modelled.
      this.itemdata = [];
      for (const v of items) {
        const is_string = typeof v === 'string';
        const item = is_string ? this.world.spawnItem?.(v) : v;
        if (item === undefined) {
          throw new Error(`SpawnPrefab(${String(v)}) made nothing to wrap`);
        }
        const data = item.GetSaveRecord();
        this.itemdata.push(data);
        item.PushEvent('wrappeditem', { bundle: this.inst, doer });
        if (is_string) {
          item.remove();
        }
      }
      if (this.onwrappedfn !== undefined) {
        this.onwrappedfn(this.inst, this.itemdata.length, doer);
      }
    }
  }

  /** Lua 80-138. */
  Unwrap(doer?: Doer, _nodelay?: boolean): void {
    // Not ported (Lua 81): local delay = not nodelay and self.unwrapdelayfn and self.unwrapdelayfn(self.inst, doer) or nil
    // Lua 82-83: local pos = self.inst:GetPosition(); pos.y = 0. A held bundle's Transform is its holder's.
    const at = this.inst.GetWorldPosition();
    const pos = new Vector3(at.x, 0, at.z);
    if (this.itemdata !== undefined) {
      if (doer !== undefined && this.inst.components.inventoryitem !== undefined) {
        const owner = this.inst.components.inventoryitem.GetGrandOwner();
        if (owner !== null && owner !== undefined) {
          // Not ported (Lua 88-96): a pocketdimension_container owner; no pocket-dimension container is ported.
          if (owner === doer) {
            const doerpos = doer.getPosition();
            // Units: radius 1 is in DST units; findWalkableOffset takes DST units and returns scene units.
            const offset = this.world.findWalkableOffset?.(doerpos, doer.rotation * DEGREES, 1, 8);
            if (offset !== undefined) {
              pos.x = doerpos.x + offset.x;
              pos.z = doerpos.z + offset.z;
            } else {
              pos.x = doerpos.x;
              pos.z = doerpos.z;
            }
          }
        }
      }
      // Not ported (Lua 116): the creator session of an item wrapped in another session; sessions are not modelled.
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
    if (this.onunwrappedfn !== undefined) {
      this.onunwrappedfn(this.inst, pos, doer);
    }
  }

  // Not ported (Lua 141-180): peeking opens bundle_container read-only through SGwilson's bundling state; the read-only
  // container (IsReadOnlyContainer), its UI and PEEKBUNDLE are not ported.
  // /** Lua 141-180. */
  // PeekInContainer(doer: unknown): unknown {
  //   // Lua 142-178: open a read-only peekcontainer holding the wrapped items and go to "bundling".
  //   // Lua 179: return false
  // }

  /** Lua 182-189. */
  OnSave(): UnwrappableSave | undefined {
    return this.itemdata !== undefined
      ? { items: this.itemdata, ...(this.origin === undefined ? {} : { origin: this.origin }) }
      : undefined;
  }

  /** Lua 191-199. */
  OnLoad(data: UnwrappableSave): void {
    if (data.items.length > 0) {
      this.itemdata = data.items;
      this.origin = data.origin;
      if (this.onwrappedfn !== undefined) {
        this.onwrappedfn(this.inst, this.itemdata.length, undefined);
      }
    }
  }
}
