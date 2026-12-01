interface ShadowLevelInst {
  addTag(tag: string): void;
  removeTag(tag: string): void;
}

/** components/shadowlevel.lua: the item's contribution when a shadow user reads its equipment. */
export class ShadowLevel {
  private readonly inst: ShadowLevelInst;
  private level = 1;

  constructor(inst: ShadowLevelInst) {
    this.inst = inst;
    inst.addTag('shadowlevel');
  }
  SetDefaultLevel(level: number): void {
    this.level = level;
  }
  GetCurrentLevel(): number {
    return this.level;
  }
  OnRemoveFromEntity(): void {
    this.inst.removeTag('shadowlevel');
  }
}
