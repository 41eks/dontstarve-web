import { scheduler } from '../../packages/signals/src/gameTimeScheduler';
import { onSignalChange } from '../../packages/signals/tests/signalChanges';
import { testMap } from '../fixtures/tileMapFixture';
import { describe, expect, it, vi } from 'vitest';
import { PhysicsState } from '../../packages/componets/src/physicsState';
import { createWorldState, createWorldClockUpdater } from '../../src/worldState';
import { getDstCycle } from '../../src/tuning';
import {
  clockstate,
  seasonstate,
  moonphasestate,
  WorldContentKey,
  createSignal,
  GetTileStateAtPoint,
} from '../../packages/signals/src';
import { GetTileKeyAtPoint, INVALID_TILE_KEY, TileTracker } from '../../packages/componets/src/tileManager';
import { Vector3 } from 'three';
import { TheWorld } from '../../packages/prefab/src/TheWorld';

function updateClock(state: ReturnType<typeof createWorldState>, elapsedSeconds: number, dt: number) {
  const cycle = getDstCycle(elapsedSeconds);
  state.clock.set({ phase: cycle.phase, timeinphase: cycle.phaseProgress });
  state.worldtemperature.OnUpdate(dt);
}

describe('session world temperature', () => {
  it('injects saved map dimensions and keeps old trackers and cleanup isolated from a replacement world', async () => {
    const large = createWorldState({ map: testMap(1200), elapsedSeconds: 0, systems: {} });
    const point = new Vector3(590, 0, 590);
    const tracker = new TileTracker(() => point);
    const active = large.tickingarea(tracker.tile, 0)!;
    const key = tracker.tile.value;
    let small: ReturnType<typeof createWorldState> | undefined;
    try {
      expect(key).toBe(9999);
      large.playerpositions.set([point.clone()]);
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(active.get()).toBe(true);
      small = createWorldState({ map: testMap(48), elapsedSeconds: 0, systems: {} });
      expect(GetTileKeyAtPoint(point)).toBe(INVALID_TILE_KEY);
      tracker.sync();
      expect(tracker.tile.value).toBe(key);
      point.set(0, 0, 0);
      tracker.sync();
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(active.get()).toBe(false);
      large.dispose();
      const center = new TileTracker(() => point);
      expect(center.tile.value).toBe(10);
      const smallActive = small.tickingarea(center.tile, 0)!;
      small.playerpositions.set([point.clone()]);
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(smallActive.get()).toBe(true);
      small.dispose();
      expect(GetTileKeyAtPoint(point)).toBe(INVALID_TILE_KEY);
    } finally {
      large.dispose();
      small?.dispose();
    }
  });

  it('binds cached tile queries to player snapshots and releases their pending updates with the world', async () => {
    const state = createWorldState({ map: testMap(), elapsedSeconds: 0, systems: {} });
    const position = createSignal(GetTileKeyAtPoint(new Vector3()));
    const active = state.tickingarea(position, 0)!;
    const reads = vi.spyOn(state.playerpositions, 'get');
    try {
      expect(GetTileStateAtPoint(position, 0)).toBe(active);
      expect(active.get()).toBe(false);
      state.playerpositions.set([new Vector3()]);
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(active.get()).toBe(true);
      state.playerpositions.set([new Vector3(12, 0, 0)]);
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(active.get()).toBe(false);
      expect(GetTileStateAtPoint(position, 0)).toBe(active);
      state.playerpositions.set([new Vector3()]);
      state.dispose();
      reads.mockClear();
      state.playerpositions.set([new Vector3(24, 0, 0)]);
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(reads).not.toHaveBeenCalled();
      expect(active.get()).toBe(false);
      expect(() => GetTileStateAtPoint(position)).toThrow('not bound');
    } finally {
      reads.mockRestore();
      state.dispose();
    }
  });

  it('publishes independent player position snapshots every 60 active frames, including across clock flushes', () => {
    const state = createWorldState({ map: testMap(), elapsedSeconds: 0, systems: {} });
    const players = [new Vector3(3, 0, 4), new Vector3(8, 0, 9)];
    const positions = vi.fn(() => players);
    const updater = createWorldClockUpdater(state, 0, positions);
    try {
      const initial = state.playerpositions.value;
      expect(initial).toEqual(players);
      expect(initial[0]).not.toBe(players[0]);
      players[0].set(12, 0, 15);
      for (let frame = 0; frame < 59; frame++) {
        updater.update(frame % 2 === 0 ? 0.01 : 0.04);
        updater.update(0);
        if (frame === 29) {
          updater.flush();
        }
      }
      expect(state.playerpositions.value).toBe(initial);
      expect(initial[0]).toEqual(new Vector3(3, 0, 4));
      expect(positions).toHaveBeenCalledOnce();
      updater.update(0.02);
      const published = state.playerpositions.value;
      expect(published).toEqual(players);
      expect(published).not.toBe(initial);
      expect(positions).toHaveBeenCalledTimes(2);
      players.pop();
      players[0].set(20, 0, 30);
      for (let frame = 0; frame < 59; frame++) {
        updater.update(0.02);
      }
      expect(state.playerpositions.value).toBe(published);
      expect(published).toHaveLength(2);
      expect(published[0]).toEqual(new Vector3(12, 0, 15));
      updater.update(0.02);
      expect(state.playerpositions.value).toEqual([new Vector3(20, 0, 30)]);
      const stationary = state.playerpositions.value;
      for (let frame = 0; frame < 120; frame++) {
        updater.update(0.02);
      }
      expect(state.playerpositions.value).toBe(stationary);
    } finally {
      state.dispose();
    }
  });

  it('publishes the player positions as soon as the player teleports', () => {
    const state = createWorldState({ map: testMap(), elapsedSeconds: 0, systems: {} });
    const physics = new PhysicsState();
    const player = new Vector3(0, 0, 0);
    const updater = createWorldClockUpdater(state, 0, () => [player], physics.moved);
    try {
      const before = state.playerpositions.value;
      player.set(36, 0, -24);
      updater.update(0.02);
      // Walking still waits for the 60th active frame.
      expect(state.playerpositions.value).toBe(before);
      physics.Teleport();
      expect(state.playerpositions.value).toEqual([new Vector3(36, 0, -24)]);
      updater.dispose();
      player.set(0, 0, 0);
      physics.Teleport();
      expect(state.playerpositions.value).toEqual([new Vector3(36, 0, -24)]);
    } finally {
      state.dispose();
    }
  });

  it('injects component wind and perish signals at init, preserves live queries and stops world tasks on disposal', () => {
    const state = createWorldState({ map: testMap(), elapsedSeconds: 0, systems: {} });
    const cleanups: (() => void)[] = [];
    const wind = TheWorld.state.watch(WorldContentKey.Wind, stop => cleanups.push(stop));
    const perish = TheWorld.state.watch(WorldContentKey.PerishClock, stop => cleanups.push(stop));
    const moon = TheWorld.state.watch(WorldContentKey.Moon, stop => cleanups.push(stop));
    const windChanged = vi.fn(),
      perishChanged = vi.fn();
    onSignalChange(wind, windChanged);
    onSignalChange(perish, perishChanged);
    const updater = createWorldClockUpdater(state, 0);
    try {
      expect(state.wind).toBe(state.worldwind.windchange);
      expect(state.perishTick).toBe(state.perishClock.snapshot);
      expect(wind.value).toBe(state.wind.value);
      expect(perish.value).toBe(state.perishTick.value);
      expect(perish.perishClock).toBe(state.perishClock);
      expect(moon.value).toEqual(state.moon.value);
      state.SetMoonPhase('half', false);
      expect(moon.value).toEqual({ phase: 'half', waxing: false });

      updater.update(1);
      scheduler.advanceTo(updater.elapsedSeconds);
      expect(windChanged).toHaveBeenCalledExactlyOnceWith(state.wind.value, expect.any(Object));
      expect(perishChanged).not.toHaveBeenCalled();
      expect(perish.value.time).toBe(0);
      expect(perish.perishClock?.GetTick().time).toBe(1);
      updater.flush();
      expect(perish.value).toBe(state.perishTick.value);
      expect(perish.value.time).toBe(1);
      expect(perishChanged).toHaveBeenCalledOnce();

      cleanups.splice(0).forEach(stop => stop());
      updater.update(31);
      scheduler.advanceTo(updater.elapsedSeconds);
      updater.flush();
      expect(windChanged).toHaveBeenCalledOnce();
      expect(perishChanged).toHaveBeenCalledOnce();
      expect(state.perishClock.GetTick().time).toBe(32);
      state.dispose();
      expect(state.worldwind.timerSnapshot.value.status).toBe('stopped');
      scheduler.advance(100);
      expect(windChanged).toHaveBeenCalledOnce();
    } finally {
      cleanups.splice(0).forEach(stop => stop());
      state.dispose();
    }
  });

  it('settles clock, moon phase and temperature every 60 active frames using actual dt and flushes partial batches', () => {
    const initialElapsedSeconds = 10 * 480 - 0.5;
    const state = createWorldState({ map: testMap(), elapsedSeconds: initialElapsedSeconds, systems: {} });
    const cleanups: (() => void)[] = [];
    const localTemperature = TheWorld.state.watch(WorldContentKey.Temperature, stop => cleanups.push(stop));
    expect(localTemperature.value).toBe(state.temperature.value);
    expect(scheduler.now).toBe(initialElapsedSeconds);
    const observed = vi.fn();
    const cycleChanges = vi.fn(),
      stopCycle = onSignalChange(state.cycle, cycleChanges);
    expect(state.cycle.value).toBe('night');
    expect(TheWorld.state.cycles.value).toBe(9);
    const nightChanges = vi.fn(),
      stopNight = onSignalChange(state.isNight, nightChanges);
    expect(state.isNight.value).toBe(true);
    const updater = createWorldClockUpdater(state, initialElapsedSeconds);
    const perishSnapshot = state.perishClock.snapshot.value;
    const stop = onSignalChange(state.temperature, observed);
    const clock = state.clock.value,
      temperature = state.temperature.value;
    expect(state.moonPhase.value).toBe('threequarter');
    let elapsed = 0;
    for (let frame = 0; frame < 59; frame++) {
      const dt = frame % 2 === 0 ? 0.02 : 0.04;
      elapsed += dt;
      updater.update(dt);
    }
    updater.update(0);
    expect(state.clock.value).toBe(clock);
    expect(state.temperature.value).toBe(temperature);
    expect(localTemperature.value).toBe(temperature);
    expect(state.perishClock.snapshot.value).toBe(perishSnapshot);
    expect(state.perishClock.GetTick().time).toBeCloseTo(initialElapsedSeconds + elapsed, 10);
    expect(state.worldtemperature.OnSave().noisetime).toBe(initialElapsedSeconds);
    expect(state.moonPhase.value).toBe('threequarter');
    expect(observed).not.toHaveBeenCalled();
    expect(nightChanges).not.toHaveBeenCalled();
    expect(cycleChanges).not.toHaveBeenCalled();
    elapsed += 0.1;
    updater.update(0.1);
    expect(observed).toHaveBeenCalledOnce();
    expect(localTemperature.value).toBe(state.temperature.value);
    expect(state.clock.value.phase).toBe('day');
    expect(cycleChanges).toHaveBeenCalledExactlyOnceWith('day', 'night');
    expect(TheWorld.state.cycles.value).toBe(10);
    expect(state.isNight.value).toBe(false);
    expect(nightChanges).toHaveBeenCalledExactlyOnceWith(false, true);
    expect(state.moonPhase.value).toBe('full');
    expect(state.worldtemperature.OnSave().noisetime).toBeCloseTo(initialElapsedSeconds + elapsed, 10);
    expect(state.perishClock.snapshot.value.time).toBeCloseTo(initialElapsedSeconds + elapsed, 10);
    const settled = state.temperature.value;
    updater.update(0.25);
    expect(state.temperature.value).toBe(settled);
    updater.flush();
    expect(state.worldtemperature.OnSave().noisetime).toBeCloseTo(updater.elapsedSeconds, 10);
    const flushedClock = state.clock.value;
    updater.flush();
    expect(state.clock.value).toBe(flushedClock);
    expect(nightChanges).toHaveBeenCalledOnce();
    expect(cycleChanges).toHaveBeenCalledOnce();
    const before = updater.elapsedSeconds;
    expect(() => updater.update(-1)).toThrow(RangeError);
    expect(updater.elapsedSeconds).toBe(before);
    stop();
    cleanups.forEach(stop => stop());
    state.dispose();
    // Disposing the world ends its session: the global clock is reset.
    expect(scheduler.now).toBe(0);
    state.clock.set({ phase: 'night', timeinphase: 0 });
    expect(state.isNight.value).toBe(false);
    expect(nightChanges).toHaveBeenCalledOnce();
    expect(state.cycle.value).toBe('day');
    expect(cycleChanges).toHaveBeenCalledOnce();
    stopCycle();
    stopNight();
  });

  it('initializes legacy worlds at their current clock and publishes updates to a read-only signal', () => {
    const state = createWorldState({
      map: testMap(),
      elapsedSeconds: 419.5,
      systems: {
        season: { name: 'winter', daysRemaining: 7 },
      },
    });
    expect(state.clock).toBe(clockstate);
    expect(state.season).toBe(seasonstate);
    expect(state.moonPhase).toBe(moonphasestate);
    expect(state.worldtemperature.OnSave()).toMatchObject({
      season: 'winter',
      seasontemperature: -25,
      noisetime: 419.5,
    });
    expect(state.temperature.value).toBe(state.worldtemperature.GetTemperature());
    const observed = vi.fn(),
      stop = onSignalChange(state.temperature, observed);
    updateClock(state, 421, 1.5);
    expect(state.worldtemperature.OnSave().noisetime).toBe(421);
    expect(observed).toHaveBeenCalled();
    expect(state.temperature.value).toBe(state.worldtemperature.GetTemperature());
    const transitions = observed.mock.calls.length;
    stop();
    updateClock(state, 422, 1);
    expect(observed).toHaveBeenCalledTimes(transitions);
    state.season.set({ season: 'summer', progress: 0.5 });
    expect(state.worldtemperature.OnSave().seasontemperature).toBe(95);
    const temperature = state.temperature.value;
    state.dispose();
    state.season.set({ season: 'winter', progress: 0.5 });
    updateClock(state, 423, 1);
    expect(state.temperature.value).toBe(temperature);
    const next = createWorldState({ map: testMap(), elapsedSeconds: 0, systems: {} });
    expect(next.clock).toBe(state.clock);
    expect(next.season).toBe(state.season);
    expect(next.worldtemperature.OnSave().season).toBe('spring');
    next.dispose();
  });

  it('publishes the weather wetness as the wetness and iswet world states, restored from the save', () => {
    const state = createWorldState({
      map: testMap(),
      elapsedSeconds: 0,
      systems: {
        weather: {
          moisture: 0,
          moisturefloor: 0,
          moistureceil: 100,
          preciptype: 'none',
          peakprecipitationrate: 1,
          wetness: 16,
          wet: true,
          lightningmode: 'any',
          nextlightningtime: 12,
        },
      },
    });
    const stops: (() => void)[] = [];
    try {
      const wetness = TheWorld.state.watch(WorldContentKey.Wetness, stop => stops.push(stop));
      const iswet = TheWorld.state.watch(WorldContentKey.IsWet, stop => stops.push(stop));
      expect(wetness.value).toBe(16);
      expect(iswet.value).toBe(true);
      // weather.lua: it dries below MOISTURE_DRY_THRESHOLD and wetchanged clears worldstate iswet.
      state.weather.OnUpdate(100);
      expect(wetness.value).toBeLessThan(15);
      expect(iswet.value).toBe(false);
      expect(state.weather.OnSave()).not.toHaveProperty('wet');
      // The surface keeps weather.lua's lightning fields; with no precipitation the any mode does not count down.
      expect(state.weather.OnSave()).toMatchObject({ lightningmode: 'any', nextlightningtime: 12 });
    } finally {
      stops.forEach(stop => stop());
      state.dispose();
    }
  });
});
