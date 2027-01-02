import type { LuaFn } from './luaFn';
import type { EquipmentKind } from '../../inventory/src/types';
import type { EquipmentOwner, EquipmentOwnerView } from '../../signals/src/equipment';

export interface EquippableInst {
  GetIsWet(): boolean;
  PushEvent(name: string, data?: unknown): void;
  readonly components?: { readonly burnable?: { StopSmoldering(): void } };
}
/** The wearer as a dapperfn sees it. */
export interface EquippableOwner {
  hasTag(tag: string): boolean;
  readonly components?: {
    readonly sanity?: { IsInsanityMode(): boolean; GetPercent(): number };
  };
}

export type EquippableOnEquipFn<Inst> = LuaFn<[inst: Inst, owner: EquipmentOwner]>;
export type EquippableOnUnequipFn<Inst> = LuaFn<[inst: Inst, owner: EquipmentOwner]>;
export type EquippableOnPocketFn<Inst> = LuaFn<[inst: Inst, owner?: EquipmentOwner]>;
export type EquippableDappernessFn<Inst> = LuaFn<[inst: Inst, owner: EquippableOwner | undefined], number>;

/** equippable.lua: the equip slot, dapperness and the prefab's onequip/onunequip; the owner's inventory calls Equip/Unequip. */
export class Equippable<Inst extends EquippableInst = EquippableInst> {
  equipslot: EquipmentKind;
  /** equippable.lua walkspeedmult: the wearer's locomotor speed multiplier while equipped (nil is 1). */
  walkspeedmult?: number;
  /** equippable.lua restrictedtag: only a player with this tag equips the inst. */
  restrictedtag?: string;
  dapperness = 0;
  insulated = false;
  /** equippable.lua equipstack: a whole stack goes into the equip slot, and later ones of it stack there. */
  equipstack = false;
  is_magic_dapperness = false;
  dapperfn?: EquippableDappernessFn<Inst>;
  isequipped = false;
  onequipfn?: EquippableOnEquipFn<Inst>;
  onunequipfn?: EquippableOnUnequipFn<Inst>;
  onpocketfn?: EquippableOnPocketFn<Inst>;
  readonly inst: Inst;
  /** The owner's view for this equip; its AnimState slot is closed after onunequip. */
  private view?: EquipmentOwnerView;

  constructor(inst: Inst, equipslot: EquipmentKind) {
    this.inst = inst;
    this.equipslot = equipslot;
  }
  SetOnEquip(fn: EquippableOnEquipFn<Inst> | undefined): void {
    this.onequipfn = fn;
  }
  SetOnUnequip(fn: EquippableOnUnequipFn<Inst> | undefined): void {
    this.onunequipfn = fn;
  }
  SetOnPocket(fn: EquippableOnPocketFn<Inst> | undefined): void {
    this.onpocketfn = fn;
  }
  IsEquipped(): boolean {
    return this.isequipped;
  }
  Equip(owner: EquipmentOwner): void {
    this.isequipped = true;
    this.inst.components?.burnable?.StopSmoldering();
    this.view?.close();
    this.view = owner.OpenEquipmentView?.(this.inst);
    this.onequipfn?.(this.inst, this.view ?? owner);
    this.inst.PushEvent('equipped', { owner });
  }
  /** An inventory took the inst into an item slot or in its hand, rather than equipping it. */
  ToPocket(owner?: EquipmentOwner): void {
    this.onpocketfn?.(this.inst, owner);
  }
  Unequip(owner: EquipmentOwner): void {
    this.isequipped = false;
    const view = this.view;
    this.view = undefined;
    this.onunequipfn?.(this.inst, view ?? owner);
    view?.close();
    this.inst.PushEvent('unequipped', { owner });
  }
  /** Lua 147-162. Not ported: possessedbody and linkeditem, which nothing ported has. */
  IsRestricted(target: Pick<EquippableOwner, 'hasTag'>): boolean {
    // Lua 148-151
    if (!target.hasTag('player')) {
      return false;
    }
    // Lua 159-161
    return !!this.restrictedtag && !target.hasTag(this.restrictedtag);
  }
  IsInsulated(): boolean {
    return this.insulated;
  }
  /** equippable.lua GetWalkSpeedMult; the owner's vigorbuff and speed modifier fn are not ported. */
  GetWalkSpeedMult(): number {
    return this.walkspeedmult ?? 1;
  }
  SetDappernessFn(fn: EquippableDappernessFn<Inst> | undefined): void {
    this.dapperfn = fn;
  }
  GetDapperness(owner?: EquippableOwner, ignoreWetness = false): number {
    let dapperness = this.dapperfn ? this.dapperfn(this.inst, owner) : this.dapperness;
    if (!ignoreWetness && this.inst.GetIsWet()) {
      dapperness -= 0.1;
    } // TUNING.WET_ITEM_DAPPERNESS
    return dapperness;
  }
}
