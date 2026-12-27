import type { PrefabInstance } from '../../prefab/src/prefabInstance';

/** scaler.lua OnSave. */
export interface ScalerSave {
  scale: number;
}

/** components/scaler.lua: the size of an entity, and what its prefab changes with it. */
export class Scaler<Inst extends PrefabInstance = PrefabInstance> {
  readonly inst: Inst;
  scale: number;
  /** Set by the prefab: its stats at a new scale. */
  OnApplyScale?: (inst: Inst, scale: number) => void;

  // Lua 2-5
  constructor(inst: Inst) {
    this.inst = inst;
    this.scale = 1;
  }

  // Lua 7-13
  ApplyScale(): void {
    this.inst.setScale(this.scale, this.scale, this.scale);
    if (this.OnApplyScale) {
      this.OnApplyScale(this.inst, this.scale);
    }
  }

  // Lua 15-20
  OnSave(): ScalerSave {
    return {
      scale: this.scale,
    };
  }

  // Lua 22-26
  OnLoad(data: Partial<ScalerSave> | undefined): void {
    if (data && data.scale !== undefined) {
      this.SetScale(data.scale);
    }
  }

  // Lua 28-31
  SetScale(scale: number): void {
    this.scale = scale;
    this.ApplyScale();
  }
}
