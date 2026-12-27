import type { HeldEntityRecord, SlotItemsSave } from '../../prefab/src/saveRecord';
import type { ItemPosition } from './inventoryitem';

/** The bundling container's container component, as bundler.lua uses it. */
export interface BundlingContainer<Item> {
  Open(doer: object): void;
  Close(doer?: object): void;
  IsOpenedBy(doer: object): boolean;
  IsEmpty(): boolean;
  GetNumSlots(): number;
  GetItemInSlot(slot: number): Item | null;
  OnSave(): SlotItemsSave;
  OnLoad(data: Partial<SlotItemsSave>): void;
}

/** SpawnPrefab(bundlemaker.bundlingprefab): the entity whose container holds what is being wrapped. */
export interface BundlingInst<Item> {
  readonly prefab: string;
  persists: boolean;
  readonly components: { readonly container?: BundlingContainer<Item> };
  remove(): unknown;
}

/** The item bundling starts from: its prefab, skin and bundlemaker. */
export interface BundlerItem {
  readonly prefab: string;
  /** inst.skinname. */
  readonly skinId?: string;
  readonly components: {
    readonly bundlemaker?: {
      readonly bundlingprefab?: string;
      readonly bundledprefab?: string;
      readonly bundledskinname?: string;
      readonly bundledskin_id?: string;
      OnStartBundling(doer: never): void;
    };
  };
}

/** SpawnPrefab(self.wrappedprefab, ...): the bundle, whose unwrappable takes the items. */
export interface BundlerWrapped<Item> {
  readonly components: {
    readonly unwrappable?: { WrapItems(items: readonly Item[], doer?: never): void };
  };
  remove(): unknown;
}

/**
 * The bundler's owner: its stategraph, which the component reads and moves, and its inventory. A player always has an
 * inventory, so the drop branches for an owner without one (the hermit crab's) are not ported.
 */
export interface BundlerInst<Item> {
  readonly sg: {
    /** inst.sg.currentstate.name. */
    readonly stateName: string | undefined;
    readonly statemem: { bundling?: boolean };
    goToState(name: 'bundling' | 'bundle_pst'): void;
  };
  readonly components: {
    readonly inventory: {
      /** inventory:GiveItem(item, nil, pos). */
      GiveItem(item: Item, source?: ItemPosition): boolean;
    };
  };
  /** inst:GetPosition(). */
  getPosition(): ItemPosition;
}

/** What bundler.lua reaches through the engine: SpawnPrefab, SetParent and the container's RemoveItemBySlot. */
export interface BundlerWorld<Item, Bundling extends BundlingInst<Item>, Wrapped extends BundlerWrapped<Item>> {
  /** SpawnPrefab(prefab) of the bundling container; entity:SetParent(self.inst.entity) follows. */
  spawnBundlingInst(prefab: string): Bundling | undefined;
  /** self.bundlinginst.entity:SetParent(self.inst.entity). */
  setParent(bundlinginst: Bundling): void;
  /** SpawnPrefab(prefab, skinname, skin_id) of an item. */
  spawnItem(prefab: string, skinname: string | undefined, skin_id: string | undefined): Item | undefined;
  /** SpawnPrefab(self.wrappedprefab, self.wrappedskinname, self.wrappedskin_id). */
  spawnWrapped(prefab: string, skinname: string | undefined, skin_id: string | undefined): Wrapped | undefined;
  /** container:RemoveItemBySlot(slot) of the bundling container. */
  removeItemBySlot(bundlinginst: Bundling, slot: number): Item | null;
}

/** bundler.lua OnSave: the item bundling started from, what it makes, and the bundling container's record. */
export interface BundlerSave {
  item?: string;
  wrapped?: string;
  wrappedskinname?: string;
  wrappedskin_id?: string;
  /** self.bundlinginst:GetSaveRecord(): the container's prefab and its items by slot. */
  bundling?: { prefab: string; data: { container: SlotItemsSave } };
}

// Not ported (Lua 50-58): DropItem is reached only by an owner without an inventory; every ported bundler is a player's.
// /** Lua 50-58. */
// function DropItem(inst: unknown, item: unknown): void {
//   // Lua 51-57: inventoryitem:DoDropPhysics, else Physics:Teleport, else Transform:SetPosition at inst.
// }

/**
 * Lua 1-6: components/bundler.lua `Bundler`, from `pnpm extract:lua --scaffold components/bundler.lua`: the player's
 * bundling session, from a bundlemaker item through the bundling container to the wrapped bundle.
 */
export class Bundler<
  Item extends HeldEntityRecordSource,
  Bundling extends BundlingInst<Item> = BundlingInst<Item>,
  Wrapped extends BundlerWrapped<Item> = BundlerWrapped<Item>,
> {
  readonly inst: BundlerInst<Item>;
  bundlinginst?: Bundling;
  itemprefab?: string;
  itemskinname?: string;
  wrappedprefab?: string;
  wrappedskinname?: string;
  wrappedskin_id?: string;
  private readonly world: BundlerWorld<Item, Bundling, Wrapped>;

  constructor(inst: BundlerInst<Item>, world: BundlerWorld<Item, Bundling, Wrapped>) {
    // Lua 2: self.inst = inst
    this.inst = inst;
    this.world = world;
  }

  /** Lua 8-12. */
  CanStartBundling(): boolean {
    return this.inst.sg.stateName === 'bundle' && this.bundlinginst === undefined && this.itemprefab === undefined;
  }

  /** Lua 14-18. */
  IsBundling(bundlinginst: object | undefined): boolean {
    return bundlinginst !== undefined && this.bundlinginst === bundlinginst && this.inst.sg.stateName === 'bundling';
  }

  /** Lua 20-48. */
  StartBundling(item: BundlerItem | undefined): boolean | undefined {
    const bundlemaker = item?.components.bundlemaker;
    if (
      item !== undefined &&
      bundlemaker !== undefined &&
      bundlemaker.bundlingprefab !== undefined &&
      bundlemaker.bundledprefab !== undefined
    ) {
      this.StopBundling();
      this.bundlinginst = this.world.spawnBundlingInst(bundlemaker.bundlingprefab);
      if (this.bundlinginst !== undefined) {
        const container = this.bundlinginst.components.container;
        if (container !== undefined) {
          container.Open(this.inst);
          if (container.IsOpenedBy(this.inst)) {
            this.world.setParent(this.bundlinginst);
            this.bundlinginst.persists = false;
            this.itemprefab = item.prefab;
            this.itemskinname = item.skinId;
            this.wrappedprefab = bundlemaker.bundledprefab;
            this.wrappedskinname = bundlemaker.bundledskinname;
            this.wrappedskin_id = bundlemaker.bundledskin_id;
            bundlemaker.OnStartBundling(this.inst as never);
            this.inst.sg.statemem.bundling = true;
            this.inst.sg.goToState('bundling');
            return true;
          }
        }
        this.bundlinginst.remove();
        this.bundlinginst = undefined;
      }
    }
    return undefined;
  }

  /** Lua 60-94. */
  StopBundling(): void {
    if (this.bundlinginst !== undefined) {
      const container = this.bundlinginst.components.container;
      if (container !== undefined) {
        // Not ported (Lua 73-74): container:DropEverything() for an owner without an inventory.
        const pos = this.inst.getPosition();
        for (let i = 1; i <= container.GetNumSlots(); i++) {
          const item = this.world.removeItemBySlot(this.bundlinginst, i);
          if (item !== null) {
            // Lua 68-69: item.prevcontainer = nil; item.prevslot = nil. No previous slot is remembered here.
            this.inst.components.inventory.GiveItem(item, pos);
          }
        }
      }
      this.bundlinginst.remove();
      this.bundlinginst = undefined;
    }
    if (this.itemprefab !== undefined) {
      const item = this.world.spawnItem(this.itemprefab, this.itemskinname, this.wrappedskin_id);
      if (item !== undefined) {
        // Not ported (Lua 85-86): DropItem for an owner without an inventory.
        this.inst.components.inventory.GiveItem(item, this.inst.getPosition());
      }
      this.itemprefab = undefined;
      this.wrappedprefab = undefined;
      this.wrappedskinname = undefined;
      this.wrappedskin_id = undefined;
    }
  }

  /** Lua 96-107. */
  FinishBundling(): boolean | undefined {
    const container = this.bundlinginst?.components.container;
    if (
      container !== undefined &&
      !container.IsEmpty() &&
      this.wrappedprefab !== undefined &&
      this.inst.sg.stateName === 'bundling'
    ) {
      container.Close();
      this.inst.sg.statemem.bundling = true;
      this.inst.sg.goToState('bundle_pst');
      return true;
    }
    return undefined;
  }

  /** Lua 109-141. */
  OnFinishBundling(): void {
    const container = this.bundlinginst?.components.container;
    if (container !== undefined && !container.IsEmpty() && this.wrappedprefab !== undefined) {
      const wrapped = this.world.spawnWrapped(this.wrappedprefab, this.wrappedskinname, this.wrappedskin_id);
      if (wrapped !== undefined) {
        if (wrapped.components.unwrappable !== undefined) {
          const items: Item[] = [];
          for (let i = 1; i <= container.GetNumSlots(); i++) {
            const item = container.GetItemInSlot(i);
            if (item !== null) {
              items.push(item);
            }
          }
          wrapped.components.unwrappable.WrapItems(items, this.inst as never);
          this.bundlinginst!.remove();
          this.bundlinginst = undefined;
          this.itemprefab = undefined;
          this.wrappedprefab = undefined;
          this.wrappedskinname = undefined;
          this.wrappedskin_id = undefined;
          // Not ported (Lua 133-134): DropItem for an owner without an inventory.
          this.inst.components.inventory.GiveItem(wrapped as unknown as Item, this.inst.getPosition());
        } else {
          wrapped.remove();
        }
      }
    }
  }

  /** Lua 143-157. */
  OnSave(): BundlerSave | undefined {
    const data: BundlerSave = {
      ...(this.itemprefab === undefined ? {} : { item: this.itemprefab }),
      ...(this.wrappedprefab === undefined ? {} : { wrapped: this.wrappedprefab }),
      ...(this.wrappedskinname === undefined ? {} : { wrappedskinname: this.wrappedskinname }),
      ...(this.wrappedskin_id === undefined ? {} : { wrappedskin_id: this.wrappedskin_id }),
    };
    const container = this.bundlinginst?.components.container;
    if (this.bundlinginst !== undefined && container !== undefined && !container.IsEmpty()) {
      data.bundling = { prefab: this.bundlinginst.prefab, data: { container: container.OnSave() } };
    }
    return Object.keys(data).length > 0 ? data : undefined;
  }

  /** Lua 159-189. */
  OnLoad(data: BundlerSave): void {
    if (data.item !== undefined || data.bundling !== undefined) {
      const currentitem = this.itemprefab;
      const currentwrapped = this.wrappedprefab;
      const currentskinname = this.wrappedskinname;
      const currentskin_id = this.wrappedskin_id;
      const currentbundling = this.bundlinginst;

      this.itemprefab = data.item;
      this.wrappedprefab = data.wrapped;
      this.wrappedskinname = data.wrappedskinname;
      this.wrappedskin_id = data.wrappedskin_id;

      if (data.bundling !== undefined) {
        // Lua 173: SpawnSaveRecord(data.bundling): SpawnPrefab of the record's prefab, then its container's OnLoad.
        this.bundlinginst = this.world.spawnBundlingInst(data.bundling.prefab);
        if (this.bundlinginst !== undefined) {
          this.bundlinginst.components.container?.OnLoad(data.bundling.data.container);
          this.world.setParent(this.bundlinginst);
          this.bundlinginst.persists = false;
        }
      }

      if (currentitem !== undefined || currentbundling !== undefined) {
        this.StopBundling();
        this.itemprefab = currentitem;
        this.wrappedprefab = currentwrapped;
        this.wrappedskinname = currentskinname;
        this.wrappedskin_id = currentskin_id;
        this.bundlinginst = currentbundling;
      }
    }
  }

  /** Lua 191-192: Bundler.OnRemoveFromEntity = Bundler.StopBundling; Bundler.OnRemoveEntity = Bundler.StopBundling. */
  OnRemoveFromEntity(): void {
    this.StopBundling();
  }
}

/** An item whose save record WrapItems and the container keep. */
export interface HeldEntityRecordSource {
  GetSaveRecord(): HeldEntityRecord;
}
