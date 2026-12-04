import type { ItemEntity } from '../../inventory/src/entity';
import type { Vector3 } from 'three';
import type { LuaFn } from './luaFn';

interface ShaveableInst {
  addTag(tag: string): void;
  removeTag(tag: string): void;
  getPosition(): Vector3;
}

export interface ShaverInst {
  hasTag(tag: string): boolean;
  readonly components: { readonly inventory?: { GiveItem(item: ItemEntity, source?: Vector3): boolean } };
}
export type ShaveResult = { ok: boolean; reason?: string };
export interface ShaveableSave {
  prize_count?: number;
}

export class Shaveable<Inst extends ShaveableInst = ShaveableInst> {
  private prizePrefab?: string;
  private prizeCount?: number;
  can_shave_test?: LuaFn<[inst: Inst, shaver: ShaverInst, implement: ItemEntity], ShaveResult>;
  on_shaved?: LuaFn<[inst: Inst, shaver: ShaverInst, implement: ItemEntity]>;

  private readonly inst: Inst;
  private readonly spawnPrize: (prefab: string, position: Vector3, fling: boolean) => ItemEntity | undefined;
  constructor(inst: Inst, spawnPrize: (prefab: string, position: Vector3, fling: boolean) => ItemEntity | undefined) {
    this.inst = inst;
    this.spawnPrize = spawnPrize;
  }

  SetPrize(prefab: string, count: number): void {
    this.prizePrefab = prefab;
    this.setPrizeCount(count);
  }

  private setPrizeCount(count?: number): void {
    this.prizeCount = count;
    if (count !== undefined && count > 0) {
      this.inst.addTag('bearded');
    } else {
      this.inst.removeTag('bearded');
    }
  }

  CanShave(shaver: ShaverInst, implement: ItemEntity): ShaveResult {
    return this.can_shave_test?.(this.inst, shaver, implement) ?? { ok: true };
  }

  Shave(shaver: ShaverInst, implement: ItemEntity): ShaveResult {
    const result = this.CanShave(shaver, implement);
    if (!result.ok) {
      return result;
    }
    if (this.prizePrefab && this.prizeCount !== undefined) {
      const position = this.inst.getPosition();
      const inventory = shaver.components.inventory;
      for (let index = 0; index < this.prizeCount; index++) {
        const prize = this.spawnPrize(this.prizePrefab, position, !inventory);
        if (prize) {
          inventory?.GiveItem(prize, position);
        }
      }
    }
    this.on_shaved?.(this.inst, shaver, implement);
    return { ok: true };
  }

  OnSave(): ShaveableSave | undefined {
    return this.prizeCount === undefined ? undefined : { prize_count: this.prizeCount };
  }

  OnLoad(data: ShaveableSave): void {
    this.setPrizeCount(data.prize_count);
  }

  OnRemoveFromEntity(): void {
    this.inst.removeTag('bearded');
  }
}
