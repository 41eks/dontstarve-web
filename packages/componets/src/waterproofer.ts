interface WaterProoferInst {
  addTag(tag: string): void;
  removeTag(tag: string): void;
  readonly components: { readonly inventoryitem?: { EnableMoisture(enabled: boolean): void } };
}

/** waterproofer.lua: the gear stays dry independently of how much rain it blocks for its wearer. */
export class WaterProofer {
  private readonly inst: WaterProoferInst;
  private effectiveness = 1;

  constructor(inst: WaterProoferInst) {
    this.inst = inst;
    inst.addTag('waterproofer');
    inst.components.inventoryitem?.EnableMoisture(false);
  }

  SetEffectiveness(value: number): void {
    this.effectiveness = value;
  }

  GetEffectiveness(): number {
    return this.effectiveness;
  }

  OnRemoveFromEntity(): void {
    this.inst.removeTag('waterproofer');
    this.inst.components.inventoryitem?.EnableMoisture(true);
  }
}
