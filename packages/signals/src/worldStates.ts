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

/** The states of a world with these sources, and the function that stops the memos they are derived with. */
export function createWorldStates(sources: WorldContentSources): { states: WorldStates; dispose: () => void } {
  const memos: Memo<unknown>[] = [];
  const derive = <T>(fn: () => T): ReadonlySignal<T> => {
    const memo = createMemo(fn);
    memos.push(memo);
    return memo;
  };
  const { cycle, moon, preciptype } = sources;
  const season = derive(() => sources.season.get().season);
  const states: WorldStates = {
    phase: cycle,
    isday: derive(() => cycle.get() === 'day'),
    isdusk: derive(() => cycle.get() === 'dusk'),
    isnight: derive(() => cycle.get() === 'night'),
    moonphase: derive(() => moon.get().phase),
    iswaxingmoon: derive(() => moon.get().waxing),
    // worldstate.lua OnPhaseChanged and OnMoonPhaseChanged2: only at night.
    isfullmoon: derive(() => cycle.get() === 'night' && moon.get().phase === 'full'),
    isnewmoon: derive(() => cycle.get() === 'night' && moon.get().phase === 'new'),
    nightmarephase: sources.nightmarephase,
    season,
    isautumn: derive(() => season.get() === 'autumn'),
    iswinter: derive(() => season.get() === 'winter'),
    isspring: derive(() => season.get() === 'spring'),
    issummer: derive(() => season.get() === 'summer'),
    precipitation: preciptype,
    israining: derive(() => preciptype.get() === 'rain'),
    issnowing: derive(() => preciptype.get() === 'snow'),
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
