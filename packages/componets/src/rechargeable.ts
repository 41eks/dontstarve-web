import { createMemo, createSignal, readonlySignal } from '@dontstarve-web/signals';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { LuaFn } from './luaFn';
import { SourceModifierList } from './sourcemodifierlist';

export interface RechargeableSaveData {
  chargetime?: number;
  charge?: number;
}
export type RechargeableFn<Inst> = LuaFn<[inst: Inst]>;

// Not ported (Lua 4-18): replica only. onchargetime, oncurrent and ontotal copy the charge to replica.inventoryitem;
// the item tile reads `charge` instead.
// function onchargetime(self: Rechargeable): void {
//   // Lua 6: self.inst.replica.inventoryitem:SetChargeTime(self:GetRechargeTime())
// }

/** Lua 52-57. */
function StopUpdatingCharge(self: Rechargeable): void {
  if (self.updating) {
    self.updating = false;
    self.inst.StopUpdatingComponent(self);
  }
}

/** Lua 59-64. */
function StartUpdatingCharge(self: Rechargeable): void {
  if (!self.updating) {
    self.updating = true;
    self.inst.StartUpdatingComponent(self);
  }
}

/** Lua 20-38: components/rechargeable.lua `Rechargeable`. */
export class Rechargeable<Inst extends PrefabInstance = PrefabInstance> {
  readonly inst: Inst;
  // Lua 22
  total = 180;
  // Lua 23
  private readonly currentState = createSignal(180);
  /** self.current, which the item tile draws its recharge wheel from. */
  readonly charge = readonlySignal(this.currentState);
  /** What itemtile.lua's rechargechange listener gets as data.percent. */
  readonly percent = readonlySignal(createMemo(() => this.currentState.get() / this.total));
  // Lua 24
  readonly chargetimemod = new SourceModifierList(0, (a, b) => a + b);
  // Lua 25
  chargetime = 30;
  // Lua 26-28
  ondischargedfn?: RechargeableFn<Inst>;
  onchargedfn?: RechargeableFn<Inst>;
  updating = false;

  constructor(inst: Inst) {
    this.inst = inst;
    // Lua 31
    inst.addTag('rechargeable');
  }

  get current(): number {
    return this.currentState.value;
  }

  /** Lua 40-42. */
  OnRemoveFromEntity(): void {
    this.inst.removeTag('rechargeable');
  }

  /** Lua 44-46. */
  SetOnDischargedFn(fn: RechargeableFn<Inst> | undefined): void {
    this.ondischargedfn = fn;
  }

  /** Lua 48-50. */
  SetOnChargedFn(fn: RechargeableFn<Inst> | undefined): void {
    this.onchargedfn = fn;
  }

  /** Lua 66-69. */
  OnUpdate(dt: number): void {
    // Lua 67
    const chargetime = this.chargetime * (1 + this.chargetimemod.Get());
    // Lua 68
    this.SetCharge(chargetime > 0 ? this.current + (dt * this.total) / chargetime : this.total, true);
  }

  /** Lua 71-77. */
  SetMaxCharge(val: number): void {
    // Lua 72
    if (this.total !== val) {
      // Lua 73-75
      this.currentState.set(this.IsCharged() ? val : this.GetPercent() * val);
      this.total = val;
      StartUpdatingCharge(this);
    }
  }

  /** Lua 79-84. */
  SetChargeTime(t: number): void {
    // Lua 80
    if (this.chargetime !== t) {
      this.chargetime = t;
      StartUpdatingCharge(this);
    }
  }

  /** Lua 86-97. */
  SetChargeTimeMod(source: object, key: unknown, mod: number): void {
    // Lua 87
    if (mod === 0) {
      this.RemoveChargeTimeMod(source, key);
    } else {
      // Lua 90-94
      const old = this.chargetimemod.Get();
      this.chargetimemod.SetModifier(source, mod, key);
      if (old !== this.chargetimemod.Get()) {
        StartUpdatingCharge(this);
      }
    }
  }

  /** Lua 99-106. */
  RemoveChargeTimeMod(source: object, key: unknown): void {
    const old = this.chargetimemod.Get();
    this.chargetimemod.RemoveModifier(source, key);
    // Lua 102
    if (old !== this.chargetimemod.Get()) {
      StartUpdatingCharge(this);
    }
  }

  /** Lua 108-110. */
  IsCharged(): boolean {
    return this.current >= this.total;
  }

  /** Lua 112-130. */
  SetCharge(val: number, overtime?: boolean): void {
    // Lua 113
    val = Math.max(0, Math.min(val, this.total));
    // Lua 114
    if (this.current !== val) {
      // Lua 115-117
      const was_charged = this.IsCharged();
      this.currentState.set(val);
      this.inst.PushEvent('rechargechange', { percent: this.GetPercent(), overtime });
      // Lua 118
      if (this.IsCharged()) {
        StopUpdatingCharge(this);
        // Lua 120-122
        if (!was_charged) {
          this.onchargedfn?.(this.inst);
        }
      } else {
        // Lua 124
        StartUpdatingCharge(this);
        // Lua 125-127
        if (was_charged) {
          this.ondischargedfn?.(this.inst);
        }
      }
    }
  }

  /** Lua 132-134. */
  GetChargeTime(): number {
    return this.chargetime;
  }

  /** Lua 136-138. */
  GetCharge(): number {
    return this.current;
  }

  /** Lua 140-143. */
  Discharge(chargetime: number): void {
    this.SetChargeTime(chargetime);
    this.SetCharge(0);
  }

  /** Lua 145-147. */
  GetPercent(): number {
    return this.current / this.total;
  }

  /** Lua 149-151. */
  SetPercent(pct: number): void {
    this.SetCharge(this.total * pct);
  }

  /** Lua 153-155. */
  GetRechargeTime(): number {
    return Math.max(0, this.chargetime * (1 + this.chargetimemod.Get()));
  }

  /** Lua 157-159. */
  GetTimeToCharge(): number {
    return this.IsCharged() ? 0 : (1 - this.GetPercent()) * this.GetRechargeTime();
  }

  /** Lua 161-166. */
  OnSave(): RechargeableSaveData | undefined {
    return this.IsCharged() ? undefined : { chargetime: this.chargetime, charge: this.current };
  }

  /** Lua 168-175. */
  OnLoad(data: RechargeableSaveData): void {
    // Lua 169-171
    if (data.chargetime !== undefined) {
      this.SetChargeTime(data.chargetime);
    }
    // Lua 172-174
    if (data.charge !== undefined) {
      this.SetCharge(data.charge);
    }
  }

  // Not ported (Lua 177-185): GetDebugString.
}
