export interface InventoryItemMoistureSave {
  moisture?: number;
  wet?: true;
}

/** inventoryitemmoisture.lua's stored state. */
export class InventoryItemMoisture {
  moisture = 0;
  iswet = false;

  constructor(_inst: object) {}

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
