import { ItemEntity, ItemEntityRegistry, type ItemOwner } from './entity';
import { planCraft } from './craft';
import { Vector3 } from 'three';
import {
  batch,
  createEquipmentExistenceState,
  createSignal,
  readonlySignal,
  type Equipment,
  type EquipmentSlot,
  type HandEquipment,
  type HeadEquipment,
  type BodyEquipment,
  type ReadonlySignal,
  type Signal,
} from '@dontstarve-web/signals';
import type { PlayerInventorySave } from '../../prefab/src/saveRecord';
import {
  inventorySlotAddress,
  PLAYER_INVENTORY_CONTAINER_ID,
  EQUIPMENT_KINDS,
  equipmentSlotAddress,
  cursorSlotAddress,
  PLAYER_CURSOR_CONTAINER_ID,
  backpackContainerId,
  backpackSlotAddress,
  isBackpackContainerId,
  PLAYER_EQUIPMENT_CONTAINER_ID,
  BACKPACK_SLOT_COUNT,
} from './addresses';
import { InventorySlot, StorageSlot, stackableMaxSize, type ItemSlot } from './slots';
import { PreparedFoodSlot } from './preparedFoodSlot';
import type { Container, ContainerInst } from '../../componets/src/container';
import type { InventoryAppearance } from '../../componets/src/inventoryitem';
import type {
  EquipmentKind,
  InventoryItemSpec,
  InventoryListener,
  InventoryReceiveListener,
  InventoryMaterialSummary,
  InventoryRecipeDefinition,
  InventorySkinSpec,
  InventorySlotDelta,
  InventoryStack,
  SlotRegistration,
  SlotAddress,
  InventoryState,
} from './types';

export interface EquipmentExistenceStates {
  handEquipmentExistenceState?: Signal<HandEquipment | null>;
  headEquipmentExistenceState?: Signal<HeadEquipment | null>;
  bodyEquipmentExistenceState?: Signal<BodyEquipment | null>;
}

export type ActiveItemPlacement = { readonly kind: 'transfer'; readonly amount: number } | { readonly kind: 'swap' };

function changedEquipmentKinds(addresses: readonly SlotAddress[]): EquipmentKind[] {
  return EQUIPMENT_KINDS.filter(kind =>
    addresses.some(address => addressKey(address) === addressKey(equipmentSlotAddress(kind))),
  );
}

type RegisteredItemSlot = SlotRegistration<ItemSlot>;
type RegisteredInventorySlot = SlotRegistration<InventorySlot>;

function addressKey(address: SlotAddress): string {
  return `${address.containerId}\n${address.slotKey}`;
}

function cloneAddress(address: SlotAddress): SlotAddress {
  return { ...address };
}

function isSameStack(stack: InventoryStack, itemId: string, skinId?: string): boolean {
  return stack.itemId === itemId && stack.skinId === skinId;
}

function stacksEqual(left: InventoryStack | null, right: InventoryStack | null): boolean {
  return left === null
    ? right === null
    : right !== null &&
        left.itemId === right.itemId &&
        left.skinId === right.skinId &&
        left.variant === right.variant &&
        left.remainingUses === right.remainingUses &&
        left.remainingFuel === right.remainingFuel &&
        left.freshnessPercent === right.freshnessPercent &&
        left.wet === right.wet &&
        left.phonographRecord === right.phonographRecord &&
        left.temperature?.current === right.temperature?.current &&
        left.armor?.condition === right.armor?.condition &&
        left.highTemp === right.highTemp &&
        left.lowTemp === right.lowTemp &&
        left.count === right.count;
}

/** inventory.lua's EQUIPSLOTS names, which the player's save keys its equip records by. */
const LUA_EQUIP_SLOTS: Readonly<Record<EquipmentKind, string>> = { hand: 'hands', body: 'body', head: 'head' };

/** The restored insts and everything their containers and inventories hold. */
function heldTree(entities: readonly ItemEntity[]): Set<ItemEntity> {
  const tree = new Set<ItemEntity>();
  const visit = (entity: ItemEntity) => {
    if (tree.has(entity)) {
      return;
    }
    tree.add(entity);
    for (const slot of entity.components.container?.slots ?? []) {
      const child = slot.getEntity();
      if (child) {
        visit(child);
      }
    }
    for (const child of entity.components.inventory?.GetItems() ?? []) {
      visit(child);
    }
  };
  entities.forEach(visit);
  return tree;
}

/** inventory.inst: the actor whose inventory it is, and the parent of what it holds. */
export type InventoryHolder = import('../../componets/src/inventoryitem').InventoryActor &
  ItemOwner & {
    /** inst.HUD, while a front end shows the owner. */
    readonly HUD?: {
      readonly controls?: { HideCraftingAndInventory(): void; ShowCraftingAndInventory(): void };
    };
  };

/**
 * inventory.lua CanTakeItemInSlot: no item slot takes an inst with cangoincontainer off, such as a giant veggie. This
 * port lets a backpack or another container item ride in a pocket, so those are excepted.
 */
function slotsRefuse(item: ItemEntity): boolean {
  const { inventoryitem, container } = item.components;
  return !inventoryitem.cangoincontainer && container === undefined && item.prefab !== 'backpack';
}

export class InventoryStore {
  /** inventory.lua opencontainers: the inst of each container this inventory's owner has open. */
  readonly opencontainers = new Set<ContainerInst>();
  private activeItemPrevSlot?: SlotAddress;
  /** Until bindActor the store has no inst, and what it holds has no parent. */
  private actor: InventoryHolder = {
    hasTag: tag => tag === 'player',
    getPosition: () => new Vector3(),
    PushEvent() {},
    AddChild() {},
    RemoveChild() {},
  };
  private readonly receipts = new Set<
    (received: readonly InventorySlotDelta[], source?: import('../../componets/src/inventoryitem').ItemPosition) => void
  >();

  /** The inventory's inst (inventory.inst): the owner of the items in its own slots, including those it already holds. */
  bindActor(actor: InventoryHolder): void {
    this.actor = actor;
    this.bindOwners();
  }
  configureItem(entity: ItemEntity): void {
    entity.configure(this.requireItemSpec(entity.prefab));
    entity.components.inventoryitem.SetDefaultAppearance(this.defaultAppearance(entity.prefab));
  }
  /**
   * How many `itemId` one stack in `slot` holds: stackable.maxsize of the stack there, else of the `item` going in, else the
   * spec of an item that is still to be made, within what the slot itself allows.
   */
  private stackLimit(slot: ItemSlot, itemId: string, item?: ItemEntity): number {
    const limit = stackableMaxSize(itemId, slot.getEntity(), item) ?? this.requireItemSpec(itemId).maxStack;
    return Math.min(limit, slot.maxStack?.(itemId, item) ?? limit);
  }
  /**
   * stackable.lua OnLoad and a move of the whole inst keep a stack above its maxsize, also one saved before its limit was
   * lowered. Equipment and cook pot slots keep their limit.
   */
  private loadLimit(slot: ItemSlot | undefined, itemId: string): number {
    return !slot || slot instanceof InventorySlot || slot instanceof StorageSlot
      ? Infinity
      : this.stackLimit(slot, itemId);
  }
  private readonly appearances = new Map<string, (skinId: string | undefined) => InventoryAppearance>();
  /** One stable resolver per prefab, so reconfiguring an item does not change its tile. */
  private defaultAppearance(itemId: string): (skinId: string | undefined) => InventoryAppearance {
    let resolve = this.appearances.get(itemId);
    if (!resolve) {
      resolve = skinId => {
        const { name, icon, atlas } = this.getItemSpec(itemId, skinId);
        return Object.freeze({ name, icon, atlas: atlas ?? 'images/inventoryimages.xml' });
      };
      this.appearances.set(itemId, resolve);
    }
    return resolve;
  }
  subscribeReceived(
    listener: (
      received: readonly InventorySlotDelta[],
      source?: import('../../componets/src/inventoryitem').ItemPosition,
    ) => void,
  ): () => void {
    this.receipts.add(listener);
    return () => {
      this.receipts.delete(listener);
    };
  }
  GetNumSlots(): number {
    return this.inventorySlots().length;
  }
  GetActiveItem(): ItemEntity | null {
    return this.getEntity(cursorSlotAddress());
  }
  /** inventory.lua CanAccessItem: the original inst is still in a slot accessible through this inventory. */
  CanAccessItem(item: ItemEntity): boolean {
    const held = item.components.inventoryitem?.slot;
    return !item.isRemoved && !!held && this.getEntity(held.address) === item;
  }
  /** Lua 1390-1403: extract splits a partial stack or detaches the original inst for a whole stack. */
  RemoveItem(item: ItemEntity, count = 1): ItemEntity | null {
    return this.CanAccessItem(item) ? this.extract(item.components.inventoryitem.slot!.address, count, item) : null;
  }
  /** inventory.lua ConsumeByName: item slots, active item, then the equipped overflow container. */
  ConsumeByName(prefab: string, amount = 1): void {
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      return;
    }
    const slots = [
      ...this.inventorySlots(),
      ...this.registrations.filter(({ address }) => address.containerId === PLAYER_CURSOR_CONTAINER_ID),
      ...this.registrations.filter(
        ({ address }) => isBackpackContainerId(address.containerId) && this.accessibleBackpackAddress(address),
      ),
    ];
    for (const { address, slot } of slots) {
      const item = slot.getEntity();
      if (!item || item.prefab !== prefab) {
        continue;
      }
      const count = Math.min(amount, item.components.stackable.stacksize);
      const consumed = this.extract(address, count, item);
      if (consumed) {
        consumed.remove();
        amount -= count;
      }
      if (amount <= 0) {
        return;
      }
    }
  }
  GetEquippedItem(kind: EquipmentKind): ItemEntity | null {
    return this.getEntity(equipmentSlotAddress(kind));
  }
  IsInsulated(): boolean {
    return EQUIPMENT_KINDS.some(kind => this.GetEquippedItem(kind)?.components.equippable?.IsInsulated());
  }
  /** inventory.lua noheavylifting: the owner cannot wear a heavy item. */
  noheavylifting = false;
  /**
   * inventory.lua IsHeavyLifting: `heavylifting`, which Equip sets from the body item's `heavy` tag and Unequip clears,
   * both before the owner hears `equip` / `unequip`.
   */
  IsHeavyLifting(): boolean {
    return this.equipped.get('body')?.hasTag('heavy') === true;
  }
  /**
   * inventory.lua ApplyDamage: the best equipped absorption protects the wearer; every armor shares the absorbed damage by
   * its absorption and loses that much condition. resistance, damagetyperesist and special damage are not ported.
   */
  ApplyDamage(damage: number): number {
    const absorbers = new Map<import('../../componets/src/armor').Armor, number>();
    for (const kind of EQUIPMENT_KINDS) {
      const armor = this.GetEquippedItem(kind)?.components.armor;
      const absorption = armor?.GetAbsorption();
      if (armor && absorption !== undefined) {
        absorbers.set(armor, absorption);
      }
    }
    let absorbedPercent = 0,
      totalAbsorption = 0;
    for (const amount of absorbers.values()) {
      absorbedPercent = Math.max(amount, absorbedPercent);
      totalAbsorption += amount;
    }
    const absorbed = damage * absorbedPercent;
    if (totalAbsorption > 0) {
      for (const [armor, amount] of absorbers) {
        armor.TakeDamage((absorbed * amount) / totalAbsorption);
      }
    }
    return damage - absorbed;
  }

  /** GetGrandOwner is the actor: a main slot, the active item, an equipped slot or the equipped overflow container. */
  isHeldByActor(address: SlotAddress): boolean {
    const { containerId } = address,
      backpack = this.GetEquippedItem('body');
    return (
      containerId === PLAYER_INVENTORY_CONTAINER_ID ||
      containerId === PLAYER_CURSOR_CONTAINER_ID ||
      containerId === PLAYER_EQUIPMENT_CONTAINER_ID ||
      (!!backpack?.components.container && containerId === backpackContainerId(backpack.id))
    );
  }
  /** inventory.lua IsWearingArmor: an equipped item has armor. */
  IsWearingArmor(): boolean {
    return EQUIPMENT_KINDS.some(kind => this.GetEquippedItem(kind)?.components.armor !== undefined);
  }
  /** inventory.lua ArmorHasTag: an equipped item with armor has the tag. */
  ArmorHasTag(tag: string): boolean {
    return EQUIPMENT_KINDS.some(kind => {
      const item = this.GetEquippedItem(kind);
      return item?.components.armor !== undefined && item.hasTag(tag);
    });
  }
  /** inventory.lua 2714-2734 GetWaterproofness: the equipped items' waterproofer effectiveness together. */
  GetWaterproofness(): number {
    // Not ported (Lua 2715-2717): moisture:GetWaterproofInventory(), a deprecated flag.
    //   if self.inst.components.moisture ~= nil and self.inst.components.moisture:GetWaterproofInventory() then
    //       return 1
    //   end
    // Lua 2719: local waterproofness = 0
    let waterproofness = 0;
    // Not ported (Lua 2721-2725): the `slot` argument, which no ported caller passes.
    //   if slot then
    //       local item = self:GetItemInSlot(slot)
    //       if item and item.components.waterproofer then
    //           waterproofness = waterproofness + item.components.waterproofer:GetEffectiveness()
    //       end
    // Lua 2727: pairs(self.equipslots)
    for (const kind of EQUIPMENT_KINDS) {
      // Lua 2728-2729
      waterproofness += this.GetEquippedItem(kind)?.components.waterproofer?.GetEffectiveness() ?? 0;
    }
    // Lua 2733: return waterproofness
    return waterproofness;
  }
  /** inventory.lua GetOverflowContainer: the container of the item worn on the body. */
  GetOverflowContainer(): ItemEntity['components']['container'] {
    return this.GetEquippedItem('body')?.components.container;
  }
  /** inventory.lua EquipHasTag checks only equipped items. */
  EquipHasTag(tag: string): boolean {
    return EQUIPMENT_KINDS.some(kind => this.GetEquippedItem(kind)?.hasTag(tag));
  }
  /** inventory.lua Has: main slots, active item and the equipped overflow container. */
  Has(prefab: string, amount = 1): boolean {
    let count = 0;
    const backpack = this.GetEquippedItem('body');
    const overflowId = backpack?.components.container ? backpackContainerId(backpack.id) : undefined;
    for (const { address, slot } of this.registrations) {
      if (
        address.containerId !== PLAYER_INVENTORY_CONTAINER_ID &&
        address.containerId !== PLAYER_CURSOR_CONTAINER_ID &&
        address.containerId !== overflowId
      ) {
        continue;
      }
      const entity = slot.getEntity();
      if (entity?.prefab === prefab) {
        count += entity.components.stackable.stacksize;
      }
    }
    return count >= amount;
  }
  Unequip(kind: EquipmentKind): ItemEntity | null {
    const entity = this.GetEquippedItem(kind);
    return entity ? this.extract(equipmentSlotAddress(kind), entity.components.stackable.stacksize, entity) : null;
  }
  /** inventory.lua HasItemWithTag (Lua 1572-1605): item slots, the active item and the equipped overflow container. */
  HasItemWithTag(tag: string, amount = 1): boolean {
    let count = 0;
    for (const { address, slot } of this.registrations) {
      if (address.containerId === PLAYER_EQUIPMENT_CONTAINER_ID || !this.isHeldByActor(address)) {
        continue;
      }
      const item = slot.getEntity();
      if (item?.hasTag(tag)) {
        count += item.components.stackable.stacksize;
      }
    }
    return count >= amount;
  }
  /** inventory.lua FindItem: item slots and the equipped backpack, never equipment or the cursor. */
  FindItem(test: (item: ItemEntity) => boolean): ItemEntity | null {
    for (const { address, slot } of this.registrations) {
      if (address.containerId === PLAYER_EQUIPMENT_CONTAINER_ID || address.containerId === PLAYER_CURSOR_CONTAINER_ID) {
        continue;
      }
      const entity = slot.getEntity();
      if (entity && !entity.isRemoved && test(entity)) {
        return entity;
      }
    }
    return null;
  }
  /** inventory.lua Equip of an item that currently sits in an inventory slot. */
  EquipFromInventory(entity: ItemEntity): boolean {
    const held = entity.components.inventoryitem.slot;
    if (
      !held ||
      !entity.components.equippable ||
      entity.components.equippable.IsRestricted(this.actor) ||
      this.GetEquippedItem(entity.components.equippable.equipslot)
    ) {
      return false;
    }
    // inventory.lua Equip: RemoveFromOwner(equippable.equipstack).
    const count = entity.components.equippable.equipstack ? entity.components.stackable.stacksize : 1;
    const taken = this.extract(held.address, count, entity);
    if (!taken) {
      return false;
    }
    if (this.Equip(taken)) {
      return true;
    }
    this.receive(taken);
    return false;
  }
  Equip(entity: ItemEntity): boolean {
    this.configureItem(entity);
    const kind = entity.components.equippable?.equipslot;
    if (!kind || entity.isRemoved || entity.components.inventoryitem.owner || this.GetEquippedItem(kind)) {
      return false;
    }
    // Lua 1270
    if (entity.components.equippable!.IsRestricted(this.actor)) {
      return false;
    }
    // Lua 1271
    if (this.noheavylifting && entity.hasTag('heavy')) {
      return false;
    }
    // inventory.lua Equip's heavy lifting: a hand item drops the heavy body item, and a heavy body item puts the hand
    // item away, or drops one that cannot go in a container.
    if (kind === 'hand') {
      const heavyitem = this.GetEquippedItem('body');
      if (heavyitem?.hasTag('heavy')) {
        this.DropItem(heavyitem, true, true);
      }
    } else if (kind === 'body' && entity.hasTag('heavy')) {
      const handitem = this.GetEquippedItem('hand');
      if (handitem) {
        if (handitem.components.inventoryitem.cangoincontainer) {
          const unequipped = this.Unequip('hand');
          if (unequipped) {
            this.GiveItem(unequipped);
          }
        } else {
          this.DropItem(handitem, true, true);
        }
      }
    }
    this.entities.adopt(entity);
    const state = entity.snapshot(),
      slot = equipmentSlotAddress(kind);
    const spec = this.requireItemSpec(entity.prefab),
      registration = this.registrationByAddress.get(addressKey(slot));
    if (
      !registration ||
      (state.count !== 1 && !entity.components.equippable?.equipstack) ||
      !registration.slot.accepts(spec, entity.prefab, entity) ||
      !this.validUses(state, spec) ||
      !this.validRecord(state)
    ) {
      return false;
    }
    const next = this.snapshot();
    next.set(addressKey(slot), state);
    this.commit(next);
    entity.components.inventoryitem.OnPutInInventory(this.actor);
    this.notify([slot], [kind]);
    for (const listener of this.receipts) {
      listener([{ ...state, slot, delta: state.count }]);
    }
    return true;
  }
  /**
   * inventory.lua DropItem: the whole stack or one of it, where the actor stands or at `pos`. Returns the inst that was
   * dropped. `speedmult` is OnDropped's. Not ported: islockedinslot, and the `dropitem` event, which nothing hears.
   */
  DropItem(
    item: ItemEntity,
    wholestack?: boolean,
    randomdir?: boolean,
    pos?: import('../../componets/src/inventoryitem').ItemPosition,
    speedmult?: number,
  ): ItemEntity | undefined {
    const held = item.components.inventoryitem.slot;
    // inventoryitem:RemoveFromOwner(wholestack) or item: an item nothing holds drops as it is.
    const dropped = held
      ? this.extract(held.address, wholestack ? item.components.stackable.stacksize : 1, item)
      : item;
    if (!dropped) {
      return undefined;
    }
    const position = pos ?? this.actor.getPosition();
    dropped.transform.setPosition(position.x, 0, position.z);
    dropped.MiniMapEntity?.tileTracker.sync();
    dropped.components.inventoryitem.OnDropped(randomdir, speedmult);
    return dropped;
  }
  /**
   * inventory.lua DropEverything(ondeath): the cursor item, every item slot, then every equipped item,
   * each as a whole stack and thrown in a random direction (DropItem(item, true, true) → OnDropped(randomdir)). A death
   * leaves the owner its keepondeath items. Backpack contents stay inside the dropped backpack.
   */
  DropEverything(ondeath = false): void {
    const owned = (containerId: string) =>
      this.registrations
        .filter(({ address }) => address.containerId === containerId)
        .map(({ slot }) => slot.getEntity());
    const items = [
      ...owned(PLAYER_CURSOR_CONTAINER_ID),
      ...owned(PLAYER_INVENTORY_CONTAINER_ID),
      ...owned(PLAYER_EQUIPMENT_CONTAINER_ID),
    ];
    for (const entity of items) {
      if (entity && !entity.isRemoved && !(ondeath && entity.components.inventoryitem.keepondeath)) {
        this.DropItem(entity, true, true);
      }
    }
  }
  /** inventory.lua DropEquipped. Not ported: keepPreventUnequipping, as no equippable prevents its unequipping. */
  DropEquipped(keepBackpack?: boolean): void {
    for (const { address, slot } of this.registrations) {
      const v = address.containerId === PLAYER_EQUIPMENT_CONTAINER_ID ? slot.getEntity() : undefined;
      if (v && !v.isRemoved && !(keepBackpack && v.hasTag('backpack'))) {
        this.DropItem(v, true, true);
      }
    }
  }
  /** Calls the pickup hook, allocates slots and drops leftovers; a full inventory still handles the item. */
  GiveItem(entity: ItemEntity, source?: import('../../componets/src/inventoryitem').ItemPosition): boolean {
    if (entity.isRemoved || entity.components.inventoryitem.owner) {
      return false;
    }
    entity.flush();
    if (entity.isRemoved) {
      return false;
    }
    this.configureItem(entity);
    if (entity.components.inventoryitem.OnPickup(this.actor, source)) {
      return true;
    }
    if (entity.isRemoved) {
      return true;
    }
    return this.giveToSlots(entity, this.receptionSlots(), source);
  }

  /** inventory.lua CanAcceptCount, Lua 912-1010. Count the same receiving slots as GiveItem, including overflow. */
  CanAcceptCount(item: ItemEntity): number {
    return this.acceptCount(item.snapshot(false), this.receptionSlots(), item);
  }

  private acceptCount(state: InventoryStack, slots: readonly RegisteredItemSlot[], item: ItemEntity): number {
    if (slotsRefuse(item)) {
      return 0;
    }
    const capacity = slots.reduce((total, { slot }) => {
      const stack = slot.get();
      return (
        total +
        (!stack || isSameStack(stack, state.itemId, state.skinId)
          ? Math.max(0, this.stackLimit(slot, state.itemId, item) - (stack?.count ?? 0))
          : 0)
      );
    }, 0);
    return Math.min(state.count, capacity);
  }

  private giveToSlots(
    entity: ItemEntity,
    slots: readonly RegisteredItemSlot[],
    source?: import('../../componets/src/inventoryitem').ItemPosition,
    dropPosition?: import('../../componets/src/inventoryitem').ItemPosition,
  ): boolean {
    const state = entity.snapshot(),
      count = this.acceptCount(state, slots, entity);
    if (count === 0) {
      // SetActiveItem's DropItem(item, true, true) throws what no slot takes in a random direction.
      this.DropItem(entity, true, slotsRefuse(entity) || undefined, dropPosition);
      return true;
    }
    const incoming = count === state.count ? entity : this.entities.create({ ...state, entityId: undefined, count });
    const received = this.receiveToSlots(incoming, slots, allocations => {
      const slot = allocations[0]?.slot;
      if (source && slot) {
        this.actor.PushEvent('gotnewitem', { item: entity, slot });
      }
      for (const listener of this.receipts) {
        listener(allocations, source);
      }
    });
    if (!received) {
      if (incoming !== entity) {
        this.entities.destroy(incoming);
      }
      return false;
    }
    if (count < state.count) {
      entity.apply({ ...state, count: state.count - count });
      this.DropItem(entity, true, undefined, dropPosition);
    }
    return true;
  }
  readonly handEquipmentExistenceState: Signal<HandEquipment | null>;
  readonly handEquipment: ReadonlySignal<HandEquipment | null>;
  readonly headEquipmentExistenceState: Signal<HeadEquipment | null>;
  readonly headEquipment: ReadonlySignal<HeadEquipment | null>;
  readonly bodyEquipmentExistenceState: Signal<BodyEquipment | null>;
  readonly bodyEquipment: ReadonlySignal<BodyEquipment | null>;
  readonly entities: ItemEntityRegistry;
  private readonly bufferedBuilds = new Map<string, string | undefined>();
  private readonly itemSpecs = new Map<string, InventoryItemSpec>();
  private readonly listeners = new Set<InventoryListener>();
  private readonly revisionState = createSignal(0);
  /** Bumped on every slot notification, for consumers that recompute a whole-inventory view (material counts). */
  readonly revision = readonlySignal(this.revisionState);
  private readonly accessibleStorageContainerIds = new Set<string>();
  private readonly worldContainers = new Map<string, Container<InventoryStack, ItemEntity, ItemSlot>>();
  private readonly skinSpecs: Readonly<Record<string, InventorySkinSpec>>;
  private readonly registrationByAddress = new Map<string, RegisteredItemSlot>();
  private readonly registrations: RegisteredItemSlot[] = [];

  constructor(
    registrations: readonly RegisteredItemSlot[],
    itemSpecs: Readonly<Record<string, InventoryItemSpec>>,
    skinSpecs: Readonly<Record<string, InventorySkinSpec>>,
    entities: ItemEntityRegistry,
    equipmentExistenceStates: EquipmentExistenceStates = {},
  ) {
    this.handEquipmentExistenceState =
      equipmentExistenceStates.handEquipmentExistenceState ?? createEquipmentExistenceState('HANDS');
    this.headEquipmentExistenceState =
      equipmentExistenceStates.headEquipmentExistenceState ?? createEquipmentExistenceState('HEAD');
    this.bodyEquipmentExistenceState =
      equipmentExistenceStates.bodyEquipmentExistenceState ?? createEquipmentExistenceState('BODY');
    this.handEquipment = readonlySignal(this.handEquipmentExistenceState);
    this.headEquipment = readonlySignal(this.headEquipmentExistenceState);
    this.bodyEquipment = readonlySignal(this.bodyEquipmentExistenceState);
    this.entities = entities;
    this.skinSpecs = skinSpecs;
    Object.entries(itemSpecs).forEach(([itemId, spec]) => this.itemSpecs.set(itemId, spec));
    this.registerSlots(registrations);
  }

  registerSlots(registrations: readonly RegisteredItemSlot[]): void {
    const pendingKeys = new Set<string>();
    const entityIds = new Set(
      this.registrations.flatMap(({ slot }) => (slot.getEntity() ? [slot.getEntity()!.id] : [])),
    );
    const pending = registrations.map(({ address, slot }) => ({
      address: cloneAddress(address),
      slot,
    }));
    for (const registration of pending) {
      const { address, slot } = registration;
      const key = addressKey(address);
      if (this.registrationByAddress.has(key) || pendingKeys.has(key)) {
        throw new RangeError(`Duplicate slot address: ${key}`);
      }
      pendingKeys.add(key);
      const stack = slot.get();
      if (!stack) {
        continue;
      }
      const entity = slot.getEntity()!;
      if (
        entity.isRemoved ||
        entity.components.inventoryitem.owner ||
        entityIds.has(entity.id) ||
        (this.entities.get(entity.id) && this.entities.get(entity.id) !== entity)
      ) {
        throw new Error(`Invalid or duplicate initial item entity: ${entity.id}`);
      }
      entityIds.add(entity.id);
      const spec = this.requireItemSpec(stack.itemId);
      // A slot's itemtestfn reads the tags the item's prefab gives it.
      this.configureItem(entity);
      if (
        !Number.isSafeInteger(stack.count) ||
        stack.count <= 0 ||
        stack.count > this.loadLimit(slot, stack.itemId) ||
        !slot.accepts(spec, stack.itemId, entity) ||
        !this.validUses(stack, spec) ||
        !this.validRecord(stack)
      ) {
        throw new RangeError(`Invalid initial stack for ${stack.itemId} in ${key}`);
      }
    }
    for (const registration of pending) {
      const entity = registration.slot.getEntity();
      if (entity) {
        this.entities.adopt(entity);
      }
      this.registrations.push(registration);
      this.registrationByAddress.set(addressKey(registration.address), registration);
    }
    this.syncBackpackContainers();
    this.bindOwners();
    for (const kind of changedEquipmentKinds(pending.map(({ address }) => address))) {
      this.publishEquipmentExistenceState(kind);
    }
  }

  /** Addresses a world entity's container for the UI and item moves; the entity saves and loads its contents. */
  registerContainer(containerId: string, container: Container<InventoryStack, ItemEntity, ItemSlot>): void {
    this.registerSlots(
      container.slots.map((slot, index) => ({ address: { containerId, slotKey: String(index) }, slot })),
    );
    this.worldContainers.set(containerId, container);
    this.bindContainerDrop(containerId, container);
    this.bindOwners();
  }

  /** container.lua DropItemAt and DropItemBySlot: the holder drops its own items, whoever may reach into it. */
  private bindContainerDrop(containerId: string, container: Container<InventoryStack, ItemEntity, ItemSlot>): void {
    container.dropItem = (entity, slot, position, count = entity.components.stackable.stacksize) => {
      const item = this.take({ containerId, slotKey: String(slot - 1) }, count, entity);
      if (!item) {
        return;
      }
      item.transform.setPosition(position.x, position.y, position.z);
      this.DropItem(item, true, undefined, position);
    };
  }

  getContainer(containerId: string): Container<InventoryStack, ItemEntity, ItemSlot> | undefined {
    return this.worldContainers.get(containerId);
  }

  unregisterContainer(containerId: string, container: Container<InventoryStack, ItemEntity, ItemSlot>): void {
    if (this.worldContainers.get(containerId) !== container) {
      return;
    }
    container.DestroyContents();
    container.dropItem = undefined;
    const removed = this.registrations.filter(registration => registration.address.containerId === containerId);
    for (const registration of removed) {
      this.registrationByAddress.delete(addressKey(registration.address));
    }
    for (let index = this.registrations.length - 1; index >= 0; index--) {
      if (this.registrations[index].address.containerId === containerId) {
        this.registrations.splice(index, 1);
      }
    }
    this.worldContainers.delete(containerId);
    this.accessibleStorageContainerIds.delete(containerId);
    this.notify(removed.map(registration => registration.address));
  }

  subscribe(listener: InventoryListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  dispose(): void {
    this.listeners.clear();
    this.entities.dispose();
  }

  /** Exports the player's detached domain data and buffered builds; world containers save with their entities. */
  exportState(): InventoryState {
    for (const { slot } of this.registrations) {
      slot.getEntity()?.flush();
    }
    return {
      slots: this.registrations
        .filter(
          ({ address }) =>
            !isBackpackContainerId(address.containerId) && !this.worldContainers.has(address.containerId),
        )
        .map(({ address, slot }) => {
          return { address: cloneAddress(address), item: slot.getEntity()?.snapshot() ?? null };
        }),
      bufferedBuilds: [...this.bufferedBuilds].map(([recipeId, skinId]) => ({
        recipeId,
        ...(skinId === undefined ? {} : { skinId }),
      })),
    };
  }

  /**
   * inventory.lua OnSave of the player: each held item's GetSaveRecord under its one-based slot, its equip slot or the
   * cursor's activeitem. A worn backpack's contents save inside its own record; the buffered builds are the builder's.
   */
  exportSaved(): { inventory: PlayerInventorySave; bufferedBuilds: InventoryState['bufferedBuilds'] } {
    const inventory: PlayerInventorySave = { items: {}, equip: {} };
    for (const { address, slot } of this.playerRegistrations()) {
      const entity = slot.getEntity();
      if (!entity || entity.isRemoved || !entity.persists || isBackpackContainerId(address.containerId)) {
        continue;
      }
      const record = entity.GetSaveRecord();
      if (address.containerId === PLAYER_INVENTORY_CONTAINER_ID) {
        inventory.items[String(Number(address.slotKey) + 1)] = record;
      } else if (address.containerId === PLAYER_EQUIPMENT_CONTAINER_ID) {
        inventory.equip[LUA_EQUIP_SLOTS[address.slotKey as EquipmentKind]] = record;
      } else if (address.containerId === PLAYER_CURSOR_CONTAINER_ID) {
        inventory.activeitem = record;
      }
    }
    return { inventory, bufferedBuilds: this.exportState().bufferedBuilds };
  }

  /** inventory.lua OnLoad of the player: SpawnSaveRecord of each item, given back to its saved slot in one commit. */
  loadSaved(
    saved: PlayerInventorySave,
    bufferedBuilds: InventoryState['bufferedBuilds'],
    recipes: Readonly<Record<string, InventoryRecipeDefinition>>,
  ): void {
    const placed: { address: SlotAddress; record: import('../../prefab/src/saveRecord').HeldEntityRecord }[] = [
      ...Object.entries(saved.items).map(([slot, record]) => ({
        address: inventorySlotAddress(Number(slot) - 1),
        record,
      })),
      ...Object.entries(saved.equip).map(([equipslot, record]) => {
        const kind = EQUIPMENT_KINDS.find(known => LUA_EQUIP_SLOTS[known] === equipslot);
        if (!kind) {
          throw new Error(`Unknown equip slot: ${equipslot}`);
        }
        return { address: equipmentSlotAddress(kind), record };
      }),
      ...(saved.activeitem ? [{ address: cursorSlotAddress(), record: saved.activeitem }] : []),
    ];
    const restored: ItemEntity[] = [];
    try {
      const slots = placed.map(({ address, record }) => {
        const entity = this.entities.restore(record);
        restored.push(entity);
        return { address, item: entity.snapshot() };
      });
      this.replaceState({ slots, bufferedBuilds }, recipes, heldTree(restored));
    } catch (error) {
      for (const entity of restored) {
        if (!entity.isRemoved && !entity.components.inventoryitem.owner) {
          this.entities.destroy(entity);
        }
      }
      throw error;
    }
  }

  /**
   * Validates the whole replacement before updating any slots or notifying UI. `restored` are the insts a load has just
   * made for these slots, which belong to no holder yet.
   */
  replaceState(
    state: InventoryState,
    recipes: Readonly<Record<string, InventoryRecipeDefinition>>,
    restored: ReadonlySet<ItemEntity> = new Set(),
  ): void {
    const next = new Map<string, InventoryStack | null>(
      this.playerRegistrations().map(({ address }) => [addressKey(address), null]),
    );
    const seen = new Set<string>();
    const entityIds = new Set<string>();
    const validateSkin = (itemId: string, skinId?: string) => {
      if (skinId === undefined) {
        return;
      }
      const skin = Object.hasOwn(this.skinSpecs, skinId) ? this.skinSpecs[skinId] : undefined;
      if (!skin || (skin.itemId !== undefined && skin.itemId !== itemId)) {
        throw new Error(`Invalid skin ${skinId} for ${itemId}`);
      }
    };
    const validateItem = (item: InventoryStack): void => {
      const spec = this.requireItemSpec(item.itemId);
      if (
        !Number.isSafeInteger(item.count) ||
        item.count < 1 ||
        item.count > this.loadLimit(undefined, item.itemId) ||
        !this.validUses(item, spec) ||
        !this.validRecord(item)
      ) {
        throw new Error('Invalid saved item');
      }
      validateSkin(item.itemId, item.skinId);
      if (item.entityId) {
        if (entityIds.has(item.entityId)) {
          throw new Error(`Duplicate saved item entity: ${item.entityId}`);
        }
        entityIds.add(item.entityId);
      }
      if (item.container !== undefined) {
        const slotCount = spec.containerSlots ?? (item.itemId === 'backpack' ? BACKPACK_SLOT_COUNT : undefined);
        if (
          slotCount === undefined ||
          item.container.slotCount !== slotCount ||
          item.container.slots.length > slotCount
        ) {
          throw new Error('Invalid item container');
        }
        const keys = new Set<string>();
        for (const { slotKey, item: child } of item.container.slots) {
          if (
            !/^(0|[1-9]\d*)$/.test(slotKey) ||
            Number(slotKey) >= slotCount ||
            keys.has(slotKey) ||
            child.itemId === 'backpack' ||
            this.requireItemSpec(child.itemId).containerSlots !== undefined ||
            this.requireItemSpec(child.itemId).canGoInContainer === false
          ) {
            throw new Error('Invalid container slot');
          }
          keys.add(slotKey);
          const existing = child.entityId ? this.entities.get(child.entityId) : undefined;
          if (
            existing &&
            !restored.has(existing) &&
            !this.registrations.some(({ slot }) => slot.getEntity() === existing)
          ) {
            throw new Error(`Item entity already belongs to the world: ${child.entityId}`);
          }
          validateItem(child);
        }
      }
    };
    for (const { address, item } of state.slots) {
      const key = addressKey(address);
      const registration = this.registrationByAddress.get(key);
      if (!registration || seen.has(key) || this.worldContainers.has(address.containerId)) {
        throw new Error(`Invalid or duplicate saved slot: ${key}`);
      }
      seen.add(key);
      if (item) {
        const spec = this.requireItemSpec(item.itemId);
        if (
          !Number.isSafeInteger(item.count) ||
          item.count <= 0 ||
          item.count > this.loadLimit(registration.slot, item.itemId) ||
          !registration.slot.accepts(spec, item.itemId) ||
          !this.validUses(item, spec) ||
          !this.validRecord(item)
        ) {
          throw new Error(`Invalid saved item in ${key}`);
        }
        validateItem(item);
        const existing = item.entityId ? this.entities.get(item.entityId) : undefined;
        if (
          existing &&
          !restored.has(existing) &&
          !this.registrations.some(({ slot }) => slot.getEntity() === existing)
        ) {
          throw new Error(`Saved item entity already belongs to the world: ${item.entityId}`);
        }
      }
      next.set(key, item ? { ...item } : null);
    }
    const buffered = new Map<string, string | undefined>();
    for (const build of state.bufferedBuilds) {
      const recipe = recipes[build.recipeId];
      if (!recipe?.buffered || buffered.has(build.recipeId)) {
        throw new Error(`Invalid buffered recipe: ${build.recipeId}`);
      }
      validateSkin(recipe.productId, build.skinId);
      buffered.set(build.recipeId, build.skinId);
    }
    this.commit(next, false, true);
    // inventory.lua OnLoad: GiveItem puts each saved item back through OnPutInInventory.
    for (const { address, slot } of this.playerRegistrations()) {
      if (address.containerId !== PLAYER_EQUIPMENT_CONTAINER_ID) {
        slot.getEntity()?.components.inventoryitem.OnPutInInventory(this.holderOf(address.containerId));
      }
    }
    this.bufferedBuilds.clear();
    for (const [id, skin] of buffered) {
      this.bufferedBuilds.set(id, skin);
    }
    this.notify(this.addresses(), EQUIPMENT_KINDS);
  }

  get(address: SlotAddress): InventoryStack | null {
    return this.registrationByAddress.get(addressKey(address))?.slot.get() ?? null;
  }

  /** inventory.lua's itemslots in slot order; each slot holds its inst in its `entity` signal. */
  get itemslots(): readonly ItemSlot[] {
    return this.registrations
      .filter(({ address }) => address.containerId === PLAYER_INVENTORY_CONTAINER_ID)
      .sort((left, right) => Number(left.address.slotKey) - Number(right.address.slotKey))
      .map(({ slot }) => slot);
  }

  /** inventory.lua's equipslots, by equip slot. */
  get equipslots(): Readonly<Partial<Record<EquipmentKind, ItemSlot>>> {
    return Object.fromEntries(
      EQUIPMENT_KINDS.flatMap(kind => {
        const registration = this.registrationByAddress.get(addressKey(equipmentSlotAddress(kind)));
        return registration ? [[kind, registration.slot]] : [];
      }),
    );
  }

  /** The slot that holds inventory.lua's activeitem. */
  get activeitemslot(): ItemSlot | undefined {
    return this.registrationByAddress.get(addressKey(cursorSlotAddress()))?.slot;
  }

  getEntity(address: SlotAddress): ItemEntity | null {
    return this.registrationByAddress.get(addressKey(address))?.slot.getEntity() ?? null;
  }

  /** invslot.lua: compatible stacks take what fits; other occupied slots may exchange items. */
  getActiveItemPlacement(to: SlotAddress): ActiveItemPlacement | undefined {
    const held = this.GetActiveItem();
    const slot = this.registrationByAddress.get(addressKey(to))?.slot;
    if (!held || !slot || to.containerId === PLAYER_CURSOR_CONTAINER_ID || !this.accessibleBackpackAddress(to)) {
      return undefined;
    }

    const spec = this.requireItemSpec(held.prefab);
    if (!this.acceptsItem(slot, spec, held.prefab, held) || this.isEquipRestricted(to, held)) {
      return undefined;
    }

    const limit = this.stackLimit(slot, held.prefab, held);
    const heldCount = held.components.stackable.stacksize;
    const target = slot.getEntity();
    if (!target || (limit > 1 && target.components.stackable.CanStackWith(held))) {
      const amount = Math.min(heldCount, limit - (target?.components.stackable.stacksize ?? 0));
      return amount > 0 ? { kind: 'transfer', amount } : undefined;
    }

    const cursor = this.activeitemslot;
    const targetSpec = this.requireItemSpec(target.prefab);
    if (
      heldCount <= limit &&
      cursor &&
      this.acceptsItem(cursor, targetSpec, target.prefab, target) &&
      target.components.stackable.stacksize <= this.stackLimit(cursor, target.prefab, target)
    ) {
      return { kind: 'swap' };
    }
    return undefined;
  }

  /** inventory.lua isopen: whether the owner can reach its inventory. */
  isopen = true;

  /** inventory.lua Open (Lua 2037-2058). */
  Open(): void {
    if (this.isopen) {
      return;
    }
    // Lua 2044-2046
    this.actor.HUD?.controls?.ShowCraftingAndInventory();
    this.isopen = true;
    // Lua 2051-2057. Not ported: the HUD's pending rebuild.
    this.GetEquippedItem('body')?.components.container?.Open(this);
  }

  /** inventory.lua Close (Lua 2090-2116). */
  Close(keepactiveitem?: boolean): void {
    // Lua 2093-2095
    if (!this.isopen) {
      return;
    }
    // Lua 2097-2099
    if (!keepactiveitem) {
      this.ReturnActiveItem();
    }
    // Lua 2101-2108
    this.GetEquippedItem('body')?.components.container?.Close(this);
    for (const container of [...this.opencontainers]) {
      container.components.container?.Close(this);
    }
    // Lua 2110-2112
    this.actor.HUD?.controls?.HideCraftingAndInventory();
    this.isopen = false;
  }

  /** inventory.lua ReturnActiveItem: GiveItem prefers the slot the item was taken from (inst.prevslot). */
  ReturnActiveItem(): boolean {
    return this.returnCursor(this.activeItemPrevSlot);
  }

  /**
   * inventory.lua ReturnActiveActionItem: the item of the buffered action, when it is on the cursor, goes back to the
   * slots; one that does not fit stays on the cursor (its ignorefull).
   */
  ReturnActiveActionItem(item: ItemEntity): void {
    if (item === this.GetActiveItem()) {
      this.ReturnActiveItem();
    }
  }

  /** Return the whole held stack; a rejected destination never consumes the cursor item. */
  returnCursor(preferred?: SlotAddress): boolean {
    const cursor = cursorSlotAddress();
    const entity = this.getEntity(cursor);
    if (!entity) {
      return true;
    }
    entity.flush();
    const count = entity.components.stackable.stacksize;
    const candidates = [...(preferred ? [preferred] : []), ...this.inventorySlots().map(({ address }) => address)];
    return candidates.some(
      address => this.getEntity(cursor) === entity && this.transfer(cursor, address, count, entity.snapshot()),
    );
  }

  /** GiveItem(inst): ownership changes, not the identity/components of the incoming item. */
  receive(entity: ItemEntity, onReceived?: InventoryReceiveListener): boolean {
    return this.receiveToSlots(entity, this.inventorySlots(), onReceived);
  }

  /** Return a rejected detached item to its source slot, including the active cursor. */
  receiveAt(address: SlotAddress, entity: ItemEntity): boolean {
    const registration = this.registrationByAddress.get(addressKey(address));
    return !!registration && this.accessibleBackpackAddress(address) && this.receiveToSlots(entity, [registration]);
  }

  private receiveToSlots(
    entity: ItemEntity,
    slots: readonly RegisteredItemSlot[],
    onReceived?: InventoryReceiveListener,
  ): boolean {
    if (entity.isRemoved || entity.components.inventoryitem.owner) {
      return false;
    }
    entity.flush();
    if (entity.isRemoved) {
      return false;
    }
    this.entities.adopt(entity);
    const state = entity.snapshot();
    const spec = this.requireItemSpec(state.itemId),
      changes: InventorySlotDelta[] = [];
    let remaining = state.count;
    for (const { address, slot } of [
      ...slots.filter(({ slot }) => slot.get()),
      ...slots.filter(({ slot }) => !slot.get()),
    ]) {
      const current = slot.get();
      if (
        remaining <= 0 ||
        !slot.accepts(spec, state.itemId, entity) ||
        (current && !isSameStack(current, state.itemId, state.skinId))
      ) {
        continue;
      }
      const count = Math.min(remaining, this.stackLimit(slot, state.itemId, entity) - (current?.count ?? 0));
      if (count <= 0) {
        continue;
      }
      changes.push({ ...state, slot: address, delta: count });
      remaining -= count;
    }
    if (remaining > 0 || !this.applySlotChanges(changes)) {
      return false;
    }
    if (!this.registrations.some(({ slot }) => slot.getEntity() === entity)) {
      this.entities.destroy(entity);
    }
    onReceived?.(changes);
    return true;
  }

  /** Equip/container moves use the source inst and its complete component snapshot. */
  transfer(
    from: SlotAddress,
    to: SlotAddress,
    count: number,
    expected?: Pick<InventoryStack, 'itemId' | 'skinId' | 'entityId'>,
  ): boolean {
    if (
      !Number.isSafeInteger(count) ||
      count <= 0 ||
      addressKey(from) === addressKey(to) ||
      !this.accessibleBackpackAddress(from) ||
      !this.accessibleBackpackAddress(to)
    ) {
      return false;
    }
    const entity = this.getEntity(from);
    entity?.flush();
    if (
      !entity ||
      entity.isRemoved ||
      (expected &&
        (!isSameStack(entity.snapshot(), expected.itemId, expected.skinId) ||
          (expected.entityId !== undefined && expected.entityId !== entity.id)))
    ) {
      return false;
    }
    const target = this.getEntity(to);
    target?.flush();
    if (this.getEntity(to) !== target || (target && !target.components.stackable.CanStackWith(entity))) {
      return false;
    }
    const state = entity.snapshot();
    const moved = this.applySlotChanges([
      { slot: from, entityId: entity.id, itemId: state.itemId, skinId: state.skinId, delta: -count },
      { slot: to, ...state, entityId: count === state.count ? entity.id : undefined, delta: count },
    ]);
    if (moved && addressKey(to) === addressKey(cursorSlotAddress())) {
      this.activeItemPrevSlot = from;
    }
    return moved;
  }

  /** Exchange whole entities in one transaction, validating both receiving slots. */
  swap(
    from: SlotAddress,
    to: SlotAddress,
    expected?: {
      from: Pick<InventoryStack, 'entityId' | 'itemId' | 'skinId' | 'count'>;
      to: Pick<InventoryStack, 'entityId' | 'itemId' | 'skinId' | 'count'>;
    },
  ): boolean {
    if (
      addressKey(from) === addressKey(to) ||
      !this.accessibleBackpackAddress(from) ||
      !this.accessibleBackpackAddress(to)
    ) {
      return false;
    }
    const source = this.getEntity(from),
      target = this.getEntity(to);
    if (!source || !target) {
      return false;
    }
    source.flush();
    target.flush();
    if (source.isRemoved || target.isRemoved || this.getEntity(from) !== source || this.getEntity(to) !== target) {
      return false;
    }
    const sourceState = source.snapshot(),
      targetState = target.snapshot();
    const matches = (state: InventoryStack, wanted: typeof sourceState): boolean =>
      isSameStack(state, wanted.itemId, wanted.skinId) &&
      state.count === wanted.count &&
      (wanted.entityId === undefined || state.entityId === wanted.entityId);
    if (expected && (!matches(sourceState, expected.from) || !matches(targetState, expected.to))) {
      return false;
    }
    return this.applySlotChanges([
      { slot: from, ...sourceState, delta: -sourceState.count },
      { slot: to, ...targetState, delta: -targetState.count },
      { slot: from, ...targetState, delta: targetState.count },
      { slot: to, ...sourceState, delta: sourceState.count },
    ]);
  }

  /** Stackable:Get: a whole stack keeps inst; a partial stack gets a new entity. */
  extract(address: SlotAddress, count: number, expected?: ItemEntity): ItemEntity | null {
    return this.accessibleBackpackAddress(address) ? this.take(address, count, expected) : null;
  }

  private take(address: SlotAddress, count: number, expected?: ItemEntity): ItemEntity | null {
    const entity = this.getEntity(address);
    entity?.flush();
    if (
      !entity ||
      entity.isRemoved ||
      (expected && entity !== expected) ||
      !Number.isSafeInteger(count) ||
      count < 1 ||
      count > entity.components.stackable.stacksize
    ) {
      return null;
    }
    const next = this.snapshot();
    const state = entity.snapshot();
    if (count === state.count) {
      next.set(addressKey(address), null);
      this.commit(next, true);
      this.notify([cloneAddress(address)], changedEquipmentKinds([address]));
      return entity;
    }
    const split = this.entities.create({ ...state, entityId: undefined, count });
    // stackable:Get spawns another instance of the same prefab, including its components.
    this.configureItem(split);
    next.set(addressKey(address), { ...state, count: state.count - count });
    this.commit(next);
    this.notify([cloneAddress(address)]);
    return split;
  }

  hasItemSpec(itemId: string): boolean {
    return this.itemSpecs.has(itemId);
  }

  /** The prefab's spec; with a skin, its name and default inventory image. */
  getItemSpec(itemId: string, skinId?: string): InventoryItemSpec {
    const item = this.requireItemSpec(itemId);
    const skin = skinId ? this.skinSpecs[skinId] : undefined;
    return skin ? { ...item, name: skin.name, icon: skin.icon, atlas: skin.atlas } : item;
  }

  getStackSpec(stack: InventoryStack): InventoryItemSpec {
    const appearance = stack.entityId
      ? this.entities.get(stack.entityId)?.components.inventoryitem.image.value
      : undefined;
    return { ...this.getItemSpec(stack.itemId, stack.skinId), ...appearance };
  }

  count(itemId: string): number {
    return this.registrations.reduce((total, { slot }) => {
      if (slot instanceof StorageSlot || slot instanceof PreparedFoodSlot) {
        return total;
      }
      const stack = slot.get();
      return total + (stack?.itemId === itemId ? stack.count : 0);
    }, 0);
  }

  materialSummary(): InventoryMaterialSummary {
    const summary: Record<string, number> = Object.fromEntries([...this.itemSpecs.keys()].map(itemId => [itemId, 0]));
    for (const { slot } of this.accessibleMaterialSlots()) {
      const stack = slot.get();
      if (stack) {
        summary[stack.itemId] = (summary[stack.itemId] ?? 0) + stack.count;
      }
    }
    return summary;
  }

  setStorageAccessible(containerId: string, accessible: boolean): void {
    if (!containerId) {
      throw new TypeError('Storage container id must not be empty');
    }
    const changed = accessible
      ? !this.accessibleStorageContainerIds.has(containerId)
      : this.accessibleStorageContainerIds.has(containerId);
    if (!changed) {
      return;
    }
    if (accessible) {
      this.accessibleStorageContainerIds.add(containerId);
    } else {
      this.accessibleStorageContainerIds.delete(containerId);
    }
    this.notify([]);
  }

  /** builder.lua 99-107. Restore only the paid builds from a validated portal record. */
  LoadBufferedBuilds(builds: InventoryState['bufferedBuilds']): void {
    this.bufferedBuilds.clear();
    for (const { recipeId, skinId } of builds) {
      this.bufferedBuilds.set(recipeId, skinId);
    }
    this.notify([], []);
  }

  buffered(): readonly string[] {
    return [...this.bufferedBuilds.keys()];
  }

  isBuffered(recipeId: string): boolean {
    return this.bufferedBuilds.has(recipeId);
  }

  bufferedSkin(recipeId: string): string | undefined {
    return this.bufferedBuilds.get(recipeId);
  }

  takeBuffered(recipeId: string): boolean {
    return this.CommitBufferedBuild(recipeId, this.bufferedSkin(recipeId), () => true);
  }

  /** Reserve the paid build during spawning, and restore the same recipe and skin if spawning fails. */
  CommitBufferedBuild(recipeId: string, skinId: string | undefined, spawn: () => boolean): boolean {
    if (!this.bufferedBuilds.has(recipeId) || this.bufferedSkin(recipeId) !== skinId) {
      return false;
    }
    this.bufferedBuilds.delete(recipeId);
    let spawned = false;
    try {
      spawned = spawn();
    } finally {
      if (!spawned) {
        this.bufferedBuilds.set(recipeId, skinId);
      }
    }
    if (spawned) {
      this.notify([]);
    }
    return spawned;
  }

  takeItem(itemId: string, skinId?: string): boolean {
    const registration = this.accessibleMaterialSlots().find(({ slot }) => {
      const item = slot.get();
      return item?.itemId === itemId && item.skinId === skinId;
    });
    const stack = registration?.slot.get();
    if (!registration || !stack) {
      return false;
    }
    return this.applySlotChanges([
      {
        slot: registration.address,
        itemId,
        ...(stack.skinId === undefined ? {} : { skinId: stack.skinId }),
        delta: -1,
      },
    ]);
  }

  addresses(): readonly SlotAddress[] {
    return this.registrations.map(({ address }) => cloneAddress(address));
  }

  add(
    itemId: string,
    count: number,
    skinId?: string,
    onReceived?: InventoryReceiveListener,
    remainingUses?: number,
    phonographRecord?: string,
    remainingFuel?: number,
    entityId?: string,
  ): boolean {
    const spec = this.itemSpecs.get(itemId);
    if (
      !spec ||
      !Number.isSafeInteger(count) ||
      count <= 0 ||
      !this.validUses({ remainingUses, remainingFuel }, spec)
    ) {
      return false;
    }

    if (!this.validRecord({ itemId, phonographRecord })) {
      return false;
    }
    const working = this.snapshot();
    const changes: InventorySlotDelta[] = [];
    let remaining = count;

    for (const { address, slot } of [...this.equipstackSlots(), ...this.inventorySlots()]) {
      if (remaining <= 0) {
        break;
      }
      const key = addressKey(address);
      const stack = working.get(key);
      if (!stack || !isSameStack(stack, itemId, skinId)) {
        continue;
      }
      const added = Math.min(remaining, this.stackLimit(slot, itemId) - stack.count);
      if (added <= 0) {
        continue;
      }
      changes.push({
        slot: address,
        itemId,
        ...(skinId === undefined ? {} : { skinId }),
        delta: added,
        ...(remainingUses === undefined ? {} : { remainingUses }),
        ...(remainingFuel === undefined ? {} : { remainingFuel }),
        ...(phonographRecord === undefined ? {} : { phonographRecord }),
      });
      stack.count += added;
      remaining -= added;
    }

    for (const { address } of this.inventorySlots()) {
      if (remaining <= 0) {
        break;
      }
      const key = addressKey(address);
      if (working.get(key)) {
        continue;
      }
      const added = Math.min(remaining, spec.maxStack);
      changes.push({
        slot: address,
        itemId,
        ...(skinId === undefined ? {} : { skinId }),
        delta: added,
        ...(entityId === undefined ? {} : { entityId }),
        ...(remainingUses === undefined ? {} : { remainingUses }),
        ...(remainingFuel === undefined ? {} : { remainingFuel }),
        ...(phonographRecord === undefined ? {} : { phonographRecord }),
      });
      working.set(key, {
        itemId,
        ...(skinId === undefined ? {} : { skinId }),
        count: added,
        ...(remainingUses === undefined ? {} : { remainingUses }),
        ...(remainingFuel === undefined ? {} : { remainingFuel }),
        ...(phonographRecord === undefined ? {} : { phonographRecord }),
      });
      remaining -= added;
      entityId = undefined;
    }

    if (remaining !== 0 || !this.applySlotChanges(changes)) {
      return false;
    }
    onReceived?.(changes.map(change => ({ ...change, slot: cloneAddress(change.slot) })));
    return true;
  }

  /** inventory.lua GiveItem: fill available slots/stacks, leaving excess for the caller to drop. */
  addAvailable(itemId: string, count: number, skinId?: string, onReceived?: InventoryReceiveListener): number {
    const spec = this.itemSpecs.get(itemId);
    if (!spec || !Number.isSafeInteger(count) || count <= 0) {
      return 0;
    }
    const capacity = this.inventorySlots().reduce((total, { slot }) => {
      const stack = slot.get();
      if (stack && !isSameStack(stack, itemId, skinId)) {
        return total;
      }
      return total + Math.max(0, this.stackLimit(slot, itemId) - (stack?.count ?? 0));
    }, 0);
    const accepted = Math.min(count, capacity);
    return accepted > 0 && this.add(itemId, accepted, skinId, onReceived) ? accepted : 0;
  }

  craft(recipe: InventoryRecipeDefinition, skinId?: string, onReceived?: InventoryReceiveListener): boolean {
    for (const { slot } of this.registrations) {
      slot.getEntity()?.flush();
    }
    if (recipe.buffered && this.isBuffered(recipe.recipeId)) {
      return false;
    }
    const inventorySlots = this.inventorySlots();
    const otherMaterialSlots = this.accessibleMaterialSlots().filter(({ slot }) => !(slot instanceof InventorySlot));
    const slots = [...inventorySlots, ...otherMaterialSlots];
    const current = slots.map(({ slot }) => slot.get());
    const destinations = new Set(this.receptionSlots());
    const spec = this.itemSpecs.get(recipe.productId);
    const result = planCraft(
      skinId === undefined ? recipe : { ...recipe, productSkinId: skinId },
      slots.map(({ slot }) => slot),
      index => {
        const registration = slots[index];
        const { slot } = registration;
        if (!spec || !destinations.has(registration) || !this.acceptsItem(slot, spec, recipe.productId)) {
          return 0;
        }
        return this.stackLimit(slot, recipe.productId);
      },
    );
    if (!result) {
      return false;
    }
    const next = result.items;

    const changed: SlotAddress[] = [];
    slots.forEach(({ address }, index) => {
      const stack = next[index] ?? null;
      if (stacksEqual(current[index] ?? null, stack)) {
        return;
      }
      changed.push(cloneAddress(address));
    });
    // builder.lua GetIngredients: the insts RemoveIngredients takes, by prefab, which onPreBuilt reads.
    const materials = new Map<string, ItemEntity[]>();
    slots.forEach(({ slot }, index) => {
      const entity = slot.getEntity();
      const before = current[index];
      if (entity && before && (next[index]?.itemId !== before.itemId || next[index]!.count < before.count)) {
        materials.set(before.itemId, [...(materials.get(before.itemId) ?? []), entity]);
      }
    });
    const committed = this.snapshot();
    slots.forEach(({ address }, index) => committed.set(addressKey(address), next[index] ?? null));
    this.commit(committed);
    if (recipe.buffered) {
      this.bufferedBuilds.set(recipe.recipeId, skinId ?? recipe.productSkinId);
    }
    this.notify(changed, changedEquipmentKinds(changed));
    const firstProduct = result.products[0];
    if (firstProduct) {
      // builder.lua DoBuild gives the newly crafted item through Inventory:GiveItem.
      const { address, slot } = slots[firstProduct.slotIndex];
      const item = slot.getEntity();
      if (item) {
        // builder.lua 787-789
        item.onPreBuilt?.(item, this.actor, materials);
        // builder.lua 791, 833
        item.OnBuilt(this.actor);
        this.actor.PushEvent('gotnewitem', { item, slot: cloneAddress(address) });
      }
      const productSkinId = skinId ?? recipe.productSkinId;
      onReceived?.(
        result.products.map(({ slotIndex, count }) => ({
          slot: cloneAddress(slots[slotIndex].address),
          itemId: recipe.productId,
          ...(productSkinId === undefined ? {} : { skinId: productSkinId }),
          delta: count,
        })),
      );
    }
    return true;
  }

  applySlotChanges(changes: readonly InventorySlotDelta[]): boolean {
    if (changes.length === 0) {
      return true;
    }
    const next = this.snapshot();
    const moved: { source: string; state: InventoryStack }[] = [];

    for (const change of changes) {
      if (!Number.isSafeInteger(change.delta) || change.delta === 0) {
        return false;
      }
      const spec = this.itemSpecs.get(change.itemId);
      const registration = this.registrationByAddress.get(addressKey(change.slot));
      if (!spec || !registration || !this.validUses(change, spec) || !this.validRecord(change)) {
        return false;
      }
      if (change.entityId && !this.entities.get(change.entityId)) {
        return false;
      }

      const { address, slot } = registration;
      const key = addressKey(address);
      const current = next.get(key) ?? null;
      if (change.delta < 0) {
        if (
          !current ||
          (change.entityId !== undefined && change.entityId !== current.entityId) ||
          !isSameStack(current, change.itemId, change.skinId) ||
          current.count < -change.delta
        ) {
          return false;
        }
        const nextCount = current.count + change.delta;
        moved.push({
          source: key,
          state: { ...current, count: -change.delta, ...(nextCount === 0 ? {} : { entityId: undefined }) },
        });
        next.set(key, nextCount === 0 ? null : { ...current, count: nextCount });
        continue;
      }

      if (current && !isSameStack(current, change.itemId, change.skinId)) {
        return false;
      }
      const nextCount = (current?.count ?? 0) + change.delta;
      const sourceIndex = moved.findIndex(
        ({ source, state }) =>
          source !== key &&
          state.itemId === change.itemId &&
          state.skinId === change.skinId &&
          state.count === change.delta,
      );
      const from = sourceIndex < 0 ? undefined : moved.splice(sourceIndex, 1)[0],
        source = from?.state;
      // The inst that goes in, or the one that its part is split from or stacks onto.
      const item =
        (change.entityId ? this.entities.get(change.entityId) : undefined) ??
        (from && this.registrationByAddress.get(from.source)?.slot.getEntity()) ??
        slot.getEntity() ??
        undefined;
      if (!this.acceptsItem(slot, spec, change.itemId, item)) {
        return false;
      }
      const limit =
        !current && source?.entityId !== undefined
          ? this.loadLimit(slot, change.itemId)
          : this.stackLimit(slot, change.itemId, change.entityId ? this.entities.get(change.entityId) : undefined);
      if (nextCount > limit) {
        return false;
      }
      const entityId = current?.entityId ?? change.entityId ?? source?.entityId;
      if (entityId !== undefined && this.isEquipRestricted(address, this.entities.get(entityId))) {
        return false;
      }
      const incoming = change.entityId ? this.entities.get(change.entityId)?.snapshot() : undefined;
      const variant = current ? current.variant : (change.variant ?? source?.variant ?? incoming?.variant);
      const freshnessPercent =
        spec.perishTime === undefined
          ? (change.freshnessPercent ??
            current?.freshnessPercent ??
            source?.freshnessPercent ??
            incoming?.freshnessPercent)
          : this.dilutedFreshness(
              current,
              change.delta,
              change.freshnessPercent ?? source?.freshnessPercent ?? incoming?.freshnessPercent,
            );
      next.set(key, {
        ...(entityId === undefined ? {} : { entityId }),
        itemId: change.itemId,
        ...(change.skinId === undefined ? {} : { skinId: change.skinId }),
        count: nextCount,
        ...(variant === undefined ? {} : { variant }),
        ...((current?.temperature ?? source?.temperature ?? incoming?.temperature) === undefined
          ? {}
          : { temperature: current?.temperature ?? source?.temperature ?? incoming?.temperature }),
        ...((current?.armor ?? source?.armor ?? incoming?.armor) === undefined
          ? {}
          : { armor: current?.armor ?? source?.armor ?? incoming?.armor }),
        ...((current?.highTemp ?? source?.highTemp ?? incoming?.highTemp) === undefined
          ? {}
          : { highTemp: current?.highTemp ?? source?.highTemp ?? incoming?.highTemp }),
        ...((current?.lowTemp ?? source?.lowTemp ?? incoming?.lowTemp) === undefined
          ? {}
          : { lowTemp: current?.lowTemp ?? source?.lowTemp ?? incoming?.lowTemp }),
        ...(freshnessPercent === undefined ? {} : { freshnessPercent }),
        ...((change.wet ?? current?.wet ?? source?.wet ?? incoming?.wet) === undefined
          ? {}
          : { wet: change.wet ?? current?.wet ?? source?.wet ?? incoming?.wet }),
        ...((current?.container ?? source?.container) === undefined
          ? {}
          : { container: current?.container ?? source?.container }),
        ...((current?.inventory ?? source?.inventory ?? incoming?.inventory) === undefined
          ? {}
          : { inventory: current?.inventory ?? source?.inventory ?? incoming?.inventory }),
        ...((change.phonographRecord ?? current?.phonographRecord ?? source?.phonographRecord) === undefined
          ? {}
          : { phonographRecord: change.phonographRecord ?? current?.phonographRecord ?? source?.phonographRecord }),
        ...((change.remainingUses ?? current?.remainingUses ?? source?.remainingUses) === undefined
          ? {}
          : { remainingUses: change.remainingUses ?? current?.remainingUses ?? source?.remainingUses }),
        ...((change.remainingFuel ?? current?.remainingFuel ?? source?.remainingFuel) === undefined
          ? {}
          : { remainingFuel: change.remainingFuel ?? current?.remainingFuel ?? source?.remainingFuel }),
      });
    }

    const changed = new Map<string, SlotAddress>();
    for (const change of changes) {
      const registration = this.registrationByAddress.get(addressKey(change.slot))!;
      const key = addressKey(registration.address);
      changed.set(key, cloneAddress(registration.address));
    }
    if (!this.validEntityAssignments(next)) {
      return false;
    }
    const previous = new Map([...changed].map(([key, address]) => [key, this.getEntity(address)]));
    this.commit(next);
    // inventory/container:GiveItem: OnPutInInventory(self.inst), the holder of the slot it went into.
    for (const [key, address] of changed) {
      const entity = this.getEntity(address);
      if (entity && entity !== previous.get(key)) {
        entity.components.inventoryitem.OnPutInInventory(this.holderOf(address.containerId));
      }
    }
    this.notify([...changed.values()], changedEquipmentKinds([...changed.values()]));
    return true;
  }

  /** stackable:Put → perishable:Dilute; items without a saved percent arrive fresh. */
  private dilutedFreshness(current: InventoryStack | null, delta: number, incoming?: number): number {
    const added = incoming ?? 1;
    if (!current) {
      return added;
    }
    const existing = current.freshnessPercent ?? 1;
    return (current.count * existing + delta * added) / (current.count + delta);
  }

  private validRecord(item: { itemId: string; phonographRecord?: string }): boolean {
    if (item.phonographRecord === undefined) {
      return true;
    }
    return (
      item.itemId === 'phonograph' &&
      (item.phonographRecord === 'record' || this.skinSpecs[item.phonographRecord]?.itemId === 'record')
    );
  }

  /** Persists prefab fuel state. Burning and depletion are managed by the prefab. */
  setRemainingFuel(address: SlotAddress, remainingFuel: number): boolean {
    const registration = this.registrationByAddress.get(addressKey(address));
    const stack = registration?.slot.get();
    if (!registration || !stack) {
      return false;
    }
    const spec = this.requireItemSpec(stack.itemId);
    if (spec.maxFuel === undefined || !this.validUses({ remainingFuel }, spec)) {
      return false;
    }
    if (stack.remainingFuel === remainingFuel) {
      return true;
    }
    return registration.slot.getEntity()!.setRemainingFuel(remainingFuel);
  }

  private validUses(
    item: { remainingUses?: number; remainingFuel?: number; freshnessPercent?: number; wet?: boolean },
    spec: InventoryItemSpec,
  ): boolean {
    return (
      (item.remainingUses === undefined ||
        (spec.maxUses !== undefined &&
          Number.isFinite(item.remainingUses) &&
          isWholeSteps(item.remainingUses / (spec.useStep ?? 1)) &&
          (item.remainingUses > 0 || (spec.keepsDepleted === true && item.remainingUses === 0)) &&
          item.remainingUses <= spec.maxUses)) &&
      (item.remainingFuel === undefined ||
        (spec.maxFuel !== undefined &&
          Number.isFinite(item.remainingFuel) &&
          item.remainingFuel >= 0 &&
          item.remainingFuel <= spec.maxFuel)) &&
      (item.freshnessPercent === undefined ||
        (Number.isFinite(item.freshnessPercent) && item.freshnessPercent >= 0 && item.freshnessPercent <= 1)) &&
      (item.wet === undefined || typeof item.wet === 'boolean')
    );
  }

  /** inventory.lua Equip (Lua 1270): an equip slot refuses what its inst may not wear. */
  private isEquipRestricted(address: SlotAddress, entity: ItemEntity | null | undefined): boolean {
    return (
      address.containerId === PLAYER_EQUIPMENT_CONTAINER_ID &&
      entity?.components.equippable?.IsRestricted(this.actor) === true
    );
  }

  private acceptsItem(slot: ItemSlot, spec: InventoryItemSpec, itemId: string, item?: ItemEntity): boolean {
    return (
      !(itemId === 'backpack' && (slot instanceof StorageSlot || slot instanceof PreparedFoodSlot)) &&
      slot.accepts(spec, itemId, item)
    );
  }

  private accessibleBackpackAddress(address: SlotAddress): boolean {
    if (!isBackpackContainerId(address.containerId)) {
      return true;
    }
    const equipped = this.getEntity(equipmentSlotAddress('body'));
    return (
      equipped?.components.container?.canbeopened === true && address.containerId === backpackContainerId(equipped.id)
    );
  }

  private accessibleMaterialSlots(): readonly RegisteredItemSlot[] {
    return this.registrations.filter(
      ({ address, slot }) =>
        address.containerId !== PLAYER_CURSOR_CONTAINER_ID &&
        (!(slot instanceof StorageSlot || slot instanceof PreparedFoodSlot) ||
          (isBackpackContainerId(address.containerId)
            ? this.accessibleBackpackAddress(address)
            : this.accessibleStorageContainerIds.has(address.containerId))),
    );
  }

  private inventorySlots(): readonly RegisteredInventorySlot[] {
    return this.registrations.filter(
      (registration): registration is RegisteredInventorySlot =>
        registration.slot instanceof InventorySlot && registration.address.containerId !== PLAYER_CURSOR_CONTAINER_ID,
    );
  }

  /** inventory.lua GetNextAvailableSlot (Lua 838-843): a worn equipstack item takes more of its stack first. */
  private equipstackSlots(): readonly RegisteredItemSlot[] {
    return this.registrations.filter(
      ({ address, slot }) =>
        address.containerId === PLAYER_EQUIPMENT_CONTAINER_ID &&
        slot.getEntity()?.components.equippable?.equipstack === true,
    );
  }

  private receptionSlots(): readonly RegisteredItemSlot[] {
    return [
      ...this.equipstackSlots(),
      ...this.registrations.filter(
        ({ address, slot }) =>
          address.containerId !== PLAYER_CURSOR_CONTAINER_ID &&
          (slot instanceof InventorySlot ||
            (isBackpackContainerId(address.containerId) && this.accessibleBackpackAddress(address))),
      ),
    ];
  }

  private snapshot(): Map<string, InventoryStack | null> {
    for (const { slot } of this.registrations) {
      slot.getEntity()?.flush();
    }
    return new Map(
      this.registrations.map(({ address, slot }) => [addressKey(address), slot.getEntity()?.snapshot() ?? null]),
    );
  }

  private validEntityAssignments(next: Map<string, InventoryStack | null>): boolean {
    const seen = new Set<string>();
    for (const state of next.values()) {
      if (!state?.entityId) {
        continue;
      }
      if (seen.has(state.entityId)) {
        return false;
      }
      seen.add(state.entityId);
      const entity = this.entities.get(state.entityId);
      if (
        entity &&
        (entity.prefab !== state.itemId ||
          (entity.components.inventoryitem.owner &&
            !this.registrations.some(({ slot }) => slot.getEntity() === entity)))
      ) {
        return false;
      }
    }
    return true;
  }

  private syncBackpackContainers(): void {
    const backpacks = this.entities.containers();
    const live = new Set(backpacks.map(entity => backpackContainerId(entity.id)));
    for (let index = this.registrations.length - 1; index >= 0; index--) {
      const registration = this.registrations[index];
      if (!isBackpackContainerId(registration.address.containerId)) {
        continue;
      }
      const entityId = registration.address.containerId.slice('item:backpack:'.length);
      const parent = this.entities.get(entityId);
      if (
        !live.has(registration.address.containerId) ||
        parent?.components.container?.slots[Number(registration.address.slotKey)] !== registration.slot
      ) {
        this.registrationByAddress.delete(addressKey(registration.address));
        this.registrations.splice(index, 1);
      }
    }
    for (const backpack of backpacks) {
      this.entities.adopt(backpack);
      const container = backpack.components.container!;
      this.bindContainerDrop(backpackContainerId(backpack.id), container);
      container.slots.forEach((slot, index) => {
        const address = backpackSlotAddress(backpack.id, index, container.numslots);
        if (this.registrationByAddress.has(addressKey(address))) {
          return;
        }
        const registration = { address, slot };
        this.registrations.push(registration);
        this.registrationByAddress.set(addressKey(address), registration);
        const child = slot.getEntity();
        if (child) {
          this.configureItem(child);
        }
      });
    }
    const equipped = this.getEntity(equipmentSlotAddress('body'));
    for (const backpack of backpacks) {
      const container = backpack.components.container!;
      if (
        this.isopen &&
        backpack === equipped &&
        container.canbeopened &&
        (container.IsOpenedBy(this) || container.CanOpen())
      ) {
        container.Open(this);
      } else {
        container.Close(this);
      }
    }
  }

  /** The entity holding a slot's items: a backpack's or a world container's inst, else this inventory's owner. */
  private holderOf(containerId: string): ItemOwner {
    if (isBackpackContainerId(containerId)) {
      const backpack = this.entities.get(containerId.slice('item:backpack:'.length));
      if (backpack) {
        return backpack;
      }
    }
    return this.worldContainers.get(containerId)?.inst ?? this.actor;
  }

  /** OnPutInInventory's SetOwner: each held item's owner is its holder entity, with the slot it is in. */
  private bindOwners(): void {
    for (const { address, slot } of this.registrations) {
      const entity = slot.getEntity();
      if (!entity) {
        continue;
      }
      entity.components.inventoryitem.BindHolder(this.holderOf(address.containerId), {
        address: cloneAddress(address),
        DropItem: (item, position) => void this.DropItem(item, true, undefined, position),
        changed: () => {
          if (slot.getEntity() === entity) {
            this.notify([cloneAddress(address)]);
          }
        },
        GiveItem: (item, preferred) => {
          if (preferred !== undefined) {
            this.configureItem(item);
            if (this.receiveAt(preferred, item)) {
              return true;
            }
          }
          if (!this.worldContainers.has(address.containerId) && !isBackpackContainerId(address.containerId)) {
            return this.GiveItem(item);
          }
          this.configureItem(item);
          const slots = this.registrations.filter(
            registration => registration.address.containerId === address.containerId,
          );
          return this.giveToSlots(item, slots, undefined, item.getPosition());
        },
        RemoveItem: wholestack => this.take(address, wholestack ? entity.components.stackable.stacksize : 1, entity),
        remove: () =>
          slot.getEntity() === entity &&
          this.applySlotChanges([
            {
              slot: address,
              itemId: entity.prefab,
              skinId: entity.skinId,
              delta: -entity.components.stackable.stacksize,
            },
          ]),
        replace: prefab => {
          if (slot.getEntity() !== entity) {
            return false;
          }
          const count = entity.components.stackable.stacksize;
          if (
            this.applySlotChanges([
              { slot: address, entityId: entity.id, itemId: entity.prefab, skinId: entity.skinId, delta: -count },
              { slot: address, itemId: prefab, delta: count },
            ])
          ) {
            return true;
          }
          // GiveItem falls back to dropping the replacement beside the holder.
          if (
            !this.applySlotChanges([
              { slot: address, entityId: entity.id, itemId: entity.prefab, skinId: entity.skinId, delta: -count },
            ])
          ) {
            return false;
          }
          const replacement = this.entities.create({ itemId: prefab, count });
          this.configureItem(replacement);
          this.DropItem(replacement, true);
          return true;
        },
      });
    }
  }

  /** Slots a player state restore replaces; world containers keep the items their entities loaded. */
  private playerRegistrations(): RegisteredItemSlot[] {
    return this.registrations.filter(({ address }) => !this.worldContainers.has(address.containerId));
  }

  private commit(next: Map<string, InventoryStack | null>, keepDeparted = false, restore = false): void {
    batch(() => {
      const registrations = restore ? this.playerRegistrations() : this.registrations;
      const old = new Set(registrations.flatMap(({ slot }) => (slot.getEntity() ? [slot.getEntity()!] : [])));
      if (restore) {
        // Every inst leaves its holder first, so that removing a holder does not take its contents with it.
        for (const entity of old) {
          entity.components.inventoryitem.OnRemoved();
        }
        for (const entity of old) {
          this.entities.destroy(entity);
        }
      }
      const retained = new Set<ItemEntity>();
      const prepared = registrations.map(({ address, slot }) => {
        if (restore && isBackpackContainerId(address.containerId)) {
          return { slot, entity: null };
        }
        const state = next.get(addressKey(address));
        if (!state) {
          return { slot, entity: null };
        }
        let entity = state.entityId ? this.entities.get(state.entityId) : undefined;
        entity ??= this.entities.create(state);
        entity.apply(state);
        this.configureItem(entity);
        retained.add(entity);
        return { slot, entity };
      });
      for (const entity of old) {
        if (!retained.has(entity)) {
          entity.components.inventoryitem.OnRemoved();
        }
      }
      for (const { slot, entity } of prepared) {
        slot.setEntity(entity);
      }
      for (const entity of old) {
        if (!retained.has(entity) && !keepDeparted) {
          this.entities.destroy(entity);
        }
      }
      this.syncBackpackContainers();
      this.bindOwners();
    });
  }

  /** The insts the equip slots held at their last commit: inventory.lua's equipslots, as Equip/Unequip left them. */
  private readonly equipped = new Map<EquipmentKind, ItemEntity>();

  private publishEquipmentExistenceState(kind: EquipmentKind): void {
    const address = equipmentSlotAddress(kind);
    if (!this.registrationByAddress.has(addressKey(address))) {
      return;
    }
    const entity = this.getEntity(address);
    const eslot = kind === 'hand' ? 'HANDS' : kind === 'head' ? 'HEAD' : 'BODY';
    const previous = this.equipped.get(kind);
    // inventory.lua Unequip: equippable:Unequip(owner), then "unequip" to the owner, also for a removed inst.
    if (previous && previous !== entity) {
      this.equipped.delete(kind);
      previous.components.equippable?.Unequip(this.actor);
      this.actor.PushEvent('unequip', { item: previous, eslot });
    }
    const publish = <S extends EquipmentSlot>(state: Signal<Equipment<S> | null>, EQUIPSLOTS: S) => {
      state.set(
        entity
          ? Object.freeze({
              itemId: entity.prefab,
              EQUIPSLOTS,
              entity,
              ...(entity.skinId === undefined ? {} : { skinId: entity.skinId }),
            })
          : null,
      );
    };
    if (kind === 'hand') {
      publish(this.handEquipmentExistenceState, 'HANDS');
    } else if (kind === 'head') {
      publish(this.headEquipmentExistenceState, 'HEAD');
    } else {
      publish(this.bodyEquipmentExistenceState, 'BODY');
    }
    // inventory.lua Equip: equippable:Equip(owner), then "equip" to the owner.
    if (entity && entity !== previous) {
      this.equipped.set(kind, entity);
      entity.components.equippable?.Equip(this.actor);
      this.actor.PushEvent('equip', { item: entity, eslot });
    }
  }

  /** The insts the item slots and the cursor held when their events were last pushed. */
  private readonly slotted = new Map<string, ItemEntity>();

  /**
   * inventory.lua RemoveItem's itemlose (Lua 1408, 1418) for every inst that left its item slot or the cursor. Returns
   * the insts that entered an item slot, for GiveItem's itemget (Lua 1151); taking an inst on the cursor has none.
   */
  private publishLostItems(): { readonly slot: number; readonly item: ItemEntity }[] {
    const lost: { readonly slot?: number; readonly activeitem?: boolean; readonly prev_item: ItemEntity }[] = [];
    const entered: { readonly slot: number; readonly item: ItemEntity }[] = [];
    for (const { address, slot } of this.registrations) {
      const activeitem = address.containerId === PLAYER_CURSOR_CONTAINER_ID;
      if (!activeitem && address.containerId !== PLAYER_INVENTORY_CONTAINER_ID) {
        continue;
      }
      const key = addressKey(address),
        previous = this.slotted.get(key),
        item = slot.getEntity();
      if (previous === (item ?? undefined)) {
        continue;
      }
      const index = Number(address.slotKey) + 1;
      if (previous) {
        lost.push(activeitem ? { activeitem, prev_item: previous } : { slot: index, prev_item: previous });
      }
      if (item) {
        this.slotted.set(key, item);
        if (!activeitem) {
          entered.push({ slot: index, item });
        }
      } else {
        this.slotted.delete(key);
      }
    }
    for (const data of lost) {
      this.actor.PushEvent('itemlose', data);
    }
    return entered;
  }

  private notify(changedSlots: readonly SlotAddress[], replacedEquipment: readonly EquipmentKind[] = []): void {
    // inventory.lua: an item leaves its slot (itemlose) before it is equipped, and enters one (itemget) after it is
    // unequipped.
    const entered = this.publishLostItems();
    // Component or unrelated inventory updates must not restart equipment lifecycles.
    for (const kind of replacedEquipment) {
      this.publishEquipmentExistenceState(kind);
    }
    for (const { slot, item } of entered) {
      this.actor.PushEvent('itemget', { item, slot });
    }
    this.listeners.forEach(listener => listener(changedSlots));
    this.revisionState.set(this.revisionState.value + 1);
  }

  private requireItemSpec(itemId: string): InventoryItemSpec {
    const spec = this.itemSpecs.get(itemId);
    if (!spec) {
      throw new Error(`Unknown inventory item: ${itemId}`);
    }
    return spec;
  }
}

/** Fractional steps (book restoration) accumulate float error; whole steps are compared with a tolerance. */
function isWholeSteps(steps: number): boolean {
  return Math.abs(steps - Math.round(steps)) < 1e-9;
}
