import { SpawnPrefab } from '../../prefab/src/SpawnPrefab';
import type { LuaFn } from './luaFn';

/** The cooked item: its perishable takes the cooked freshness. */
export interface CookProduct {
  readonly components?: { readonly perishable?: { SetPercent(percent: number): void } };
}

export interface CookableInst {
  addTag(tag: string): void;
  removeTag(tag: string): void;
  hasTag(tag: string): boolean;
  readonly components: { readonly perishable?: { GetPercent(): number } };
}

/**
 * cookable.lua: the item advertises the cookable tag, and Cook makes its product, which keeps half the freshness the raw
 * item lost unless the item is a small creature.
 */
export class Cookable<Inst extends CookableInst = CookableInst, Cooker = unknown, Chef = unknown> {
  readonly inst: Inst;
  /** cookable.product: the product's prefab, or a function of (inst, cooker, chef) that returns it. */
  product?: string | LuaFn<[inst: Inst, cooker: Cooker, chef: Chef], string>;
  oncooked?: LuaFn<[inst: Inst, cooker: Cooker, chef: Chef]>;

  constructor(inst: Inst) {
    this.inst = inst;
    inst.addTag('cookable');
  }

  OnRemoveFromEntity(): void {
    this.inst.removeTag('cookable');
  }

  SetOnCookedFn(fn: LuaFn<[inst: Inst, cooker: Cooker, chef: Chef]> | undefined): void {
    this.oncooked = fn;
  }

  /** Cookable:Cook: run oncooked, then spawn the product. The caller places or gives the product. */
  Cook(cooker: Cooker, chef: Chef): CookProduct | undefined {
    this.oncooked?.(this.inst, cooker, chef);
    if (this.product === undefined) {
      return undefined;
    }
    const prod = SpawnPrefab(
      typeof this.product === 'string' ? this.product : this.product(this.inst, cooker, chef),
    ) as CookProduct | undefined;
    if (!prod) {
      return undefined;
    }
    const perishable = this.inst.components.perishable;
    if (perishable && prod.components?.perishable && !this.inst.hasTag('smallcreature')) {
      prod.components.perishable.SetPercent(1 - (1 - perishable.GetPercent()) * 0.5);
    }
    return prod;
  }
}
