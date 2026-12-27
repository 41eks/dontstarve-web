import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { LuaFn } from './luaFn';

/** Lua `return success, failreason`. */
export type UseableTargetedItemResult = readonly [success: boolean, failreason?: string];
/** onusefn(inst, target, doer): `doer` is nil when a save restores the use. */
export type UseableTargetedItemOnUseFn<Inst, Target, Doer> = LuaFn<
  [inst: Inst, target: Target, doer: Doer | undefined],
  UseableTargetedItemResult
>;

/** components/useabletargeteditem.lua: an item used on a target, and in use until it is stopped. */
export class UseableTargetedItem<Inst extends PrefabInstance = PrefabInstance, Target = PrefabInstance, Doer = object> {
  readonly inst: Inst;
  private _inuse_targeted = false;
  private _inventory_disableable = false;
  private _useabletargetprefab?: string;
  private onusefn?: UseableTargetedItemOnUseFn<Inst, Target, Doer>;
  private onstopusefn?: LuaFn<[inst: Inst]>;
  // Not ported: canselftarget (Lua 17-19, 44, 101-103), useablemounted (Lua 31-37, 76-78, 85-87) and
  // usingdoesnottoggleuseability (Lua 105-107): nothing ported uses such an item on itself, mounted or repeatedly.

  // Lua 39-53
  constructor(inst: Inst) {
    this.inst = inst;
  }

  get inuse_targeted(): boolean {
    return this._inuse_targeted;
  }
  // Lua 1-7: oninuse_targeted
  set inuse_targeted(inuse_targeted: boolean) {
    this._inuse_targeted = inuse_targeted;
    if (inuse_targeted) {
      this.inst.addTag('inuse_targeted');
    } else {
      this.inst.removeTag('inuse_targeted');
    }
  }

  get inventory_disableable(): boolean {
    return this._inventory_disableable;
  }
  // Lua 9-15: on_inventory_disableable
  set inventory_disableable(newval: boolean) {
    this._inventory_disableable = newval;
    if (newval) {
      this.inst.addTag('useabletargeteditem_inventorydisable');
    } else {
      this.inst.removeTag('useabletargeteditem_inventorydisable');
    }
  }

  get useabletargetprefab(): string | undefined {
    return this._useabletargetprefab;
  }
  // Lua 21-29: ontargetprefab
  set useabletargetprefab(newprefab: string | undefined) {
    const oldprefab = this._useabletargetprefab;
    this._useabletargetprefab = newprefab;
    if (oldprefab !== undefined) {
      this.inst.removeTag(`${oldprefab}_targeter`);
    }
    if (newprefab !== undefined) {
      this.inst.addTag(`${newprefab}_targeter`);
    }
  }

  // Lua 63-79
  OnRemoveFromEntity(): void {
    if (this.inuse_targeted) {
      this.inst.removeTag('inuse_targeted');
    }
    if (this.inventory_disableable) {
      this.inst.removeTag('useabletargeteditem_inventorydisable');
    }
    if (this.useabletargetprefab !== undefined) {
      this.inst.removeTag(`${this.useabletargetprefab}_targeter`);
    }
  }

  // Lua 81-83
  SetTargetPrefab(prefab_name: string | undefined): void {
    this.useabletargetprefab = prefab_name;
  }

  // Lua 89-91
  SetOnUseFn(fn: UseableTargetedItemOnUseFn<Inst, Target, Doer> | undefined): void {
    this.onusefn = fn;
  }

  // Lua 93-95
  SetOnStopUseFn(fn: LuaFn<[inst: Inst]> | undefined): void {
    this.onstopusefn = fn;
  }

  // Lua 97-99
  SetInventoryDisable(value: boolean): void {
    this.inventory_disableable = value;
  }

  // Lua 109-111
  CanInteract(): boolean {
    return !this.inuse_targeted;
  }

  // Lua 113-129
  StartUsingItem(target: Target, doer?: Doer): UseableTargetedItemResult {
    const [success, failreason]: UseableTargetedItemResult = this.onusefn
      ? this.onusefn(this.inst, target, doer)
      : [true];
    if (success && this.inst.isValid()) {
      this.inuse_targeted = true;
    }
    return [success, failreason];
  }

  // Lua 131-137
  StopUsingItem(): void {
    this.inuse_targeted = false;
    this.onstopusefn?.(this.inst);
  }
}
