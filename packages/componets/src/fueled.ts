import type { LuaFn } from './luaFn';
import { createMemo, createSignal, readonlySignal, type ReadonlySignal } from '../../signals/src';
import type { FuelItem } from './fuel';
import { SourceModifierList } from './sourcemodifierlist';
import { GetTime } from './gameTimeScheduler';
import type { TimerSnapshot } from './timer';
import { ComponentTimer } from './timer';

export interface FueledInst {
  readonly isRemoved: boolean;
  addTag(tag: string): void;
  removeTag(tag: string): void;
  PushEvent?(name: string, data: unknown): void;
}

/** fueled.lua OnSave: only a fuel level other than full is written. */
export interface FueledSave {
  fuel: number;
}

/** fueled.lua sectionfn(newsection, oldsection, inst, doer): the sections come before the inst in the source. */
export type FueledSectionFn<Inst> = LuaFn<[newsection: number, oldsection: number, inst: Inst, doer?: object]>;
export type FueledUpdateFn<Inst> = LuaFn<[inst: Inst]>;
export type FueledTakeFuelFn<Inst> = LuaFn<[inst: Inst, fuelvalue: number]>;
/** Whether the inst takes the item from the doer, besides its fuel type. */
export type FueledCanTakeFuelItemFn<Inst> = LuaFn<[inst: Inst, item: FuelItem | undefined, doer?: object], boolean>;
/** Runs before the item is destroyed, where FueledTakeFuelFn runs after. */
export type FueledTakeFuelItemFn<Inst> = LuaFn<[inst: Inst, item: FuelItem, fuelvalue: number, doer?: object]>;
export type FueledMultiplierFn<Inst> = LuaFn<[inst: Inst, fuel_obj: FuelItem], number>;
export type FueledDepletedFn<Inst> = LuaFn<[inst: Inst]>;

/** tuning.lua WET_FUEL_PENALTY. */
const WET_FUEL_PENALTY = 0.75;
/** FUELTYPE.USAGE: worn items that are repaired by sewing. */
const USAGE = 'USAGE';

/** The tag of an inst that takes the fuel type. */
const fueledTag = (fueltype: string): string => (fueltype === USAGE ? 'needssewing' : `${fueltype}_fueled`);

/** Lua 5-33: onfueltype, and onsecondaryfueltype, which is the same with `fueltype` as the `other` type. */
function onfueltype(
  self: Pick<Fueled, 'accepting' | 'currentfuel' | 'maxfuel'>,
  inst: FueledInst,
  fueltype: string | undefined,
  old_fueltype: string | undefined,
  other: string | undefined,
): void {
  // Lua 6-8
  if (old_fueltype !== undefined && old_fueltype !== other) {
    inst.removeTag(fueledTag(old_fueltype));
  }
  // Lua 9-17
  if (fueltype === undefined || fueltype === other) {
    return;
  } else if (fueltype === USAGE) {
    if (self.currentfuel < self.maxfuel) {
      inst.addTag('needssewing');
    }
  } else if (self.accepting) {
    inst.addTag(`${fueltype}_fueled`);
  }
}

/**
 * components/fueled.lua. StartConsuming runs DoPeriodicTask(period, OnDoUpdate) on the game time; an inventory item
 * keeps consuming across owners. `Settle` consumes the elapsed part of the current period before the inst is saved,
 * moved or stops consuming.
 */
export class Fueled<Inst extends FueledInst = FueledInst> {
  private readonly current = createSignal(0);
  private readonly maximum = createSignal(0);
  /** currentfuel, as a read-only signal. */
  readonly fuel = readonlySignal(this.current);
  /** GetPercent, derived from currentfuel and maxfuel. */
  readonly percent = createMemo(() => {
    const maxfuel = this.maximum.get();
    return maxfuel > 0 ? Math.max(0, Math.min(1, this.current.get() / maxfuel)) : 0;
  });
  rate = 1;
  /** fueled.lua rate_modifiers: multiplies `rate`; a negative one refuels. */
  readonly rate_modifiers = new SourceModifierList();
  sections = 1;
  period = 1;
  bonusmult = 1;
  private consumingState = false;
  private type = 'BURNABLE';
  private secondaryType?: string;
  private acceptingState = false;
  private sectionfn?: FueledSectionFn<Inst>;
  private updatefn?: FueledUpdateFn<Inst>;
  private ontakefuelfn?: FueledTakeFuelFn<Inst>;
  private cantakefuelitemfn?: FueledCanTakeFuelItemFn<Inst>;
  private ontakefuelitemfn?: FueledTakeFuelItemFn<Inst>;
  private multfn?: FueledMultiplierFn<Inst>;
  private depleted?: FueledDepletedFn<Inst>;
  private firstperiod?: number;
  private firstperiodfull?: number;
  /** DoPeriodicTask(self.period, OnDoUpdate) while consuming, and the game time consumption was settled to. */
  private task?: { readonly timer: ComponentTimer; settledAt: number };
  /** StartWallUpdatingComponent for the first period: OnWallUpdate charges `firstperioddt` on the next update. */
  private firstperiodtask?: { readonly timer: ComponentTimer; readonly dt: number };
  private readonly timerState = createSignal<ReadonlySignal<TimerSnapshot> | undefined>(undefined);
  /** The consuming task's timer, while consuming. */
  readonly timer = readonlySignal(this.timerState);
  private readonly inst: Inst;

  constructor(inst: Inst) {
    this.inst = inst;
    this.setCurrent(0);
  }

  get currentfuel(): number {
    return this.current.value;
  }
  get maxfuel(): number {
    return this.maximum.value;
  }
  set maxfuel(value: number) {
    this.maximum.set(value);
    this.onmaxfuel();
  }
  get consuming(): boolean {
    return this.consumingState;
  }
  /** onfueltype: USAGE marks needssewing instead of accepting fuel. */
  get fueltype(): string {
    return this.type;
  }
  set fueltype(value: string) {
    const old_fueltype = this.type;
    this.type = value;
    onfueltype(this, this.inst, value, old_fueltype, this.secondaryType);
  }
  /** A second fuel type it takes, as the Ice Flingomatic's nitre. */
  get secondaryfueltype(): string | undefined {
    return this.secondaryType;
  }
  set secondaryfueltype(value: string | undefined) {
    const old_fueltype = this.secondaryType;
    this.secondaryType = value;
    onfueltype(this, this.inst, value, old_fueltype, this.type);
  }
  get accepting(): boolean {
    return this.acceptingState;
  }
  set accepting(value: boolean) {
    this.acceptingState = value;
    // Lua 45-60: onaccepting
    for (const fueltype of new Set([this.type, this.secondaryType])) {
      if (fueltype === undefined || fueltype === USAGE) {
        continue;
      }
      if (value) {
        this.inst.addTag(`${fueltype}_fueled`);
      } else {
        this.inst.removeTag(`${fueltype}_fueled`);
      }
    }
  }

  SetSections(num: number): void {
    this.sections = num;
  }
  SetSectionCallback(fn: FueledSectionFn<Inst> | undefined): void {
    this.sectionfn = fn;
  }
  SetDepletedFn(fn: FueledDepletedFn<Inst> | undefined): void {
    this.depleted = fn;
  }
  SetUpdateFn(fn: FueledUpdateFn<Inst> | undefined): void {
    this.updatefn = fn;
  }
  SetTakeFuelFn(fn: FueledTakeFuelFn<Inst> | undefined): void {
    this.ontakefuelfn = fn;
  }
  SetCanTakeFuelItemFn(fn: FueledCanTakeFuelItemFn<Inst> | undefined): void {
    this.cantakefuelitemfn = fn;
  }
  SetTakeFuelItemFn(fn: FueledTakeFuelItemFn<Inst> | undefined): void {
    this.ontakefuelitemfn = fn;
  }
  SetMultiplierFn(fn: FueledMultiplierFn<Inst> | undefined): void {
    this.multfn = fn;
  }
  SetFirstPeriod(firstperiod: number, firstperiodfull?: number): void {
    this.firstperiod = firstperiod;
    this.firstperiodfull = firstperiodfull;
  }

  IsEmpty(): boolean {
    return this.currentfuel <= 0;
  }
  IsFull(): boolean {
    return this.maxfuel > 0 && this.currentfuel >= this.maxfuel;
  }
  GetPercent(): number {
    return this.maxfuel > 0 ? Math.max(0, Math.min(1, this.currentfuel / this.maxfuel)) : 0;
  }
  GetCurrentSection(): number {
    return this.IsEmpty() ? 0 : Math.min(Math.floor(this.GetPercent() * this.sections) + 1, this.sections);
  }
  GetSectionPercent(): number {
    return this.GetPercent() * this.sections - this.GetCurrentSection() + 1;
  }

  CanAcceptFuelItem(item: Pick<FuelItem, 'components'> | undefined): boolean {
    const fuel = item?.components.fuel;
    // Lua 172
    return this.acceptingState && !!fuel && (fuel.fueltype === this.type || fuel.fueltype === this.secondaryType);
  }

  TakeFuelItem(item: FuelItem, doer?: object): boolean {
    if (this.inst.isRemoved || item.isRemoved || !this.CanAcceptFuelItem(item)) {
      return false;
    }
    // Lua 201
    if (this.cantakefuelitemfn !== undefined && !this.cantakefuelitemfn(this.inst, item, doer)) {
      return false;
    }
    // The fuel joins what is left at this moment.
    this.Settle();
    if (this.inst.isRemoved) {
      return false;
    }
    const fuel = item.components.fuel!;
    const mult = this.multfn?.(this.inst, item) ?? 1;
    const fuelvalue = fuel.fuelvalue * this.bonusmult * mult * (item.GetIsWet() ? WET_FUEL_PENALTY : 1);
    this.DoDelta(fuelvalue, doer);
    fuel.Taken(this.inst);
    this.ontakefuelitemfn?.(this.inst, item, fuelvalue, doer);
    item.remove();
    this.ontakefuelfn?.(this.inst, fuelvalue);
    this.inst.PushEvent?.('takefuel', { fuelvalue });
    return true;
  }

  InitializeFuelLevel(fuel: number): void {
    const oldsection = this.GetCurrentSection();
    if (this.maxfuel < fuel) {
      this.maxfuel = fuel;
    }
    this.setCurrent(fuel);
    const newsection = this.GetCurrentSection();
    if (oldsection !== newsection) {
      this.sectionfn?.(newsection, oldsection, this.inst);
      this.inst.PushEvent?.('onfueldsectionchanged', { newsection, oldsection });
    }
  }

  DoDelta(amount: number, doer?: object): void {
    const oldsection = this.GetCurrentSection();
    this.setCurrent(Math.max(0, Math.min(this.maxfuel, this.currentfuel + amount)));
    const newsection = this.GetCurrentSection();
    if (oldsection !== newsection) {
      this.sectionfn?.(newsection, oldsection, this.inst, doer);
      this.inst.PushEvent?.('onfueldsectionchanged', { newsection, oldsection, doer });
      if (this.currentfuel <= 0) {
        this.depleted?.(this.inst);
      }
    }
    this.inst.PushEvent?.('percentusedchange', { percent: this.GetPercent() });
  }

  MakeEmpty(): void {
    if (this.currentfuel > 0) {
      this.DoDelta(-this.currentfuel);
    }
  }
  SetPercent(amount: number): void {
    this.DoDelta(this.maxfuel * amount - this.currentfuel);
  }

  StartConsuming(): void {
    this.consumingState = true;
    if (this.task || this.inst.isRemoved) {
      return;
    }
    const firstperioddt =
      this.firstperiod === undefined
        ? undefined
        : this.currentfuel >= this.maxfuel
          ? (this.firstperiodfull ?? this.firstperiod)
          : this.firstperiod;
    this.startTask(firstperioddt);
  }

  /** Consume the part of the current period that has passed. */
  Settle(): void {
    const task = this.task;
    if (!task) {
      return;
    }
    const dt = GetTime() - task.settledAt;
    // Settle first: consumption may remove the inst and stop consuming.
    task.settledAt = GetTime();
    if (dt > 0) {
      this.DoUpdate(dt);
    }
  }

  DoUpdate(dt: number): void {
    if (this.consumingState) {
      this.DoDelta(-dt * this.rate * this.rate_modifiers.Get());
    }
    if (this.IsEmpty()) {
      this.StopConsuming();
    }
    this.updatefn?.(this.inst);
  }
  LongUpdate(dt: number): void {
    this.DoUpdate(dt);
  }

  StopConsuming(): void {
    // The first period is cancelled uncharged, as StopWallUpdatingComponent does.
    this.firstperiodtask?.timer.stop();
    this.firstperiodtask = undefined;
    this.Settle();
    this.consumingState = false;
    this.stopTask();
  }

  OnSave(): FueledSave | undefined {
    return this.currentfuel !== this.maxfuel ? { fuel: this.currentfuel } : undefined;
  }
  OnLoad(data: Partial<FueledSave>): void {
    if (data.fuel !== undefined) {
      this.InitializeFuelLevel(Math.max(0, data.fuel));
    }
  }

  /** OnRemoveFromEntity. */
  dispose(): void {
    // The callbacks read inst.components.fueled, which is gone: settling the current period must not run them.
    this.sectionfn = undefined;
    this.updatefn = undefined;
    this.ontakefuelfn = undefined;
    this.cantakefuelitemfn = undefined;
    this.ontakefuelitemfn = undefined;
    this.multfn = undefined;
    this.depleted = undefined;
    this.StopConsuming();
    this.inst.removeTag(fueledTag(this.type));
    // Lua 121-123
    if (this.secondaryType !== undefined && this.secondaryType !== this.type) {
      this.inst.removeTag(fueledTag(this.secondaryType));
    }
    this.inst.removeTag('fueldepleted');
    this.percent.dispose();
  }

  private startTask(firstperioddt?: number): void {
    const timer = new ComponentTimer(() => {
      if (this.task?.timer !== timer || this.inst.isRemoved) {
        return;
      }
      timer.start(this.period);
      this.Settle();
    });
    this.task = { timer, settledAt: GetTime() };
    this.timerState.set(timer.snapshot);
    timer.start(this.period);
    if (firstperioddt === undefined) {
      return;
    }
    const first = new ComponentTimer(() => {
      if (this.firstperiodtask?.timer !== first) {
        return;
      }
      this.firstperiodtask = undefined;
      this.DoUpdate(firstperioddt);
    });
    this.firstperiodtask = { timer: first, dt: firstperioddt };
    first.start(0);
  }

  private stopTask(): void {
    this.firstperiodtask?.timer.stop();
    this.firstperiodtask = undefined;
    this.task?.timer.stop();
    this.task = undefined;
    this.timerState.set(undefined);
  }

  /** oncurrentfuel */
  private setCurrent(fuel: number): void {
    this.current.set(fuel);
    if (fuel <= 0) {
      this.inst.addTag('fueldepleted');
    } else {
      this.inst.removeTag('fueldepleted');
    }
    this.onmaxfuel();
  }

  /** onmaxfuel: a USAGE inst below its maximum needs sewing. */
  private onmaxfuel(): void {
    if (this.type !== USAGE && this.secondaryType !== USAGE) {
      return;
    }
    if (this.currentfuel < this.maxfuel) {
      this.inst.addTag('needssewing');
    } else {
      this.inst.removeTag('needssewing');
    }
  }
}
