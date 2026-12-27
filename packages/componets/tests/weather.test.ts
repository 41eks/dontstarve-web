import { describe, expect, it } from 'vitest';
import { clockstate, createSignal, seasonstate } from '../../signals/src';
import { Weather } from '../src/weather';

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
