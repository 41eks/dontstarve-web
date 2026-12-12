import {
  batch,
  clockstate,
  createEffect,
  createMemo,
  createSignal,
  readonlySignal,
  seasonstate,
  type Memo,
  type ReadonlySignal,
  type WorldSeason,
} from '../../signals/src';

export type PrecipitationType = 'none' | 'rain' | 'snow';

export interface WeatherSaveData {
  moisture: number;
  moisturefloor: number;
  moistureceil: number;
  preciptype: PrecipitationType;
  peakprecipitationrate: number;
  /** Legacy precipitation-only saves omit snowlevel. */
  snowlevel?: number;
  /** weather.lua OnSave: `wetness` and `wet = _wet:value() or nil`; older saves omit both. */
  wetness?: number;
  wet?: true;
}

export interface WeatherOptions {
  /** TUNING.TOTAL_DAY_TIME; moisture ceilings scale with the length of a day. */
  totalDayTime: number;
  /** The world temperature that StartPrecipitation compares with the snow threshold. */
  temperature(): number;
  random?: () => number;
}

// components/weather.lua constants.
const PRECIP_RATE_SCALE = 10;
const MIN_PRECIP_RATE = 0.1;
const MOISTURE_CEIL_MULTIPLIERS: Record<WorldSeason, number> = { autumn: 8, winter: 3, spring: 5.5, summer: 13 };
const MOISTURE_FLOOR_MULTIPLIERS: Record<WorldSeason, number> = { autumn: 1, winter: 1, spring: 0.25, summer: 1.5 };
const START_SNOW_THRESHOLDS: Record<WorldSeason, number> = { autumn: -5, winter: 5, spring: -5, summer: -5 };
const STOP_SNOW_THRESHOLDS: Record<WorldSeason, number> = { autumn: 0, winter: 10, spring: 0, summer: 0 };
/** weather.lua SEASON_DYNRANGE_DAY / SEASON_DYNRANGE_NIGHT (dusk and night): how far weather dims the light. */
const SEASON_DYNRANGE_DAY: Record<WorldSeason, number> = { autumn: 0.4, winter: 0.05, spring: 0.4, summer: 0.3 };
const SEASON_DYNRANGE_NIGHT: Record<WorldSeason, number> = { autumn: 0.25, winter: 0, spring: 0.25, summer: 0.2 };
const SNOW_ACCUM_RATE = 1 / 300;
const SNOW_MELT_RATE = 1 / 20;
const SNOW_COVERED_THRESHOLD = 0.015;
const MIN_SNOW_MELT_RATE = 1 / 120;
// weather.lua wetness constants (TUNING.MOISTURE_DRY_THRESHOLD / MOISTURE_WET_THRESHOLD / MAX_WETNESS).
const DRY_THRESHOLD = 15;
const WET_THRESHOLD = 35;
const MIN_WETNESS = 0;
const MAX_WETNESS = 100;
const MIN_WETNESS_RATE = 0;
const MAX_WETNESS_RATE = 0.75;
const MIN_DRYING_RATE = 0;
const MAX_DRYING_RATE = 0.3;
const OPTIMAL_DRYING_TEMPERATURE = 70;
/** weather.lua OnUpdate: above freezing, the snow ground overlay gives way to puddles once wetness reaches this. */
const SNOW_OVERLAY_MAX_WETNESS = 5;
const PEAK_PRECIPITATION_RANGES: Record<WorldSeason, { min: number; max: number }> = {
  autumn: { min: 0.1, max: 0.66 },
  winter: { min: 0.1, max: 0.8 },
  spring: { min: 0.5, max: 1 },
  summer: { min: 1, max: 1 },
};
/** `_moisturerate` is season-driven in Lua (seasontick); seasons do not advance here, so moisture never accumulates by itself. */
const MOISTURE_RATE = 0;

const PRECIPITATION_TYPES: readonly PrecipitationType[] = ['none', 'rain', 'snow'];

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function finite(value: number, name: string): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${name} must be finite`);
  }
  return value;
}

/**
 * The precipitation part of components/weather.lua: moisture, its ceiling and floor, the precipitation type and the
 * derived precipitation rate, temperature-driven rain/snow transitions and snow accumulation/melting.
 * Moisture only moves by `ForcePrecipitation` (the `ms_forceprecipitation` event, used by
 * `book_rain`), by `DeltaMoisture` (`ms_deltamoisture`, the telestaff) and by dissipating while it precipitates. Ground
 * wetness rises while it rains and dries by temperature otherwise; `wet` (worldstate.lua iswet) follows it with
 * hysteresis. Lightning, lunar hail, precipitation modes, the seasonal moisture rate and `ms_deltawetness` are not
 * ported.
 */
export class Weather {
  private readonly moistureState = createSignal(0);
  private readonly moistureceilState = createSignal(0);
  private readonly moisturefloorState = createSignal(0);
  private readonly preciptypeState = createSignal<PrecipitationType>('none');
  private readonly peakprecipitationrateState = createSignal(1);
  private readonly snowlevelState = createSignal(0);
  private readonly wetnessState = createSignal(0);
  private readonly wetState = createSignal(false);
  readonly moisture = readonlySignal(this.moistureState);
  readonly moistureceil = readonlySignal(this.moistureceilState);
  readonly moisturefloor = readonlySignal(this.moisturefloorState);
  readonly preciptype = readonlySignal(this.preciptypeState);
  readonly peakprecipitationrate = readonlySignal(this.peakprecipitationrateState);
  readonly snowLevel = readonlySignal(this.snowlevelState);
  /** weather.lua _wetness (worldstate.lua wetness): ground wetness from 0 to TUNING.MAX_WETNESS. */
  readonly wetness = readonlySignal(this.wetnessState);
  /** weather.lua _wet (wetchanged, worldstate.lua iswet): set above the wet threshold, cleared below the dry one. */
  readonly wet = readonlySignal(this.wetState);
  /** weather.lua CalculatePrecipitationRate(): zero when dry, otherwise a rise and fall over the moisture range. */
  readonly precipitationRate: Memo<number>;
  /** Each emitter follows only its own precipitation type. */
  readonly rainRate: ReadonlySignal<number>;
  readonly snowRate: ReadonlySignal<number>;
  /**
   * weather.lua SetGroundOverlay(GROUND_OVERLAYS.snow, ...): three successive texture-mask layers; zero while the
   * overlay is puddles instead.
   */
  readonly snowCover: ReadonlySignal<number>;
  /** weather.lua _snowcovered: the ground overlay is snow and snowlevel reaches SNOW_COVERED_THRESHOLD. */
  readonly snowCovered: ReadonlySignal<boolean>;
  /**
   * weather.lua CalculateLight, weathertick's `light`: moisture's progress from its floor to its ceiling dims the
   * ambient light by the season's day or dusk/night range, on a quadratic curve while it precipitates; snow uses
   * winter's range. Precipitation modes and lunar hail are not ported.
   */
  readonly light: ReadonlySignal<number>;
  private readonly lightMemo: Memo<number>;
  /** weather.lua _daylight: phasechanged's phase is day. */
  private readonly daylight: Memo<boolean>;
  private readonly rainRateMemo: Memo<number>;
  private readonly snowRateMemo: Memo<number>;
  /** weather.lua OnUpdate: the ground overlay is snow while snow lies and it is freezing or the ground is nearly dry. */
  private readonly snowOverlay: Memo<boolean>;
  private readonly snowCoverMemo: Memo<number>;
  private readonly snowCoveredMemo: Memo<boolean>;
  private readonly stopTemperature: () => void;
  private readonly options: WeatherOptions;
  private readonly random: () => number;

  constructor(options: WeatherOptions) {
    this.options = options;
    this.random = options.random ?? Math.random;
    this.moistureceilState.set(this.randomizeMoistureCeil());
    this.precipitationRate = createMemo(() => {
      if (this.preciptypeState.get() === 'none') {
        return 0;
      }
      const floor = this.moisturefloorState.get();
      const p = Math.max(0, Math.min(1, (this.moistureState.get() - floor) / (this.moistureceilState.get() - floor)));
      const rate = MIN_PRECIP_RATE + (1 - MIN_PRECIP_RATE) * Math.sin(p * Math.PI);
      return Math.min(rate, this.peakprecipitationrateState.get());
    });
    this.rainRateMemo = createMemo(() => (this.preciptypeState.get() === 'rain' ? this.precipitationRate.get() : 0));
    this.rainRate = readonlySignal(this.rainRateMemo);
    this.snowRateMemo = createMemo(() => (this.preciptypeState.get() === 'snow' ? this.precipitationRate.get() : 0));
    this.snowRate = readonlySignal(this.snowRateMemo);
    this.snowOverlay = createMemo(
      () =>
        this.snowlevelState.get() > 0 &&
        (options.temperature() < 0 || this.wetnessState.get() < SNOW_OVERLAY_MAX_WETNESS),
    );
    this.snowCoverMemo = createMemo(() => (this.snowOverlay.get() ? this.snowlevelState.get() * 3 : 0));
    this.snowCover = readonlySignal(this.snowCoverMemo);
    this.snowCoveredMemo = createMemo(
      () => this.snowOverlay.get() && this.snowlevelState.get() >= SNOW_COVERED_THRESHOLD,
    );
    this.snowCovered = readonlySignal(this.snowCoveredMemo);
    this.daylight = createMemo(() => clockstate.get().phase === 'day');
    this.lightMemo = createMemo(() => {
      const preciptype = this.preciptypeState.get();
      const season = preciptype === 'snow' ? 'winter' : seasonstate.get().season;
      const dynrange = (this.daylight.get() ? SEASON_DYNRANGE_DAY : SEASON_DYNRANGE_NIGHT)[season];
      const floor = this.moisturefloorState.get();
      const progress = (this.moistureState.get() - floor) / (this.moistureceilState.get() - floor);
      let p = 1 - Math.min(Math.max(progress, 0), 1);
      if (preciptype !== 'none') {
        p = p * p; // easing.inQuad(p, 0, 1, 1)
      }
      return p * dynrange + 1 - dynrange;
    });
    this.light = readonlySignal(this.lightMemo);
    this.stopTemperature = createEffect(() => {
      this.updatePrecipitationType(seasonstate.get().season, options.temperature());
    });
  }

  private season(): WorldSeason {
    return seasonstate.value.season;
  }
  private randomizeMoistureCeil(): number {
    return (1 + this.random()) * this.options.totalDayTime * MOISTURE_CEIL_MULTIPLIERS[this.season()];
  }

  private startPrecipitation(): void {
    const season = this.season();
    const range = PEAK_PRECIPITATION_RANGES[season];
    batch(() => {
      this.moistureState.set(this.moistureceilState.value);
      this.moisturefloorState.set(
        (0.25 + this.random() * 0.5) * this.moistureState.value * MOISTURE_FLOOR_MULTIPLIERS[season],
      );
      this.peakprecipitationrateState.set(range.min + this.random() * (range.max - range.min));
      this.preciptypeState.set(this.options.temperature() < START_SNOW_THRESHOLDS[season] ? 'snow' : 'rain');
    });
  }

  private stopPrecipitation(): void {
    batch(() => {
      this.moistureState.set(this.moisturefloorState.value);
      this.moistureceilState.set(this.randomizeMoistureCeil());
      this.preciptypeState.set('none');
    });
  }

  /** weather.lua's final temperature branch uses separate start/stop thresholds (hysteresis). */
  private updatePrecipitationType(season = this.season(), temperature = this.options.temperature()): void {
    if (temperature < START_SNOW_THRESHOLDS[season] && this.preciptypeState.value === 'rain') {
      this.preciptypeState.set('snow');
    } else if (temperature > STOP_SNOW_THRESHOLDS[season] && this.preciptypeState.value === 'snow') {
      this.preciptypeState.set('rain');
    }
  }

  /** weather.lua 481-489 CalculateWetnessRate (a constructor local function). */
  private CalculateWetnessRate(temperature: number, preciprate: number): number {
    // Lua 482-488: --Positive wetness rate when it's raining
    //   (_preciptype:value() == PRECIP_TYPES.rain and easing.inSine(preciprate, MIN_WETNESS_RATE, MAX_WETNESS_RATE, 1))
    if (this.preciptypeState.value === 'rain') {
      return -MAX_WETNESS_RATE * Math.cos(preciprate * (Math.PI / 2)) + MAX_WETNESS_RATE + MIN_WETNESS_RATE;
    }
    //   --Negative drying rate when it's not raining
    //   or (temperature < 0 and _season == "winter" and -1)
    if (temperature < 0 && this.season() === 'winter') {
      return -1;
    }
    //   or -math.clamp(easing.linear(temperature, MIN_DRYING_RATE, MAX_DRYING_RATE, OPTIMAL_DRYING_TEMPERATURE)
    //   + easing.inExpo(_wetness:value(), 0, 1, MAX_WETNESS),
    //   .01, 1)
    const wetness = this.wetnessState.value;
    const linear = (MAX_DRYING_RATE * temperature) / OPTIMAL_DRYING_TEMPERATURE + MIN_DRYING_RATE;
    const inExpo = wetness === 0 ? 0 : Math.pow(2, 10 * (wetness / MAX_WETNESS - 1)) - 0.001;
    return -clamp(linear + inExpo, 0.01, 1);
  }

  /** weather.lua OnForcePrecipitation: jump moisture to its ceiling (`enable`) or floor; OnUpdate then reacts. */
  ForcePrecipitation(enable = true): void {
    this.moistureState.set(enable ? this.moistureceilState.value : this.moisturefloorState.value);
  }

  /** weather.lua OnDeltaMoisture (ms_deltamoisture): moisture moves by `delta`, kept between its floor and ceiling. */
  DeltaMoisture(delta: number): void {
    const moisture = this.moistureState.value + finite(delta, 'delta');
    this.moistureState.set(Math.min(Math.max(moisture, this.moisturefloorState.value), this.moistureceilState.value));
  }

  /** The moisture branches of OnUpdate: dissipate while precipitating, otherwise accumulate toward the ceiling. */
  OnUpdate(dt: number): void {
    if (!Number.isFinite(dt) || dt < 0) {
      throw new RangeError('dt must be finite and nonnegative');
    }
    // Lua samples the precipitation rate before settling moisture.
    const rate = this.precipitationRate.value;
    if (this.preciptypeState.value !== 'none') {
      const moisture = Math.max(this.moistureState.value - rate * dt * PRECIP_RATE_SCALE, 0);
      if (moisture <= this.moisturefloorState.value) {
        this.stopPrecipitation();
      } else {
        this.moistureState.set(moisture);
      }
    } else if (this.moistureceilState.value > 0) {
      const moisture = this.moistureState.value + MOISTURE_RATE * dt;
      if (moisture >= this.moistureceilState.value) {
        this.startPrecipitation();
      } else {
        this.moistureState.set(moisture);
      }
    }
    const temperature = this.options.temperature();
    batch(() => {
      // Lua 952: local wetrate = CalculateWetnessRate(_temperature, preciprate)
      const wetrate = this.CalculateWetnessRate(temperature, rate);
      // Lua 953: SetWithPeriodicSync(_wetness, math.clamp(_wetness:value() + wetrate * dt, MIN_WETNESS, MAX_WETNESS), ...)
      this.wetnessState.set(clamp(this.wetnessState.value + wetrate * dt, MIN_WETNESS, MAX_WETNESS));
      // Lua 954: _ismastersim (always here).
      if (this.wetState.value) {
        // Lua 956-957: _wetness:value() < DRY_THRESHOLD -> _wet:set(false)
        if (this.wetnessState.value < DRY_THRESHOLD) {
          this.wetState.set(false);
        }
      } else if (this.wetnessState.value > WET_THRESHOLD) {
        // Lua 959-960: _wet:set(true)
        this.wetState.set(true);
      }
    });
    const snowlevel = this.snowlevelState.value;
    if (this.preciptypeState.value === 'snow') {
      this.snowlevelState.set(Math.min(snowlevel + rate * dt * SNOW_ACCUM_RATE, 1));
    } else if (snowlevel > 0 && temperature > 0) {
      const meltrate = MIN_SNOW_MELT_RATE + SNOW_MELT_RATE * Math.min(temperature / 20, 1);
      this.snowlevelState.set(Math.max(snowlevel - meltrate * dt, 0));
    }
    this.updatePrecipitationType();
  }

  OnSave(): WeatherSaveData {
    return {
      moisture: this.moistureState.value,
      moisturefloor: this.moisturefloorState.value,
      moistureceil: this.moistureceilState.value,
      preciptype: this.preciptypeState.value,
      peakprecipitationrate: this.peakprecipitationrateState.value,
      snowlevel: this.snowlevelState.value,
      wetness: this.wetnessState.value,
      ...(this.wetState.value ? { wet: true as const } : {}),
    };
  }

  /** Validates every field before changing state, so a rejected load preserves the world. */
  OnLoad(data: Partial<WeatherSaveData>): void {
    const preciptype = data.preciptype ?? 'none';
    if (!PRECIPITATION_TYPES.includes(preciptype)) {
      throw new RangeError(`Invalid precipitation type: ${preciptype}`);
    }
    const moisture = finite(data.moisture ?? 0, 'moisture');
    const moisturefloor = finite(data.moisturefloor ?? 0, 'moisturefloor');
    const moistureceil = finite(data.moistureceil ?? this.randomizeMoistureCeil(), 'moistureceil');
    const peak = finite(data.peakprecipitationrate ?? 1, 'peakprecipitationrate');
    const snowlevel = finite(data.snowlevel ?? 0, 'snowlevel');
    if (snowlevel < 0 || snowlevel > 1) {
      throw new RangeError('snowlevel must be between 0 and 1');
    }
    const wetness = finite(data.wetness ?? 0, 'wetness');
    if (wetness < MIN_WETNESS || wetness > MAX_WETNESS) {
      throw new RangeError(`wetness must be between ${MIN_WETNESS} and ${MAX_WETNESS}`);
    }
    batch(() => {
      this.moistureState.set(moisture);
      this.moisturefloorState.set(moisturefloor);
      this.moistureceilState.set(moistureceil);
      this.preciptypeState.set(preciptype);
      this.peakprecipitationrateState.set(peak);
      this.snowlevelState.set(snowlevel);
      this.wetnessState.set(wetness);
      this.wetState.set(data.wet === true);
    });
  }

  dispose(): void {
    this.stopTemperature();
    this.lightMemo.dispose();
    this.daylight.dispose();
    this.snowCoverMemo.dispose();
    this.snowCoveredMemo.dispose();
    this.snowOverlay.dispose();
    this.snowRateMemo.dispose();
    this.rainRateMemo.dispose();
    this.precipitationRate.dispose();
  }
}
