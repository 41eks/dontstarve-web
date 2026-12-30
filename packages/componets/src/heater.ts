import type { LuaFn } from './luaFn';
import { createSignal, readonlySignal } from '../../signals/src';

export interface HeaterInst {
  addTag(tag: string): void;
  removeTag(tag: string): void;
}
export type HeatFn = LuaFn<[inst: HeaterInst, observer: unknown], number | undefined>;
interface HeaterState {
  readonly heat?: number;
  readonly heatfn?: HeatFn;
  readonly exothermic: boolean;
  readonly endothermic: boolean;
  readonly shouldFalloff: boolean;
  readonly radiusCutoff?: number;
  readonly equippedheat?: number;
  readonly carriedheatfn?: HeatFn;
  readonly carriedheatmultiplier: number;
}

/** heater.lua: what an inst gives off around it, worn or carried. The observer's temperature owns heat consumption. */
export class Heater {
  private readonly state = createSignal<HeaterState>(
    Object.freeze({ exothermic: true, endothermic: false, shouldFalloff: true, carriedheatmultiplier: 1 }),
  );
  readonly configuration = readonlySignal(this.state);
  private readonly inst: HeaterInst;
  private disposed = false;
  constructor(inst: HeaterInst) {
    this.inst = inst;
    inst.addTag('HASHEATER');
  }
  private configure(patch: Partial<HeaterState>): void {
    this.state.set(Object.freeze({ ...this.state.value, ...patch }));
  }
  SetHeat(heat?: number): void {
    if (heat !== undefined && !Number.isFinite(heat)) {
      throw new RangeError('Invalid heater output');
    }
    this.configure({ heat });
  }
  SetHeatFn(heatfn: HeatFn | undefined): void {
    this.configure({ heatfn });
  }
  SetThermics(exothermic: boolean, endothermic: boolean): void {
    this.configure({ exothermic, endothermic });
  }
  IsExothermic(): boolean {
    return this.state.value.exothermic;
  }
  IsEndothermic(): boolean {
    return this.state.value.endothermic;
  }
  SetShouldFalloff(shouldFalloff: boolean): void {
    this.configure({ shouldFalloff });
  }
  ShouldFalloff(): boolean {
    return this.state.value.shouldFalloff;
  }
  SetHeatRadiusCutoff(radiusCutoff?: number): void {
    if (radiusCutoff !== undefined && (!Number.isFinite(radiusCutoff) || radiusCutoff < 0)) {
      throw new RangeError('Invalid heat radius');
    }
    this.configure({ radiusCutoff });
  }
  GetHeatRadiusCutoff(): number | undefined {
    return this.state.value.radiusCutoff;
  }
  GetHeat(observer?: unknown): number | undefined {
    const { heat, heatfn } = this.state.value;
    // Lua's `or` preserves zero and falls back only when the function returns nil.
    return heatfn?.(this.inst, observer) ?? heat;
  }
  SetEquippedHeat(equippedheat?: number): void {
    this.configure({ equippedheat });
  }
  SetCarriedHeatFn(carriedheatfn: HeatFn | undefined): void {
    this.configure({ carriedheatfn });
  }
  SetCarriedHeatMultiplier(carriedheatmultiplier: number): void {
    this.configure({ carriedheatmultiplier });
  }
  // Not ported (Lua 59-63): GetHeatRate, which no Lua calls.

  /** Lua 65-71. */
  GetEquippedHeat(): readonly [heat: number | undefined, carriedmult: number] {
    const { equippedheat, carriedheatmultiplier } = this.state.value;
    // Not ported (Lua 66-67): equippedheatfn, which only unported items set.
    // Lua 69: return self.equippedheat, self.carriedheatmultiplier
    return [equippedheat, carriedheatmultiplier];
  }
  /** Lua 73-79. */
  GetCarriedHeat(observer?: unknown): readonly [heat: number | undefined, carriedmult: number] {
    const { carriedheatfn, carriedheatmultiplier } = this.state.value;
    // Lua 75: return self.carriedheatfn(self.inst, observer), self.carriedheatmultiplier
    // Not ported (Lua 77): carriedheat, which only unported items set.
    return [carriedheatfn?.(this.inst, observer), carriedheatmultiplier];
  }
  OnRemoveFromEntity(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.inst.removeTag('HASHEATER');
  }
  dispose(): void {
    this.OnRemoveFromEntity();
  }
}
