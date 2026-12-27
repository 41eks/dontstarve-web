import type { ItemEntity } from '../../inventory/src/entity';
import { spawnWorldItem } from '../../prefab/src/worldContext';
import { createSignal, readonlySignal } from '@dontstarve-web/signals';
import type { ItemPosition } from './inventoryitem';

/** tuning.lua STACK_SIZE_MEDITEM. */
const STACK_SIZE_MEDITEM = 20;
/** constants.lua MAXUINT. */
const MAXUINT = 4294967295;

// Not ported (Lua 1-9): replica only. `size` publishes the stack size, and the event of SetStackSize and Put carries
// the pickup position that _src_pos hands to the replica.
// local _src_pos = nil
// /** Lua 3-9. */
// function onstacksize(self: Stackable, stacksize: number): void {
//   // Lua 4: self.inst.replica.stackable:SetStackSize(stacksize)
//   // Lua 5: local inventoryitem = self.inst.replica.inventoryitem
//   // Lua 6: inventoryitem ~= nil
//   // Lua 7: inventoryitem:SetPickupPos(_src_pos)
// }

/** Lua 11-21. */
function onmaxsize(self: Stackable, maxsize: number): void {
  // Lua 12: local _ = rawget(self, "_")
  const _ = self._;
  if (
    // Lua 13: _.originalmaxsize[1]
    _.originalmaxsize !== undefined
  ) {
    // The size is ignored at the moment: the new one is what SetIgnoreMaxSize(false) restores.
    // Lua 17: _.originalmaxsize[1] = maxsize
    _.originalmaxsize = maxsize;
    // Lua 18: _.maxsize[1] = math.huge
    _.maxsize = Infinity;
  }
  // Not ported (Lua 20): replica only.
  //   self.inst.replica.stackable:SetMaxSize(maxsize)
}

/** Lua 23-34: components/stackable.lua `Stackable`. The stack belongs to the item, whichever slot holds it. */
export class Stackable {
  readonly inst: ItemEntity;
  /** The values behind `maxsize` and the read-only `originalmaxsize`, as Lua keeps them in `rawget(self, "_")`. */
  readonly _: { maxsize: number; originalmaxsize?: number } = { maxsize: STACK_SIZE_MEDITEM };
  // Lua 26: self.stacksize = 1
  private readonly stacksizeState = createSignal(1);
  /** `stacksize` for whoever follows it, such as the item tile. */
  readonly size = readonlySignal(this.stacksizeState);
  ondestack?: (instance: ItemEntity, inst: ItemEntity) => void;

  constructor(inst: ItemEntity) {
    // Lua 24: self.inst = inst
    this.inst = inst;
    // Lua 27: makereadonly(self, "originalmaxsize"), which has only a getter here.
    // Lua 28: self.maxsize = TUNING.STACK_SIZE_MEDITEM
    this.maxsize = STACK_SIZE_MEDITEM;
  }

  get stacksize(): number {
    return this.stacksizeState.value;
  }
  set stacksize(stacksize: number) {
    this.stacksizeState.set(stacksize);
  }

  get maxsize(): number {
    return this._.maxsize;
  }
  set maxsize(maxsize: number) {
    this._.maxsize = maxsize;
    onmaxsize(this, maxsize);
  }

  get originalmaxsize(): number | undefined {
    return this._.originalmaxsize;
  }

  /** Lua 36-53. */
  SetIgnoreMaxSize(ignoremaxsize: boolean): void {
    // Lua 37: local _ = rawget(self, "_")
    const _ = this._;
    if (
      // Lua 38: ignoremaxsize
      ignoremaxsize
    ) {
      // Lua 39: local old = _.maxsize[1]
      const old = _.maxsize;
      if (
        // Lua 40: old ~= math.huge
        old !== Infinity
      ) {
        // Lua 41: _.originalmaxsize[1] = old
        _.originalmaxsize = old;
        // Lua 42: _.maxsize[1] = math.huge
        _.maxsize = Infinity;
        // Not ported (Lua 43): replica only.
        //   self.inst.replica.stackable:SetIgnoreMaxSize(true)
      }
    } else {
      // Lua 46: local original = _.originalmaxsize[1]
      const original = _.originalmaxsize;
      if (
        // Lua 47: original
        original !== undefined
      ) {
        // Lua 48: _.maxsize[1] = original
        _.maxsize = original;
        // Lua 49: _.originalmaxsize[1] = nil
        _.originalmaxsize = undefined;
        // Not ported (Lua 50): replica only.
        //   self.inst.replica.stackable:SetIgnoreMaxSize(false)
      }
    }
  }

  /** Lua 55-57. */
  IsStack(): boolean {
    // Lua 56: return self.stacksize > 1
    return this.stacksize > 1;
  }

  /** Lua 59-61. */
  StackSize(): number {
    // Lua 60: return self.stacksize
    return this.stacksize;
  }

  /** Lua 63-65. */
  IsFull(): boolean {
    // Lua 64: return self.stacksize >= self.maxsize
    return this.stacksize >= this.maxsize;
  }

  /** Lua 68-70. */
  IsOverStacked(): boolean {
    // Lua 69: return self.stacksize > (self.originalmaxsize or self.maxsize)
    return this.stacksize > (this.originalmaxsize ?? this.maxsize);
  }

  /** Lua 72-86. */
  CanStackWith(item: ItemEntity): boolean {
    if (
      // Lua 73: self.inst.prefab ~= item.prefab
      this.inst.prefab !== item.prefab
    ) {
      // Lua 74: return false
      return false;
    }
    if (
      // Lua 77: self.inst.skinname ~= item.skinname
      this.inst.skinId !== item.skinId
    ) {
      // Lua 78: return false
      return false;
    }
    if (
      // Lua 81: self.inst.stackable_CanStackWithFn and not self.inst.stackable_CanStackWithFn(self.inst, item)
      this.inst.stackable_CanStackWithFn !== undefined &&
      !this.inst.stackable_CanStackWithFn(this.inst, item)
    ) {
      // Lua 82: return false
      return false;
    }
    // Lua 85: return true
    return true;
  }

  /** Lua 88-92. */
  OnSave(): { stack: number } | undefined {
    if (
      // Lua 89: self.stacksize ~= 1
      this.stacksize !== 1
    ) {
      // Lua 90: return {stack = self.stacksize}
      return { stack: this.stacksize };
    }
    return undefined;
  }

  /** Lua 94-97. */
  OnLoad(data: { stack?: number }): void {
    // Lua 95: self.stacksize = math.min(data.stack or self.stacksize, MAXUINT)
    this.stacksize = Math.min(data.stack ?? this.stacksize, MAXUINT);
    // Lua 96: self.inst:PushEvent("stacksizechange", {stacksize = self.stacksize, oldstacksize=1})
    this.inst.PushEvent('stacksizechange', { stacksize: this.stacksize, oldstacksize: 1 });
  }

  /** Lua 99-101. */
  SetOnDeStack(fn: ((instance: ItemEntity, inst: ItemEntity) => void) | undefined): void {
    // Lua 100: self.ondestack = fn
    this.ondestack = fn;
  }

  /** Lua 103-107. */
  SetStackSize(sz: number): void {
    // Lua 104: local old_size = self.stacksize
    const old_size = this.stacksize;
    // Lua 105: self.stacksize = math.min(sz, MAXUINT)
    this.stacksize = Math.min(sz, MAXUINT);
    // inventoryitem.lua 41-46 tells the owner of the event; here its slot publishes the new stack.
    this.inst.components.inventoryitem.slot?.changed();
    // Lua 106: self.inst:PushEvent("stacksizechange", {stacksize = sz, oldstacksize=old_size})
    this.inst.PushEvent('stacksizechange', { stacksize: sz, oldstacksize: old_size });
  }

  /** Lua 109-153. The part taken has no holder yet: see Lua 142-144. */
  Get(num?: number): ItemEntity {
    // Lua 110: local num_to_get = num or 1
    const num_to_get = num ?? 1;
    // Settles the elapsed part of the freshness period, which the part taken then shares.
    this.inst.flush();
    if (
      // Lua 112: self.stacksize > num_to_get
      this.stacksize > num_to_get
    ) {
      // Lua 113: local instance = SpawnPrefab( self.inst.prefab, self.inst.skinname, self.inst.skin_id, nil )
      const instance = spawnWorldItem(this.inst, {
        itemId: this.inst.prefab,
        count: 1,
        ...(this.inst.skinId === undefined ? {} : { skinId: this.inst.skinId }),
      });
      // Lua 115: self:SetStackSize(self.stacksize - num_to_get)
      this.SetStackSize(this.stacksize - num_to_get);
      // Lua 116: instance.components.stackable:SetStackSize(num_to_get)
      instance.components.stackable.SetStackSize(num_to_get);
      // Lua 118: self.ondestack ~= nil
      // Lua 119: self.ondestack(instance, self.inst)
      this.ondestack?.(instance, this.inst);
      if (
        // Lua 122: instance.components.perishable ~= nil. Every item has the component; one that perishes has a time.
        this.inst.components.perishable.perishtime.value !== undefined
      ) {
        // Lua 123: instance.components.perishable.perishremainingtime = self.inst.components.perishable.perishremainingtime
        instance.components.perishable.SetPercent(this.inst.components.perishable.GetPercent());
      }
      // Not ported (Lua 126-132): no curseditem component.
      //   if instance.components.curseditem ~= nil and self.inst.components.curseditem ~= nil then
      //     self.inst.components.curseditem:CopyCursedFields(instance.components.curseditem)
      //     if self.inst:HasTag("applied_curse") then
      //       instance.skipspeech = true
      //       instance:AddTag("applied_curse")
      //     end
      //   end
      // Not ported (Lua 134-139): no rechargeable component.
      //   if instance.components.rechargeable ~= nil and self.inst.components.rechargeable ~= nil then
      //     if not self.inst.components.rechargeable:IsCharged() then
      //       instance.components.rechargeable:SetChargeTime(self.inst.components.rechargeable:GetChargeTime())
      //       instance.components.rechargeable:SetCharge(self.inst.components.rechargeable:GetCharge())
      //     end
      //   end
      // Not ported (Lua 142-144): an inventory here takes only an item without an owner, so the part taken has none until
      // something receives it, as the one InventoryStore.extract splits off.
      //   if self.inst.components.inventoryitem.owner then
      //     instance.components.inventoryitem:OnPutInInventory(self.inst.components.inventoryitem.owner)
      //   end
      // Lua 145: instance.components.inventoryitem:InheritMoisture(self.inst.components.inventoryitem:GetMoisture(), self.inst.components.inventoryitem:IsWet())
      // An item keeps only whether it is wet, not its moisture.
      instance.setWet(this.inst.GetIsWet());
      // Not ported (Lua 146): no inventoryitemtemperature component.
      //   instance.components.inventoryitem:SetTemperature(self.inst.components.inventoryitem:GetTemperature())
      // Lua 149: return instance
      return instance;
    }
    // Lua 152: return self.inst
    return this.inst;
  }

  /**
   * The project shortcut for `stackable:Get():Remove()`: uses up one item without spawning one just to remove it. False when
   * the item is already gone.
   */
  Consume(): boolean {
    this.inst.flush();
    if (this.inst.isRemoved || this.stacksize < 1) {
      return false;
    }
    if (!this.IsStack()) {
      return this.inst.remove();
    }
    this.SetStackSize(this.stacksize - 1);
    return true;
  }

  /** Lua 155-157. */
  RoomLeft(): number {
    // Lua 156: return self.maxsize - self.stacksize
    return this.maxsize - this.stacksize;
  }

  /** Lua 159-204. */
  Put(item: ItemEntity, source_pos?: ItemPosition): ItemEntity | undefined {
    // Lua 160: assert(item ~= self, "cant stack on self" )
    if (item === this.inst) {
      throw new Error('cant stack on self');
    }
    // Lua 161: local ret
    let ret: ItemEntity | undefined;
    if (
      // Lua 162: self:CanStackWith(item)
      this.CanStackWith(item)
    ) {
      // Lua 164: local num_to_add = item.components.stackable.stacksize
      const num_to_add = item.components.stackable.stacksize;
      // Lua 165: local newtotal = self.stacksize + num_to_add
      const newtotal = this.stacksize + num_to_add;
      // Lua 167: local oldsize = self.stacksize
      const oldsize = this.stacksize;
      // Lua 168: local newsize = math.min(self.maxsize, newtotal)
      const newsize = Math.min(this.maxsize, newtotal);
      // Lua 169: local numberadded = newsize - oldsize
      const numberadded = newsize - oldsize;
      const perishremainingtime = item.components.perishable.perishremainingtime;
      if (
        // Lua 171: self.inst.components.perishable ~= nil. Every item has the component; one that perishes has a time.
        perishremainingtime !== undefined
      ) {
        // Lua 172: self.inst.components.perishable:Dilute(numberadded, item.components.perishable.perishremainingtime)
        this.inst.components.perishable.Dilute(numberadded, perishremainingtime);
      }
      if (
        // Lua 176: self.inst.components.inventoryitem:DiluteMoisture(item, numberadded)
        // An item keeps only whether it is wet, not its moisture: a wet item wets the stack.
        item.GetIsWet()
      ) {
        this.inst.setWet(true);
      }
      // Not ported (Lua 177): no inventoryitemtemperature component.
      //   self.inst.components.inventoryitem:DiluteTemperature(item, numberadded)
      // Not ported (Lua 180-182): edible.ts does not port DiluteChill.
      //   if self.inst.components.edible ~= nil then
      //     self.inst.components.edible:DiluteChill(item, numberadded)
      //   end
      // Not ported (Lua 184-186): no curseditem component.
      //   if self.inst.components.curseditem ~= nil then
      //     self.inst.skipspeech = true
      //   end
      if (
        // Lua 188: self.maxsize >= newtotal
        this.maxsize >= newtotal
      ) {
        // Lua 189: item:Remove()
        item.remove();
      } else {
        // Lua 192: item.components.stackable.stacksize = newtotal - self.maxsize
        item.components.stackable.stacksize = newtotal - this.maxsize;
        item.components.inventoryitem.slot?.changed();
        // Lua 194: item:PushEvent("stacksizechange", {stacksize = item.components.stackable.stacksize, oldstacksize=num_to_add, src_pos = source_pos })
        item.PushEvent('stacksizechange', {
          stacksize: item.components.stackable.stacksize,
          oldstacksize: num_to_add,
          src_pos: source_pos,
        });
        // Lua 195: ret = item
        ret = item;
      }
      // Lua 199: self.stacksize = math.min(newsize, MAXUINT)
      this.stacksize = Math.min(newsize, MAXUINT);
      this.inst.components.inventoryitem.slot?.changed();
      // Lua 201: self.inst:PushEvent("stacksizechange", {stacksize = self.stacksize, oldstacksize=oldsize, src_pos = source_pos})
      this.inst.PushEvent('stacksizechange', { stacksize: this.stacksize, oldstacksize: oldsize, src_pos: source_pos });
    }
    // Lua 203: return ret
    return ret;
  }

  // Not ported (Lua 206-212): debug text.
  // /** Lua 206-212. */
  // GetDebugString(): string {
  //   // Lua 207: local str = string.format("%d/%s", self.stacksize, self.maxsize == math.huge and "--" or tostring(self.maxsize))
  //   // Lua 208: self.originalmaxsize
  //   // Lua 209: str = str..string.format("(%d)", self.originalmaxsize)
  //   // Lua 211: return str
  // }
}
