import { SpawnSaveRecord } from '../../prefab/src/SpawnSaveRecord';
import {
  batch,
  createEffect,
  createRenderEffect,
  untrack,
  createSignal,
  readonlySignal,
  watchSignal,
  WorldContentKey,
  type ReadonlySignal,
} from '../../signals/src';
import type { Vector3 } from 'three';
import type { EventListening } from './entityEvents';
import type { HeldEntityRecord, SlotItemsSave } from '../../prefab/src/saveRecord';
import { TheWorld } from '../../prefab/src/TheWorld';

/** Logical scene-container hosts/openers. Bare transform holders remain supported by detached inventories. */
interface ContainerEntity {
  getPosition?(): Pick<Vector3, 'distanceToSquared'>;
  readonly position?: Pick<Vector3, 'distanceToSquared'>;
  isValid?(): boolean;
  readonly isRemoved?: boolean;
  readonly removal?: ReadonlySignal<boolean>;
  PushEvent?(name: string, data?: unknown): void;
}

/** The entity that has the container — a chest, an icebox, a backpack — and the owner of the items it holds. */
export interface ContainerInst extends Partial<EventListening> {
  readonly prefab: string;
  readonly isRemoved: boolean;
  readonly components: { readonly container?: { readonly type?: string; Close(doer?: object): void } };
  hasTag(tag: string): boolean;
  getPosition(): Vector3;
  PushEvent(name: string, data?: unknown): void;
  /** EntityScript:AddChild / RemoveChild: the items it holds are its children. */
  AddChild(child: object): void;
  RemoveChild(child: object): void;
}

/** inventory.lua's opencontainers on the doer: the inst of each container it has open. */
interface ContainerDoer {
  readonly components?: { readonly inventory?: { readonly opencontainers?: Set<ContainerInst> } };
}
/** An entity that opens the container: what container.lua reads from the doer and from each opener. */
export type ContainerOpener = ContainerEntity & ContainerDoer;

export function CanStayOpen(holder: ContainerInst, opener: ContainerOpener, distance: number): boolean {
  const origin = opener.getPosition?.() ?? opener.position;
  return (
    !holder.isRemoved &&
    !opener.isRemoved &&
    opener.isValid?.() !== false &&
    origin !== undefined &&
    origin.distanceToSquared(holder.getPosition()) <= distance ** 2
  );
}

/** The occupied slots' runtime records under zero-based keys, as a held item's snapshot carries its contents. */
export interface ContainerSaveData<TRecord> {
  slotCount: number;
  slots: { slotKey: string; item: TRecord }[];
}

interface ContainerPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface ContainerItem<TRecord> {
  hasTag(tag: string): boolean;
  readonly components: {
    readonly stackable?: { StackSize(): number };
    readonly inventoryitem?: {
      /** What holds the item, when a registered container or an inventory does. */
      readonly slot: unknown;
      readonly cangoincontainer?: boolean;
      RemoveFromOwner(wholestack?: boolean): unknown;
      OnDropped(randomdir?: boolean): void;
      OnPutInInventory?(owner: ContainerInst): void;
    };
  };
  setPosition?(x: number, y: number, z: number): void;
  readonly isRemoved: boolean;
  snapshot(): TRecord;
  /** EntityScript:GetSaveRecord, as container.lua OnSave writes each item. */
  GetSaveRecord(): HeldEntityRecord;
  flush(): void;
  destroy(): void;
  /** inst:Remove() through the item's inventory owner, when the item has one. */
  remove?(): boolean;
}

export interface ContainerSlot<TItem> {
  /** The inst in the slot; UI and the holder's components subscribe to it. */
  readonly entity: ReadonlySignal<TItem | null>;
  getEntity(): TItem | null;
  setEntity(item: TItem | null): void;
}

/** container.lua state and lifecycle; inventory transactions own slot mutations. */
export class Container<TRecord, TItem extends ContainerItem<TRecord>, TSlot extends ContainerSlot<TItem>> {
  readonly inst: ContainerInst;
  /** Tags belong to the holder, not to its stored items. */
  hasTag(tag: string): boolean {
    return this.inst.hasTag(tag);
  }
  /** containers.lua params[prefab].type: a doer keeps one open container of each type. */
  type?: string;
  canbeopened = true;
  // Lua 32-33. The setters (Lua 7-13) only update the network replica.
  skipopensnd = false;
  skipclosesnd = false;
  openlimit?: number;
  /** containers.lua params[prefab].itemtestfn, which WidgetSetup sets. */
  itemtestfn?(container: this, item: TItem, slot?: number): boolean;
  onopenfn?(inst: object, doer?: object): void;
  onclosefn?(inst: object, doer?: object): void;
  /** Set by the prefab's SetNumSlots; each slot's `entity` signal holds its inst. */
  private readonly slotList: TSlot[] = [];
  private readonly openlist = new Set<ContainerOpener>();
  private readonly openCountState = createSignal(0);
  /** container.lua's opencount, for components that follow opening and closing. */
  readonly openCount = readonlySignal(this.openCountState);
  private readonly createSlot: () => TSlot;
  /** Set by SetAutoClose; without it the container never closes by distance on its own. */
  private autoCloseDistance?: number;
  private stopPositions?: () => void;
  private readonly openerCleanups = new Map<object, () => void>();

  /** container.lua's scene-container autoclose branch, driven by world position snapshots. */
  SetAutoClose(distance = 3): void {
    this.stopPositions?.();
    this.stopPositions = undefined;
    this.autoCloseDistance = distance;
    if (this.IsOpen()) {
      this.watchOpeners();
    }
  }

  private watchOpeners(): void {
    if (this.autoCloseDistance === undefined || this.stopPositions) {
      return;
    }
    const positions = TheWorld.state.watch(WorldContentKey.PlayerPositions, stop => {
      this.stopPositions = stop;
    });
    createEffect(() => {
      positions.get();
      this.CheckOpeners();
    });
  }

  CheckOpeners(): void {
    for (const opener of this.openlist) {
      if (!CanStayOpen(this.inst, opener, this.autoCloseDistance ?? 3)) {
        this.Close(opener);
      }
    }
  }

  constructor(inst: ContainerInst, createSlot: () => TSlot) {
    this.inst = inst;
    this.createSlot = createSlot;
  }

  /** Existing inventory slots back the component; no second copy of item state. */
  get slots(): readonly TSlot[] {
    return this.slotList;
  }
  get numslots(): number {
    return this.slots.length;
  }
  get opencount(): number {
    return this.openlist.size;
  }

  /** Reads every slot's inst inside the caller's effect or memo, as container.lua's itemget/itemlose listeners. */
  TrackContents(): void {
    for (const slot of this.slotList) {
      slot.entity.get();
    }
  }

  SetNumSlots(numslots: number): void {
    if (!Number.isSafeInteger(numslots) || numslots < this.numslots) {
      throw new RangeError('Container slot count must be an integer and cannot shrink');
    }
    const added = Array.from({ length: numslots - this.numslots }, () => this.createSlot());
    this.slotList.push(...added);
  }

  /**
   * container.lua removes items through their inventory owner before destroying them; onpredestroyitemcallbackfn sees
   * each item first. Lua's RemoveItemBySlot and item:Remove() are one removal here, so the callback runs while the item
   * is still in its slot.
   */
  DestroyContents(onpredestroyitemcallbackfn?: (inst: ContainerInst, item: TItem) => void): void {
    for (const slot of this.slots) {
      const item = slot.getEntity();
      if (item) {
        this.destroySlotItem(slot, item, onpredestroyitemcallbackfn);
      }
    }
  }

  /** container.lua DestroyContentsConditionally: only the items filterfn accepts; without one, every item. */
  DestroyContentsConditionally(
    filterfn: ((inst: ContainerInst, item: TItem) => boolean) | undefined,
    onpredestroyitemcallbackfn?: (inst: ContainerInst, item: TItem) => void,
  ): void {
    if (!filterfn) {
      this.DestroyContents(onpredestroyitemcallbackfn);
      return;
    }
    for (const slot of this.slots) {
      const item = slot.getEntity();
      if (item && filterfn(this.inst, item)) {
        this.destroySlotItem(slot, item, onpredestroyitemcallbackfn);
      }
    }
  }

  private destroySlotItem(
    slot: TSlot,
    item: TItem,
    onpredestroyitemcallbackfn?: (inst: ContainerInst, item: TItem) => void,
  ): void {
    onpredestroyitemcallbackfn?.(this.inst, item);
    if (item.remove) {
      if (item.remove() && slot.getEntity() === item) {
        slot.setEntity(null);
      }
    } else {
      slot.setEntity(null);
      item.destroy();
    }
  }

  GetNumSlots(): number {
    return this.numslots;
  }

  GetItemInSlot(slot: number): TItem | null {
    return Number.isInteger(slot) ? (this.slots[slot - 1]?.getEntity() ?? null) : null;
  }

  GetItemSlot(item: TItem): number | undefined {
    const index = this.slots.findIndex(slot => slot.getEntity() === item);
    return index < 0 ? undefined : index + 1;
  }

  GetAllItems(): TItem[] {
    return this.slots.flatMap(slot => {
      const item = slot.getEntity();
      return item ? [item] : [];
    });
  }

  FindItem(fn: (item: TItem) => boolean): TItem | undefined {
    for (const slot of this.slots) {
      const item = slot.getEntity();
      if (item && fn(item)) {
        return item;
      }
    }
    return undefined;
  }

  /** Lua 771-781. */
  FindItems(fn: (item: TItem) => boolean): TItem[] {
    // Lua 772: local items = {}
    const items: TItem[] = [];
    // Lua 774: pairs(self.slots)
    for (const slot of this.slots) {
      const v = slot.getEntity();
      // Lua 775-777
      if (v && fn(v)) {
        items.push(v);
      }
    }
    // Lua 780: return items
    return items;
  }

  /**
   * Lua 269-296. Not ported (Lua 273-275, 278-279, 285-293): canonlygoinpocket, readonlycontainer, the game modes
   * without item equips and items locked in their slot.
   */
  CanTakeItemInSlot(item: TItem, slot?: number): boolean {
    // Lua 270-277
    if (!item.components.inventoryitem?.cangoincontainer) {
      return false;
    }
    // Lua 280-283
    if (slot !== undefined && (slot < 1 || slot > this.numslots)) {
      return false;
    }
    // Lua 295
    return this.itemtestfn === undefined || this.itemtestfn(this, item, slot);
  }

  /**
   * Lua 447-567, for a single item. The change of its slot is the itemget event. One that no slot takes is dropped at the
   * holder, unless `drop_on_fail` is false.
   * Not ported: `src_pos` in the itemget event, specialized containers (Lua 453-480) and stacking onto the items there
   * (Lua 483-518).
   */
  GiveItem(item: TItem | undefined, slot?: number, _src_pos?: unknown, drop_on_fail?: boolean): boolean {
    // Lua 448-449
    if (item === undefined) {
      return false;
    }
    // Lua 450
    if (this.CanTakeItemInSlot(item, slot)) {
      // Lua 520-530
      const in_slot =
        slot !== undefined && this.GetItemInSlot(slot) === null
          ? this.slots[slot - 1]
          : this.slots.find(v => v.getEntity() === null);
      // Lua 532, 542-553
      if (in_slot !== undefined) {
        in_slot.setEntity(item);
        return true;
      }
    }
    // Lua 558-565
    if (drop_on_fail !== false) {
      const { x, y, z } = this.inst.getPosition();
      item.setPosition?.(x, y, z);
      item.components.inventoryitem?.OnDropped(true);
    }
    return false;
  }

  /** StorageSlot changes are GiveItem/RemoveItem's itemget and itemlose in the scene inventory. */
  ListenForItemEvents(): () => void {
    const stops = this.slots.map((slot, index) => {
      let previous = slot.getEntity();
      return createRenderEffect(() => {
        const next = slot.entity.get();
        if (previous !== next) {
          const old = previous;
          previous = next;
          untrack(() => {
            if (old) {
              this.inst.PushEvent('itemlose', { slot: index + 1, prev_item: old });
            }
            if (next) {
              this.inst.PushEvent('itemget', { slot: index + 1, item: next });
            }
          });
        }
      });
    });
    return () => stops.forEach(stop => stop());
  }

  /** Lua 851-864. */
  HasItemWithTag(tag: string, amount: number): [has: boolean, count: number] {
    // Lua 852: local num_found = 0
    let num_found = 0;
    // Lua 853: pairs(self.slots)
    for (const slot of this.slots) {
      const v = slot.getEntity();
      if (
        // Lua 854: v and v:HasTag(tag)
        v &&
        v.hasTag(tag)
      ) {
        if (
          // Lua 855: v.components.stackable ~= nil
          v.components.stackable !== undefined
        ) {
          // Lua 856: num_found = num_found + v.components.stackable:StackSize()
          num_found = num_found + v.components.stackable.StackSize();
        } else {
          // Lua 858: num_found = num_found + 1
          num_found = num_found + 1;
        }
      }
    }
    // Lua 863: return num_found >= amount, num_found
    return [num_found >= amount, num_found];
  }

  ForEachItem(fn: (item: TItem) => void): void {
    this.GetAllItems().forEach(fn);
  }
  NumItems(): number {
    return this.GetAllItems().length;
  }
  IsEmpty(): boolean {
    return this.NumItems() === 0;
  }
  IsFull(): boolean {
    return this.NumItems() >= this.numslots;
  }

  /** As in Lua, callers check canbeopened/CanOpen before requesting Open. */
  Open(doer?: ContainerOpener): void {
    if (!doer || this.openlist.has(doer)) {
      return;
    }
    const opencontainers = doer.components?.inventory?.opencontainers;
    if (opencontainers) {
      const inst = this.inst;
      for (const k of opencontainers) {
        if (k.prefab === inst.prefab || k.components.container?.type === this.type) {
          k.components.container?.Close(doer);
        }
      }
      opencontainers.add(inst);
    }
    const wasOpen = this.IsOpen();
    this.openlist.add(doer);
    this.openCountState.set(this.openlist.size);
    const removal = doer.removal;
    if (removal) {
      const removed = watchSignal(removal, stop => this.openerCleanups.set(doer, stop));
      createEffect(() => {
        if (removed.get()) {
          this.Close(doer);
        }
      });
    }
    this.inst.PushEvent('onopen', { doer });
    if (!wasOpen) {
      this.onopenfn?.(this.inst, doer);
    }
    if (this.IsOpen()) {
      this.watchOpeners();
    }
  }

  Close(doer?: ContainerOpener): void {
    const wasOpen = this.IsOpen();
    let closed = false;
    for (const opener of doer ? [doer] : this.openlist) {
      closed = this.openlist.delete(opener) || closed;
      this.openerCleanups.get(opener)?.();
      this.openerCleanups.delete(opener);
      opener.components?.inventory?.opencontainers?.delete(this.inst);
    }
    if (!closed) {
      return;
    }
    this.openCountState.set(this.openlist.size);
    if (!this.IsOpen()) {
      this.stopPositions?.();
      this.stopPositions = undefined;
    }
    if (wasOpen && !this.IsOpen()) {
      this.onclosefn?.(this.inst, doer);
    }
    if (wasOpen) {
      this.inst.PushEvent('onclose', { doer });
    }
  }

  IsOpen(): boolean {
    return this.opencount > 0;
  }
  thiefproof = false;
  IsThiefProof() {
    return this.thiefproof;
  }
  /** RemoveItem_Internal: the holder of the slot gives the item up; a container nothing registers empties the slot itself. */
  private RemoveItem_Internal(item: TItem, slot: number, wholestack: boolean): TItem | undefined {
    const { inventoryitem } = item.components;
    if (inventoryitem?.slot) {
      return inventoryitem.RemoveFromOwner(wholestack) as TItem | undefined;
    }
    this.slots[slot - 1].setEntity(null);
    return item;
  }
  /** Lua 133-139, 258-264: what every drop does with the item it took out. */
  private SetDown(item: TItem, { x, z }: ContainerPoint): void {
    item.setPosition?.(x, 0, z);
    item.components.inventoryitem?.OnDropped(true);
    this.inst.PushEvent('dropitem', { item });
  }
  /** Lua 115-142. */
  DropItemBySlot(slot: number, drop_pos: ContainerPoint = this.inst.getPosition()): TItem | undefined {
    const item = this.GetItemInSlot(slot);
    const dropped = item ? this.RemoveItem_Internal(item, slot, true) : undefined;
    if (dropped) {
      this.SetDown(dropped, drop_pos);
    }
    return dropped;
  }
  /** Lua 221-226, 246-267: RemoveItem without wholestack takes one of the stack. */
  DropItem(itemtodrop: TItem): void {
    const slot = this.GetItemSlot(itemtodrop);
    const dropped = slot === undefined ? undefined : this.RemoveItem_Internal(itemtodrop, slot, false);
    if (dropped) {
      this.SetDown(dropped, this.inst.getPosition());
    }
  }
  DropEverything(drop_pos: ContainerPoint = this.inst.getPosition()): void {
    for (let i = 1; i <= this.numslots; i++) {
      this.DropItemBySlot(i, drop_pos);
    }
  }
  IsOpenedBy(doer: object): boolean {
    return this.openlist.has(doer);
  }
  IsOpenedByOthers(doer: object): boolean {
    return this.opencount > (this.IsOpenedBy(doer) ? 1 : 0);
  }
  CanOpen(): boolean {
    return this.openlimit === undefined || this.opencount < this.openlimit;
  }
  GetOpeners(): object[] {
    return [...this.openlist];
  }

  /** The occupied slots' runtime records as they stand, for a holder snapshotted outside a save. */
  GetSnapshot(): ContainerSaveData<TRecord> {
    const slots: ContainerSaveData<TRecord>['slots'] = [];
    this.slots.forEach((slot, index) => {
      const item = slot.getEntity();
      if (item && !item.isRemoved) {
        slots.push({ slotKey: String(index), item: item.snapshot() });
      }
    });
    return { slotCount: this.numslots, slots };
  }

  /** container.lua OnSave: each valid, persisting item's GetSaveRecord under its one-based slot. */
  OnSave(): SlotItemsSave {
    // Each item's GetPersistData settles its components first.
    const items: SlotItemsSave['items'] = {};
    this.slots.forEach((slot, index) => {
      const item = slot.getEntity();
      if (item && !item.isRemoved && (item as { persists?: boolean }).persists !== false) {
        items[String(index + 1)] = item.GetSaveRecord();
      }
    });
    return { items };
  }

  /** container.lua OnLoad: SpawnSaveRecord of each item, then GiveItem(inst, slot). */
  OnLoad(data: Partial<SlotItemsSave>): void {
    this.place(
      Object.entries(data.items ?? {}).map(([slot, record]) => [
        Number(slot),
        () => {
          const inst = SpawnSaveRecord(record);
          // GiveItem's OnPutInInventory takes it out of the scene.
          inst?.RemoveFromScene();
          return inst as TItem | undefined;
        },
      ]),
    );
  }

  /** A held item's runtime snapshot of its contents, as it travels as a stack; `loadItem` makes each one's inst. */
  LoadSnapshot(
    data: { slots?: readonly { slotKey: string; item: TRecord }[] },
    loadItem: (record: TRecord) => TItem,
  ): void {
    this.place(
      (data.slots ?? []).map(({ slotKey, item }) => [
        String(Number(slotKey)) === slotKey ? Number(slotKey) + 1 : Number.NaN,
        () => loadItem(item),
      ]),
    );
  }

  /** Spawns every item before any slot changes, so a failed load leaves the container as it was. */
  private place(entries: readonly (readonly [number, () => TItem | undefined])[]): void {
    for (const [slot] of entries) {
      if (!Number.isSafeInteger(slot) || slot < 1 || slot > this.numslots || this.GetItemInSlot(slot)) {
        throw new RangeError(`Invalid or occupied container slot: ${slot}`);
      }
    }
    const pending: { slot: TSlot; item: TItem }[] = [];
    const seen = new Set(this.GetAllItems());
    try {
      for (const [slotNumber, load] of entries) {
        const item = load();
        if (item === undefined) {
          continue;
        }
        if (item.isRemoved || seen.has(item)) {
          throw new Error('Invalid or duplicate loaded container item');
        }
        seen.add(item);
        pending.push({ slot: this.slots[slotNumber - 1], item });
      }
    } catch (error) {
      for (const { item } of pending) {
        item.destroy();
      }
      throw error;
    }
    batch(() => {
      for (const { slot, item } of pending) {
        slot.setEntity(item);
      }
    });
    // GiveItem's OnPutInInventory(self.inst), once every slot holds its item.
    for (const { item } of pending) {
      item.components.inventoryitem?.OnPutInInventory?.(this.inst);
    }
  }

  flush(): void {
    this.ForEachItem(item => item.flush());
  }

  dispose(): void {
    this.Close();
    for (const slot of this.slots) {
      slot.getEntity()?.destroy();
      slot.setEntity(null);
    }
  }
}

export default Container;
