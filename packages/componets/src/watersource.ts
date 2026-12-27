export interface WaterSourceInst {
  addTag(tag: string): void;
  removeTag(tag: string): void;
}

/**
 * Lua 1-11. The `available` property setter. A setter and not a derived tag: the prefabs add "watersource" in their
 * pristine state as well, and an unavailable source loses that tag too.
 */
function onavailable(self: { readonly inst: WaterSourceInst }, available: boolean): void {
  // Lua 2-10
  if (available) {
    self.inst.addTag('watersource');
  } else {
    self.inst.removeTag('watersource');
  }
}

/** Lua 13-26: components/watersource.lua `WaterSource`; FILL looks for the tag `available` keeps. */
export class WaterSource<Inst extends WaterSourceInst = WaterSourceInst> {
  readonly inst: Inst;
  private availableValue!: boolean;
  /** watersource.lua onusefn, which Use calls with the inst (inv_rocks_ice.lua melts one ice). */
  onusefn?: (inst: Inst) => void;
  /** The uses a fillable with an override onfill gains from this source, such as the watering can; nil fills it. */
  override_fill_uses?: number;

  constructor(inst: Inst) {
    this.inst = inst;
    // Lua 16: self.available = true
    this.available = true;
  }

  get available(): boolean {
    return this.availableValue;
  }
  set available(available: boolean) {
    this.availableValue = available;
    onavailable(this, available);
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
