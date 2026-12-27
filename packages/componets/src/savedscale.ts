// Scaffold from components/savedscale.lua.
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';

/** savedscale.lua's OnSave record: `x` unless 1, `y` and `z` unless equal to `x`. */
export interface SavedScaleSaveData {
  x?: number;
  y?: number;
  z?: number;
}

/** What savedscale.lua reads from its inst: Transform:GetScale / SetScale. */
export interface SavedScaleInst {
  readonly scale: ReadonlyVector3;
  setScale(x: number, y: number, z: number): void;
}

/** Lua 1-3: components/savedscale.lua `SavedScale`. */
export class SavedScale {
  private readonly inst: SavedScaleInst;

  constructor(inst: SavedScaleInst) {
    // Lua 2: self.inst = inst
    this.inst = inst;
  }

  /** Lua 5-14. */
  OnSave(): SavedScaleSaveData | undefined {
    // Lua 6: local sx, sy, sz = self.inst.Transform:GetScale()
    const { x: sx, y: sy, z: sz } = this.inst.scale;
    // Lua 7-12
    const data: SavedScaleSaveData = {
      ...(sx !== 1 ? { x: sx } : {}),
      ...(sy !== sx ? { y: sy } : {}),
      ...(sz !== sx ? { z: sz } : {}),
    };
    // Lua 13: return next(data) ~= nil and data or nil
    return Object.keys(data).length > 0 ? data : undefined;
  }

  /** Lua 16-19. */
  OnLoad(data: SavedScaleSaveData): void {
    // Lua 17: local scale = data.x or 1
    const scale = data.x ?? 1;
    // Lua 18: self.inst.Transform:SetScale(scale, data.y or scale, data.z or scale)
    this.inst.setScale(scale, data.y ?? scale, data.z ?? scale);
  }
}
