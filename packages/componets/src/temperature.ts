import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { createSignal, GetTime, peekWorldContent, WorldContentKey } from '../../signals/src';
import type { ItemEntity } from '../../inventory/src/entity';
import type { InventoryStore } from '../../inventory/src/store';
import type { EntityTask, PrefabInstance } from '../../prefab/src/prefabInstance';
import { TheSim } from '../../prefab/src/TheSim';
import type { Heater } from './heater';
import type { InsulationType } from './insulator';
import { SourceModifierList } from './sourcemodifierlist';
import { GetTemperatureAtXZ, GetWorldTemperature, OVERHEAT_TEMP, STARTING_TEMP } from './temperatureoverrider';
import { TheWorld } from '../../prefab/src/TheWorld';

// tuning.lua
const SEG_TIME = 30;
const MAX_ENTITY_TEMP = 90;
const MIN_ENTITY_TEMP = -20;
const WILSON_HEALTH = 150;
const FREEZING_KILL_TIME = 120;
const MOISTURE_TEMP_PENALTY = 30;
const DUSK_INSULATION_BONUS = SEG_TIME * 2;
const NIGHT_INSULATION_BONUS = SEG_TIME * 4;
const WARM_DEGREES_PER_SEC = 1;
const THAW_DEGREES_PER_SEC = 5;
const WET_HEAT_FACTOR_PENALTY = 0.75;
const HOT_FOOD_WARMING_THRESHOLD = 62;
const COLD_FOOD_CHILLING_THRESHOLD = 12;

// Lua 4-5, in world units.
const ZERO_DISTANCE = dstUnitsToWorld(10);
const ZERO_DISTSQ = ZERO_DISTANCE * ZERO_DISTANCE;

// Lua 309-310
const UPDATE_SPAWNLIGHT_ONEOF_TAGS = ['HASHEATER', 'spawnlight'];
const UPDATE_NOSPAWNLIGHT_MUST_TAGS = ['HASHEATER'];

/** What temperature.lua reads of its inst: a player, or an item such as the thermal stone. */
export type TemperatureInst = Pick<
  PrefabInstance,
  | 'DoTaskInTime'
  | 'getPosition'
  | 'GetDistanceSqToInst'
  | 'PushEvent'
  | 'StartUpdatingComponent'
  | 'worldServices'
  | 'isRemoved'
> & {
  /** health.lua reads the same field: the inst is between a teleporter's two ends. */
  readonly is_teleporting?: boolean;
  hasTag(tag: string): boolean;
  GetIsWet(): boolean;
  readonly components: {
    readonly inventoryitem?: { readonly owner: { hasTag(tag: string): boolean } | null };
    readonly inventory?: object;
    readonly health?: {
      IsInvincible(): boolean;
      DoDelta(amount: number, overtime?: boolean, cause?: string): unknown;
    };
    readonly moisture?: { GetMoisturePercent(): number };
    readonly beard?: { GetInsulation(): number };
  };
};

export interface TemperatureSaveData {
  readonly current: number;
  /** What the food in the belly adds each second, and for how many seconds more. */
  readonly bellytemperaturedelta?: number;
  readonly bellytime?: number;
}

/** The player's inventory, the only one whose items warm, cool and insulate an inst that has a temperature. */
type HeatedInventory = Pick<InventoryStore, 'equipslots' | 'itemslots' | 'GetOverflowContainer' | 'GetActiveItem'>;

// Not ported (Lua 13-22): onsheltered. No entity has the sheltered component that pushes `sheltered`.
//   local function onsheltered(inst, data)
//       if type(data) == "table" then
//           inst.components.temperature.sheltered = data.sheltered
//           if data.level then
//               inst.components.temperature.sheltered_level = data.level
//           end
//       else
//           inst.components.temperature.sheltered = data
//       end
//   end

/** Lua 374-376, 384-386, 396-398, 407-409: whether a worn or carried heat of this heater reaches the inst. */
function AffectsCurrent(heater: Heater, heat: number, current: number): boolean {
  return (heat > current && heater.IsExothermic()) || (heat < current && heater.IsEndothermic());
}

/**
 * Lua 24-66: components/temperature.lua `Temperature`.
 *
 * Property setters (Lua 7-11): `current` → `oncurrent` feeds player_classified, whose reader here is the signal itself.
 */
export class Temperature {
  readonly inst: TemperatureInst;
  settemp?: number;
  readonly current = createSignal(STARTING_TEMP);
  maxtemp: number;
  mintemp: number;
  overheattemp: number;
  hurtrate: number;
  inherentinsulation: number;
  inherentsummerinsulation: number;
  private ignoreheatertags: readonly string[];
  usespawnlight?: boolean;
  maxmoisturepenalty: number;
  externalheaterpower: number;
  /** Lua 232: the modifiers of each insulation type. */
  private readonly insulation_modifiers = {
    winter: new SourceModifierList(0, (a, b) => a + b),
    summer: new SourceModifierList(0, (a, b) => a + b),
  };
  private bellytemperaturedelta?: number;
  /** When the food's temperature ends. */
  private bellytime?: number;
  private bellytask?: EntityTask;
  private delta: number;
  private rate: number;

  constructor(inst: TemperatureInst) {
    // Lua 25-31
    this.inst = inst;
    this.maxtemp = MAX_ENTITY_TEMP;
    this.mintemp = MIN_ENTITY_TEMP;
    this.overheattemp = OVERHEAT_TEMP;
    this.hurtrate = WILSON_HEALTH / FREEZING_KILL_TIME;
    // Not ported (Lua 32): overheathurtrate, which only Willow sets.
    // Lua 33-34
    this.inherentinsulation = 0;
    this.inherentsummerinsulation = 0;
    // Not ported (Lua 35): shelterinsulation; see onsheltered.
    //   self.shelterinsulation = TUNING.INSULATION_MED_LARGE
    // Lua 36-38: bellytemperaturedelta, bellytime and bellytask are nil.
    // Lua 39: self.ignoreheatertags = { "INLIMBO" }
    this.ignoreheatertags = ['INLIMBO'];
    // Lua 43: self.maxmoisturepenalty = TUNING.MOISTURE_TEMP_PENALTY
    this.maxmoisturepenalty = MOISTURE_TEMP_PENALTY;
    // Not ported (Lua 46): totalmodifiers; see SetModifier.
    //   self.totalmodifiers = 0
    // Lua 47-49
    this.externalheaterpower = 0;
    this.delta = 0;
    this.rate = 0;
    // Not ported (Lua 51-53): see onsheltered.
    //   self.sheltered = false
    //   self.sheltered_level = 1
    //   self.inst:ListenForEvent("sheltered", onsheltered)
    // Lua 55: self:OnUpdate(0)
    this.OnUpdate(0);
    // Lua 56: self.inst:StartUpdatingComponent(self)
    this.inst.StartUpdatingComponent(this);
  }

  // Not ported (Lua 63-69): only Willow, who is not selectable, has rates of her own.
  // SetFreezingHurtRate(rate: number): void {
  //   // Lua 64: self.hurtrate = rate
  //   this.hurtrate = rate;
  // }
  // SetOverheatHurtRate(rate: number): void {
  //   // Lua 68: self.overheathurtrate = rate
  //   TODO<void>(69);
  // }

  /** Lua 71-83. */
  DoDelta(delta: number, skipinsulation?: boolean): void {
    if (!skipinsulation) {
      // Lua 73: local winterInsulation,summerInsulation = self:GetInsulation()
      const [winterInsulation, summerInsulation] = this.GetInsulation();
      if (delta > 0) {
        // Lua 76
        delta = delta * (SEG_TIME / (SEG_TIME + summerInsulation));
      } else {
        // Lua 78
        delta = delta * (SEG_TIME / (SEG_TIME + winterInsulation));
      }
    }
    // Lua 82: self:SetTemperature(self.current + delta)
    this.SetTemperature(this.current.value + delta);
  }

  /** Lua 85-92: `local function ClearBellyTemperature`. */
  private ClearBellyTemperature(): void {
    // Lua 86-91
    this.bellytemperaturedelta = undefined;
    this.bellytime = undefined;
    this.bellytask?.Cancel();
    this.bellytask = undefined;
  }

  /** Lua 94-101. */
  SetTemperatureInBelly(delta: number, duration: number): void {
    // Lua 95-96
    this.bellytemperaturedelta = delta;
    this.bellytime = GetTime() + duration;
    // Lua 97-99
    this.bellytask?.Cancel();
    // Lua 100
    this.bellytask = this.inst.DoTaskInTime(duration, () => this.ClearBellyTemperature());
  }

  /** Lua 103-109. Not ported: player_classified and the sheltered listener; see onsheltered. */
  OnRemoveFromEntity(): void {
    // Lua 104
    this.ClearBellyTemperature();
  }

  /** Lua 111-113. */
  GetCurrent(): number {
    return this.current.value;
  }

  /** Lua 115-117. */
  GetMax(): number {
    return this.maxtemp;
  }

  /** Lua 119-126. */
  OnSave(): TemperatureSaveData {
    return {
      current: this.current.value,
      // Lua 123-124
      ...(this.bellytemperaturedelta === undefined
        ? {}
        : { bellytemperaturedelta: this.bellytemperaturedelta, bellytime: this.bellytime! - GetTime() }),
    };
  }

  /** Lua 128-153. */
  OnLoad(data: Partial<TemperatureSaveData>): void {
    // Lua 129-131
    if (data.bellytemperaturedelta !== undefined) {
      this.SetTemperatureInBelly(data.bellytemperaturedelta, data.bellytime!);
    }
    if (
      // Lua 133: data.current ~= nil and self.current ~= data.current
      data.current !== undefined &&
      this.current.value !== data.current
    ) {
      if (
        // Lua 134: self.inst.isplayer
        this.inst.hasTag('player')
      ) {
        // Lua 135-137: the world updates while players are logged off.
        const world_temp = GetWorldTemperature();
        if (
          // Lua 139: data.current > self.current
          data.current > this.current.value
        ) {
          if (
            // Lua 140: world_temp > self.current
            world_temp > this.current.value
          ) {
            // Lua 141-142
            this.current.set(Math.min(data.current, world_temp));
            this.OnUpdate(0);
          }
        } else if (
          // Lua 144: world_temp < self.current
          world_temp < this.current.value
        ) {
          // Lua 145-146
          this.current.set(Math.max(data.current, world_temp));
          this.OnUpdate(0);
        }
      } else {
        // Lua 149-150
        this.current.set(data.current);
        this.OnUpdate(0);
      }
    }
  }

  /** Lua 155-157. */
  IgnoreTags(...args: string[]): void {
    this.ignoreheatertags = ['INLIMBO', ...args];
  }

  /** Lua 159-164. Without a temperature the inst follows its surroundings again. */
  SetTemp(temp?: number): void {
    this.settemp = temp;
    if (temp !== undefined) {
      this.SetTemperature(temp);
    }
  }

  /** Lua 166-179. */
  SetTemperature(value: number): void {
    if (!Number.isFinite(value)) {
      throw new RangeError('Invalid entity temperature');
    }
    // Lua 167: local last = self.current
    const last = this.current.value;
    // Lua 168: self.current = math.clamp(value, self.mintemp, self.maxtemp)
    const current = Math.max(this.mintemp, Math.min(value, this.maxtemp));
    this.current.set(current);
    if (
      // Lua 170: (self.current < 0) ~= (last < 0)
      current < 0 !==
      last < 0
    ) {
      // Lua 171
      this.inst.PushEvent(current < 0 ? 'startfreezing' : 'stopfreezing');
    }
    if (
      // Lua 174: (self.current > self.overheattemp) ~= (last > self.overheattemp)
      current > this.overheattemp !==
      last > this.overheattemp
    ) {
      // Lua 175
      this.inst.PushEvent(current > this.overheattemp ? 'startoverheating' : 'stopoverheating');
    }
    // Lua 178
    this.inst.PushEvent('temperaturedelta', { last, new: current, hasrate: this.rate !== 0 });
  }

  // Not ported (Lua 181-188): GetDebugString, the debug overlay's text.

  /** Lua 190-192. */
  IsFreezing(): boolean {
    return this.current.value < 0;
  }

  /** Lua 194-196. */
  IsOverheating(): boolean {
    return this.current.value > this.overheattemp;
  }

  // Not ported (Lua 198-229): SetModifier and RemoveModifier, which no ported prefab calls; totalmodifiers stays 0.
  // SetModifier(name: string, value: number | undefined): void { ... }
  // RemoveModifier(name: string): void { ... }

  /** Lua 231-239. */
  SetInsulationModifier(insulationtype: InsulationType, src: object, insulation: number, key?: string): void {
    this.insulation_modifiers[insulationtype].SetModifier(src, insulation, key);
  }

  /** Lua 241-252. */
  RemoveInsulationModifier(insulationtype: InsulationType, src: object, key?: string): void {
    this.insulation_modifiers[insulationtype].RemoveModifier(src, key);
  }

  /** The inst's inventory when it is the player's store. */
  private get inventory(): HeatedInventory | undefined {
    return this.inst.components.inventory as HeatedInventory | undefined;
  }

  /** Lua 254-303. */
  GetInsulation(): readonly [winterInsulation: number, summerInsulation: number] {
    // Lua 255-256
    let winterInsulation = this.inherentinsulation;
    let summerInsulation = this.inherentsummerinsulation;
    // Lua 258-272: pairs(self.inst.components.inventory.equipslots)
    for (const slot of Object.values(this.inventory?.equipslots ?? {})) {
      const insulator = slot.getEntity()?.components.insulator;
      if (insulator !== undefined) {
        // Lua 261
        const [insulationValue, insulationType] = insulator.GetInsulation();
        if (insulationType === 'winter') {
          winterInsulation = winterInsulation + insulationValue;
        } else {
          summerInsulation = summerInsulation + insulationValue;
        }
      }
    }
    // Lua 274-278: Beards help winterInsulation but hurt summerInsulation
    const { beard } = this.inst.components;
    if (beard !== undefined) {
      winterInsulation = winterInsulation + beard.GetInsulation();
      summerInsulation = summerInsulation - beard.GetInsulation();
    }
    // Not ported (Lua 280-282): the shelter's insulation; see onsheltered.
    // Lua 284-292
    winterInsulation = winterInsulation + this.insulation_modifiers.winter.Get();
    summerInsulation = summerInsulation + this.insulation_modifiers.summer.Get();
    if (
      // Lua 294: not TheWorld:HasTag("cave")
      !TheWorld.HasTag('cave')
    ) {
      const phase = peekWorldContent(WorldContentKey.Cycle);
      if (phase === 'dusk') {
        // Lua 296
        summerInsulation = summerInsulation + DUSK_INSULATION_BONUS;
      } else if (phase === 'night') {
        // Lua 298
        summerInsulation = summerInsulation + NIGHT_INSULATION_BONUS;
      }
    }
    // Lua 302
    return [Math.max(0, winterInsulation), Math.max(0, summerInsulation)];
  }

  /** Lua 305-307: -Lerp(0, self.maxmoisturepenalty, moisture percent). */
  GetMoisturePenalty(): number {
    const { moisture } = this.inst.components;
    return moisture !== undefined ? -(this.maxmoisturepenalty * moisture.GetMoisturePercent()) : 0;
  }

  /** Lua 383-388, 395-400, 405-411: one carried item's heat, added to the delta. */
  private AddCarriedHeat(item: ItemEntity | null): void {
    const heater = item?.components.heater;
    if (heater !== undefined) {
      const [heat, carriedmult] = heater.GetCarriedHeat();
      if (heat !== undefined && AffectsCurrent(heater, heat, this.current.value)) {
        this.delta = this.delta + (heat - this.current.value) * carriedmult;
      }
    }
  }

  /** Lua 311-524. */
  OnUpdate(dt: number, applyhealthdelta?: boolean): void {
    // Lua 312-314
    this.externalheaterpower = 0;
    this.delta = 0;
    this.rate = 0;
    const { health, inventoryitem } = this.inst.components;
    if (
      // Lua 316-318
      this.settemp !== undefined ||
      this.inst.is_teleporting ||
      health?.IsInvincible()
    ) {
      return;
    }
    // Lua 322: local x, y, z = self.inst.Transform:GetWorldPosition()
    const { x, y, z } = this.inst.getPosition();
    // Lua 325-326
    let mintemp = this.mintemp;
    const maxtemp = this.maxtemp;
    // Lua 328-329
    const owner = inventoryitem?.owner ?? undefined;
    const inside_pocket_container = owner !== undefined && owner.hasTag('pocketdimension_container');
    // Lua 331
    let ambient_temperature = inside_pocket_container
      ? GetWorldTemperature()
      : GetTemperatureAtXZ(GetWorldTemperature, x, z);
    // Not ported (Lua 333, 512): preserver:GetTemperatureRateMultiplier, which no ported container sets.
    //   local ratemult = owner and owner.components.preserver and owner.components.preserver:GetTemperatureRateMultiplier(self.inst) or 1
    const current = this.current.value;
    if (
      // Lua 335
      owner !== undefined &&
      owner.hasTag('fridge') &&
      !owner.hasTag('nocool')
    ) {
      // Lua 337-339: don't cool it below freezing unless ambient temperature is below freezing
      mintemp = Math.max(mintemp, Math.min(0, ambient_temperature));
      this.rate = owner.hasTag('lowcool') ? -0.5 * WARM_DEGREES_PER_SEC : -WARM_DEGREES_PER_SEC;
    } else {
      // Not ported (Lua 341-344): sleepingbag.ambient_temp, which only the furry bedroll sets.
      let ents: PrefabInstance[] = [];
      if (!inside_pocket_container) {
        // Lua 349-351
        ents = this.usespawnlight
          ? TheSim.FindEntities(x, y, z, ZERO_DISTANCE, undefined, this.ignoreheatertags, UPDATE_SPAWNLIGHT_ONEOF_TAGS)
          : TheSim.FindEntities(x, y, z, ZERO_DISTANCE, UPDATE_NOSPAWNLIGHT_MUST_TAGS, this.ignoreheatertags);
        if (this.usespawnlight) {
          // Lua 352-360
          const spawnlight = ents.find(v => v.components.heater === undefined && v.hasTag('spawnlight'));
          if (spawnlight !== undefined) {
            ambient_temperature = Math.max(10, Math.min(ambient_temperature, OVERHEAT_TEMP - 20));
            ents = ents.filter(v => v !== spawnlight);
          }
        }
      }
      // Not ported (Lua 363-365): sheltered_level; see onsheltered.
      // Lua 367
      this.delta = ambient_temperature + this.GetMoisturePenalty() - current;

      const { inventory } = this;
      if (inventory !== undefined) {
        // Lua 371-380
        for (const slot of Object.values(inventory.equipslots)) {
          const heater = slot.getEntity()?.components.heater;
          if (heater !== undefined) {
            const [heat, carriedmult] = heater.GetEquippedHeat();
            if (heat !== undefined && AffectsCurrent(heater, heat, current)) {
              this.delta = this.delta + (heat - current) * carriedmult;
            }
          }
        }
        // Lua 381-390
        for (const slot of inventory.itemslots) {
          this.AddCarriedHeat(slot.getEntity());
        }
        // Lua 391-403
        for (const slot of inventory.GetOverflowContainer()?.slots ?? []) {
          this.AddCarriedHeat(slot.getEntity());
        }
        // Lua 404-412
        this.AddCarriedHeat(inventory.GetActiveItem());
      }
      // Lua 418-423
      if (
        this.bellytemperaturedelta !== undefined &&
        ((this.bellytemperaturedelta > 0 && current < HOT_FOOD_WARMING_THRESHOLD) ||
          (this.bellytemperaturedelta < 0 && current > COLD_FOOD_CHILLING_THRESHOLD))
      ) {
        this.delta = this.delta + this.bellytemperaturedelta;
      }
      // Not ported (Lua 428-430): the tree shade; see onsheltered.

      for (const v of ents) {
        const { heater } = v.components;
        if (
          // Lua 436
          (v as object) !== this.inst &&
          !v.inlimbo &&
          heater
        ) {
          // Lua 437-439: GetHeat first. Some heaters update thermics in their heatfn.
          const heat = heater.GetHeat(this.inst);
          if (heat !== undefined && (heater.IsExothermic() || heater.IsEndothermic())) {
            const dsqtoinst = this.inst.GetDistanceSqToInst(v);
            // Lua 441-447: a gentle falloff from 1 to zero.
            let heatfactor = heater.ShouldFalloff() ? 1 - dsqtoinst / ZERO_DISTSQ : 1;
            // Lua 448-454
            const radius_cutoff = heater.GetHeatRadiusCutoff();
            if (radius_cutoff !== undefined && dsqtoinst > dstUnitsToWorld(radius_cutoff) ** 2) {
              heatfactor = 0;
            }
            if (heatfactor > 0) {
              if (this.inst.GetIsWet()) {
                // Lua 457-463
                heatfactor = heat > 0 ? heatfactor * WET_HEAT_FACTOR_PENALTY : heatfactor / WET_HEAT_FACTOR_PENALTY;
              }
              if (heater.IsExothermic()) {
                // Lua 465-471: heating heatfactor is relative to 0 (freezing)
                const warmingtemp = heat * heatfactor;
                if (warmingtemp > current) {
                  this.delta = this.delta + warmingtemp - current;
                }
                this.externalheaterpower = this.externalheaterpower + heatfactor;
              } else {
                // Lua 472-477: cooling heatfactor is relative to overheattemp
                const coolingtemp = (heat - this.overheattemp) * heatfactor + this.overheattemp;
                if (coolingtemp < current) {
                  this.delta = this.delta + coolingtemp - current;
                }
              }
            }
          }
        }
      }

      // Lua 487-488: Winter insulation only affects you when it's cold out, summer insulation only helps when it's warm
      if (ambient_temperature >= STARTING_TEMP) {
        if (this.delta > 0) {
          // Lua 491-493: heating up, defended by insulation.
          const [, summerInsulation] = this.GetInsulation();
          this.rate = Math.min(this.delta, SEG_TIME / (SEG_TIME + summerInsulation));
        } else {
          // Lua 495-496: cooling, at full speed, and faster when overheated.
          this.rate = Math.max(
            this.delta,
            current >= this.overheattemp ? -THAW_DEGREES_PER_SEC : -WARM_DEGREES_PER_SEC,
          );
        }
      } else if (this.delta < 0) {
        // Lua 500-502: cooling, defended by insulation.
        const [winterInsulation] = this.GetInsulation();
        this.rate = Math.max(this.delta, -SEG_TIME / (SEG_TIME + winterInsulation));
      } else {
        // Lua 504-505: heating up, at full speed, and faster when freezing.
        this.rate = Math.min(this.delta, current <= 0 ? THAW_DEGREES_PER_SEC : WARM_DEGREES_PER_SEC);
      }
    }
    // Lua 514: self:SetTemperature(math.clamp(self.current + self.rate * dt, mintemp, maxtemp))
    this.SetTemperature(Math.max(mintemp, Math.min(current + this.rate * dt, maxtemp)));

    // Lua 516-517: applyhealthdelta nil defaults to true
    if (applyhealthdelta !== false && health !== undefined) {
      if (this.current.value < 0) {
        // Lua 519
        health.DoDelta(-this.hurtrate * dt, true, 'cold');
      } else if (this.current.value > this.overheattemp) {
        // Lua 521
        health.DoDelta(-this.hurtrate * dt, true, 'hot');
      }
    }
  }

  // Not ported (Lua 526-537): TransferComponent, for the seamless player swapper.
  // TransferComponent(newinst: PrefabInstance): void { ... }
}
