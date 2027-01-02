import { ApplyArmorDamage, type ArmorTagged } from './applyDamage';
import { SpawnSaveRecord } from '../../prefab/src/SpawnSaveRecord';
import { SpawnPrefab } from '../../prefab/src/SpawnPrefab';
import { InventorySlot } from './slots';
import type { ItemEntity } from './entity';
import type { EquipmentKind, InventoryStack } from './types';
import type { Vector3 } from 'three';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import type { ContainerInst } from '../../componets/src/container';
import type { CreatureInventorySave } from '../../prefab/src/saveRecord';
import type { EquipmentOwner } from '../../signals/src/equipment';

/** inventory.lua's EQUIPSLOTS names, which OnSave keys equip by, for each equippable's equipslot. */
export const LUA_EQUIPSLOTS: Readonly<Record<EquipmentKind, 'hands' | 'body' | 'head'>> = {
  hand: 'hands',
  body: 'body',
  head: 'head',
};

/** The inventory SwapEquipment trades with: another creature's, or the player's. */
export interface EquipmentInventory {
  GetEquippedItem(eslot: EquipmentKind): ItemEntity | null;
  /** inventory:Unequip(eslot): the item leaves the slot and is no longer held. */
  Unequip(eslot: EquipmentKind): ItemEntity | null;
  Equip(item: ItemEntity): boolean;
  GiveItem(item: ItemEntity): boolean;
}

/** The creature whose inventory this is: its items' owner. */
export interface CreatureInventoryInst {
  readonly id: string;
  hasTag(tag: string): boolean;
  getPosition(): Vector3;
  PushEvent(name: string, data?: unknown): void;
  /** EntityScript:AddChild / RemoveChild: its items are its children. */
  AddChild(child: object): void;
  RemoveChild(child: object): void;
  /** The creature as an equipped inst's callbacks see it: a slot of its AnimState for the item's art. */
  OpenEquipmentView?: EquipmentOwner['OpenEquipmentView'];
}

/** inventory.lua's creature inventory, backed by authoritative inventory slots. */
export class CreatureInventory {
  private readonly slots: InventorySlot[];
  private readonly inst: CreatureInventoryInst;
  /** inventory.lua opencontainers: every inventory has it, so a creature that opens a container is tracked as the player is. */
  readonly opencontainers = new Set<ContainerInst>();
  /** inventory.lua equipslots: what Equip put on the creature, by equipslot. */
  private readonly equipslots = new Map<EquipmentKind, ItemEntity>();
  /** inventory.lua isloading: true while OnLoad equips the saved items. */
  isloading = false;
  constructor(inst: CreatureInventoryInst, maxslots: number) {
    this.inst = inst;
    this.slots = Array.from({ length: maxslots }, () => new InventorySlot());
  }
  /** Lua 589 */
  GetNumSlots() {
    return this.slots.length;
  }
  /** Lua 1773-1786. Creatures have no active cursor or overflow inventory. */
  ConsumeByName(item: string, amount = 1) {
    for (const v of this.GetItems()) {
      if (v.prefab === item) {
        while (amount > 0 && !v.isRemoved && v.components.stackable.Consume()) {
          amount--;
        }
        if (amount <= 0) {
          return;
        }
      }
    }
  }
  /** inventory.lua ApplyDamage. */
  ApplyDamage(damage: number, attacker?: ArmorTagged, weapon?: ArmorTagged): number {
    return ApplyArmorDamage(this.equipslots.values(), damage, attacker, weapon);
  }
  /** inventory.lua IsWearingArmor: an equipped item has armor. */
  IsWearingArmor(): boolean {
    return this.GetEquippedItems().some(item => item.components.armor !== undefined);
  }
  /** inventory.lua ArmorHasTag: an equipped item with armor has the tag. */
  ArmorHasTag(tag: string): boolean {
    return this.GetEquippedItems().some(item => item.components.armor !== undefined && item.hasTag(tag));
  }
  // Lua 384-390
  EquipHasTag(tag: string): boolean | undefined {
    for (const item of this.equipslots.values()) {
      if (item.hasTag(tag)) {
        return true;
      }
    }
    return undefined;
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
    for (const item of this.equipslots.values()) {
      // Lua 2728-2729
      waterproofness += item.components.waterproofer?.GetEffectiveness() ?? 0;
    }
    // Lua 2733: return waterproofness
    return waterproofness;
  }
  /** inventory.lua GetEquippedItem: `self.equipslots[eslot]`. */
  GetEquippedItem(eslot: EquipmentKind): ItemEntity | null {
    return this.equipslots.get(eslot) ?? null;
  }
  /**
   * inventory.lua Equip: the item leaves the ground, the item it replaces goes into the inventory (dropped when it cannot),
   * then equippable:Equip(inst) and `equip`. The heavy-lifting rule drops a heavy body item for a hand item and puts away
   * the hand item for a heavy one. An item another holder still has, or a stack of more than one, is not equipped: what
   * equips here (a trade, a swap, a load) holds one item that nothing owns.
   */
  Equip(item: ItemEntity): boolean {
    const equippable = item.components.equippable;
    if (
      !equippable ||
      item.isRemoved ||
      equippable.IsRestricted(this.inst) ||
      (item.components.inventoryitem.owner && item.components.inventoryitem.owner !== this.inst) ||
      item.components.stackable.stacksize !== 1
    ) {
      return false;
    }
    const eslot = equippable.equipslot;
    const olditem = this.equipslots.get(eslot);
    if (eslot === 'hand') {
      const heavyitem = this.GetEquippedItem('body');
      if (heavyitem?.hasTag('heavy')) {
        this.DropItem(heavyitem, true, true);
      }
    } else if (eslot === 'body' && item.hasTag('heavy')) {
      const handitem = this.GetEquippedItem('hand');
      if (handitem) {
        if (handitem.components.inventoryitem.cangoincontainer) {
          this.Unequip('hand');
          this.GiveItem(handitem);
        } else {
          this.DropItem(handitem, true, true);
        }
      }
    }
    if (olditem === item) {
      return false;
    }
    if (item.components.inventoryitem.owner === this.inst) {
      this.RemoveItem(item);
    }
    if (olditem) {
      this.Unequip(eslot);
      if (!olditem.components.inventoryitem.cangoincontainer) {
        this.DropItem(olditem);
      } else {
        this.GiveItem(olditem);
      }
    }
    item.flush();
    this.PutInEquipSlot(eslot, item);
    item.components.inventoryitem.OnPutInInventory(this.inst);
    equippable.Equip(this.inst);
    this.inst.PushEvent('equip', { item, eslot });
    return true;
  }
  /** The creature holds the equipped inst; inst:Remove() of it frees the slot. */
  private PutInEquipSlot(eslot: EquipmentKind, item: ItemEntity): void {
    this.equipslots.set(eslot, item);
    item.components.inventoryitem.BindHolder(this.inst, {
      address: { containerId: `creature:${this.inst.id}:equip`, slotKey: eslot },
      changed: () => undefined,
      RemoveItem: wholestack => {
        if (this.equipslots.get(eslot) !== item) {
          return null;
        }
        if (!wholestack && item.components.stackable.IsStack()) {
          return item.components.stackable.Get();
        }
        return this.Unequip(eslot);
      },
      remove: () => {
        if (this.equipslots.get(eslot) !== item) {
          return false;
        }
        this.Unequip(eslot);
        item.destroy();
        return true;
      },
      replace: () => false,
    });
  }
  /** inventory.lua Unequip: equippable:Unequip(inst), the slot empties and `unequip` is pushed, also for an empty slot. */
  Unequip(eslot: EquipmentKind): ItemEntity | null {
    const item = this.equipslots.get(eslot) ?? null;
    if (item) {
      item.components.equippable?.Unequip(this.inst);
      this.equipslots.delete(eslot);
      item.components.inventoryitem.OnRemoved();
    }
    this.inst.PushEvent('unequip', { item, eslot });
    return item;
  }
  /**
   * inventory.lua SwapEquipment(other, eslot): each side's item in the slot is unequipped, then equipped by the other
   * side (given to it when the other cannot wear it, as IsRestricted decides).
   */
  SwapEquipment(
    other:
      | { hasTag(tag: string): boolean; readonly components?: { readonly inventory?: EquipmentInventory } }
      | undefined,
    eslot: EquipmentKind,
  ): boolean {
    const otherInventory = other?.components?.inventory;
    if (!other || !otherInventory) {
      return false;
    }
    const mine = this.Unequip(eslot);
    const theirs = otherInventory.Unequip(eslot);
    if (mine) {
      if (mine.components.equippable && !mine.components.equippable.IsRestricted(other)) {
        otherInventory.Equip(mine);
      } else {
        otherInventory.GiveItem(mine);
      }
    }
    if (theirs) {
      if (theirs.components.equippable && !theirs.components.equippable.IsRestricted(this.inst)) {
        this.Equip(theirs);
      } else {
        this.GiveItem(theirs);
      }
    }
    return true;
  }
  IsFull(): boolean {
    return this.slots.every(slot => slot.getEntity() !== null);
  }
  GetItems(): ItemEntity[] {
    return this.slots.flatMap(slot => slot.getEntity() ?? []);
  }
  // Lua 623-636. Creature inventories have no active cursor or overflow container.
  FindItem(fn: (item: ItemEntity) => boolean): ItemEntity | undefined {
    for (const item of this.GetItems()) {
      if (fn(item)) {
        return item;
      }
    }
    return undefined;
  }
  /** inventory.lua GetItemInSlot: slots count from 1. */
  GetItemInSlot(slot: number): ItemEntity | undefined {
    return this.slots[slot - 1]?.getEntity() ?? undefined;
  }
  /** inventory.lua CanAcceptCount, Lua 912-945. Creature inventories have ordinary slots and no overflow. */
  CanAcceptCount(item: ItemEntity): number {
    const stacksize = item.components.stackable.stacksize;
    let acceptcount = 0;
    for (const slot of this.slots) {
      const v = slot.getEntity();
      if (v) {
        if (v.components.stackable.CanStackWith(item)) {
          acceptcount += Math.max(0, v.components.stackable.RoomLeft());
          if (acceptcount >= stacksize) {
            return stacksize;
          }
        }
      } else {
        return stacksize;
      }
    }
    return acceptcount;
  }

  GiveItem(item: ItemEntity): boolean {
    if (item.isRemoved || item.components.inventoryitem.owner) {
      return false;
    }
    item.flush();
    for (const slot of this.slots) {
      const current = slot.getEntity();
      // inventory.lua GiveItem, Lua 1141: a full stack is passed over.
      if (!current || current.components.stackable.IsFull() || !current.components.stackable.CanStackWith(item)) {
        continue;
      }
      current.flush();
      // Settling its freshness can rot the stack away.
      if (current.isRemoved) {
        continue;
      }
      // Lua 1146: leftovers = self.itemslots[slot].components.stackable:Put(inst, src_pos)
      if (!current.components.stackable.Put(item)) {
        return true;
      }
    }
    const index = this.slots.findIndex(slot => slot.getEntity() === null);
    if (index < 0) {
      // inventory.lua gives a full inventory's leftovers to HandleLeftoversFn, else drops them.
      if (this.HandleLeftoversFn) {
        this.HandleLeftoversFn(item);
      } else {
        this.DropItem(item, true, true);
      }
      return true;
    }
    item.flush();
    this.PutInSlot(index, item);
    // inventory.lua 1154-1156
    item.components.equippable?.ToPocket();
    this.inst.PushEvent('gotnewitem', {
      item,
      slot: { containerId: `creature:${this.inst.id}`, slotKey: String(index) },
    });
    return true;
  }
  /** inventory.lua HandleLeftoversFn: an item that did not fit. */
  HandleLeftoversFn?: (leftovers: ItemEntity) => void;
  /** inventory.lua ForEachItem: every slot's item, in slot order. */
  ForEachItem(fn: (item: ItemEntity) => void): void {
    for (const item of this.GetItems()) {
      fn(item);
    }
  }
  /** inventory.lua RemoveItemBySlot: the item leaves slot `slot` (one-based) and stays valid. */
  RemoveItemBySlot(slot: number): ItemEntity | undefined {
    const item = this.GetItemInSlot(slot);
    if (item !== undefined) {
      this.RemoveItem(item);
    }
    return item;
  }
  private PutInSlot(index: number, item: ItemEntity): void {
    const slot = this.slots[index];
    // The creature itself is the item's owner; the slot is its inventory's.
    item.components.inventoryitem.BindHolder(this.inst, {
      address: { containerId: `creature:${this.inst.id}`, slotKey: String(index) },
      changed: () => undefined,
      RemoveItem: wholestack => {
        if (slot.getEntity() !== item) {
          return null;
        }
        if (!wholestack && item.components.stackable.IsStack()) {
          return item.components.stackable.Get();
        }
        this.RemoveItem(item);
        return item;
      },
      remove: () => {
        if (slot.getEntity() !== item) {
          return false;
        }
        slot.setEntity(null);
        item.components.inventoryitem.OnRemoved();
        item.destroy();
        return true;
      },
      replace: prefab => {
        if (slot.getEntity() !== item) {
          return false;
        }
        const replacement = SpawnPrefab(prefab) as ItemEntity | undefined;
        if (replacement === undefined) {
          return false;
        }
        replacement.components.stackable.SetStackSize(item.components.stackable.stacksize);
        this.RemoveItem(item);
        item.destroy();
        this.PutInSlot(index, replacement);
        return true;
      },
    });
    slot.setEntity(item);
    item.PushEvent('onputininventory', this.inst);
    this.inst.PushEvent('itemget', { item, slot: index + 1 });
  }
  /** inventory.lua RemoveItem with wholestack: the item leaves its slot and stays valid. */
  RemoveItem(item: ItemEntity): void {
    const slot = this.slots.find(slot => slot.getEntity() === item);
    if (!slot) {
      return;
    }
    slot.setEntity(null);
    this.inst.PushEvent('itemlose', { prev_item: item, slot: this.slots.indexOf(slot) + 1 });
    item.components.inventoryitem.OnRemoved();
  }
  /**
   * Lua 721-753: the whole stack or one of it, and the inst that was dropped. An item already removed from its slot, as a
   * failed shelf take leaves it, still drops.
   */
  DropItem(item: ItemEntity, wholestack?: boolean, randomdir?: boolean, pos?: ReadonlyVector3): ItemEntity {
    item.flush();
    // Lua 733: item.components.inventoryitem:RemoveFromOwner(wholestack, keepoverstacked) or item
    let dropped = item;
    const { stackable, inventoryitem } = item.components;
    if (!wholestack && inventoryitem.owner && stackable.IsStack()) {
      dropped = stackable.Get();
    } else {
      const eslot = [...this.equipslots].find(([, equipped]) => equipped === item)?.[0];
      if (eslot) {
        this.Unequip(eslot);
      }
      this.RemoveItem(item);
    }
    // Lua 736-740
    const { x, z } = pos ?? this.inst.getPosition();
    dropped.transform.setPosition(x, 0, z);
    dropped.MiniMapEntity?.tileTracker.sync();
    // Lua 743
    dropped.components.inventoryitem.OnDropped(randomdir);
    // Lua 749
    this.inst.PushEvent('dropitem', { item: dropped });
    return dropped;
  }
  TransferInventory(receiver: { components: { inventory?: CreatureInventory } }): void {
    const target = receiver.components.inventory;
    if (!target) {
      return;
    }
    for (const item of this.GetItems()) {
      item.flush();
      this.RemoveItem(item);
      if (!target.GiveItem(item)) {
        this.DropItem(item, true, true);
      }
    }
  }
  /** inventory.lua DropEverything(ondeath, keepequip): the item slots, then (unless keepequip) the equipped items. */
  DropEverything(_ondeath?: boolean, keepequip?: boolean): void {
    for (const item of this.GetItems()) {
      this.DropItem(item, true, true);
    }
    if (!keepequip) {
      for (const item of [...this.equipslots.values()]) {
        this.DropItem(item, true, true);
      }
    }
  }
  /** Lua 1919-1927. Not ported: keepBackpack and keepPreventUnequipping, which no creature's caller passes. */
  DropEquipped(): void {
    for (const item of [...this.equipslots.values()]) {
      this.DropItem(item, true, true);
    }
  }
  /** Lua `pairs(self.equipslots)`: what it wears and holds. */
  GetEquippedItems(): ItemEntity[] {
    return [...this.equipslots.values()];
  }
  /** The items' runtime stacks, as a held creature or machine carries its contents in its own stack. */
  GetSnapshot(): InventoryStack[] {
    return this.GetItems().map(item => {
      item.flush();
      return item.snapshot();
    });
  }
  /** SpawnPrefab of each runtime stack a snapshot carried, given back to this inventory. */
  LoadSnapshot(items: readonly InventoryStack[], spawn: (state: InventoryStack) => ItemEntity): void {
    for (const state of items) {
      this.GiveItem(spawn(state));
    }
  }
  /**
   * inventory.lua OnSave: each persisting item's GetSaveRecord under its one-based slot, and each equipped one under its
   * EQUIPSLOTS name. An inventory that holds nothing saves nothing.
   */
  OnSave(): CreatureInventorySave | undefined {
    const items: CreatureInventorySave['items'] = {};
    this.slots.forEach((slot, index) => {
      const item = slot.getEntity();
      if (item && item.persists) {
        items[String(index + 1)] = item.GetSaveRecord();
      }
    });
    const equip: NonNullable<CreatureInventorySave['equip']> = {};
    for (const [eslot, item] of this.equipslots) {
      if (item.persists) {
        item.flush();
        equip[LUA_EQUIPSLOTS[eslot]] = item.GetSaveRecord();
      }
    }
    if (Object.keys(equip).length) {
      return { items, equip };
    }
    return Object.keys(items).length ? { items } : undefined;
  }
  /** inventory.lua OnLoad: SpawnSaveRecord of each item, then GiveItem(inst, slot); then each equipped one is Equip'd. */
  OnLoad(data: Partial<CreatureInventorySave> | undefined): void {
    const entries = Object.entries(data?.items ?? {});
    const equipped = Object.entries(data?.equip ?? {});
    if (!entries.length && !equipped.length) {
      return;
    }
    this.isloading = true;
    try {
      for (const [slot, record] of entries) {
        const index = Number(slot) - 1;
        if (!Number.isSafeInteger(index) || !this.slots[index] || this.slots[index].getEntity()) {
          throw new RangeError(`Invalid or occupied inventory slot ${slot} for ${record.prefab}`);
        }
        const inst = SpawnSaveRecord(record) as ItemEntity | undefined;
        if (inst !== undefined) {
          this.PutInSlot(index, inst);
        }
      }
      for (const [equipslot, record] of equipped) {
        const item = SpawnSaveRecord(record) as ItemEntity | undefined;
        if (item === undefined) {
          continue;
        }
        if (LUA_EQUIPSLOTS[item.components.equippable?.equipslot ?? 'hand'] !== equipslot || !this.Equip(item)) {
          throw new RangeError(`${record.prefab} cannot be equipped in ${equipslot}`);
        }
      }
    } finally {
      this.isloading = false;
    }
  }
  dispose(): void {
    for (const [eslot, item] of [...this.equipslots]) {
      this.Unequip(eslot);
      item.destroy();
    }
    for (const slot of this.slots) {
      const item = slot.getEntity();
      slot.setEntity(null);
      if (item) {
        item.components.inventoryitem.OnRemoved();
        item.destroy();
      }
    }
  }
}
