import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { LocoMotor } from './locomotor';
import { SourceModifierList } from './sourcemodifierlist';

// Lua 3-4
const RESISTANCE_MODIFIER_LIST_KEY = 'groggyresistance';
const IMMUNITY_MODIFIER_LIST_KEY = 'groggyimmunity';

/** tuning.lua. DECAY_RATE is per update, not per second; the speed mods are ratios of the locomotor's speed. */
const GROGGINESS_DECAY_RATE = 0.01;
const GROGGINESS_WEAR_OFF_DURATION = 0.5;
const MIN_KNOCKOUT_TIME = 10;
const MIN_GROGGY_SPEED_MOD = 0.4;
const MAX_GROGGY_SPEED_MOD = 0.6;

/** simutil.lua Remap. */
const Remap = (i: number, a: number, b: number, x: number, y: number): number => ((i - a) / (b - a)) * (y - x) + x;
/** easing.lua inQuad(t, b, c, d). */
const inQuad = (t: number, b: number, c: number, d: number): number => c * (t / d) ** 2 + b;

/** The entity, as grogginess.lua and its default tests read it. */
export type GrogginessInst = PrefabInstance & {
  readonly components: {
    readonly grogginess?: Grogginess;
    readonly locomotor?: Pick<LocoMotor, 'SetExternalSpeedMultiplier' | 'RemoveExternalSpeedMultiplier'>;
    readonly health?: { IsDead(): boolean; readonly takingfiredamage?: boolean };
    readonly burnable?: { IsBurning(): boolean };
  };
};
export type GrogginessTestFn = (inst: GrogginessInst) => boolean;
export type GrogginessFn = (inst: GrogginessInst) => void;

/** Lua 52-57. */
export function DefaultKnockoutTest(inst: GrogginessInst): boolean {
  // Lua 53
  const self = inst.components.grogginess!;
  // Lua 54-56
  return (
    self.grog_amount >= self.GetResistance() &&
    !(inst.components.health !== undefined && inst.components.health.takingfiredamage) &&
    !(inst.components.burnable !== undefined && inst.components.burnable.IsBurning())
  );
}

/** Lua 59-62. */
export function DefaultComeToTest(inst: GrogginessInst): boolean {
  // Lua 60
  const self = inst.components.grogginess!;
  // Lua 61
  return self.knockouttime > self.knockoutduration && self.grog_amount < self.GetResistance();
}

/** Lua 64-72. */
export function DefaultWhileGroggy(inst: GrogginessInst): void {
  // Lua 66
  const self = inst.components.grogginess!;
  // Lua 67
  const pct = self.grog_amount < self.GetResistance() ? self.grog_amount / self.GetResistance() : 1;
  // Lua 68
  self.speedmod = Remap(pct, 1, 0, MIN_GROGGY_SPEED_MOD, MAX_GROGGY_SPEED_MOD);
  // Lua 69
  if (self.enablespeedmod) {
    // Lua 70
    inst.components.locomotor!.SetExternalSpeedMultiplier(inst, 'grogginess', self.speedmod * self.speedmodmult);
  }
}

/** Lua 74-82. */
export function DefaultWhileWearingOff(inst: GrogginessInst): void {
  // Lua 76
  const self = inst.components.grogginess!;
  // Lua 77
  const pct = self.wearofftime < self.wearoffduration ? inQuad(self.wearofftime / self.wearoffduration, 0, 1, 1) : 1;
  // Lua 78
  self.speedmod = Remap(pct, 0, 1, MAX_GROGGY_SPEED_MOD, 1);
  // Lua 79
  if (self.enablespeedmod) {
    // Lua 80
    inst.components.locomotor!.SetExternalSpeedMultiplier(inst, 'grogginess', self.speedmod * self.speedmodmult);
  }
}

/** Lua 84-90. */
export function DefaultOnWearOff(inst: GrogginessInst): void {
  // Lua 86
  if (inst.components.grogginess !== undefined) {
    // Lua 87
    inst.components.grogginess.speedmod = undefined;
  }
  // Lua 89
  inst.components.locomotor!.RemoveExternalSpeedMultiplier(inst, 'grogginess');
}

/** Lua 6-323: components/grogginess.lua. Nothing of it is saved. */
export class Grogginess {
  readonly inst: GrogginessInst;
  resistance: number;
  grog_amount: number;
  /** Seconds knocked out so far, and how many it takes to come to. */
  knockouttime: number;
  knockoutduration: number;
  wearofftime: number;
  wearoffduration: number;
  decayrate: number;
  speedmod: number | undefined;
  speedmodmult: number;
  enablespeedmod: boolean;
  isgroggy: boolean;
  knockedout: boolean;
  private readonly _resistance_sources: SourceModifierList;
  private readonly _immunity_sources: SourceModifierList;
  knockouttestfn?: GrogginessTestFn;
  cometotestfn?: GrogginessTestFn;
  whilegroggyfn?: GrogginessFn;
  whilewearingofffn?: GrogginessFn;
  onwearofffn?: GrogginessFn;

  /** Lua 6-29. */
  constructor(inst: GrogginessInst) {
    // Lua 7-20
    this.inst = inst;
    this.resistance = 1;
    this.grog_amount = 0;
    this.knockouttime = 0;
    this.knockoutduration = 0;
    this.wearofftime = 0;
    this.wearoffduration = GROGGINESS_WEAR_OFF_DURATION;
    this.decayrate = GROGGINESS_DECAY_RATE;
    this.speedmod = undefined;
    this.speedmodmult = 1;
    this.enablespeedmod = true;
    this.isgroggy = false;
    this.knockedout = false;
    // Lua 22: SourceModifierList.additive
    this._resistance_sources = new SourceModifierList(0, (a, b) => a + b);
    // Lua 23: SourceModifierList.boolean, 1 while any source holds
    this._immunity_sources = new SourceModifierList(0, Math.max);
    // Lua 28
    this.SetDefaultTests();
  }

  /** Lua 31-42. */
  OnRemoveFromEntity(): void {
    // Lua 32
    if (this.isgroggy) {
      // Lua 33
      this.isgroggy = false;
      // Lua 34
      if (this.inst.hasTag('groggy')) {
        // Lua 35
        this.inst.removeTag('groggy');
        // Lua 36
        this.inst.PushEvent('ms_stopgroggy');
      }
      // Lua 38
      if (this.onwearofffn !== undefined) {
        // Lua 39
        this.onwearofffn(this.inst);
      }
    }
  }

  /** Lua 45-50: a multiplier on speedmod, only when speedmod is applied. */
  SetSpeedModMultiplier(mult: number): void {
    // Lua 46
    this.speedmodmult = mult;
    // Lua 47
    if (this.speedmod !== undefined) {
      // Lua 48
      this.inst.components.locomotor!.SetExternalSpeedMultiplier(this.inst, 'grogginess', this.speedmod * mult);
    }
  }

  /** Lua 92-98. */
  SetDefaultTests(): void {
    // Lua 93-97
    this.knockouttestfn = DefaultKnockoutTest;
    this.cometotestfn = DefaultComeToTest;
    this.whilegroggyfn = DefaultWhileGroggy;
    this.whilewearingofffn = DefaultWhileWearingOff;
    this.onwearofffn = DefaultOnWearOff;
  }

  /** Lua 102-104. */
  SetComeToTest(fn: GrogginessTestFn | undefined): void {
    // Lua 103
    this.cometotestfn = fn;
  }

  /** Lua 106-108. */
  SetKnockOutTest(fn: GrogginessTestFn | undefined): void {
    // Lua 107
    this.knockouttestfn = fn;
  }

  /** Lua 110-112. */
  SetResistance(resist: number): void {
    // Lua 111
    this.resistance = resist;
  }

  /** Lua 114-116. */
  GetResistance(): number {
    // Lua 115
    return this.resistance + this._resistance_sources.CalculateModifierFromKey(RESISTANCE_MODIFIER_LIST_KEY);
  }

  /** Lua 118-120. */
  SetDecayRate(rate: number): void {
    // Lua 119
    this.decayrate = rate;
  }

  /** Lua 122-124. */
  SetWearOffDuration(duration: number): void {
    // Lua 123
    this.wearoffduration = duration;
  }

  /** Lua 126-147. */
  SetEnableSpeedMod(enable: boolean): void {
    // Lua 127
    if (enable) {
      // Lua 128
      if (!this.enablespeedmod) {
        // Lua 129
        this.enablespeedmod = true;
        // Lua 130
        if (this.speedmod !== undefined) {
          // Lua 131
          this.inst.components.locomotor!.SetExternalSpeedMultiplier(
            this.inst,
            'grogginess',
            this.speedmod * this.speedmodmult,
          );
        }
        // Lua 133
        if (this.isgroggy) {
          // Lua 134-135
          this.inst.addTag('groggy');
          this.inst.PushEvent('ms_startgroggy');
        }
      }
      // Lua 138
    } else if (this.enablespeedmod) {
      // Lua 139-140
      this.enablespeedmod = false;
      this.inst.components.locomotor!.RemoveExternalSpeedMultiplier(this.inst, 'grogginess');
      // Lua 141
      if (this.inst.hasTag('groggy')) {
        // Lua 142-143
        this.inst.removeTag('groggy');
        this.inst.PushEvent('ms_stopgroggy');
      }
    }
  }

  /** Lua 149-151. */
  IsKnockedOut(): boolean {
    // Lua 150
    return this.inst.sg !== undefined && this.inst.sg.hasStateTag('knockout');
  }

  /** Lua 153-155. */
  IsGroggy(): boolean {
    // Lua 154
    return this.grog_amount > 0 && this.enablespeedmod && !this.IsKnockedOut();
  }

  /** Lua 157-159. */
  HasGrogginess(): boolean {
    // Lua 158
    return this.grog_amount > 0 && this.enablespeedmod;
  }

  /** Lua 161-169. */
  GetDebugString(): string {
    // Lua 162-168
    return `${this.IsKnockedOut() ? 'KNOCKED OUT' : 'AWAKE'}, KO time=${this.knockouttime.toFixed(2)} Groggy: ${Math.trunc(this.grog_amount)}/${Math.trunc(this.GetResistance())}${this.enablespeedmod ? '' : ' (disable speed mod)'} (${this.grog_amount.toFixed(2)})`;
  }

  /** Lua 171-196. */
  AddGrogginess(grogginess: number, knockoutduration?: number): void {
    // Lua 172
    if (grogginess <= 0 || this._immunity_sources.CalculateModifierFromKey(IMMUNITY_MODIFIER_LIST_KEY)) {
      // Lua 173
      return;
    }
    // Lua 176-177
    this.grog_amount = this.grog_amount + grogginess;
    this.wearofftime = 0;
    // Lua 179
    if (!this.isgroggy) {
      // Lua 180
      this.isgroggy = true;
      // Lua 181
      if (this.enablespeedmod) {
        // Lua 182-183
        this.inst.addTag('groggy');
        this.inst.PushEvent('ms_startgroggy');
      }
      // Lua 185-186
      this.inst.StartUpdatingComponent(this);
      this.knockouttime = 0;
    }
    // Lua 189
    if (this.knockouttestfn !== undefined && this.knockouttestfn(this.inst)) {
      // Lua 190
      if (!this.IsKnockedOut()) {
        // Lua 191
        this.knockouttime = 0;
      }
      // Lua 193-194
      this.knockoutduration = Math.max(this.knockoutduration, knockoutduration ?? MIN_KNOCKOUT_TIME);
      this.KnockOut();
    }
  }

  /** Lua 198-203. */
  MaximizeGrogginess(): void {
    // Lua 199
    const delta = this.GetResistance() - this.grog_amount;
    // Lua 200
    if (delta > 0.1) {
      // Lua 201
      this.AddGrogginess(delta - 0.1);
    }
  }

  /** Lua 205-209. */
  SetPercent(percent: number): void {
    // Lua 206
    const delta = this.GetResistance() * percent - this.grog_amount;
    // Lua 208
    this.AddGrogginess(delta);
  }

  /** Lua 211-217. */
  MakeGrogginessAtLeast(min: number): void {
    // Lua 212
    const delta = Math.max(this.grog_amount, min) - this.grog_amount;
    // Lua 214
    if (delta > 0) {
      // Lua 215
      this.AddGrogginess(delta);
    }
  }

  /** Lua 219-230. */
  SubtractGrogginess(grogginess: number): void {
    // Lua 220
    if (grogginess <= 0 || this._immunity_sources.CalculateModifierFromKey(IMMUNITY_MODIFIER_LIST_KEY)) {
      // Lua 221
      return;
    }
    // Lua 224
    this.grog_amount = Math.max(0, this.grog_amount - grogginess);
    // Lua 226
    if (this.isgroggy) {
      // Lua 227-228: updating reaches the end-of-grogginess behaviour.
      this.inst.StartUpdatingComponent(this);
    }
  }

  /** Lua 232-236. */
  ResetGrogginess(): void {
    // Lua 233
    if (this.grog_amount > 0) {
      // Lua 234
      this.SubtractGrogginess(this.grog_amount);
    }
  }

  /** Lua 238-240. */
  CapToResistance(): void {
    // Lua 239
    this.grog_amount = Math.min(this.grog_amount, this.resistance);
  }

  /** Lua 242-248. */
  ExtendKnockout(knockoutduration: number): void {
    // Lua 243
    if (this.IsKnockedOut()) {
      // Lua 244-246
      this.knockoutduration = knockoutduration;
      this.knockouttime = 0;
      this.grog_amount = Math.max(this.grog_amount, this.GetResistance());
    }
  }

  /** Lua 250-255. */
  KnockOut(): void {
    // Lua 251
    if (this.inst.IsVisible() && !(this.inst.components.health !== undefined && this.inst.components.health.IsDead())) {
      // Lua 252-253
      this.inst.PushEvent('knockedout');
      this.knockedout = true;
    }
  }

  /** Lua 257-263. */
  ComeTo(): void {
    // Lua 258
    this.knockedout = false;
    // Lua 259
    if (this.IsKnockedOut() && !(this.inst.components.health !== undefined && this.inst.components.health.IsDead())) {
      // Lua 260-261
      this.grog_amount = this.resistance;
      this.inst.PushEvent('cometo');
    }
  }

  /** Lua 265-267. */
  AddResistanceSource(source: unknown, resistance: number): void {
    // Lua 266
    this._resistance_sources.SetModifier(source, resistance, RESISTANCE_MODIFIER_LIST_KEY);
  }

  /** Lua 269-271. */
  RemoveResistanceSource(source: unknown): void {
    // Lua 270
    this._resistance_sources.RemoveModifier(source, RESISTANCE_MODIFIER_LIST_KEY);
  }

  /** Lua 273-275. */
  AddImmunitySource(source: unknown): void {
    // Lua 274
    this._immunity_sources.SetModifier(source, 1, IMMUNITY_MODIFIER_LIST_KEY);
  }

  /** Lua 277-279. */
  RemoveImmunitySource(source: unknown): void {
    // Lua 278
    this._immunity_sources.RemoveModifier(source, IMMUNITY_MODIFIER_LIST_KEY);
  }

  /** Lua 281-313. */
  OnUpdate(dt: number): void {
    // Lua 282
    if (this._immunity_sources.CalculateModifierFromKey(IMMUNITY_MODIFIER_LIST_KEY)) {
      // Lua 283
      this.grog_amount = 0;
    } else {
      // Lua 285
      this.grog_amount = Math.max(0, this.grog_amount - this.decayrate);
    }
    // Lua 288
    if (this.IsKnockedOut()) {
      // Lua 289
      this.knockouttime = this.knockouttime + dt;
      // Lua 290
      if (this.cometotestfn !== undefined && this.cometotestfn(this.inst)) {
        // Lua 291
        this.ComeTo();
      }
      // Lua 293
    } else if (this.grog_amount <= 0) {
      // Lua 294
      this.isgroggy = false;
      // Lua 295
      if (this.inst.hasTag('groggy')) {
        // Lua 296-297
        this.inst.removeTag('groggy');
        this.inst.PushEvent('ms_stopgroggy');
      }
      // Lua 299
      this.wearofftime = Math.min(this.wearoffduration, this.wearofftime + dt);
      // Lua 300
      if (this.wearofftime >= this.wearoffduration) {
        // Lua 301-304
        this.inst.StopUpdatingComponent(this);
        this.knockouttime = 0;
        this.knockoutduration = 0;
        this.wearofftime = 0;
        // Lua 305
        if (this.onwearofffn !== undefined) {
          // Lua 306
          this.onwearofffn(this.inst);
        }
        // Lua 308
      } else if (this.whilewearingofffn !== undefined) {
        // Lua 309
        this.whilewearingofffn(this.inst);
      }
      // Lua 311
    } else if (this.whilegroggyfn !== undefined) {
      // Lua 312
      this.whilegroggyfn(this.inst);
    }
  }

  /** Lua 316-322. */
  TransferComponent(newinst: GrogginessInst): void {
    // Lua 317
    const newcomponent = newinst.components.grogginess!;
    // Lua 318
    if (this.grog_amount > 0) {
      // Lua 319-320
      newcomponent.AddGrogginess(this.grog_amount, this.knockoutduration);
      newcomponent.wearofftime = this.wearofftime;
    }
  }
}
