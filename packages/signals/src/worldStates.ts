import { createMemo, type Memo, type ReadonlySignal } from './signal';
import type { WorldMoonPhase, WorldNightmarePhase, WorldPhase, WorldSeason } from './world';
import type { WorldContentSources, WorldPrecipitationType } from './worldContent';

/**
 * worldstate.lua's variables under their Lua names, derived from what the world publishes. The `cave` names follow the
 * clock in every world; what a cave's `phase` and moon are is up to TheWorld, which knows its tags.
 */
export interface WorldStates {
  readonly phase: ReadonlySignal<WorldPhase>;
  readonly isday: ReadonlySignal<boolean>;
  readonly isdusk: ReadonlySignal<boolean>;
  readonly isnight: ReadonlySignal<boolean>;
  readonly cycles: ReadonlySignal<number>;
  readonly moonphase: ReadonlySignal<WorldMoonPhase>;
  readonly iswaxingmoon: ReadonlySignal<boolean>;
  readonly isfullmoon: ReadonlySignal<boolean>;
  readonly isnewmoon: ReadonlySignal<boolean>;
  readonly nightmarephase: ReadonlySignal<WorldNightmarePhase>;
  readonly season: ReadonlySignal<WorldSeason>;
  readonly isautumn: ReadonlySignal<boolean>;
  readonly iswinter: ReadonlySignal<boolean>;
  readonly isspring: ReadonlySignal<boolean>;
  readonly issummer: ReadonlySignal<boolean>;
  readonly precipitation: ReadonlySignal<WorldPrecipitationType>;
  readonly israining: ReadonlySignal<boolean>;
  readonly issnowing: ReadonlySignal<boolean>;
  readonly isacidraining: ReadonlySignal<boolean>;
  readonly issnowcovered: ReadonlySignal<boolean>;
  readonly iswet: ReadonlySignal<boolean>;
  readonly temperature: ReadonlySignal<number>;
  readonly moisture: ReadonlySignal<number>;
  readonly moistureceil: ReadonlySignal<number>;
  readonly precipitationrate: ReadonlySignal<number>;
  readonly snowlevel: ReadonlySignal<number>;
  readonly wetness: ReadonlySignal<number>;
}

/**
 * The states of a world with these sources, and the function that stops the memos they are derived with.
 * A memo is made as its state is first read, so a state that nothing reads does not follow its source.
 */
export function createWorldStates(sources: WorldContentSources): { states: WorldStates; dispose: () => void } {
  const memos = new Map<string, Memo<unknown>>();
  const derive = <T>(name: string, fn: () => T): ReadonlySignal<T> => {
    let memo = memos.get(name) as Memo<T> | undefined;
    if (!memo) {
      memo = createMemo(fn);
      memos.set(name, memo);
    }
    return memo;
  };
  const { cycle, moon, preciptype } = sources;
  const states: WorldStates = {
    phase: cycle,
    cycles: sources.cycles,
    get isday() {
      return derive('isday', () => cycle.get() === 'day');
    },
    get isdusk() {
      return derive('isdusk', () => cycle.get() === 'dusk');
    },
    get isnight() {
      return derive('isnight', () => cycle.get() === 'night');
    },
    get moonphase() {
      return derive('moonphase', () => moon.get().phase);
    },
    get iswaxingmoon() {
      return derive('iswaxingmoon', () => moon.get().waxing);
    },
    // worldstate.lua OnPhaseChanged and OnMoonPhaseChanged2: only at night.
    get isfullmoon() {
      return derive('isfullmoon', () => cycle.get() === 'night' && moon.get().phase === 'full');
    },
    get isnewmoon() {
      return derive('isnewmoon', () => cycle.get() === 'night' && moon.get().phase === 'new');
    },
    nightmarephase: sources.nightmarephase,
    get season() {
      return derive('season', () => sources.season.get().season);
    },
    get isautumn() {
      return derive('isautumn', () => states.season.get() === 'autumn');
    },
    get iswinter() {
      return derive('iswinter', () => states.season.get() === 'winter');
    },
    get isspring() {
      return derive('isspring', () => states.season.get() === 'spring');
    },
    get issummer() {
      return derive('issummer', () => states.season.get() === 'summer');
    },
    precipitation: preciptype,
    get israining() {
      return derive('israining', () => preciptype.get() === 'rain');
    },
    get issnowing() {
      return derive('issnowing', () => preciptype.get() === 'snow');
    },
    isacidraining: sources.isacidraining,
    issnowcovered: sources.snowCovered,
    iswet: sources.iswet,
    temperature: sources.temperature,
    moisture: sources.moisture,
    moistureceil: sources.moistureceil,
    precipitationrate: sources.precipitationRate,
    snowlevel: sources.snowLevel,
    wetness: sources.wetness,
  };
  return { states, dispose: () => memos.forEach(memo => memo.dispose()) };
}
