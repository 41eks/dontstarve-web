import type { FoodAffinity, FoodAffinityFood } from './foodaffinity';
import type { LuaFn } from './luaFn';
import type { Temperature } from './temperature';

// tuning.lua
const STALE_FOOD_HUNGER = 0.667;
const SPOILED_FOOD_HUNGER = 0.5;
const STALE_FOOD_HEALTH = 0.333;
const SPOILED_FOOD_HEALTH = 0;
const SANITY_SMALL = 10;
/** The shares a spice adds. Lua also reads SANITY, TEMPERATUREDELTA and TEMPERATUREDURATION, which no spice has. */
const SPICE_MULTIPLIERS: Readonly<Record<string, { readonly HEALTH?: number } | undefined>> = {
  SPICE_SALT: { HEALTH: 0.25 },
};

export interface EdibleInstance extends FoodAffinityFood {
  /** Lua `not inst:IsValid()`. */
  readonly isRemoved: boolean;
  readonly components: FoodAffinityFood['components'] & {
    perishable?: { IsStale(): boolean; IsSpoiled(): boolean };
    /** stackable:Get():Remove(). */
    stackable?: { Consume(): boolean };
  };
  remove(): boolean | void;
  PushEvent(name: string, data: unknown): void;
  addTag(tag: string): void;
  removeTag(tag: string): void;
}

/** edible.lua oneaten(inst, eater): the food and whoever ate it; each food prefab narrows both. */
export type EdibleOnEatenFn = LuaFn<[inst: EdibleInstance, eater: unknown]>;

/** edible.lua gethealthfn and getsanityfn(inst, eater): the value for this eater; no eater when only asked about. */
export type EdibleGetValueFn = LuaFn<[inst: EdibleInstance, eater: unknown], number>;

// /** Lua 1-7. */
// function oncheckbadfood(self: unknown): void {
//   void [self];
//   if (
//     // Lua 2: self.healthvalue < 0 or (self.sanityvalue ~= nil and self.sanityvalue < 0)
//     TODO<boolean>(2) ||
//     // JS draft: (self.sanityvalue !== undefined)
//     (TODO<unknown>(2) !== undefined && TODO<boolean>(2))
//   ) {
//     // Lua 3: self.inst:AddTag("badfood")
//     // JS draft: self.inst.addTag("badfood");
//     TODO<void>(3);
//   } else {
//     // Lua 5: self.inst:RemoveTag("badfood")
//     // JS draft: self.inst.removeTag("badfood");
//     TODO<void>(5);
//   }
// }

/** Lua 9-17. The `foodtype` and `secondaryfoodtype` property setter. */
function onfoodtype(self: Edible, new_foodtype: string | undefined, old_foodtype: string | undefined): void {
  if (
    // Lua 10: old_foodtype ~= nil
    old_foodtype !== undefined
  ) {
    // Lua 11: self.inst:RemoveTag("edible_"..old_foodtype)
    self.inst.removeTag(`edible_${old_foodtype}`);
  }
  if (
    // Lua 13: new_foodtype ~= nil
    new_foodtype !== undefined
  ) {
    // Lua 14: assert(self.foodtype ~= self.secondaryfoodtype, "Edible component: The main and secondary food types cannot be set to the same value.")
    if (self.foodtype === self.secondaryfoodtype) {
      throw new Error('Edible component: The main and secondary food types cannot be set to the same value.');
    }
    // Lua 15: self.inst:AddTag("edible_"..new_foodtype)
    self.inst.addTag(`edible_${new_foodtype}`);
  }
}

/**
 * Lua 19-54: components/edible.lua `Edible`.
 *
 * Property setters (Lua 49-54): `foodtype` and `secondaryfoodtype` run `onfoodtype` after each assignment, including
 * the constructor's first one. Not ported: `healthvalue` and `sanityvalue` → `oncheckbadfood` (the `badfood` tag).
 */
export class Edible {
  readonly inst: EdibleInstance;
  healthvalue: number;
  hungervalue: number;
  sanityvalue: number;
  private foodtypeValue?: string;
  private secondaryfoodtypeValue?: string;
  oneaten?: EdibleOnEatenFn;
  spoiledfood = false;
  private gethealthfn?: EdibleGetValueFn;
  private getsanityfn?: EdibleGetValueFn;
  degrades_with_spoilage: boolean;
  temperaturedelta: number;
  temperatureduration: number;
  /** The spice on the food: a key of SPICE_MULTIPLIERS or another of spicedfoods.lua's. */
  spice?: string;
  stale_hunger: number;
  stale_health: number;
  spoiled_hunger: number;
  spoiled_health: number;

  constructor(inst: EdibleInstance) {
    // Lua 20: self.inst = inst
    this.inst = inst;
    // Lua 21: self.healthvalue = 10
    this.healthvalue = 10;
    // Lua 22: self.hungervalue = 10
    this.hungervalue = 10;
    // Lua 23: self.sanityvalue = 0
    this.sanityvalue = 0;
    // Lua 24: self.foodtype = FOODTYPE.GENERIC
    this.foodtype = 'GENERIC';
    // Lua 25: self.secondaryfoodtype = nil
    this.secondaryfoodtype = undefined;
    // Lua 26: self.oneaten = nil
    // Lua 27: self.degrades_with_spoilage = true
    this.degrades_with_spoilage = true;
    // Lua 28: self.gethealthfn = nil
    // Lua 29: self.getsanityfn = nil
    // Lua 32-33
    this.temperaturedelta = 0;
    this.temperatureduration = 0;
    // Not ported (Lua 37-38): chill and nochill; perishable.lua does not chill the food an ice box holds yet.
    //   self.chill = 0
    // Lua 40: self.stale_hunger = TUNING.STALE_FOOD_HUNGER
    this.stale_hunger = STALE_FOOD_HUNGER;
    // Lua 41: self.stale_health = TUNING.STALE_FOOD_HEALTH
    this.stale_health = STALE_FOOD_HEALTH;
    // Lua 43: self.spoiled_hunger = TUNING.SPOILED_FOOD_HUNGER
    this.spoiled_hunger = SPOILED_FOOD_HUNGER;
    // Lua 44: self.spoiled_health = TUNING.SPOILED_FOOD_HEALTH
    this.spoiled_health = SPOILED_FOOD_HEALTH;
    // Lua 46: self.spice = nil
  }

  /** FOODTYPE; the property setter `onfoodtype` keeps the inst's `edible_<type>` tag, which eaters and actions read. */
  get foodtype(): string | undefined {
    return this.foodtypeValue;
  }
  set foodtype(value: string | undefined) {
    const old = this.foodtypeValue;
    this.foodtypeValue = value;
    onfoodtype(this, value, old);
  }

  get secondaryfoodtype(): string | undefined {
    return this.secondaryfoodtypeValue;
  }
  set secondaryfoodtype(value: string | undefined) {
    const old = this.secondaryfoodtypeValue;
    this.secondaryfoodtypeValue = value;
    onfoodtype(this, value, old);
  }

  /** Lua 56-66. */
  OnRemoveFromEntity(): void {
    // Lua 57: self.inst:RemoveTag("badfood")
    // Not ported (Lua 57): the badfood tag is not added (oncheckbadfood).
    if (
      // Lua 58: self.foodtype ~= nil
      this.foodtype !== undefined
    ) {
      // Lua 59: self.inst:RemoveTag("edible_"..self.foodtype)
      this.inst.removeTag(`edible_${this.foodtype}`);
    }
    if (
      // Lua 61: self.secondaryfoodtype ~= nil
      this.secondaryfoodtype !== undefined
    ) {
      // Lua 62: self.inst:RemoveTag("edible_"..self.secondaryfoodtype)
      this.inst.removeTag(`edible_${this.secondaryfoodtype}`);
    }
    // Lua 65: self.inst:RemoveTag("edible_"..FOODTYPE.BERRY)
    this.inst.removeTag('edible_BERRY');
  }

  // /** Lua 69. */
  // GetWoodiness(eater: unknown): unknown {
  //   void [eater];
  //   // Lua 69: return 0
  //   // JS draft: return 0;
  //   return TODO<unknown>(69);
  // }

  /** Lua 72-94. */
  GetSanity(eater?: unknown): number {
    // Lua 73: local sanityvalue = self.getsanityfn ~= nil and self.getsanityfn(self.inst, eater) or self.sanityvalue
    const sanityvalue = this.getsanityfn?.(this.inst, eater) ?? this.sanityvalue;
    // Lua 74: local ignore_spoilage = not self.degrades_with_spoilage or sanityvalue < 0 or (eater ~= nil and eater.components.eater ~= nil and eater.components.eater.ignoresspoilage)
    // Not ported (Lua 74): the eater's ignoresspoilage; the eater component does not port it.
    const ignore_spoilage = !this.degrades_with_spoilage || sanityvalue < 0;
    // Not ported (Lua 76-77): an eater that CanProcessSpoiledItem; the eater component does not port it.
    //   if eater ~= nil and eater.components.eater ~= nil and eater.components.eater:CanProcessSpoiledItem(self.inst) then
    //       sanityvalue = math.max(0, sanityvalue)
    if (
      // Lua 78: not ignore_spoilage and self.inst.components.perishable ~= nil
      !ignore_spoilage &&
      this.inst.components.perishable !== undefined
    ) {
      if (
        // Lua 79: self.inst.components.perishable:IsStale()
        this.inst.components.perishable.IsStale()
      ) {
        if (
          // Lua 80: sanityvalue > 0
          sanityvalue > 0
        ) {
          // Lua 81: return 0
          return 0;
        }
      } else if (
        // Lua 83: self.inst.components.perishable:IsSpoiled()
        this.inst.components.perishable.IsSpoiled()
      ) {
        // Lua 84: return -TUNING.SANITY_SMALL
        return -SANITY_SMALL;
      }
    }
    // Lua 88: local multiplier = 1
    const multiplier = 1;
    // Not ported (Lua 89-91): the spice's sanity multiplier, which no spice has.
    //   if self.spice and TUNING.SPICE_MULTIPLIERS[self.spice] and TUNING.SPICE_MULTIPLIERS[self.spice].SANITY then
    //       multiplier = multiplier + TUNING.SPICE_MULTIPLIERS[self.spice].SANITY
    //   end
    // Lua 93: return sanityvalue * multiplier
    return sanityvalue * multiplier;
  }

  /** Lua 96-119. */
  GetHunger(eater?: unknown): number {
    void eater;
    // Lua 97: local hungervalue = self.hungervalue
    const hungervalue = this.hungervalue;
    // Lua 98: local multiplier = 1
    let multiplier = 1;
    // Lua 99: local ignore_spoilage = not self.degrades_with_spoilage or hungervalue < 0 or (eater ~= nil and eater.components.eater ~= nil and eater.components.eater.ignoresspoilage)
    // Not ported (Lua 99): the eater's ignoresspoilage; the eater component does not port it.
    const ignore_spoilage = !this.degrades_with_spoilage || hungervalue < 0;
    // Not ported (Lua 101-102): an eater that CanProcessSpoiledItem; the eater component does not port it.
    //   if eater ~= nil and eater.components.eater ~= nil and eater.components.eater:CanProcessSpoiledItem(self.inst) then
    //       hungervalue = math.max(0, hungervalue)
    if (
      // Lua 103: not ignore_spoilage and self.inst.components.perishable ~= nil
      !ignore_spoilage &&
      this.inst.components.perishable !== undefined
    ) {
      if (
        // Lua 104: self.inst.components.perishable:IsStale()
        this.inst.components.perishable.IsStale()
      ) {
        // Lua 105: multiplier = eater ~= nil and eater.components.eater ~= nil and eater.components.eater.stale_hunger or self.stale_hunger
        // Not ported (Lua 105): the eater's stale_hunger; the eater component does not port it.
        multiplier = this.stale_hunger;
      } else if (
        // Lua 106: self.inst.components.perishable:IsSpoiled()
        this.inst.components.perishable.IsSpoiled()
      ) {
        // Lua 107: multiplier = eater ~= nil and eater.components.eater ~= nil and eater.components.eater.spoiled_hunger or self.spoiled_hunger
        // Not ported (Lua 107): the eater's spoiled_hunger; the eater component does not port it.
        multiplier = this.spoiled_hunger;
      }
    }
    // Lua 111-116
    const { foodaffinity } =
      (eater as { components?: { foodaffinity?: Pick<FoodAffinity, 'GetAffinity'> } } | undefined)?.components ?? {};
    if (foodaffinity !== undefined) {
      const affinity_bonus = foodaffinity.GetAffinity(this.inst);
      if (affinity_bonus !== undefined) {
        multiplier *= affinity_bonus;
      }
    }
    // Lua 118: return hungervalue * multiplier
    return hungervalue * multiplier;
  }

  /** Lua 121-143. */
  GetHealth(eater?: unknown): number {
    // Lua 122: local multiplier = 1
    let multiplier = 1;
    // Lua 123: local healthvalue = self.gethealthfn ~= nil and self.gethealthfn(self.inst, eater) or self.healthvalue
    const healthvalue = this.gethealthfn?.(this.inst, eater) ?? this.healthvalue;
    // Lua 124: local spice_source = self.spice
    let spice_source = this.spice;
    // Lua 125: local ignore_spoilage = not self.degrades_with_spoilage or healthvalue < 0 or (eater ~= nil and eater.components.eater ~= nil and eater.components.eater.ignoresspoilage)
    // Not ported (Lua 125): the eater's ignoresspoilage; the eater component does not port it.
    const ignore_spoilage = !this.degrades_with_spoilage || healthvalue < 0;
    // Not ported (Lua 127-128): an eater that CanProcessSpoiledItem; the eater component does not port it.
    //   if eater ~= nil and eater.components.eater ~= nil and eater.components.eater:CanProcessSpoiledItem(self.inst) then
    //       healthvalue = math.max(0, healthvalue)
    if (
      // Lua 129: not ignore_spoilage and self.inst.components.perishable ~= nil
      !ignore_spoilage &&
      this.inst.components.perishable !== undefined
    ) {
      if (
        // Lua 130: self.inst.components.perishable:IsStale()
        this.inst.components.perishable.IsStale()
      ) {
        // Lua 131: multiplier = eater ~= nil and eater.components.eater ~= nil and eater.components.eater.stale_health or self.stale_health
        // Not ported (Lua 131): the eater's stale_health; the eater component does not port it.
        multiplier = this.stale_health;
      } else if (
        // Lua 132: self.inst.components.perishable:IsSpoiled()
        this.inst.components.perishable.IsSpoiled()
      ) {
        // Lua 133: multiplier = eater ~= nil and eater.components.eater ~= nil and eater.components.eater.spoiled_health or self.spoiled_health
        // Not ported (Lua 133): the eater's spoiled_health; the eater component does not port it.
        multiplier = this.spoiled_health;
        // Lua 134: spice_source = nil
        spice_source = undefined;
      }
    }
    // Lua 138-140
    if (spice_source !== undefined) {
      multiplier += SPICE_MULTIPLIERS[spice_source]?.HEALTH ?? 0;
    }
    // Lua 142: return multiplier * healthvalue
    return multiplier * healthvalue;
  }

  // /** Lua 145-147. */
  // GetDebugString(): unknown {
  //   // Lua 146: return string.format("Food type: %s, health: %2.2f, hunger: %2.2f, sanity: %2.2f", self.foodtype, self.healthvalue, self.hungervalue, self.sanityvalue)
  //   // JS draft: return string.format("Food type: %s, health: %2.2f, hunger: %2.2f, sanity: %2.2f", this.foodtype, this.healthvalue, this.hungervalue, this.sanityvalue);
  //   return TODO<unknown>(146);
  // }

  /** Lua 149-151. */
  SetOnEatenFn(fn: EdibleOnEatenFn | undefined): void {
    // Lua 150: self.oneaten = fn
    this.oneaten = fn;
  }

  // /** Lua 153-155. */
  // SetHandleRemoveFn(fn: unknown): void {
  //   void [fn];
  //   // Lua 154: self.handleremovefn = fn
  //   // JS draft: this.handleremovefn = fn;
  //   TODO<void>(154);
  // }

  // /** Lua 157-159. */
  // SetOverrideStackMultiplierFn(fn: unknown): void {
  //   void [fn];
  //   // Lua 158: self.overridestackmultiplierfn = fn
  //   // JS draft: this.overridestackmultiplierfn = fn;
  //   TODO<void>(158);
  // }

  /** Lua 161-169. */
  SetForceSpoiledFood(spoiled: boolean): void {
    if (spoiled) {
      // Lua 163-164
      this.inst.addTag('spoiledfood');
      this.spoiledfood = true;
    } else if (this.spoiledfood) {
      // Lua 166-167
      this.inst.removeTag('spoiledfood');
      this.spoiledfood = false;
    }
  }

  // /** Lua 171-173. */
  // IsSpoiledFood(): unknown {
  //   // Lua 172: return self.spoiledfood
  //   // JS draft: return this.spoiledfood;
  //   return TODO<unknown>(172);
  // }

  /** Lua 175-177. */
  SetGetHealthFn(fn: EdibleGetValueFn | undefined): void {
    // Lua 176: self.gethealthfn = fn
    this.gethealthfn = fn;
  }

  /** Lua 179-181. */
  SetGetSanityFn(fn: EdibleGetValueFn | undefined): void {
    // Lua 180: self.getsanityfn = fn
    this.getsanityfn = fn;
  }

  /** Lua 183-214. */
  OnEaten(eater: unknown): void {
    if (
      // Lua 184: self.oneaten ~= nil
      this.oneaten !== undefined
    ) {
      // Lua 185: self.oneaten(self.inst, eater)
      this.oneaten(this.inst, eater);
    }
    // Not ported (Lua 188-199): the spice's temperature multipliers, which no spice has.
    //   local delta_multiplier = 1
    //   local duration_multiplier = 1
    //   ...
    // Lua 201-208: food is an implicit heater or cooler if it has temperature.
    const { temperature } =
      (eater as { readonly components?: { readonly temperature?: Temperature } }).components ?? {};
    if (this.temperaturedelta !== 0 && this.temperatureduration !== 0 && temperature !== undefined) {
      temperature.SetTemperatureInBelly(this.temperaturedelta, this.temperatureduration);
    }
    // Lua 210: self.inst:PushEvent("oneaten", { eater = eater })
    this.inst.PushEvent('oneaten', { eater });
    // Not ported (Lua 211-213): the food's eatensound.
    //   if self.inst.eatensound ~= nil and eater.SoundEmitter ~= nil then
    //       eater.SoundEmitter:PlaySound(self.inst.eatensound)
    //   end
  }

  /** Lua 216-226. Called from eater.lua only. */
  HandleEatRemove(eatwholestack?: boolean): void {
    if (
      // Lua 217: self.inst:IsValid()
      !this.inst.isRemoved
    ) {
      // Not ported (Lua 218-219): handleremovefn; see SetHandleRemoveFn above.
      //   if self.handleremovefn ~= nil then
      //       self.handleremovefn(self.inst, eatwholestack)
      if (
        // Lua 220: not eatwholestack and self.inst.components.stackable ~= nil
        !eatwholestack &&
        this.inst.components.stackable !== undefined
      ) {
        // Lua 221: self.inst.components.stackable:Get():Remove()
        this.inst.components.stackable.Consume();
      } else {
        // Lua 223: self.inst:Remove()
        this.inst.remove();
      }
    }
  }

  // /** Lua 228-236. */
  // GetStackMultiplier(): unknown {
  //   if (
  //     // Lua 229: self.overridestackmultiplierfn
  //     // JS draft: this.overridestackmultiplierfn
  //     TODO<boolean>(229)
  //   ) {
  //     // Lua 230: return self.overridestackmultiplierfn(self.inst) or 1
  //     return TODO<unknown>(230);
  //   } else if (
  //     // Lua 231: self.inst.components.stackable
  //     // JS draft: this.inst.components.stackable
  //     TODO<boolean>(231)
  //   ) {
  //     // Lua 232: return self.inst.components.stackable:StackSize()
  //     // JS draft: return this.inst.components.stackable.StackSize();
  //     return TODO<unknown>(232);
  //   }
  //   // Lua 235: return 1
  //   // JS draft: return 1;
  //   return TODO<unknown>(235);
  // }

  // /** Lua 238-242. */
  // AddChill(delta: unknown): void {
  //   void [delta];
  //   if (
  //     // Lua 239: self.temperaturedelta > 0 and not self.nochill
  //     TODO<boolean>(239) &&
  //     !(
  //       // JS draft: this.nochill
  //       TODO<boolean>(239)
  //     )
  //   ) {
  //     // Lua 240: self.chill = math.clamp(self.chill + delta / self.temperatureduration, 0, 1)
  //     // JS draft: this.chill = math.clamp((this.chill + (delta / this.temperatureduration)), 0, 1);
  //     TODO<void>(240);
  //   }
  // }

  // /** Lua 244-249. */
  // DiluteChill(item: unknown, count: unknown): void {
  //   void [item, count];
  //   if (
  //     // Lua 245: self.temperaturedelta > 0 and not self.nochill and self.inst.components.stackable ~= nil and item.components.edible ~= nil
  //     TODO<boolean>(245) &&
  //     !(
  //       // JS draft: this.nochill
  //       TODO<boolean>(245)
  //     ) &&
  //     // JS draft: (this.inst.components.stackable !== undefined)
  //     TODO<unknown>(245) !== undefined &&
  //     // JS draft: (item.components.edible !== undefined)
  //     TODO<unknown>(245) !== undefined
  //   ) {
  //     // Lua 246: local stacksize = self.inst.components.stackable.stacksize
  //     TODO<void>(246);
  //     // Lua 247: self.chill = (stacksize * self.chill + count * item.components.edible.chill) / (stacksize + count)
  //     // JS draft: this.chill = (((stacksize * this.chill) + (count * item.components.edible.chill)) / (stacksize + count));
  //     TODO<void>(247);
  //   }
  // }

  // /** Lua 251-253. */
  // OnSave(): unknown {
  //   // Lua 252: return self.chill > 0 and { chill = self.chill } or nil
  //   return TODO<unknown>(252);
  // }

  // /** Lua 255-259. */
  // OnLoad(data: unknown): void {
  //   void [data];
  //   if (
  //     // Lua 256: data.chill ~= nil and self.temperaturedelta > 0 and not self.nochill
  //     // JS draft: (data.chill !== undefined)
  //     TODO<unknown>(256) !== undefined &&
  //     TODO<boolean>(256) &&
  //     !(
  //       // JS draft: this.nochill
  //       TODO<boolean>(256)
  //     )
  //   ) {
  //     // Lua 257: self.chill = math.clamp(data.chill, 0, 1)
  //     // JS draft: this.chill = math.clamp(data.chill, 0, 1);
  //     TODO<void>(257);
  //   }
  // }
}
