import { mockSpawnPrefab } from '../../../tests/fixtures/mockSpawnPrefab';
import { describe, expect, it } from 'vitest';
import { clockstate, createSignal, seasonstate } from '../../signals/src';
import type { Vector3 } from 'three';
import { dstUnitsToWorld } from '../../animation/src/units';
import { Weather, type WeatherSaveData } from '../src/weather';

describe('weather light', () => {
  it('dims by moisture progress, quadratically while it precipitates, by the season and daylight range', () => {
    seasonstate.set({ season: 'autumn', progress: 0.5 });
    clockstate.set({ phase: 'day', timeinphase: 0 });
    const weather = new Weather({ totalDayTime: 480, temperature: () => 20, random: () => 0.5 });
    try {
      const load = (moisture: number, preciptype: 'none' | 'rain' | 'snow' = 'none') =>
        weather.OnLoad({ moisture, moisturefloor: 100, moistureceil: 300, preciptype, peakprecipitationrate: 1 });
      // weather.lua CalculateLight: p = 1 - progress, inQuad while precipitating, p * dynrange + 1 - dynrange.
      load(0);
      expect(weather.light.value).toBeCloseTo(1);
      load(200);
      expect(weather.light.value).toBeCloseTo(0.5 * 0.4 + 0.6);
      load(200, 'rain');
      expect(weather.light.value).toBeCloseTo(0.25 * 0.4 + 0.6);
      load(300, 'rain');
      expect(weather.light.value).toBeCloseTo(0.6);
      // Dusk and night use the night range; snow uses winter's range (0 at night: no dimming).
      clockstate.set({ phase: 'dusk', timeinphase: 0 });
      expect(weather.light.value).toBeCloseTo(0.75);
      load(300, 'snow');
      expect(weather.light.value).toBe(1);
      clockstate.set({ phase: 'day', timeinphase: 0 });
      expect(weather.light.value).toBeCloseTo(0.95);
    } finally {
      weather.dispose();
    }
  });
});

describe('snow weather', () => {
  it('starts snow in winter, accumulates cover, keeps it when stopped and melts it when warm', async () => {
    seasonstate.set({ season: 'winter', progress: 0.5 });
    const temperature = createSignal(-25);
    const weather = new Weather({ totalDayTime: 480, temperature: () => temperature.get(), random: () => 0.5 });
    weather.ForcePrecipitation();
    weather.OnUpdate(0);
    expect(weather.preciptype.value).toBe('snow');
    expect(weather.rainRate.value).toBe(0);
    const rate = weather.snowRate.value;
    weather.OnUpdate(10);
    expect(weather.snowLevel.value).toBeCloseTo((rate * 10) / 300);
    expect(weather.snowCover.value).toBeCloseTo(weather.snowLevel.value * 3);

    weather.ForcePrecipitation(false);
    weather.OnUpdate(1);
    const cover = weather.snowLevel.value;
    expect(weather.preciptype.value).toBe('none');
    expect(weather.snowRate.value).toBe(0);
    weather.OnUpdate(100);
    expect(weather.snowLevel.value).toBe(cover);
    temperature.set(20);
    await Promise.resolve();
    weather.OnUpdate(0.01);
    expect(weather.snowLevel.value).toBeCloseTo(cover - (1 / 120 + 1 / 20) * 0.01);
    weather.OnUpdate(100);
    expect(weather.snowCover.value).toBe(0);
    // weather.lua _snowcovered: SNOW_COVERED_THRESHOLD over the level (wetness is not ported, so the overlay is snow).
    expect(weather.snowCovered.value).toBe(false);
    weather.OnLoad({ ...weather.OnSave(), snowlevel: 0.015 });
    expect(weather.snowCovered.value).toBe(true);
    weather.OnLoad({ ...weather.OnSave(), snowlevel: 0.0149 });
    expect(weather.snowCovered.value).toBe(false);
    weather.dispose();
  });

  it('responds to temperature and season signals with source threshold hysteresis and releases subscriptions', async () => {
    seasonstate.set({ season: 'winter', progress: 0.5 });
    const temperature = createSignal(-25);
    const weather = new Weather({ totalDayTime: 480, temperature: () => temperature.get(), random: () => 0.5 });
    weather.ForcePrecipitation();
    weather.OnUpdate(0);
    temperature.set(10);
    await Promise.resolve();
    expect(weather.preciptype.value).toBe('snow');
    temperature.set(10.01);
    await Promise.resolve();
    expect(weather.preciptype.value).toBe('rain');
    expect(weather.snowRate.value).toBe(0);
    temperature.set(5);
    await Promise.resolve();
    expect(weather.preciptype.value).toBe('rain');
    temperature.set(4.99);
    await Promise.resolve();
    expect(weather.preciptype.value).toBe('snow');
    seasonstate.set({ season: 'spring', progress: 0 });
    await Promise.resolve();
    expect(weather.preciptype.value).toBe('rain');
    const saved = weather.OnSave();
    weather.dispose();
    temperature.set(-25);
    seasonstate.set({ season: 'winter', progress: 0.5 });
    await Promise.resolve();
    expect(weather.OnSave()).toEqual(saved);
  });
});

describe('ground wetness', () => {
  it('wets while it rains, dries otherwise, flips iswet with hysteresis and round-trips its save', async () => {
    seasonstate.set({ season: 'autumn', progress: 0.5 });
    const temperature = createSignal(35);
    const weather = new Weather({ totalDayTime: 480, temperature: () => temperature.get(), random: () => 0.5 });
    try {
      weather.OnLoad({
        moisture: 200,
        moisturefloor: 100,
        moistureceil: 300,
        preciptype: 'rain',
        peakprecipitationrate: 1,
      });
      // weather.lua CalculateWetnessRate: easing.inSine(preciprate, 0, .75, 1) while it rains.
      const rate = weather.precipitationRate.value;
      weather.OnUpdate(1);
      const wetrate = -0.75 * Math.cos((rate * Math.PI) / 2) + 0.75;
      expect(weather.wetness.value).toBeCloseTo(wetrate);
      weather.OnLoad({ ...weather.OnSave(), wetness: 35 });
      weather.OnUpdate(0.01);
      expect(weather.wet.value).toBe(true);

      // Dry by temperature: -(linear(35, 0, .3, 70) + inExpo(wetness, 0, 1, 100)), above the dry threshold stays wet.
      weather.OnLoad({ ...weather.OnSave(), preciptype: 'none', wetness: 20 });
      expect(weather.wet.value).toBe(true);
      weather.OnUpdate(1);
      expect(weather.wetness.value).toBeCloseTo(20 - (0.15 + 2 ** (10 * (0.2 - 1)) - 0.001));
      expect(weather.wet.value).toBe(true);
      weather.OnUpdate(40);
      expect(weather.wetness.value).toBeLessThan(15);
      expect(weather.wet.value).toBe(false);
      const saved = weather.OnSave();
      expect(saved).not.toHaveProperty('wet');

      // A freezing winter dries at -1; wetness below 5 above freezing lets the snow overlay show.
      seasonstate.set({ season: 'winter', progress: 0.5 });
      temperature.set(-5);
      await Promise.resolve();
      weather.OnLoad({ ...saved, wetness: 10, snowlevel: 0.5 });
      weather.OnUpdate(1);
      expect(weather.wetness.value).toBeCloseTo(9);
      expect(weather.snowCovered.value).toBe(true);
      temperature.set(1);
      await Promise.resolve();
      expect(weather.snowCovered.value).toBe(false);
      expect(weather.snowCover.value).toBe(0);
      weather.OnLoad({ ...weather.OnSave(), wetness: 4.9 });
      expect(weather.snowCovered.value).toBe(true);

      expect(() => weather.OnLoad({ ...saved, wetness: 101 })).toThrow(RangeError);
      expect(weather.wetness.value).toBe(4.9);
    } finally {
      weather.dispose();
    }
  });
});

describe('weather lightning', () => {
  const rain = (moisture: number, extra: Partial<WeatherSaveData> = {}): WeatherSaveData => ({
    moisture,
    moisturefloor: 0,
    moistureceil: 1000,
    preciptype: 'rain',
    peakprecipitationrate: 1,
    ...extra,
  });
  const setup = (lightning = true) => {
    seasonstate.set({ season: 'autumn', progress: 0.5 });
    const strikes: Vector3[] = [];
    const thunders: string[] = [];
    const weather = new Weather({ totalDayTime: 480, temperature: () => 20, random: () => 0.5, lightning });
    mockSpawnPrefab(prefab => void thunders.push(prefab));
    const unbind = weather.BindWorld({
      PushEvent: (_event, pos) => strikes.push(pos),
    });
    return { weather, strikes, thunders, unbind };
  };

  it('strikes near a joined player in heavy rain once the delay runs out, and thunders in light rain', () => {
    const { weather, strikes, thunders } = setup();
    try {
      weather.OnLoad(rain(500));
      const player = { getPosition: () => ({ x: 10, y: 0, z: 20 }) };
      weather.OnPlayerJoined(player);
      weather.OnPlayerJoined(player);
      // nextlightningtime defaults to 5 (Lua 1189); the strike comes when it is no longer above dt.
      weather.OnUpdate(4.5);
      expect(strikes).toEqual([]);
      const preciprate = weather.precipitationRate.value;
      expect(preciprate).toBeGreaterThan(0.75);
      weather.OnUpdate(0.5);
      expect(thunders).toEqual([]);
      expect(strikes).toHaveLength(1);
      // radius 2 + 0.5 * 8 DST units, theta 0.5 * TWOPI.
      expect(strikes[0].x).toBeCloseTo(10 - dstUnitsToWorld(6));
      expect(strikes[0].y).toBe(0);
      expect(strikes[0].z).toBeCloseTo(20);
      // min = easing.linear(preciprate, 30, 10, 1), max = 2 * min, GetRandomMinMax at 0.5.
      expect(weather.OnSave().nextlightningtime).toBeCloseTo(1.5 * (30 + 10 * preciprate));

      // At most 0.5 it is thunder_far, with no strike.
      weather.OnLoad(rain(10, { nextlightningtime: 1 }));
      weather.OnUpdate(1);
      expect(thunders).toEqual(['thunder_far']);
      expect(strikes).toHaveLength(1);
    } finally {
      weather.dispose();
    }
  });

  it('follows the lightning mode and delay, round-trips its save, and the caves have none', () => {
    const { weather, strikes, thunders, unbind } = setup();
    const caves = new Weather({ totalDayTime: 480, temperature: () => 20, random: () => 0.5 });
    try {
      weather.OnPlayerJoined({ getPosition: () => ({ x: 0, y: 0, z: 0 }) });
      weather.OnLoad(rain(500, { preciptype: 'none', nextlightningtime: 1 }));
      // rain mode: no precipitation, no countdown.
      weather.OnUpdate(10);
      expect(weather.OnSave().nextlightningtime).toBe(1);
      // always strikes without rain; an unknown mode keeps it.
      weather.OnSetLightningMode('always');
      weather.OnSetLightningMode('sometimes');
      weather.OnSetLightningDelay({ min: 2, max: 4 });
      weather.OnUpdate(1);
      expect(strikes).toHaveLength(1);
      expect(weather.OnSave()).toMatchObject({
        lightningmode: 'always',
        minlightningdelay: 2,
        maxlightningdelay: 4,
        nextlightningtime: 3,
      });
      weather.OnSetLightningMode('never');
      weather.OnUpdate(100);
      expect(strikes).toHaveLength(1);

      const saved = weather.OnSave();
      weather.OnLoad(rain(500));
      expect(weather.OnSave().lightningmode).toBe('rain');
      weather.OnLoad(saved);
      expect(weather.OnSave()).toEqual(saved);
      expect(() => weather.OnLoad({ ...saved, lightningmode: 'sometimes' as never })).toThrow(RangeError);

      // Unbound, TheWorld has no listener for the strike.
      unbind();
      weather.OnSetLightningMode('always');
      weather.OnLoad(rain(500, { lightningmode: 'always', nextlightningtime: 0 }));
      weather.OnUpdate(1);
      expect(strikes).toHaveLength(1);
      expect(thunders).toEqual([]);

      caves.OnLoad(rain(500, { nextlightningtime: 0 }));
      caves.OnUpdate(100);
      expect(Object.keys(caves.OnSave()).filter(key => key.includes('lightning'))).toEqual([]);
    } finally {
      weather.dispose();
      caves.dispose();
    }
  });
});
