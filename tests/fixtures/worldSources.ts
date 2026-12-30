import { Quaternion } from 'three';
import {
  createIdleWeatherSources,
  createMemo,
  createSignal,
  type WorldContentEnvironment,
  type SeasonState,
  type WorldPhase,
  type WorldNightmarePhase,
  type WorldMoonState,
} from '../../packages/signals/src';

/** Complete world inputs shared by standalone component fixtures. */
export function createTestWorldSources() {
  const season = createSignal<SeasonState>({ season: 'autumn', progress: 0 });
  const snowLevel = createSignal(0);
  const cycle = createSignal<WorldPhase>('day');
  const moon = createSignal<WorldMoonState>({ phase: 'new', waxing: true });
  const playerpositions = createSignal<import('three').Vector3[]>([]);
  const camerarotation = createSignal(new Quaternion());
  return {
    season,
    snowLevel,
    cycle,
    cycles: createSignal(0),
    nightmarephase: createSignal<WorldNightmarePhase>('none'),
    moon,
    playerpositions,
    camerarotation,
    temperature: createSignal(20),
    wind: createSignal({ angle: 0, velocity: 0 }),
    perishTick: createSignal({ time: 0, total: 0 }),
    ...createIdleWeatherSources(),
    // Weather.snowCovered: weather.lua SNOW_COVERED_THRESHOLD over the level these tests set.
    snowCovered: createMemo(() => snowLevel.get() >= 0.015),
    // worldstate.lua isacidraining, which tests set as a cave weather would.
    isacidraining: createSignal(false),
  } satisfies WorldContentEnvironment;
}
