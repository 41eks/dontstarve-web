import type { LuaFn } from './luaFn';
interface FurnitureDecorInst {
  addTag(tag: string): void;
  removeTag(tag: string): void;
}

export class FurnitureDecor<Inst extends FurnitureDecorInst = FurnitureDecorInst> {
  decor_animation = 'idle';
  onputonfurniture?: LuaFn<[inst: Inst, furniture: object]>;
  ontakeofffurniture?: LuaFn<[inst: Inst, furniture: object]>;
  private enabled = true;
  private onFurniture = false;

  private readonly inst: Inst;
  constructor(inst: Inst) {
    this.inst = inst;
    inst.addTag('furnituredecor');
  }

  SetEnabled(enabled: boolean): void {
    if (this.enabled === enabled) {
      return;
    }
    this.enabled = enabled;
    if (enabled) {
      this.inst.addTag('furnituredecor');
    } else {
      this.inst.removeTag('furnituredecor');
    }
  }

  IsOnFurniture(): boolean {
    return this.onFurniture;
  }

  PutOnFurniture(furniture: object): void {
    this.onFurniture = true;
    this.onputonfurniture?.(this.inst, furniture);
  }

  TakeOffFurniture(furniture: object): void {
    this.onFurniture = false;
    this.ontakeofffurniture?.(this.inst, furniture);
  }

  OnRemoveFromEntity(): void {
    this.inst.removeTag('furnituredecor');
  }
}
