import { peekWorldContent, WorldContentKey } from '@dontstarve-web/signals';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { RATE_SCALE, type RateScale } from './sanity';
import { SourceModifierList } from './sourcemodifierlist';
import { GetTemperatureAtXZ } from './temperatureoverrider';

export interface MoistureSave {
  moisture: number;
}

/** components/moisture.lua. Ordinary rain, drying and forced drying on the simulation clock. */
// Not ported (Lua 4-24): maxmoisture, moisture, ratescale and wet setters only replicate to classified/replicas.
export class Moisture {
  readonly inst: PrefabInstance;
  readonly maxmoisture = 100;
  private moisture = 0;
  readonly numSegs = 5;
  baseDryingRate = 0;
  maxDryingRate = 0.1;
  minDryingRate = 0;
  maxPlayerTempDrying = 5;
  optimalPlayerTempDrying = 2;
  minPlayerTempDrying = 0;
  maxMoistureRate = 0.75;
  minMoistureRate = 0;
  inherentWaterproofness = 0;
  readonly waterproofnessmodifiers = new SourceModifierList(0, (a, b) => a + b);
  readonly externalbonuses = new SourceModifierList(0, (a, b) => a + b);
  private forcedrysources?: Map<PrefabInstance, (() => void) | undefined>;
  optimalDryingTemp = 50;
  private rate = 0;
  private ratescale: RateScale = RATE_SCALE.NEUTRAL;
  private wet = false;

  /** Lua 26-65. */
  constructor(inst: PrefabInstance) {
    this.inst = inst;
    // Lua 64
    this.inst.StartUpdatingComponent(this);
  }

  /** Lua 74-100. */
  ForceDry(force: boolean, source = this.inst): void {
    if (force) {
      if (!this.forcedrysources) {
        // Lua 78-82
        this.rate = 0;
        this.ratescale = RATE_SCALE.NEUTRAL;
        this.SetMoistureLevel(0);
        this.inst.StopUpdatingComponent(this);
        this.forcedrysources = new Map();
      } else if (this.forcedrysources.has(source)) {
        return;
      }
      // Lua 88-90
      this.forcedrysources.set(
        source,
        source !== this.inst
          ? this.inst.ListenForEvent('onremove', () => this.ForceDry(false, source), source)
          : undefined,
      );
    } else if (this.forcedrysources?.has(source)) {
      // Lua 91-97, 50-55
      this.forcedrysources.get(source)?.();
      this.forcedrysources.delete(source);
      if (this.forcedrysources.size === 0) {
        this.forcedrysources = undefined;
        this.inst.StartUpdatingComponent(this);
      }
    }
  }

  // Not ported: diagnostic string depends on equipped moisture and sleeping bag drying.
  // /** Lua 99-116. */
  // GetDebugString(): string {
  //   // Lua 100: local str = string.format("moisture: %2.2f", self:GetMoisture())
  //   // State: unknown bind str
  //   // State: unknown call Moisture:GetMoisture() [Lua ()]
  //   TODO<void>(100);
  //   // Lua 101: local sleepingbagdryingrate = self:GetSleepingBagDryingRate()
  //   // State: unknown bind sleepingbagdryingrate
  //   // State: unknown call Moisture:GetSleepingBagDryingRate() [Lua ()]
  //   let sleepingbagdryingrate = TODO<number | undefined>(101);
  //   if (
  //     // Lua 102: sleepingbagdryingrate ~= nil
  //     sleepingbagdryingrate !== undefined
  //   ) {
  //     // Lua 103: str = str..string.format(" rate: %2.2f (sleepingbag)", -sleepingbagdryingrate)
  //     TODO<void>(103);
  //   } else {
  //     // Lua 105: local moisturerate = self:GetMoistureRate()
  //     // State: unknown bind moisturerate
  //     // State: unknown call Moisture:GetMoistureRate() [Lua ()]
  //     let moisturerate = TODO<number>(105);
  //     // Lua 106: local dryingrate = self:GetDryingRate(moisturerate)
  //     // State: unknown bind dryingrate
  //     // State: unknown call Moisture:GetDryingRate(unknown) [Lua (moisturerate)]
  //     let dryingrate = TODO<number>(106);
  //     // Lua 107: local equippedmoisturerate = self:GetEquippedMoistureRate(dryingrate)
  //     // State: unknown bind equippedmoisturerate
  //     // State: unknown call Moisture:GetEquippedMoistureRate(unknown) [Lua (dryingrate)]
  //     let equippedmoisturerate = TODO<number>(107);
  //     // Lua 108: local rate = moisturerate + equippedmoisturerate - dryingrate
  //     let rate = moisturerate + equippedmoisturerate - dryingrate;
  //     void [rate];
  //     // Lua 109-113: str = str..string.format(" rate: %s%2.2f (precip: %s%2.2f equip: %s%2.2f drying: %s%2.2f)",
  //     //   rate > 0 and "+" or "", rate,
  //     //   moisturerate > 0 and "+" or "", moisturerate,
  //     //   equippedmoisturerate > 0 and "+" or "", equippedmoisturerate,
  //     //   dryingrate < 0 and "+" or (dryingrate > 0 and "-") or "", math.abs(dryingrate))
  //     TODO<void>(109);
  //   }
  //   // Lua 115: return self:IsForceDry() and (str.." FORCED DRY") or str
  //   // State: unknown call Moisture:IsForceDry() [Lua ()]
  //   return TODO<string>(115);
  // }

  // Not ported: player talker announcements.
  // /** Lua 118-130. */
  // AnnounceMoisture(oldSegs: number, newSegs: number): void {
  //   void [oldSegs, newSegs];
  //   if (
  //     // Lua 119: self.inst.components.talker
  //     // State: lua-retained read Moisture.inst: EntityScript
  //     this.inst.components.talker !== undefined
  //   ) {
  //     if (
  //       // Lua 120: oldSegs < 1 and newSegs >= 1
  //       oldSegs < 1 &&
  //       newSegs >= 1
  //     ) {
  //       // Lua 121: self.inst.components.talker:Say(GetString(self.inst, "ANNOUNCE_DAMP"))
  //       // State: component call Talker.Say(...unknown) → Talker.Say(script: string, time?: number, noanim?: boolean, force?: boolean): void (packages/componets/src/talker.ts)
  //       // State: lua-retained read Moisture.inst: EntityScript
  //       // State: function call GetString(EntityScript, "ANNOUNCE_DAMP") [Lua (inst, stringtype, modifier, nil_missing)]
  //       this.inst.components.talker!.Say(TODO<string>(121));
  //     } else if (
  //       // Lua 122: oldSegs < 2 and newSegs >= 2
  //       oldSegs < 2 &&
  //       newSegs >= 2
  //     ) {
  //       // Lua 123: self.inst.components.talker:Say(GetString(self.inst, "ANNOUNCE_WET"))
  //       // State: component call Talker.Say(...unknown) → Talker.Say(script: string, time?: number, noanim?: boolean, force?: boolean): void (packages/componets/src/talker.ts)
  //       // State: lua-retained read Moisture.inst: EntityScript
  //       // State: function call GetString(EntityScript, "ANNOUNCE_WET") [Lua (inst, stringtype, modifier, nil_missing)]
  //       this.inst.components.talker!.Say(TODO<string>(123));
  //     } else if (
  //       // Lua 124: oldSegs < 3 and newSegs >= 3
  //       oldSegs < 3 &&
  //       newSegs >= 3
  //     ) {
  //       // Lua 125: self.inst.components.talker:Say(GetString(self.inst, "ANNOUNCE_WETTER"))
  //       // State: component call Talker.Say(...unknown) → Talker.Say(script: string, time?: number, noanim?: boolean, force?: boolean): void (packages/componets/src/talker.ts)
  //       // State: lua-retained read Moisture.inst: EntityScript
  //       // State: function call GetString(EntityScript, "ANNOUNCE_WETTER") [Lua (inst, stringtype, modifier, nil_missing)]
  //       this.inst.components.talker!.Say(TODO<string>(125));
  //     } else if (
  //       // Lua 126: oldSegs < 4 and newSegs >= 4
  //       oldSegs < 4 &&
  //       newSegs >= 4
  //     ) {
  //       // Lua 127: self.inst.components.talker:Say(GetString(self.inst, "ANNOUNCE_SOAKED"))
  //       // State: component call Talker.Say(...unknown) → Talker.Say(script: string, time?: number, noanim?: boolean, force?: boolean): void (packages/componets/src/talker.ts)
  //       // State: lua-retained read Moisture.inst: EntityScript
  //       // State: function call GetString(EntityScript, "ANNOUNCE_SOAKED") [Lua (inst, stringtype, modifier, nil_missing)]
  //       this.inst.components.talker!.Say(TODO<string>(127));
  //     }
  //   }
  // }

  /** Lua 133-149. */
  DoDelta(num: number, no_announce = false): void {
    if (this.IsForceDry()) {
      return;
    }
    // Lua 138-144
    const oldLevel = this.moisture;
    this.moisture = Math.max(0, Math.min(this.moisture + num, this.maxmoisture));
    this.wet = this.GetSegs()[0] >= 2;
    // Not ported (Lua 145-147): talker announcements for the player.
    // if not no_announce then self:AnnounceMoisture(oldSegs, newSegs) end
    void no_announce;
    // Lua 148
    this.inst.PushEvent('moisturedelta', { old: oldLevel, new: this.moisture });
  }

  /** Lua 151-159. */
  SetMoistureLevel(num: number): void {
    if (this.IsForceDry()) {
      return;
    }
    this.moisture = Math.max(0, Math.min(num, this.maxmoisture));
    this.wet = this.GetSegs()[0] >= 2;
    this.inst.PushEvent('moisturedelta', { old: this.moisture, new: this.moisture });
  }

  /** Lua 161-175. */
  IsWet(): boolean {
    return this.wet;
  }

  GetMaxMoisture(): number {
    return this.maxmoisture;
  }

  GetMoisture(): number {
    return this.moisture;
  }

  GetMoisturePercent(): number {
    return this.moisture / this.maxmoisture;
  }

  // Not ported: deprecated inventory waterproof flag.
  // /** Lua 175-177. */
  // GetWaterproofInventory(): GetWaterproofInventoryTypeUnknown {
  //   // Lua 176: return self.waterproofinventory or self:IsForceDry()
  //   // State: lua-retained read Moisture.waterproofinventory: unknown
  //   // State: unknown call Moisture:IsForceDry() [Lua ()]
  //   return TODO<GetWaterproofInventoryTypeUnknown>(176);
  // }

  /** Lua 181-183. */
  IsForceDry(): boolean {
    return this.forcedrysources !== undefined;
  }

  // Not ported: deprecated inventory waterproof flag.
  // /** Lua 183-186. */
  // SetWaterproofInventory<WaterproofTypeUnknown>(waterproof: WaterproofTypeUnknown): void {
  //   void [waterproof];
  //   // Lua 185: self.waterproofinventory = waterproof
  //   // State: lua-retained write Moisture.waterproofinventory: unknown
  //   // JS draft: this.waterproofinventory = waterproof;
  //   TODO<void>(185);
  // }

  /** Lua 190-196. */
  SetPercent(per: number): void {
    const current = this.moisture;
    const target = this.maxmoisture * per;
    const delta = target - current;
    this.DoDelta(delta);
  }

  SetInherentWaterproofness(waterproofness: number): void {
    this.inherentWaterproofness = waterproofness;
  }

  /** Lua 202-210. */
  GetSegs(): [number, number] {
    const num = (this.moisture / this.maxmoisture) * this.numSegs;
    const full = Math.max(0, Math.ceil(num - 1));
    return [full, num - full];
  }

  /** Lua 213-237. */
  private _GetMoistureRateAssumingRain(): number {
    // Lua 213: self.inst.components.rainimmunity ~= nil
    if (this.inst.components.rainimmunity !== undefined) {
      // Lua 214: return 0
      return 0;
    }
    // Not ported (Lua 218-221): the player's sheltered component.
    // Lua 217-229
    const waterproofmult =
      (this.inst.components.inventory?.GetWaterproofness() ?? 0) +
      this.inherentWaterproofness +
      this.waterproofnessmodifiers.Get();
    if (waterproofmult >= 1) {
      return 0;
    }
    // Lua 235-236: easing.inSine(precipitationrate, minMoistureRate, maxMoistureRate, 1)
    const precipitationrate = peekWorldContent(WorldContentKey.RainRate) ?? 0;
    const rate =
      -this.maxMoistureRate * Math.cos((precipitationrate * Math.PI) / 2) + this.maxMoistureRate + this.minMoistureRate;
    return rate * (1 - waterproofmult);
  }

  /** Lua 240-252. */
  GetWaterproofness(): number {
    // Lua 240-249
    const waterproofness =
      (this.inst.components.inventory?.GetWaterproofness() ?? 0) +
      this.inherentWaterproofness +
      this.waterproofnessmodifiers.Get();
    // Lua 251: return math.clamp(waterproofness, 0, 1)
    return Math.max(0, Math.min(waterproofness, 1));
  }

  /** Lua 254-265. */
  GetMoistureRate(): number {
    // Not ported (Lua 255-259): floating held items and bathing pools.
    if (!(peekWorldContent(WorldContentKey.RainRate) ?? 0)) {
      return 0;
    }
    return this._GetMoistureRateAssumingRain();
  }

  // Not ported: bathing pool stategraph.
  // /** Lua 266-268. */
  // IsInBathingPool(): boolean {
  //   // Lua 267: return self.inst.sg ~= nil and self.inst.sg.statemem.occupying_bathingpool ~= nil
  //   // State: lua-retained read Moisture.inst: EntityScript
  //   return TODO<boolean>(267);
  // }

  // Not ported: inventory equipment moisture.
  // /** Lua 270-285. */
  // GetEquippedMoistureRate<DryingrateTypeUnknown>(dryingrate: DryingrateTypeUnknown): number {
  //   void [dryingrate];
  //   if (
  //     // Lua 271: self.inst.components.inventory == nil
  //     // State: lua-retained read Moisture.inst: EntityScript
  //     this.inst.components.inventory === undefined
  //   ) {
  //     // Lua 272: return 0
  //     return 0;
  //   }
  //   // Lua 275: local rate, max = self.inst.components.inventory:GetEquippedMoistureRate()
  //   // State: unknown bind rate
  //   // State: unknown bind max
  //   // State: unknown call inventory:GetEquippedMoistureRate() [Lua (slot)]
  //   // State: lua-retained read Moisture.inst: EntityScript
  //   TODO<void>(275);
  //   if (
  //     // Lua 280: rate ~= 0 and max ~= 0 and self.moisture >= max
  //     // State: lua-retained read Moisture.moisture: number | unknown
  //     TODO<unknown>(280) !== 0 &&
  //     TODO<unknown>(280) !== 0 &&
  //     // JS draft: this.moisture
  //     TODO<number>(280) >= TODO<number>(280)
  //   ) {
  //     // Lua 281: rate = math.min(dryingrate or self:GetDryingRate(), rate)
  //     // State: unknown call Moisture:GetDryingRate() [Lua (moisturerate)]
  //     TODO<void>(281);
  //   }
  //   // Lua 284: return math.abs(rate) > .01 and rate or 0
  //   return TODO<number>(284);
  // }

  /** Lua 286-304. */
  GetDryingRate(moisturerate = this.GetMoistureRate()): number {
    if (moisturerate > 0) {
      return 0;
    }
    // Not ported (Lua 293): player temperature.externalheaterpower is not available.
    const localTemperature = GetTemperatureAtXZ(
      () => peekWorldContent(WorldContentKey.Temperature) ?? 0,
      this.inst.position.x,
      this.inst.position.z,
    );
    // Lua 296-300: easing.linear and easing.inExpo
    const rate =
      this.baseDryingRate +
      this.minPlayerTempDrying +
      this.minDryingRate +
      (this.maxDryingRate * localTemperature) / this.optimalDryingTemp +
      (this.moisture === 0 ? 0 : Math.pow(2, 10 * (this.GetMoisture() / this.maxmoisture - 1)) - 0.001);
    return Math.max(0, Math.min(rate, this.maxDryingRate + this.maxPlayerTempDrying));
  }

  // Not ported: sleeping bag drying rate.
  // /** Lua 304-307. */
  // GetSleepingBagDryingRate(): number | undefined {
  //   // Lua 305: local rate = self.inst.sleepingbag ~= nil and self.inst.sleepingbag.components.sleepingbag ~= nil and self.inst.sleepingbag.components.sleepingbag.dryingrate or nil
  //   // State: temporary bind rate ← sleepingbag, sleepingbag.dryingrate
  //   // State: lua-retained read EntityScript.sleepingbag: EntityScript
  //   // State: lua-retained read Moisture.inst: EntityScript
  //   // State: lua-retained read sleepingbag.dryingrate: number | undefined
  //   let rate = TODO<number | undefined>(305);
  //   void [rate];
  //   // Lua 306: return rate ~= nil and math.max(0, rate) or nil
  //   // JS draft: return ((rate !== undefined) ? Math.max(0, rate) : undefined);
  //   return TODO<number | undefined>(306);
  // }

  /** Lua 311-329. */
  GetRate(): number {
    return this.rate;
  }

  GetRateScale(): RateScale {
    return this.ratescale;
  }

  AddRateBonus(src: unknown, bonus: number, key?: unknown): void {
    this.externalbonuses.SetModifier(src, bonus, key);
  }

  RemoveRateBonus(src: unknown, key?: unknown): void {
    this.externalbonuses.RemoveModifier(src, key);
  }

  GetRateBonus(): number {
    return this.externalbonuses.Get();
  }

  // Not ported: moisture absorber component.
  // /** Lua 329-336. */
  // GetDesiccantBonus<RateTypeUnknown, DtTypeUnknown>(
  //   rate: RateTypeUnknown,
  //   dt: DtTypeUnknown,
  // ): GetDesiccantBonusTypeUnknown {
  //   void [rate, dt];
  //   // Lua 330: local moistureabsorberuser = self.inst.components.moistureabsorberuser
  //   // State: alias bind moistureabsorberuser ← moistureabsorberuser
  //   // State: lua-retained read Moisture.inst: EntityScript
  //   // JS draft: const moistureabsorberuser = this.inst.components.moistureabsorberuser;
  //   TODO<void>(330);
  //   if (
  //     // Lua 331: not moistureabsorberuser
  //     !(
  //       // JS draft: moistureabsorberuser
  //       TODO<boolean>(331)
  //     )
  //   ) {
  //     // Lua 332: return 0
  //     return 0;
  //   }
  //   // Lua 335: return moistureabsorberuser:GetBestAbsorberRate(rate, dt)
  //   // State: unknown call moistureabsorberuser:GetBestAbsorberRate(unknown, unknown) [Lua (rate, dt)]
  //   return TODO<GetDesiccantBonusTypeUnknown>(335);
  // }

  /** Lua 338-371. */
  OnUpdate(dt: number): void {
    if (this.IsForceDry()) {
      return;
    }
    // Not ported (Lua 345-361): sleeping bag drying, equipment moisture and desiccant absorption.
    const moisturerate = this.GetMoistureRate();
    const dryingrate = this.GetDryingRate(moisturerate);
    const externalbonuses = this.GetRateBonus();
    this.rate = moisturerate - dryingrate + externalbonuses;
    // Lua 363-370
    this.ratescale =
      (this.rate > 0.3 && RATE_SCALE.INCREASE_HIGH) ||
      (this.rate > 0.15 && RATE_SCALE.INCREASE_MED) ||
      (this.rate > 0.001 && RATE_SCALE.INCREASE_LOW) ||
      (this.rate < -3 && RATE_SCALE.DECREASE_HIGH) ||
      (this.rate < -1.5 && RATE_SCALE.DECREASE_MED) ||
      (this.rate < -0.001 && RATE_SCALE.DECREASE_LOW) ||
      RATE_SCALE.NEUTRAL;
    // Lua 372: self:DoDelta(self.rate * dt, self:IsInBathingPool())
    this.DoDelta(this.rate * dt);
  }

  LongUpdate(dt: number): void {
    this.OnUpdate(dt);
  }

  /** Lua 379-391. */
  OnSave(): MoistureSave {
    return { moisture: this.moisture };
  }

  OnLoad(data?: MoistureSave): void {
    if (data?.moisture !== undefined) {
      this.moisture = data.moisture;
    }
  }

  // Not ported: component transfer between entities.
  // /** Lua 391-395. */
  // TransferComponent<NewinstTypeUnknown>(newinst: NewinstTypeUnknown): void {
  //   void [newinst];
  //   // Lua 392: local newcomponent = newinst.components.moisture
  //   // State: alias bind newcomponent ← Moisture
  //   // JS draft: const newcomponent = newinst.components.moisture;
  //   TODO<void>(392);
  //   // Lua 394: newcomponent:SetPercent(self:GetMoisturePercent())
  //   // State: unknown call Moisture:SetPercent(...unknown) [Lua (per)]
  //   // State: unknown call Moisture:GetMoisturePercent() [Lua ()]
  //   TODO<void>(394);
  // }

  OnRemoveFromEntity(): void {
    for (const stop of this.forcedrysources?.values() ?? []) {
      stop?.();
    }
    this.inst.StopUpdatingComponent(this);
    this.waterproofnessmodifiers.Reset();
    this.externalbonuses.Reset();
  }
}
