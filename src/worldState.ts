import {
  batch,
  scheduler,
  createMemo,
  createRenderEffect,
  createSignal,
  readonlySignal,
  untrack,
  watchSignal,
  bindWorldContent,
  clockstate,
  seasonstate,
  moonphasestate,
  type ReadonlySignal,
  type Signal,
  type ClockState,
  type SeasonState,
  type WorldMoonPhase,
  type WorldNightmarePhase,
  type WorldContentContext,
  type WorldContentEnvironment,
} from '@dontstarve-web/signals';
import { Quaternion, type Vector3 } from 'three';
import { SoundPresentationScheduler } from '@dontstarve-web/sound';
import { WorldTemperature } from '../packages/componets/src/worldtemperature';
import { Weather } from '../packages/componets/src/weather';
import { WorldPerishClock } from '../packages/componets/src/worldperishclock';
import { WorldWind } from '../packages/componets/src/worldwind';
import { NightmareClock } from '../packages/componets/src/nightmareclock';
import { ResetUpdatingEnts } from '../packages/prefab/src/update';
import {
  BindTileMapSize,
  GetTileStateAtPoint as bindTileStateQuery,
  DisposeTileStates,
} from '../packages/componets/src/tileManager';
import type { SaveDocument } from './save/types';
import { getDstCycle, getDstClock, MOON_PHASE_CYCLES, TUNING } from './tuning';
import { TheWorld } from '../packages/prefab/src/TheWorld';

export interface WorldState extends WorldContentContext {
  readonly clock: Signal<ClockState>;
  readonly season: Signal<SeasonState>;
  readonly moonPhase: Signal<WorldMoonPhase>;
  readonly isNight: ReadonlySignal<boolean>;
  readonly playerpositions: Signal<Vector3[]>;
  readonly soundPresentation: SoundPresentationScheduler;
  readonly camerarotation: Signal<Quaternion>;
  /** clock.lua ms_setmoonphase: the first cycle step with the phase (waxing from the start, else from mid-cycle). */
  SetMoonPhase(phase: WorldMoonPhase, waxing?: boolean): void;
  /** clock.lua OnSave `mooomphasecycle`, one-based. */
  moonPhaseCycle(): number;
  /** getDstClock for this world's moon cycle. */
  clockAt(elapsedSeconds: number): ReturnType<typeof getDstClock>;
  dispose(): void;
  readonly worldtemperature: WorldTemperature;
  readonly weather: Weather;
  readonly perishClock: WorldPerishClock;
  readonly worldwind: WorldWind;
  /** cave_network.lua adds the component; a forest world has none and its phase stays `none`. */
  readonly nightmareclock?: NightmareClock;
  /** gamemodes.lua GetPortalRez (worldsettings portalresurection → ms_onportalrez). The port enables it by default. */
  readonly portalRez: Signal<boolean>;
}

/** Session temperature derived from the shared clock/season singleton signals. */
export function createWorldState(
  world: Pick<SaveDocument['world'], 'elapsedSeconds' | 'systems' | 'map'> &
    Partial<Pick<SaveDocument['world'], 'prefab'>>,
): WorldState {
  const unbindTileMapSize = BindTileMapSize(world.map.generator.options.size);
  // The session's clock restarts at the save's game time; the previous session's tasks and graphs are gone.
  scheduler.Reset(world.elapsedSeconds);
  // forest.lua and cave.lua: MakeWorld's tags.
  TheWorld.Reset(world.prefab === 'cave' ? ['cave'] : []);
  ResetUpdatingEnts();
  const worldtemperature = new WorldTemperature();
  // Until seasons.lua is ported, retain the loaded seasonal term. Legacy saves start
  // at their configured season's midpoint, with noise aligned to saved game time.
  worldtemperature.OnLoad(
    world.systems.worldtemperature ?? {
      season: world.systems.season?.name ?? 'spring',
      noisetime: world.elapsedSeconds,
    },
  );
  const weather = new Weather({
    totalDayTime: TUNING.TOTAL_DAY_TIME,
    temperature: () => worldtemperature.temperature.get(),
    // forest.lua adds weather, with its lightning; cave.lua adds caveweather, which has none.
    lightning: world.prefab !== 'cave',
  });
  weather.OnLoad(world.systems.weather ?? {});
  const initialCycle = getDstCycle(world.elapsedSeconds);
  // clock.lua OnLoad: a saved mooomphasecycle replaces the cycle-derived default.
  let moonCycleOffset =
    world.systems.moon === undefined
      ? 0
      : world.systems.moon.mooomphasecycle - 1 - (initialCycle.cycles % MOON_PHASE_CYCLES.length);
  moonCycleOffset =
    ((moonCycleOffset % MOON_PHASE_CYCLES.length) + MOON_PHASE_CYCLES.length) % MOON_PHASE_CYCLES.length;
  const clockAt = (elapsedSeconds: number) => getDstClock(elapsedSeconds, moonCycleOffset);
  const { moonPhase, ...clock } = clockAt(world.elapsedSeconds);
  batch(() => {
    clockstate.set({ ...clock, timeinphase: initialCycle.phaseProgress });
    moonphasestate.set(moonPhase);
  });
  worldtemperature.OnUpdate(0);
  const temperature = readonlySignal(worldtemperature.temperature);
  const perishClock = new WorldPerishClock(temperature, world.elapsedSeconds);
  const worldwind = new WorldWind();
  // forest.lua 667
  if (!TheWorld.HasTag('cave')) {
    TheWorld.AddComponent('worldwind', worldwind);
  }
  const nightmareclock =
    world.prefab === 'cave'
      ? new NightmareClock({
          segs: TUNING.NIGHTMARE_SEGS,
          segTime: TUNING.SEG_TIME,
          segVariation: TUNING.NIGHTMARE_SEG_VARIATION,
        })
      : undefined;
  if (world.systems.nightmareclock) {
    nightmareclock?.OnLoad(world.systems.nightmareclock);
  }
  const nightmarephase: ReadonlySignal<WorldNightmarePhase> =
    nightmareclock?.phase ?? readonlySignal(createSignal<WorldNightmarePhase>('none'));
  const moon = createMemo(() => ({ phase: moonphasestate.get(), waxing: clockstate.get().waxing ?? true }));
  const cycle = createMemo(() => clockstate.get().phase);
  const cycles = createMemo(() => clockstate.get().cycles ?? 0);
  const portalRez = createSignal(true);
  const playerpositions = createSignal<Vector3[]>([]);
  const soundPresentation = new SoundPresentationScheduler(readonlySignal(playerpositions));
  const camerarotation = createSignal(new Quaternion());
  const playerPosition = createMemo<Vector3 | undefined>(() => playerpositions.get()[0]);
  const tickingarea = bindTileStateQuery(playerPosition);
  // init: inject the component's existing signal; world content only resolves keys and watches it.
  const worldContent: WorldContentEnvironment = Object.freeze({
    temperature,
    cycle: readonlySignal(cycle),
    cycles: readonlySignal(cycles),
    nightmarephase,
    moon: readonlySignal(moon),
    season: readonlySignal(seasonstate),
    wind: worldwind.windchange,
    perishTick: perishClock.snapshot,
    perishClock,
    nightmareclock,
    snowLevel: weather.snowLevel,
    moisture: weather.moisture,
    moistureceil: weather.moistureceil,
    moisturefloor: weather.moisturefloor,
    preciptype: weather.preciptype,
    peakprecipitationrate: weather.peakprecipitationrate,
    precipitationRate: readonlySignal(weather.precipitationRate),
    rainRate: weather.rainRate,
    snowRate: weather.snowRate,
    snowCover: weather.snowCover,
    snowCovered: weather.snowCovered,
    // worldstate.lua isacidraining: the forest's weather never acid rains; a cave's weather would publish it.
    isacidraining: readonlySignal(createSignal(false)),
    wetness: weather.wetness,
    iswet: weather.wet,
    playerpositions: readonlySignal(playerpositions),
    camerarotation: readonlySignal(camerarotation),
    tickingarea,
  });
  const unbindWorldContent = bindWorldContent(worldContent);
  const isNight = createMemo(() => cycle.get() === 'night');
  return {
    temperature: worldContent.temperature,
    clock: clockstate,
    cycle: worldContent.cycle,
    cycles: worldContent.cycles,
    nightmarephase,
    nightmareclock,
    wind: worldContent.wind,
    perishTick: worldContent.perishTick,
    snowLevel: worldContent.snowLevel,
    worldwind,
    moisture: worldContent.moisture,
    moistureceil: worldContent.moistureceil,
    moisturefloor: worldContent.moisturefloor,
    preciptype: worldContent.preciptype,
    peakprecipitationrate: worldContent.peakprecipitationrate,
    precipitationRate: worldContent.precipitationRate,
    rainRate: worldContent.rainRate,
    snowRate: worldContent.snowRate,
    snowCover: worldContent.snowCover,
    snowCovered: worldContent.snowCovered,
    isacidraining: worldContent.isacidraining,
    wetness: worldContent.wetness,
    iswet: worldContent.iswet,
    playerpositions,
    soundPresentation,
    camerarotation,
    tickingarea,
    portalRez,
    SetMoonPhase(phase, waxing) {
      const length = MOON_PHASE_CYCLES.length;
      for (let i = waxing ? 1 : length / 2; i <= length; i++) {
        if (MOON_PHASE_CYCLES[i - 1] !== phase) {
          continue;
        }
        const cycles = clockstate.value.cycles ?? 0;
        moonCycleOffset = (i - 1 - (cycles % length) + length) % length;
        // GetMoonPhase: both values are published at once.
        batch(() => {
          moonphasestate.set(phase);
          clockstate.set({ ...clockstate.value, waxing: i <= length / 2 });
        });
        return;
      }
    },
    moonPhaseCycle: () => (((clockstate.value.cycles ?? 0) + moonCycleOffset) % MOON_PHASE_CYCLES.length) + 1,
    clockAt,
    season: seasonstate,
    moonPhase: moonphasestate,
    moon: worldContent.moon,
    isNight: readonlySignal(isNight),
    worldtemperature,
    weather,
    perishClock,
    dispose() {
      soundPresentation.dispose();
      unbindWorldContent();
      DisposeTileStates(playerPosition);
      unbindTileMapSize();
      playerPosition.dispose();
      nightmareclock?.dispose();
      worldwind.dispose();
      // The session ends with its tasks, graphs and updating entities.
      scheduler.Reset();
      ResetUpdatingEnts();
      moon.dispose();
      isNight.dispose();
      cycle.dispose();
      cycles.dispose();
      weather.dispose();
      perishClock.dispose();
      worldtemperature.dispose();
    },
  };
}

/**
 * Accumulate active frame time without writing clock/temperature signals between settlements. `teleports` counts the
 * player's Physics:Teleport calls: each publishes the positions at once, so the destination's tiles wake with the move.
 */
export function createWorldClockUpdater(
  state: WorldState,
  initialElapsedSeconds: number,
  getPlayerPositions?: () => readonly Vector3[],
  teleports?: ReadonlySignal<number>,
) {
  let elapsedSeconds = initialElapsedSeconds;
  let pendingFrames = 0,
    pendingSeconds = 0;
  let playerPositionFrames = 0;
  const publishPlayerPositions = () => {
    if (!getPlayerPositions) {
      return;
    }
    const positions = getPlayerPositions(),
      previous = state.playerpositions.value;
    if (
      positions.length !== previous.length ||
      positions.some((position, index) => !position.equals(previous[index]))
    ) {
      state.playerpositions.set(positions.map(position => position.clone()));
    }
  };
  publishPlayerPositions();
  const cleanups: (() => void)[] = [];
  if (teleports) {
    const teleported = watchSignal(teleports, stop => cleanups.push(stop));
    let seen = teleported.value;
    createRenderEffect(() => {
      const count = teleported.get();
      if (count !== seen) {
        seen = count;
        untrack(publishPlayerPositions);
      }
    });
  }
  const flush = () => {
    if (pendingFrames === 0) {
      return;
    }
    const dt = pendingSeconds;
    pendingFrames = 0;
    pendingSeconds = 0;
    const cycle = getDstCycle(elapsedSeconds);
    const { moonPhase, ...clock } = state.clockAt(elapsedSeconds);
    batch(() => {
      state.clock.set({ ...clock, timeinphase: cycle.phaseProgress });
      state.moonPhase.set(moonPhase);
      state.worldtemperature.OnUpdate(dt);
      state.weather.OnUpdate(dt);
    });
    state.perishClock.Flush();
  };
  const updateClock = (dt: number) => {
    if (!Number.isFinite(dt) || dt < 0) {
      throw new RangeError('dt must be finite and nonnegative');
    }
    if (dt === 0) {
      return;
    }
    state.perishClock.OnUpdate(dt);
    elapsedSeconds += dt;
    pendingSeconds += dt;
    if (++pendingFrames === 60) {
      flush();
    }
    // Saving can flush world time early; player positions still publish once per 60 active frames.
    if (++playerPositionFrames === 60) {
      playerPositionFrames = 0;
      publishPlayerPositions();
    }
  };
  return {
    update: updateClock,
    flush,
    /** Stops following teleports. */
    dispose: () => cleanups.splice(0).forEach(stop => stop()),
    get elapsedSeconds() {
      return elapsedSeconds;
    },
  };
}
