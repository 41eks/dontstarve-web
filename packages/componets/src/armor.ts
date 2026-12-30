import type { EventListening } from './entityEvents';
import { createSignal, readonlySignal, createMemo, type Memo, type ReadonlySignal } from '../../signals/src';

export interface ArmorSaveData {
  condition: number;
}

/** The owner side of armor.lua's `inventoryitem.owner:PushEvent`. */
export interface ArmorOwner {
  PushEvent(name: string, data?: unknown): void;
}

/** What a weakness is looked for on: the attacker or its weapon. */
type Tagged = { hasTag(tag: string): boolean };

export interface ArmorInst {
  PushEvent(name: string, data?: unknown): void;
  ListenForEvent: EventListening['ListenForEvent'];
  remove(): boolean;
  readonly components: { readonly inventoryitem: { readonly owner: ArmorOwner | null } };
}

/** armor.lua: condition wears with TakeDamage; absorption is the share of damage the wearer ignores. */
export class Armor {
  private readonly conditionState = createSignal(100);
  private readonly maxconditionState = createSignal(100);
  /** Read-only views; the condition itself is only written through SetCondition. */
  readonly condition: ReadonlySignal<number> = readonlySignal(this.conditionState);
  readonly percent: Memo<number>;
  absorb_percent?: number;
  onfinished?: (inst: ArmorInst) => void;
  ontakedamage?: (inst: ArmorInst, amount: number) => void;
  keeponfinished = false;
  /** Extra wear by attacker or weapon tag; absent while there is none. */
  weakness?: Map<string, number>;
  private readonly inst: ArmorInst;
  private readonly stopPercentChanged: () => void;

  constructor(inst: ArmorInst) {
    this.inst = inst;
    this.percent = createMemo(() => this.conditionState.get() / this.maxconditionState.get());
    // armor.lua PercentChanged: a broken armor tells its wearer.
    this.stopPercentChanged = inst.ListenForEvent('percentusedchange', (_inst, data) => {
      if (data.percent <= 0) {
        this.inst.components.inventoryitem.owner?.PushEvent('armorbroke', { armor: this.inst });
      }
    });
  }

  get maxcondition(): number {
    return this.maxconditionState.value;
  }
  InitCondition(amount: number, absorbPercent: number): void {
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new RangeError('Invalid armor condition');
    }
    this.conditionState.set(amount);
    this.maxconditionState.set(amount);
    this.absorb_percent = absorbPercent;
  }
  /** Lua 66-74. */
  AddWeakness(tag: string, bonus_damage: number): void {
    // Lua 67
    if (bonus_damage <= 0) {
      // Lua 68
      this.RemoveWeakness(tag);
      // Lua 69
    } else if (this.weakness === undefined) {
      // Lua 70
      this.weakness = new Map([[tag, bonus_damage]]);
    } else {
      // Lua 72
      this.weakness.set(tag, bonus_damage);
    }
  }
  /** Lua 76-83. */
  RemoveWeakness(tag: string): void {
    // Lua 77
    if (this.weakness !== undefined) {
      // Lua 78
      this.weakness.delete(tag);
      // Lua 79-81
      if (this.weakness.size === 0) {
        this.weakness = undefined;
      }
    }
  }
  /** Lua 143-154. */
  GetBonusDamage(attacker?: Tagged, weapon?: Tagged): number {
    // Lua 144-146
    if (this.weakness === undefined || attacker === undefined) {
      return 0;
    }
    // Lua 147
    let damage = 0;
    // Lua 148-152
    for (const [k, v] of this.weakness) {
      if ((attacker.hasTag(k) || (weapon !== undefined && weapon.hasTag(k))) && v > damage) {
        damage = v;
      }
    }
    // Lua 153
    return damage;
  }
  SetAbsorption(absorbPercent: number): void {
    this.absorb_percent = absorbPercent;
  }
  GetAbsorption(): number | undefined {
    return this.absorb_percent;
  }
  IsDamaged(): boolean {
    return this.conditionState.value < this.maxconditionState.value;
  }
  GetPercent(): number {
    return this.percent.value;
  }
  SetPercent(amount: number): void {
    this.SetCondition(this.maxcondition * amount);
  }

  SetCondition(amount: number): void {
    const next = Math.min(amount, this.maxcondition);
    this.conditionState.set(next);
    this.inst.PushEvent('percentusedchange', { percent: this.GetPercent() });
    if (next <= 0) {
      this.conditionState.set(0);
      this.onfinished?.(this.inst);
      if (!this.keeponfinished) {
        this.inst.remove();
      }
    }
  }
  TakeDamage(amount: number): void {
    this.SetCondition(this.conditionState.value - amount);
    this.ontakedamage?.(this.inst, amount);
    this.inst.PushEvent('armordamaged', amount);
  }
  Repair(amount: number): void {
    this.SetCondition(this.conditionState.value + amount);
  }

  OnSave(): ArmorSaveData | undefined {
    return this.IsDamaged() ? { condition: this.conditionState.value } : undefined;
  }
  OnLoad(data: Partial<ArmorSaveData>): void {
    if (data.condition !== undefined) {
      this.SetCondition(data.condition);
    }
  }
  dispose(): void {
    this.stopPercentChanged();
    this.percent.dispose();
  }
}
