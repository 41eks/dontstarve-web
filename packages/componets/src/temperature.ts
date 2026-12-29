import { dstUnitsToWorld } from '../../animation/src/units';
import { TheSim } from '../../prefab/src/TheSim';
import type { Vector3 } from 'three';
import { createSignal, readonlySignal, watchSignal, type ReadonlySignal } from '../../signals/src';
import type { Heater } from './heater';
import type { UpdatingComponent } from '../../prefab/src/update';

/** inventoryitem.owner, whose fridge and pocket-dimension tags change the held inst's temperature. */
export interface TemperatureOwner {
  hasTag(tag: string): boolean;
}
export interface TemperatureInst {
  readonly isRemoved: boolean;
  readonly components: {
    inventoryitem: { readonly owner: TemperatureOwner | null };
  };
  getPosition(): Vector3;
  GetIsWet(): boolean;
  PushEvent(name: string, data: unknown): void;
  /** EntityScript:StartUpdatingComponent / StopUpdatingComponent. */
  StartUpdatingComponent(cmp: UpdatingComponent): void;
  StopUpdatingComponent(cmp: UpdatingComponent): void;
}
/** temperature.lua ZERO_DISTANCE, in DST units. */
const ZERO_DISTANCE = 10;
/** temperature.lua UPDATE_NOSPAWNLIGHT_MUST_TAGS. */
const UPDATE_NOSPAWNLIGHT_MUST_TAGS: readonly string[] = ['HASHEATER'];

export interface TemperatureSource {
  getPosition(): Vector3;
  readonly components: { heater?: Heater };
  hasTag(tag: string): boolean;
}
export interface TemperatureWorld {
  readonly temperature: ReadonlySignal<number>;
  readonly clock?: ReadonlySignal<{ readonly phase: string }>;
  getLocalTemperature?(position: Vector3): number;
}
export interface TemperatureSaveData {
  readonly current: number;
}

/** temperature.lua's non-player item branch, including refrigeration and world heaters. */
export class Temperature {
  private readonly currentState = createSignal(35);
  readonly current = readonlySignal(this.currentState);
  mintemp = -20;
  maxtemp = 90;
  overheattemp = 70;
  inherentinsulation = 0;
  inherentsummerinsulation = 0;
  private rate = 0;
  private settemp?: number;
  private ignoreheatertags: readonly string[] = ['INLIMBO'];
  private world?: TemperatureWorld;
  private ambient?: ReadonlySignal<number>;
  private clock?: ReadonlySignal<{ readonly phase: string }>;
  private readonly cleanups: (() => void)[] = [];
  private initialized = false;
  private disposed = false;
  private readonly inst: TemperatureInst;
  constructor(inst: TemperatureInst, world?: TemperatureWorld, saved?: TemperatureSaveData) {
    this.inst = inst;
    if (saved) {
      this.currentState.set(saved.current);
      this.initialized = true;
    }
    if (world) {
      this.BindWorld(world);
    }
  }
  BindWorld(world: TemperatureWorld): void {
    if (this.disposed || this.world === world) {
      return;
    }
    this.cleanups.splice(0).forEach(stop => stop());
    this.world = world;
    this.ambient = watchSignal(world.temperature, stop => this.cleanups.push(stop));
    this.clock = world.clock && watchSignal(world.clock, stop => this.cleanups.push(stop));
    if (!this.initialized) {
      // heatrock.lua initializes from TheWorld.state.temperature, before its first update.
      this.currentState.set(this.ambient.value);
      this.initialized = true;
    }
    this.OnUpdate(0);
    if (!this.disposed && !this.inst.isRemoved) {
      this.inst.StartUpdatingComponent(this);
    }
  }
  GetCurrent(): number {
    return this.currentState.value;
  }
  GetMax(): number {
    return this.maxtemp;
  }
  GetAmbientTemperature(): number {
    const owner = this.inst.components.inventoryitem.owner;
    return owner?.hasTag('pocketdimension_container')
      ? (this.ambient?.value ?? 35)
      : (this.world?.getLocalTemperature?.(this.inst.getPosition()) ?? this.ambient?.value ?? 35);
  }
  IgnoreTags(...tags: string[]): void {
    this.ignoreheatertags = ['INLIMBO', ...tags];
  }
  SetTemp(value?: number): void {
    this.settemp = value;
    if (value !== undefined) {
      this.SetTemperature(value);
    }
  }
  SetTemperature(value: number): void {
    if (this.disposed || this.inst.isRemoved) {
      return;
    }
    if (!Number.isFinite(value)) {
      throw new RangeError('Invalid entity temperature');
    }
    const last = this.GetCurrent(),
      current = Math.max(this.mintemp, Math.min(this.maxtemp, value));
    this.currentState.set(current);
    if (current < 0 !== last < 0) {
      this.inst.PushEvent(current < 0 ? 'startfreezing' : 'stopfreezing', undefined);
    }
    if (current > this.overheattemp !== last > this.overheattemp) {
      this.inst.PushEvent(current > this.overheattemp ? 'startoverheating' : 'stopoverheating', undefined);
    }
    this.inst.PushEvent('temperaturedelta', { last, new: current, hasrate: this.rate !== 0 });
  }
  GetInsulation(): readonly [number, number] {
    // Not ported (Lua 258-272): no entity with an inventory has a temperature yet; its worn insulators add up here.
    //   if self.inst.components.inventory ~= nil then
    //       for k, v in pairs(self.inst.components.inventory.equipslots) do
    //           if v.components.insulator ~= nil then
    //               local insulationValue, insulationType = v.components.insulator:GetInsulation()
    //
    //               if insulationType == SEASONS.WINTER then
    //                   winterInsulation = winterInsulation + insulationValue
    //               elseif insulationType == SEASONS.SUMMER then
    //                   summerInsulation = summerInsulation + insulationValue
    //               else
    //                   print(v, " has invalid insulation type: ", insulationType)
    //               end
    //           end
    //       end
    //   end
    const phase = this.clock?.value.phase;
    return [
      Math.max(0, this.inherentinsulation),
      Math.max(0, this.inherentsummerinsulation + (phase === 'dusk' ? 60 : phase === 'night' ? 120 : 0)),
    ];
  }
  DoDelta(delta: number, skipinsulation = false): void {
    const [winter, summer] = this.GetInsulation();
    this.SetTemperature(this.GetCurrent() + delta * (skipinsulation ? 1 : 30 / (30 + (delta > 0 ? summer : winter))));
  }
  OnUpdate(dt: number): void {
    if (this.disposed || this.inst.isRemoved) {
      return;
    }
    if (!Number.isFinite(dt) || dt < 0) {
      throw new RangeError('Invalid temperature dt');
    }
    this.rate = 0;
    if (this.settemp !== undefined) {
      return;
    }
    const current = this.GetCurrent(),
      ambient = this.GetAmbientTemperature();
    const owner = this.inst.components.inventoryitem.owner;
    let minimum = this.mintemp;
    if (owner?.hasTag('fridge') && !owner.hasTag('nocool')) {
      minimum = Math.max(minimum, Math.min(0, ambient));
      this.rate = owner.hasTag('lowcool') ? -0.5 : -1;
    } else {
      let delta = ambient - current;
      if (!owner?.hasTag('pocketdimension_container')) {
        const position = this.inst.getPosition(),
          radius = dstUnitsToWorld(ZERO_DISTANCE);
        const { x, y, z } = position;
        const self: object = this.inst; // a heater found here may be this inst itself; only identity is compared
        const ents = TheSim.FindEntities<TemperatureSource>(
          x,
          y,
          z,
          radius,
          UPDATE_NOSPAWNLIGHT_MUST_TAGS,
          this.ignoreheatertags,
        );
        for (const source of ents) {
          if (source === self) {
            continue;
          }
          const heater = source.components.heater,
            heat = heater?.GetHeat(this.inst);
          if (heat === undefined || !heater || (!heater.IsExothermic() && !heater.IsEndothermic())) {
            continue;
          }
          const distanceSquared = position.distanceToSquared(source.getPosition());
          let factor = heater.ShouldFalloff() ? 1 - distanceSquared / (radius * radius) : 1;
          const cutoff = heater.GetHeatRadiusCutoff();
          if (cutoff !== undefined && distanceSquared > dstUnitsToWorld(cutoff) ** 2) {
            factor = 0;
          }
          if (factor <= 0) {
            continue;
          }
          if (this.inst.GetIsWet()) {
            factor *= heat > 0 ? 0.75 : heat < 0 ? 1 / 0.75 : 1;
          }
          const target = heater.IsExothermic()
            ? heat * factor
            : (heat - this.overheattemp) * factor + this.overheattemp;
          if (heater.IsExothermic() ? target > current : target < current) {
            delta += target - current;
          }
        }
      }
      const [winter, summer] = this.GetInsulation();
      this.rate =
        ambient >= 35
          ? delta > 0
            ? Math.min(delta, 30 / (30 + summer))
            : Math.max(delta, current >= this.overheattemp ? -5 : -1)
          : delta < 0
            ? Math.max(delta, -30 / (30 + winter))
            : Math.min(delta, current <= 0 ? 5 : 1);
    }
    this.SetTemperature(Math.max(minimum, Math.min(this.maxtemp, current + this.rate * dt)));
  }
  OnSave(): TemperatureSaveData {
    return { current: this.GetCurrent() };
  }
  OnLoad(data: TemperatureSaveData): void {
    this.initialized = true;
    this.currentState.set(data.current);
    this.OnUpdate(0);
  }
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.cleanups.splice(0).forEach(stop => stop());
    this.inst.StopUpdatingComponent(this);
    this.world = undefined;
  }
}
