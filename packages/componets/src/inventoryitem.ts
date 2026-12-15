import type { LuaFn } from './luaFn';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import type { MiniMapEntity } from './minimapentity';
import {
  createMemo,
  createSignal,
  peekWorldContent,
  WorldContentKey,
  type Memo,
  type ReadonlySignal,
} from '../../signals/src';
import type { ComponentUpdates } from './componentUpdates';

export interface ItemPosition {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}
export interface InventoryActor {
  hasTag(tag: string): boolean;
  addTag?(tag: string): void;
  removeTag?(tag: string): void;
  getPosition(): import('three').Vector3;
  PushEvent(name: string, data: unknown): void;
}
/**
 * inventoryitem.owner: the entity holding the inst, whose child it is (owner:AddChild) — the player, a container's inst
 * such as a chest or a worn backpack, or a creature.
 */
export interface ItemHolder {
  /** owner.prefab, which an onputininventoryfn reads (gunpowder.lua OnPutInInv: a mole). */
  readonly prefab?: string;
  hasTag(tag: string): boolean;
  getPosition(): import('three').Vector3;
  PushEvent(name: string, data?: unknown): void;
  /** EntityScript:AddChild / RemoveChild: what the holder holds is its child. */
  AddChild(child: object): void;
  RemoveChild(child: object): void;
  /** The holder's own components; a holder that is itself an item (a backpack) has an inventoryitem. */
  readonly components?: object;
}

/** The holder that is itself held: its inventoryitem, when it has one. */
function heldHolder(owner: ItemHolder): InventoryItem<InventoryItemInstance, ItemHolder, unknown> | undefined {
  const item = owner.components && 'inventoryitem' in owner.components ? owner.components.inventoryitem : undefined;
  return item instanceof InventoryItem ? item : undefined;
}

export interface InventoryItemInstance {
  hasTag(tag: string): boolean;
  PushEvent(name: string, data: unknown): void;
  readonly transform: { readonly position: ReadonlyVector3; setPosition(x: number, y: number, z: number): void };
  readonly MiniMapEntity?: MiniMapEntity;
  readonly isRemoved?: boolean;
  /** The inst's components; DoDropPhysics throws its `inventoryphysics` body. */
  readonly components?: object;
  /** EntityScript:RemoveFromScene / ReturnToScene, for an inst that has a scene. */
  RemoveFromScene?(): void;
  ReturnToScene?(): void;
  /** The inst's sprite json: its skin, and the clip a prefab may derive its inventory image from. */
  readonly sprite: { readonly sprite: ReadonlySignal<InventoryItemSprite> };
  /** inst.inlimbo. */
  readonly inlimbo?: boolean;
  ListenForEvent?(event: string, fn: () => void): () => void;
  DoTaskInTime?(time: number, fn: () => void): unknown;
  /** inventoryitemmoisture:MakeMoistureAtLeast, for an inst with moisture. */
  MakeMoistureAtLeast?(min: number): void;
  /** inventoryitemmoisture:InheritMoisture, for an inst with moisture. */
  InheritMoisture?(moisture: number, iswet: boolean): void;
  setWet?(wet: boolean): boolean;
}

/**
 * The world inventoryitem's landing reaches: StartUpdatingComponent for the landing poll, and ocean_util.lua's
 * ShouldEntitySink and SinkEntity.
 */
export interface InventoryItemLandingWorld<Inst> {
  readonly componentUpdates: ComponentUpdates;
  ShouldEntitySink(inst: Inst, sinks: boolean): boolean;
  SinkEntity(inst: Inst): void;
}

export type InventoryItemOnPickupFn<Inst> = LuaFn<
  [inst: Inst, pickupguy: InventoryActor, src_pos?: ItemPosition],
  boolean | void
>;
export type InventoryItemOnPutInInventoryFn<Inst> = LuaFn<[inst: Inst, owner: ItemHolder]>;
/** inventoryitem.lua ondropfn(inst). */
export type InventoryItemOnDroppedFn<Inst> = LuaFn<[inst: Inst]>;

export interface InventoryImage {
  readonly icon: string;
  readonly atlas: string;
}
/** The prefab's or its skin's name and default inventory image. */
export interface InventoryAppearance extends InventoryImage {
  readonly name: string;
}
export interface InventoryItemSprite {
  readonly skinId?: string;
  readonly clip: { readonly name: string };
}

/**
 * inventoryitem.lua's supported pickup/ownership hooks. `owner` is the holder entity; `slot` is the holder's slot of the
 * inst (inventory/container:GetItemSlot), which the store holding it binds together with the owner.
 */
export class InventoryItem<Instance extends InventoryItemInstance, Owner extends ItemHolder, Slot = never> {
  readonly inst: Instance;
  /** inventoryitem.imagename/atlasname, set by ChangeImageName. */
  private readonly imagename = createSignal<InventoryImage | undefined>(undefined);
  private readonly imageFromSprite = createSignal<
    ((sprite: InventoryItemSprite) => InventoryImage | undefined) | undefined
  >(undefined);
  private readonly defaultAppearance = createSignal<((skinId: string | undefined) => InventoryAppearance) | undefined>(
    undefined,
  );
  private memos?: {
    readonly skinId: Memo<string | undefined>;
    readonly appearance: Memo<InventoryAppearance | undefined>;
    readonly image: Memo<InventoryImage | undefined>;
  };
  ChangeImageName(icon: string, atlas: string): void {
    const previous = this.imagename.value;
    if (previous?.icon !== icon || previous?.atlas !== atlas) {
      this.imagename.set(Object.freeze({ icon, atlas }));
    }
  }
  /**
   * A prefab whose image is a function of its sprite json (heatrock: skin and temperature-range clip). It must
   * return constant objects, so sprite writes that keep the image do not propagate.
   */
  SetImageFromSprite(fn: ((sprite: InventoryItemSprite) => InventoryImage | undefined) | undefined): void {
    this.imageFromSprite.set(fn);
  }
  /** Injected by the inventory: the prefab's or skin's name and default image. Pass a stable function. */
  SetDefaultAppearance(fn: (skinId: string | undefined) => InventoryAppearance): void {
    this.defaultAppearance.set(fn);
  }
  private get derived() {
    if (this.memos) {
      return this.memos;
    }
    const skinId = createMemo(() => this.inst.sprite.sprite.get().skinId);
    const appearance = createMemo(() => this.defaultAppearance.get()?.(skinId.get()));
    const image = createMemo((): InventoryImage | undefined => {
      const fromSprite = this.imageFromSprite.get();
      return (fromSprite && fromSprite(this.inst.sprite.sprite.get())) ?? this.imagename.get() ?? appearance.get();
    });
    return (this.memos = { skinId, appearance, image });
  }
  /** The name for the inst's current skin; undefined until the inventory injects its appearance. */
  get appearance(): ReadonlySignal<InventoryAppearance | undefined> {
    return this.derived.appearance;
  }
  /** replica.inventoryitem:GetImage()/GetAtlas(): the sprite-derived, changed or default image. */
  get image(): ReadonlySignal<InventoryImage | undefined> {
    return this.derived.image;
  }
  dispose(): void {
    this.StopPolling();
    // Disposed memos keep their final value; a removed inst does not derive them again.
    this.memos?.image.dispose();
    this.memos?.appearance.dispose();
    this.memos?.skinId.dispose();
  }
  private ownerValue: Owner | null = null;
  private slotValue: Slot | null = null;
  get owner(): Owner | null {
    return this.ownerValue;
  }
  /** The holder's slot of the inst while it is held; it goes with the owner. */
  get slot(): Slot | null {
    return this.slotValue;
  }
  /**
   * Lua 344-350, OnPutInInventory up to its callbacks: the inst becomes its holder's child, in limbo, at the holder's
   * origin. `slot` is the holder's slot of it. Its holder rebinds it here when only the slot changed.
   */
  SetOwner(owner: Owner, slot: Slot | null = null): void {
    this.slotValue = slot;
    if (this.ownerValue === owner) {
      return;
    }
    // Lua 347: self:SetOwner(owner)
    this.ownerValue = owner;
    if (this.inst.isRemoved) {
      return;
    }
    // Lua 348: owner:AddChild(self.inst)
    owner.AddChild(this.inst);
    // Lua 349: self.inst:RemoveFromScene()
    this.inst.MiniMapEntity?.SetEnabled(false);
    this.inst.RemoveFromScene?.();
    // Lua 350: self.inst.Transform:SetPosition(0,0,0)
    this.inst.transform.setPosition(0, 0, 0);
  }
  /** Lua 365-372. */
  OnRemoved(): void {
    // Lua 366: self.owner
    if (this.ownerValue) {
      // Lua 367: self.owner:RemoveChild(self.inst)
      this.ownerValue.RemoveChild(this.inst);
    }
    // Lua 369: self:ClearOwner()
    this.ownerValue = null;
    this.slotValue = null;
    if (this.inst.isRemoved) {
      return;
    }
    // Lua 370: self.inst:ReturnToScene()
    this.inst.MiniMapEntity?.SetEnabled(true);
    this.inst.ReturnToScene?.();
    // Not ported (Lua 371): ReturnToScene already restarts the brain. self:WakeLivingItem()
  }
  /** inventoryitem:GetGrandOwner(): through a held holder (a worn backpack) to the one that holds it. */
  GetGrandOwner(): ItemHolder | null {
    const owner = this.ownerValue;
    if (!owner) {
      return null;
    }
    const held = heldHolder(owner);
    return held ? held.GetGrandOwner() : owner;
  }
  trappable = true; // Lua 74.
  canbepickedup = true;
  canbepickedupalive = false;
  cangoincontainer = true;
  grabbableoverridetag?: string;
  onpickupfn?: InventoryItemOnPickupFn<Instance>;
  onputininventoryfn?: InventoryItemOnPutInInventoryFn<Instance>;
  ondropfn?: InventoryItemOnDroppedFn<Instance>;

  /** inventoryitem.sinks: the inst sinks in the ocean, not only off the map's passable ground. */
  sinks = false;
  /** inventoryitem.nobounce: a dropped inst is on the ground at once. */
  nobounce = false;
  pushlandedevents = true;
  private is_landed = false;
  /** The constructor's SetLanded(false, true): the inst polls for landing once its world is bound. */
  private pollingForLanding = true;
  private landingWorld?: InventoryItemLandingWorld<Instance>;
  private stopPolling?: () => void;
  private readonly poll = { OnUpdate: () => this.OnUpdate() };

  constructor(inst: Instance) {
    this.inst = inst;
  }

  /**
   * The world's map and component updates, bound once with the inst's world: the constructor's landing poll starts,
   * and its enterlimbo / exitlimbo listeners stop and restart it.
   */
  BindLandingWorld(world: InventoryItemLandingWorld<Instance>): void {
    this.landingWorld = world;
    this.inst.ListenForEvent?.('enterlimbo', () => this.SetLanded(false, false));
    this.inst.ListenForEvent?.('exitlimbo', () => this.SetLanded(false, true));
    this.SetLanded(this.is_landed, this.pollingForLanding);
  }

  get isLanded(): boolean {
    return this.is_landed;
  }

  private moistureEnabled = true;

  /** inventoryitem:EnableMoisture adds or removes the item's moisture tracking. */
  EnableMoisture(enabled: boolean): void {
    this.moistureEnabled = enabled;
    if (!enabled) {
      this.inst.setWet?.(false);
    }
  }

  IsMoistureEnabled(): boolean {
    return this.moistureEnabled;
  }

  /** inventoryitem:MakeMoistureAtLeast(min). */
  MakeMoistureAtLeast(min: number): void {
    if (this.moistureEnabled) {
      this.inst.MakeMoistureAtLeast?.(min);
    }
  }

  /** inventoryitem:InheritMoisture(moisture, iswet). */
  InheritMoisture(moisture: number, iswet: boolean): void {
    if (this.moistureEnabled) {
      this.inst.InheritMoisture?.(moisture, iswet);
    }
  }

  /**
   * inventoryitem:InheritWorldWetnessAtTarget(target): an item made at `target` takes TheWorld.state.wetness / iswet,
   * unless the target is under rain immunity.
   */
  InheritWorldWetnessAtTarget(target: { readonly components?: { readonly rainimmunity?: unknown } }): void {
    if (this.moistureEnabled && target.components?.rainimmunity === undefined) {
      this.InheritMoisture(
        peekWorldContent(WorldContentKey.Wetness) ?? 0,
        peekWorldContent(WorldContentKey.IsWet) ?? false,
      );
    }
  }

  /** inventoryitem:IsHeld(). */
  IsHeld(): boolean {
    return this.ownerValue !== null;
  }

  /**
   * inventoryitem:SetLanded: a falling inst polls each frame until it rests; landing pushes `on_landed` and tries to
   * sink, taking off pushes `on_no_longer_landed`.
   */
  SetLanded(is_landed: boolean, should_poll_for_landing: boolean): void {
    if (!is_landed) {
      if (should_poll_for_landing) {
        this.StartPolling();
      } else {
        this.StopPolling();
      }
      if (this.pushlandedevents && this.is_landed) {
        this.inst.PushEvent('on_no_longer_landed', undefined);
      }
    } else {
      this.StopPolling();
      if (this.pushlandedevents && !this.is_landed) {
        this.inst.PushEvent('on_landed', undefined);
        this.TryToSink();
      }
    }
    this.is_landed = is_landed;
  }

  /** inventoryitem:SetSinks: an inst that has already landed tries to sink at once. */
  SetSinks(should_sink: boolean): void {
    this.sinks = should_sink;
    if (this.is_landed) {
      this.TryToSink();
    }
  }

  /** inventoryitem:ShouldSink. */
  ShouldSink(): boolean {
    return this.landingWorld?.ShouldEntitySink(this.inst, this.sinks) ?? false;
  }

  /** inventoryitem:TryToSink: DoTaskInTime(0, SinkEntity). */
  TryToSink(): void {
    const world = this.landingWorld;
    if (world?.ShouldEntitySink(this.inst, this.sinks)) {
      this.inst.DoTaskInTime?.(0, () => world.SinkEntity(this.inst));
    }
  }

  /** inventoryitem:OnUpdate: the inst has landed once its body is at rest (MakeInventoryPhysics' flight is over). */
  OnUpdate(): void {
    if (this.inst.isRemoved) {
      this.StopPolling();
      return;
    }
    const physics = (this.inst.components as { inventoryphysics?: { readonly flying: boolean } } | undefined)
      ?.inventoryphysics;
    if (!physics?.flying) {
      this.SetLanded(true, false);
    }
  }

  private StartPolling(): void {
    this.pollingForLanding = true;
    if (this.landingWorld && !this.inst.isRemoved) {
      this.stopPolling ??= this.landingWorld.componentUpdates.register(this.poll);
    }
  }

  private StopPolling(): void {
    this.pollingForLanding = false;
    this.stopPolling?.();
    this.stopPolling = undefined;
  }
  CanBePickedUp(doer: InventoryActor): boolean {
    if (this.grabbableoverridetag && doer.hasTag(this.grabbableoverridetag)) {
      return true;
    }
    return this.canbepickedup && (!this.inst.hasTag('spider') || doer.hasTag('spiderwhisperer'));
  }
  SetOnPickupFn(fn: InventoryItemOnPickupFn<Instance> | undefined): void {
    this.onpickupfn = fn;
  }
  SetOnPutInInventoryFn(fn: InventoryItemOnPutInInventoryFn<Instance> | undefined): void {
    this.onputininventoryfn = fn;
  }
  SetOnDroppedFn(fn: InventoryItemOnDroppedFn<Instance> | undefined): void {
    this.ondropfn = fn;
  }
  OnPickup(doer: InventoryActor, source?: ItemPosition): boolean {
    this.SetLanded(false, false);
    this.inst.PushEvent('onpickup', { owner: doer });
    return this.onpickupfn?.(this.inst, doer, source) === true;
  }
  /**
   * inventoryitem.lua OnDropped: OnRemoved returns the inst to the scene where it was put down, DoDropPhysics throws a
   * body in `launch`'s direction, then ondropfn and `ondropped`. An inst without a body lands where it is.
   */
  OnDropped(launch?: import('./inventoryphysics').LootLaunch): void {
    if (this.inst.isRemoved) {
      this.ownerValue = null;
      this.slotValue = null;
      return;
    }
    // Lua 380: where its holder is, for an inst that is still held; its holder put any other down already.
    const at = this.ownerValue?.getPosition();
    // Lua 382: self:OnRemoved()
    this.OnRemoved();
    if (at) {
      this.inst.transform.setPosition(at.x, at.y, at.z);
    }
    // DoDropPhysics: nobounce items are on the ground at once.
    this.SetLanded(this.nobounce, true);
    if (launch) {
      (
        this.inst.components as
          | { inventoryphysics?: { Launch(launch?: import('./inventoryphysics').LootLaunch): void } }
          | undefined
      )?.inventoryphysics?.Launch(launch);
    }
    this.ondropfn?.(this.inst);
    this.inst.PushEvent('ondropped', undefined);
  }
  /** Lua 352-362: the holder has bound the inst with `SetOwner`, which is Lua 347-350. */
  OnPutInInventory(owner: ItemHolder): void {
    // Not ported (Lua 352): RemoveFromScene already stops the brain; held insts' sounds are not killed here.
    // self:HibernateLivingItem()
    // Lua 353: self.onputininventoryfn
    if (this.onputininventoryfn) {
      // Lua 354: self.onputininventoryfn(self.inst, owner)
      this.onputininventoryfn(this.inst, owner);
    }
    // Lua 356: self.inst:PushEvent("onputininventory", owner)
    this.inst.PushEvent('onputininventory', owner);
    // Not ported (Lua 358-362): nothing listens for it yet.
    // for _, item in pairs(self.inst.components.container.slots) do item:PushEvent("onownerputininventory", owner) end
  }
}
