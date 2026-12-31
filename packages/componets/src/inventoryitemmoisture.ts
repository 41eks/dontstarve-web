export interface InventoryItemMoistureSave {
  moisture?: number;
  wet?: true;
}

/** inventoryitemmoisture.lua's stored state. */
export class InventoryItemMoisture {
  moisture = 0;
  private wet = false;
  private readonly wetness?: { GetIsWet(): boolean; setWet(wet: boolean): boolean };

  constructor(_inst: object, wetness?: { GetIsWet(): boolean; setWet(wet: boolean): boolean }) {
    this.wetness = wetness;
  }

  get iswet(): boolean {
    return this.wetness?.GetIsWet() ?? this.wet;
  }

  set iswet(wet: boolean) {
    if (this.wetness) {
      this.wetness.setWet(wet);
    } else {
      this.wet = wet;
    }
  }

  MakeMoistureAtLeast(min: number): void {
    this.moisture = Math.max(this.moisture, min);
    this.iswet ||= min > 15; // TUNING.MOISTURE_DRY_THRESHOLD
  }

  /** Lua 146-148, and SetMoisture (Lua 150-160) without onlywetwhensaturated; TUNING.MAX_WETNESS is 100. */
  DoDelta(delta: number): void {
    const moisture = this.moisture + delta;
    this.moisture = Math.min(Math.max(moisture, 0), 100);
    if (moisture >= 35) {
      // TUNING.MOISTURE_WET_THRESHOLD
      this.iswet = true;
    } else if (moisture <= 15) {
      // TUNING.MOISTURE_DRY_THRESHOLD
      this.iswet = false;
    }
  }

  OnSave(): InventoryItemMoistureSave {
    return {
      ...(this.moisture > 0 ? { moisture: this.moisture } : {}),
      ...(this.iswet ? { wet: true } : {}),
    };
  }

  OnLoad(data: InventoryItemMoistureSave): void {
    this.moisture = Math.min(100, Math.max(0, data.moisture ?? 0));
    this.iswet = data.wet === true;
  }
}
