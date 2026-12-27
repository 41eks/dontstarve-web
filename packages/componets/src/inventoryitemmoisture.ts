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
