import type { LuaFn } from './luaFn';
import { readonlySignal, createEffect, createSignal, WorldContentKey, type WorldPhase } from '../../signals/src';
import type { Vector3Like } from 'three';
import { ComponentTimer } from './timer';
import { GetTime } from './gameTimeScheduler';
import type { EventListening } from './entityEvents';
import { TheWorld } from '../../prefab/src/TheWorld';

/** homeseeker.home as StandardSleepChecks reads it. */
type SleeperHome = { isValid(): boolean; getPosition(): Vector3Like };

/**
 * What components/sleeper.lua reads from its inst. The caves' branches of its default tests (TheWorld.state.iscavenight
 * and iscaveday, and the light a LightWatcher or `watchlight` sleeper sees) are not ported: the project's world has no
 * cave clock or light watcher, so every world sleeps by its day cycle.
 */
export interface SleeperInst extends EventListening {
  isValid(): boolean;
  /** inst.entity:IsVisible(): a hidden inst does not fall asleep. */
  IsVisible?(): boolean;
  addTag(tag: string): void;
  removeTag(tag: string): void;
  PushEvent(name: string, data?: unknown): void;
  IsNear?(home: SleeperHome, distance: number): boolean;
  /** EntityScript:StopBrain / RestartBrain, for an inst with a brain. */
  StopBrain?(reason: string): void;
  RestartBrain?(reason: string): void;
  readonly sg?: { hasStateTag(tag: string): boolean };
  readonly components: {
    homeseeker?: { home?: SleeperHome };
    health?: { IsDead?(): boolean; takingfiredamage?: boolean };
    combat?: { target?: unknown; SetTarget?(target: undefined): void };
    burnable?: { IsBurning?(): boolean };
    freezable?: { IsFrozen(): boolean };
    /** teamattacker.inteam: the component is not ported, so only an inst that has one is checked. */
    teamattacker?: { inteam?: boolean };
    locomotor?: { Stop(): void };
    sleeper?: { readonly unitsPerMeter: number };
  };
}

export type SleeperTest = LuaFn<[inst: SleeperInst, cycle: WorldPhase], boolean>;

/** sleeper.lua StandardSleepChecks: away from home, no target, not burning, frozen, teaming up or busy. */
export function StandardSleepChecks(inst: SleeperInst): boolean {
  const { combat, burnable, freezable, teamattacker } = inst.components;
  const home = inst.components.homeseeker?.home;
  const unitsPerMeter = inst.components.sleeper?.unitsPerMeter ?? 1;
  return (
    !(home?.isValid() && inst.IsNear?.(home, 40 * unitsPerMeter)) &&
    !combat?.target &&
    !burnable?.IsBurning?.() &&
    !freezable?.IsFrozen() &&
    !teamattacker?.inteam &&
    !inst.sg?.hasStateTag('busy')
  );
}

export function StandardWakeChecks(inst: SleeperInst): boolean {
  const { combat, burnable, freezable, teamattacker, health } = inst.components;
  return (
    !!combat?.target ||
    !!burnable?.IsBurning?.() ||
    !!freezable?.IsFrozen() ||
    !!teamattacker?.inteam ||
    !!health?.takingfiredamage
  );
}

/** sleeper.lua OnSave: the diminishing-returns resistance, to a tenth. */
export interface SleeperSave {
  extraresist: number;
}

export const DefaultSleepTest: SleeperTest = (inst, cycle) => StandardSleepChecks(inst) && cycle === 'night';
export const DefaultWakeTest: SleeperTest = (inst, cycle) => StandardWakeChecks(inst) || cycle !== 'night';

/** Lua 113-118: a nocturnal sleeper sleeps in the day, wherever its home. */
export const NocturnalSleepTest: SleeperTest = (inst, cycle) => StandardSleepChecks(inst) && cycle === 'day';
/** Lua 120-125: it wakes once it is not day. */
export const NocturnalWakeTest: SleeperTest = (inst, cycle) => StandardWakeChecks(inst) || cycle !== 'day';

/** sleeper.lua tests run on game time; an effect also tests day/night signal changes. */
export class Sleeper {
  sleeptestfn: SleeperTest = DefaultSleepTest;
  waketestfn: SleeperTest = DefaultWakeTest;
  resistance = 1;
  /** sleeper.testperiod: the seconds between tests, which a prefab may set before its first SetSleepTest. */
  testperiod = 4;
  /** sleeper.testtime: the seconds between the tests under way, which leif.lua saves. */
  testtime = 0;
  sleepiness = 0;
  readonly wearofftime = 10;
  /** A hibernating sleeper stops testing for waking until something wakes it. */
  hibernate = false;
  /** Bosses: each fall asleep adds extra resistance, which decays by .1 every 30 seconds. */
  diminishingreturns = false;
  extraresist?: number;
  /** GetTime() of the last fall asleep or wake. */
  lasttransitiontime: number;
  /** DoPeriodicTask(30, DecayExtraResist) while there is extra resistance. */
  private readonly diminishing: ComponentTimer;
  private readonly state = createSignal(false);
  readonly isasleep = readonlySignal(this.state);
  private readonly test: ComponentTimer;
  /** DoPeriodicTask(wearofftime, WearOff): drained while sleepiness builds below the resistance. */
  private readonly wearoff: ComponentTimer;
  /** DoTaskInTime(resistance, OnGoToSleep, sleeptime). */
  private readonly delayedSleep: ComponentTimer;
  private delayedSleepTime?: number;
  private testing = false;
  /** A GoToSleep(sleeptime) still waiting out its time, which a new phase does not cut short. */
  private timedsleep = false;
  private disposed = false;
  private readonly inst: SleeperInst;
  private readonly random: () => number;
  private readonly cleanups: (() => void)[] = [];
  private readonly cycle;

  /** Scene units per source unit, for the distances StandardSleepChecks compares with inst:IsNear. */
  readonly unitsPerMeter: number;
  constructor(inst: SleeperInst, random: () => number = Math.random, unitsPerMeter = 1) {
    this.unitsPerMeter = unitsPerMeter;
    this.cycle = TheWorld.state.watch(WorldContentKey.Cycle, stop => this.cleanups.push(stop));
    this.inst = inst;
    inst.addTag('sleeper');
    this.random = random;
    this.test = new ComponentTimer(() => this.runTest());
    this.wearoff = new ComponentTimer(() => this.WearOff());
    this.delayedSleep = new ComponentTimer(() => this.GoToSleep(this.delayedSleepTime));
    this.diminishing = new ComponentTimer(() => this.SetExtraResist((this.extraresist ?? 0) - 0.1));
    this.lasttransitiontime = GetTime();
    const onattacked = () => this.WakeUp();
    for (const event of ['onignite', 'firedamage', 'attacked']) {
      this.cleanups.push(inst.ListenForEvent(event, onattacked));
    }
    this.cleanups.push(
      inst.ListenForEvent('newcombattarget', (_inst, data) => {
        if (data.target !== undefined) {
          this.StartTesting();
        }
      }),
    );
    createEffect(() => {
      // Always track cycle, even when testing is stopped or a custom test short-circuits.
      const cycle = this.cycle.get();
      if (!this.timedsleep) {
        this.runTest(cycle);
      }
    });
    this.StartTesting();
  }

  /**
   * Lua 27: whether DefaultSleepTest / DefaultWakeTest watch the light in caves; their cave branch is not ported, so
   * only a prefab's own tests read it.
   */
  watchlight = false;

  SetNocturnal(nocturnal: boolean): void {
    this.sleeptestfn = nocturnal ? NocturnalSleepTest : DefaultSleepTest;
    this.waketestfn = nocturnal ? NocturnalWakeTest : DefaultWakeTest;
  }

  /** Sleeper:SetWakeTest(fn, time): the new test, and testing restarted, the first after `time` for an asleep inst. */
  SetWakeTest(fn: SleeperTest, time?: number): void {
    this.waketestfn = fn;
    this.StartTesting(time);
  }

  /** Sleeper:SetSleepTest(fn): the new test, and testing restarted. */
  SetSleepTest(fn: SleeperTest): void {
    this.sleeptestfn = fn;
    this.StartTesting();
  }

  SetDefaultTests(): void {
    this.sleeptestfn = DefaultSleepTest;
    this.waketestfn = DefaultWakeTest;
  }

  OnEntitySleep(): void {
    this.StopTesting();
  }

  OnEntityWake(): void {
    this.StartTesting();
  }

  SetResistance(resist: number): void {
    this.resistance = resist;
  }
  IsAsleep(): boolean {
    return this.state.value;
  }
  IsHibernating(): boolean {
    return this.hibernate;
  }
  GetTimeAwake(): number {
    return this.IsAsleep() ? 0 : GetTime() - this.lasttransitiontime;
  }
  GetTimeAsleep(): number {
    return this.IsAsleep() ? GetTime() - this.lasttransitiontime : 0;
  }
  /** Deep sleep means the sleeper was drugged, and shouldn't wake up to chase targets. */
  IsInDeepSleep(): boolean {
    return this.IsAsleep() && this.sleepiness > 0;
  }

  /** Sleeper:StartTesting: a sleeping inst tests for waking, an awake one for sleeping. */
  StartTesting(time?: number): void {
    if (this.disposed) {
      return;
    }
    this.testing = true;
    this.timedsleep = this.IsAsleep() && time !== undefined;
    // SetTest: some randomness on testing times; an explicit time delays only a sleeping inst's first test.
    this.testtime = Math.max(0, this.testperiod + this.random() - 0.5);
    this.test.start((this.IsAsleep() ? time : undefined) ?? this.testtime);
  }

  /** sleeper.lua AddSleepiness: sleepiness above the resistance sleeps now, equal to it one resistance-second later. */
  AddSleepiness(sleepiness: number, sleeptime?: number): void {
    if (this.disposed) {
      return;
    }
    this.sleepiness += sleepiness;
    if (this.IsAsleep() || this.sleepiness > this.resistance) {
      this.GoToSleep(sleeptime);
    } else if (this.sleepiness === this.resistance) {
      this.delayedSleepTime = sleeptime;
      this.delayedSleep.start(this.resistance);
    } else if (this.wearoff.snapshot.value.status !== 'scheduled') {
      this.wearoff.start(this.wearofftime);
    }
  }

  private WearOff(): void {
    if (this.sleepiness > 1) {
      this.sleepiness -= 1;
    } else if (this.sleepiness > 0) {
      this.sleepiness = 0;
      return;
    }
    if (this.sleepiness > 0 && !this.disposed) {
      this.wearoff.start(this.wearofftime);
    }
  }

  StopTesting(): void {
    this.testing = false;
    this.test.stop();
  }

  /** Sleeper:SetExtraResist: clamped to the wear-off time, decaying while above zero. */
  SetExtraResist(resist: number): void {
    this.extraresist = Math.min(Math.max(resist, 0), this.wearofftime);
    if (this.extraresist > 0) {
      if (this.diminishing.snapshot.value.status !== 'scheduled' && !this.disposed) {
        this.diminishing.start(30);
      }
    } else {
      this.diminishing.stop();
    }
  }

  /** Sleeper:GetSleepTimeMultiplier: extra resistance shortens a timed sleep, to a fifth at most. */
  GetSleepTimeMultiplier(): number {
    return this.extraresist !== undefined ? Math.max(0.2, 1 - this.extraresist * 0.1) : 1;
  }

  private runTest(cycle: WorldPhase = this.cycle.value): void {
    if (this.disposed || !this.testing) {
      return;
    }
    if (this.IsAsleep()) {
      // ShouldWakeUp: a hibernating sleeper stops testing.
      if (this.hibernate) {
        this.StopTesting();
        return;
      }
      if (this.waketestfn(this.inst, cycle)) {
        this.WakeUp();
      }
    } else if (this.sleeptestfn(this.inst, cycle)) {
      this.GoToSleep();
    }
    if (this.testing) {
      this.StartTesting();
    }
  }

  GoToSleep(sleeptime?: number): void {
    const { inst } = this;
    if (this.disposed || !inst.isValid() || !(inst.IsVisible?.() ?? true) || inst.components.health?.IsDead?.()) {
      return;
    }
    const wasasleep = this.IsAsleep();
    this.lasttransitiontime = GetTime();
    this.state.set(true);
    this.wearoff.stop();
    inst.StopBrain?.('sleeper');
    inst.components.combat?.SetTarget?.(undefined);
    if (!inst.sg?.hasStateTag('nosleep')) {
      inst.components.locomotor?.Stop();
    }
    if (!wasasleep) {
      inst.PushEvent('gotosleep');
      if (this.diminishingreturns) {
        this.SetExtraResist((this.extraresist ?? 0) + 1);
      }
    }
    this.SetWakeTest(this.waketestfn, sleeptime !== undefined ? sleeptime * this.GetSleepTimeMultiplier() : sleeptime);
  }

  WakeUp(): void {
    const { inst } = this;
    this.hibernate = false;
    if (!this.IsAsleep() || inst.components.health?.IsDead?.()) {
      return;
    }
    this.lasttransitiontime = GetTime();
    this.state.set(false);
    this.sleepiness = 0;
    inst.RestartBrain?.('sleeper');
    inst.PushEvent('onwakeup');
    this.StartTesting();
  }

  OnSave(): SleeperSave | undefined {
    return this.extraresist !== undefined && this.extraresist > 0
      ? { extraresist: Math.floor(this.extraresist * 10) * 0.1 }
      : undefined;
  }

  OnLoad(data: Partial<SleeperSave>): void {
    if (data.extraresist !== undefined) {
      this.SetExtraResist(data.extraresist);
    }
  }

  /** Sleeper:OnRemoveFromEntity: the "sleeper" tag goes with the tasks and event callbacks. */
  OnRemoveFromEntity(): void {
    this.inst.removeTag('sleeper');
    this.dispose();
  }

  dispose(): void {
    this.disposed = true;
    this.cleanups.splice(0).forEach(stop => stop());
    this.StopTesting();
    this.wearoff.stop();
    this.delayedSleep.stop();
    this.diminishing.stop();
  }
}
