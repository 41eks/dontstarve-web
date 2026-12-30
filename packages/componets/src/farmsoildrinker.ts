import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { GetTime } from './gameTimeScheduler';
import type { LuaFn } from './luaFn';
import { TheWorld } from '../../prefab/src/TheWorld';

export interface FarmSoilDrinkerSaveData {
  readonly time: { readonly dry?: number; readonly wet?: number };
  /** The game seconds since the last settlement. */
  readonly timer_start_time?: number;
}

/**
 * Lua 2-9: components/farmsoildrinker.lua `FarmSoilDrinker`: how long the plant stood in moist and in dry soil, and how
 * much it drinks. The farming_manager calls it for the plants the world events register.
 */
export class FarmSoilDrinker<Inst extends PrefabInstance = PrefabInstance> {
  readonly inst: Inst;
  /** Lua 5: the settled seconds of each stress zone. */
  readonly time = { dry: 0, wet: 0 };
  /** When the current, unsettled stretch began. */
  timer_start_time!: number;
  getdrinkratefn?: LuaFn<[inst: Inst], number>;
  onsoilmoisturestatechangefn?: LuaFn<[inst: Inst, is_soil_moist: boolean, was_soil_moist: boolean]>;

  constructor(inst: Inst) {
    // Lua 3
    this.inst = inst;
    // Lua 6
    this.Reset();
    // Lua 8
    inst.DoTaskInTime(0, i => TheWorld.PushEvent('ms_registersoildrinker', i));
  }

  /** The entity's removal does not run OnRemoveFromEntity: the farming_manager listens to its `onremove`. */
  OnRemoveEntity(): void {}

  /** Lua 11-13. */
  OnRemoveFromEntity(): void {
    // Lua 12
    TheWorld.PushEvent('ms_unregistersoildrinker', this.inst);
  }

  /** Lua 15-17. */
  CopyFrom(rhs: Pick<FarmSoilDrinker, 'OnSave'>): void {
    // Lua 16
    this.OnLoad(rhs.OnSave());
  }

  /** Lua 19-23. */
  Reset(): void {
    // Lua 20
    this.time.dry = 0;
    // Lua 21
    this.time.wet = 0;
    // Lua 22
    this.timer_start_time = GetTime();
  }

  /** Lua 25-30. The elapsed stretch belongs to the soil as it was; the source leaves `is_soil_moist` unread. */
  UpdateMoistureTime(_is_soil_moist: boolean | undefined, was_soil_moist: boolean): void {
    // Lua 26
    const stress_zone = was_soil_moist ? 'wet' : 'dry';
    // Lua 27
    const cur_time = GetTime();
    // Lua 28
    this.time[stress_zone] = this.time[stress_zone] + (cur_time - this.timer_start_time);
    // Lua 29
    this.timer_start_time = cur_time;
  }

  /** TheWorld.components.farming_manager:IsSoilMoistAtPoint(self.inst.Transform:GetWorldPosition()). */
  private isSoilMoist(): boolean {
    const farming_manager = this.inst.worldServices?.farming_manager;
    if (!farming_manager) {
      throw new Error('farmsoildrinker needs TheWorld.components.farming_manager');
    }
    return farming_manager.IsSoilMoistAtPoint(this.inst.getPosition());
  }

  /** Lua 32-39. */
  CalcPercentTimeHydrated(): number {
    // Lua 33
    const is_moist = this.isSoilMoist();
    // Lua 34
    this.UpdateMoistureTime(undefined, is_moist);
    // Lua 36
    const wet_time = this.time.wet;
    // Lua 37
    const percent = wet_time > 0 ? wet_time / (this.time.dry + wet_time) : 0;
    // Lua 38
    return percent;
  }

  /** Lua 41-43. */
  GetMoistureRate(): number {
    // Lua 42
    return this.getdrinkratefn !== undefined ? this.getdrinkratefn(this.inst) : 0;
  }

  /** Lua 45-49. */
  OnSoilMoistureStateChange(cur_state: boolean, prev_state: boolean): void {
    // Lua 46
    if (this.onsoilmoisturestatechangefn !== undefined) {
      // Lua 47
      this.onsoilmoisturestatechangefn(this.inst, cur_state, prev_state);
    }
  }

  /** Lua 51-58. */
  OnSave(): FarmSoilDrinkerSaveData {
    // Lua 52-55
    const data = {
      time: { ...this.time },
      timer_start_time: GetTime() - this.timer_start_time,
    };
    // Lua 57
    return data;
  }

  /** Lua 60-64. */
  OnLoad(data: FarmSoilDrinkerSaveData): void {
    // Lua 61
    this.time.dry = data.time.dry ?? 0;
    // Lua 62
    this.time.wet = data.time.wet ?? 0;
    // Lua 63
    this.timer_start_time = data.timer_start_time !== undefined ? GetTime() - data.timer_start_time : GetTime();
  }

  /** Lua 66-71. */
  GetDebugString(): string {
    // Lua 67
    const is_moist = this.isSoilMoist();
    // Lua 68
    const updating_time = GetTime() - this.timer_start_time;
    // Lua 70
    const wet = this.time.wet + (is_moist ? updating_time : 0);
    const dry = this.time.dry + (!is_moist ? updating_time : 0);
    return `Ground is ${is_moist ? 'wet' : 'dry'}, Time wet: ${wet.toFixed(2)}, dry: ${dry.toFixed(2)}`;
  }
}
