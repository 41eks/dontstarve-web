export interface WaterSourceInst {
  addTag(tag: string): void;
  removeTag(tag: string): void;
}

/** components/watersource.lua: `available` adds or removes the "watersource" tag that FILL looks for. */
export class WaterSource<Inst extends WaterSourceInst = WaterSourceInst> {
  private readonly inst: Inst;
  private availableValue = true;
  /** watersource.lua onusefn, which Use calls with the inst (inv_rocks_ice.lua melts one ice). */
  onusefn?: (inst: Inst) => void;
  /** The uses a fillable with an override onfill gains from this source, such as the watering can; nil fills it. */
  override_fill_uses?: number;

  constructor(inst: Inst) {
    this.inst = inst;
    // The class property setter runs for the constructor's `self.available = true`.
    inst.addTag('watersource');
  }

  get available(): boolean {
    return this.availableValue;
  }
  /** watersource.lua onavailable. */
  set available(available: boolean) {
    this.availableValue = available;
    if (available) {
      this.inst.addTag('watersource');
    } else {
      this.inst.removeTag('watersource');
    }
  }

  Use(): void {
    this.onusefn?.(this.inst);
  }

  /** Entity removal leaves the tag; only RemoveComponent takes it. */
  OnRemoveEntity(): void {}

  OnRemoveFromEntity(): void {
    this.inst.removeTag('watersource');
  }
}
