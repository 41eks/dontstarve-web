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
import { Vector3 } from 'three';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';

export type PrecipitationType = 'none' | 'rain' | 'snow';
/** weather.lua LIGHTNING_MODE_NAMES. */
export type LightningMode = 'rain' | 'snow' | 'any' | 'always' | 'never';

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
  /** weather.lua OnSave lightningmode, minlightningdelay, maxlightningdelay and nextlightningtime; caves have none. */
  lightningmode?: LightningMode;
  minlightningdelay?: number;
  maxlightningdelay?: number;
  nextlightningtime?: number;
}

/** A player in `_lightningtargets`: where weather.lua aims a strike around it. */
export interface LightningTarget {
  getPosition(): { readonly x: number; readonly y: number; readonly z: number };
}

/** TheWorld as weather.lua's lightning uses it: its events and SpawnPrefab. */
export interface WeatherWorld {
  /** _world:PushEvent("ms_sendlightningstrike", pos), in world units. */
  PushEvent(event: 'ms_sendlightningstrike', pos: Vector3): void;
  SpawnPrefab(prefab: 'thunder_close' | 'thunder_far'): void;
}

export interface WeatherOptions {
  /** TUNING.TOTAL_DAY_TIME; moisture ceilings scale with the length of a day. */
  totalDayTime: number;
  /** The world temperature that StartPrecipitation compares with the snow threshold. */
  temperature(): number;
  random?: () => number;
  /** weather.lua's lightning; the caves' caveweather.lua has none, and saves none of its fields. */
  lightning?: boolean;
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
/** weather.lua LIGHTNING_MODE_NAMES (Lua 158-165); LIGHTNING_MODES is their index. */
const LIGHTNING_MODE_NAMES: readonly LightningMode[] = ['rain', 'snow', 'any', 'always', 'never'];

/** GetRandomMinMax (util.lua). */
function GetRandomMinMax(min: number, max: number, random: () => number): number {
  return min + random() * (max - min);
}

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
 * hysteresis. With `options.lightning` (the surface; caveweather.lua has none) it strikes near a joined player, or
 * thunders, at the lightning mode's precipitation (`ms_setlightningmode`, `ms_setlightningdelay`); the strike itself
 * is ms_sendlightningstrike's (lightning.ts SendLightningStrike). Everything else in weather.lua (lunar hail,
 * precipitation modes, the seasonal moisture rate, sounds, fx, the other ms_* events) is marked where it belongs: `Not ported (Lua a-b)` comments quote the Lua in the
 * constructor, OnUpdate and OnSave, and each unported function is its scaffold method, commented out.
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
  // Lua 230-234
  private _lightningmode: LightningMode = 'rain';
  private _minlightningdelay: number | undefined;
  private _maxlightningdelay: number | undefined;
  private _nextlightningtime = 5;
  private readonly _lightningtargets: LightningTarget[] = [];
  /** TheWorld, which the scene binds; until then a strike's event has no listener and its thunder is not spawned. */
  private world: WeatherWorld | undefined;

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

    // Lua constructor statements this port does not have:
    // Not ported (Lua 197): the activated player that the rain sounds follow.
    //   local _activatedplayer = nil
    // Not ported (Lua 203-209): rain sound handles, the season progress and the ground overlay.
    //   local _rainsound = nil
    //   local _treerainsound = nil
    //   local _umbrellarainsound = nil
    //   local _barriersound = false
    //   local _barriernorainsound = false
    //   local _seasonprogress = 0
    //   local _groundoverlay = nil
    // Not ported (Lua 212-216): weather fx owned by the component; display/rainfall and snowfall follow rainRate/snowRate.
    //   local _hasfx = not TheNet:IsDedicated()
    //   local _rainfx = _hasfx and SpawnPrefab("rain") or nil
    //   local _snowfx = _hasfx and SpawnPrefab("snow") or nil
    //   local _pollenfx = _hasfx and SpawnPrefab("pollen") or nil
    //   local _lunarhailfx = _hasfx and SpawnPrefab("lunarhail") or nil
    // Not ported (Lua 223-225): the seasonal moisture rate.
    //   local _moisturerateval
    //   local _moisturerateoffset
    //   local _moistureratemultiplier
    // Lua 230-234: the lightning state is the class fields; caveweather.lua has none (`options.lightning`).
    // Not ported (Lua 235): deprecated, read by nothing.
    //   local _lightningexcludetags -- NOTE(Omar): Deprecated, leaving this here in case any mods were upvalue hacking this variable.
    // Not ported (Lua 238): noise time.
    //   local _noisetime = net_float(inst.GUID, "weather._noisetime")
    // Not ported (Lua 240): the moisture rate (MOISTURE_RATE is 0).
    //   local _moisturerate = net_float(inst.GUID, "weather._moisturerate")
    // Not ported (Lua 243): precipitation modes.
    //   local _precipmode = net_tinybyte(inst.GUID, "weather._precipmode")
    // Not ported (Lua 247): lunar hail level.
    //   local _lunarhaillevel = net_float(inst.GUID, "weather._lunarhaillevel")
    // Not ported (Lua 627-629): lightning strike search.
    //   local LIGHTNINGSTRIKE_CANT_TAGS = { "playerghost", "INLIMBO" }
    //   local LIGHTNINGSTRIKE_ONEOF_TAGS = { "lightningrod", "lightningtarget", "lightningblocker" }
    //   local LIGHTNINGSTRIKE_SEARCH_RANGE = 40
    // Not ported (Lua 760-774): fx initialisation.
    //   if _hasfx then
    //       --Initialize rain particles
    //       _rainfx.particles_per_tick = 0
    //       _rainfx.splashes_per_tick = 0
    //
    //       --Initialize snow particles
    //       _snowfx.particles_per_tick = 0
    //
    //       --Initialize pollen
    //       _pollenfx.particles_per_tick = 0
    //
    //       --Initialize lunar hail particles
    //       _lunarhailfx.particles_per_tick = 0
    //       _lunarhailfx.splashes_per_tick = 0
    //   end
    // Not ported (Lua 777-780): the dirty events; world state follows this component's signals instead.
    //   inst:ListenForEvent("moistureceildirty", function() _world:PushEvent("moistureceilchanged", _moistureceil:value()) end)
    //   inst:ListenForEvent("preciptypedirty", function() _world:PushEvent("precipitationchanged", PRECIP_TYPE_NAMES[_preciptype:value()]) end)
    //   inst:ListenForEvent("snowcovereddirty", function() _world:PushEvent("snowcoveredchanged", _snowcovered:value()) end)
    //   inst:ListenForEvent("wetdirty", function() _world:PushEvent("wetchanged", _wet:value()) end)
    // Not ported (Lua 786-787): player activation for the rain sounds.
    //   inst:ListenForEvent("playeractivated", OnPlayerActivated, _world)
    //   inst:ListenForEvent("playerdeactivated", OnPlayerDeactivated, _world)
    // Lua 798-801: the lightning defaults, the class fields' initial values.
    // Lua 802-806: AllPlayers is empty while the world is made; the player joins through OnPlayerJoined.
    // Not ported (Lua 808): the moisture rate.
    //   _moisturerate:set(CalculateMoistureRate())
    // Lua 812: ms_playerjoined, which the scene forwards to OnPlayerJoined.
    // Not ported (Lua 813): nothing pushes ms_playerleft (player_common.ts).
    //   inst:ListenForEvent("ms_playerleft", OnPlayerLeft, _world)
    // Not ported (Lua 815-816).
    //   inst:ListenForEvent("ms_setprecipitationmode", OnSetPrecipitationMode, _world)
    //   inst:ListenForEvent("ms_setmoisturescale", OnSetMoistureScale, _world)
    // Not ported (Lua 818-822): ms_deltawetness and the other world debug events; scene.ts wires only ms_deltamoisture.
    //   inst:ListenForEvent("ms_deltamoistureceil", OnDeltaMoistureCeil, _world)
    //   inst:ListenForEvent("ms_setsnowlevel", OnSetSnowLevel, _world)
    //   inst:ListenForEvent("ms_deltawetness", OnDeltaWetness, _world)
    // Lua 821-823: ms_setlightningmode, ms_setlightningdelay and ms_sendlightningstrike, which the scene forwards to
    // OnSetLightningMode, OnSetLightningDelay and SendLightningStrike (lightning.ts).
    // Not ported (Lua 824-825).
    //   inst:ListenForEvent("ms_simunpaused", OnSimUnpaused, _world)
    //   inst:ListenForEvent("ms_startlunarhail", StartLunarHail, _world)
    // Not ported (Lua 828): the weathertick event.
    //   PushWeather()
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
    // Lua 422
    this._nextlightningtime = GetRandomMinMax(this._minlightningdelay ?? 5, this._maxlightningdelay ?? 15, this.random);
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

  /** TheWorld for the lightning: its ms_sendlightningstrike event and SpawnPrefab. Returns the unbinding. */
  BindWorld(world: WeatherWorld): () => void {
    this.world = world;
    return () => {
      if (this.world === world) {
        this.world = undefined;
      }
    };
  }

  /** Lua 565-575: OnPlayerJoined (ms_playerjoined). */
  OnPlayerJoined(player: LightningTarget | undefined): void {
    // Lua 566-570
    for (const v of this._lightningtargets) {
      if (v === player) {
        return;
      }
    }

    // Lua 572
    if (player !== undefined) {
      // Lua 573
      this._lightningtargets.push(player);
    }
  }

  // Not ported (Lua 577-584): nothing pushes ms_playerleft.
  // /** Lua 577-584: OnPlayerLeft (ms_playerleft). */
  // OnPlayerLeft(player: LightningTarget): void {
  //   // Lua 578-583
  //   //   for i, v in ipairs(_lightningtargets) do
  //   //       if v == player then
  //   //           table.remove(_lightningtargets, i)
  //   //           return
  //   //       end
  //   //   end
  // }

  /** Lua 615-617: OnSetLightningMode (ms_setlightningmode); an unknown mode keeps the current one. */
  OnSetLightningMode(mode: string): void {
    // Lua 616
    this._lightningmode = LIGHTNING_MODE_NAMES.find(name => name === mode) ?? this._lightningmode;
  }

  /** Lua 619-625: OnSetLightningDelay (ms_setlightningdelay). */
  OnSetLightningDelay(data: { min?: number; max?: number }): void {
    // Lua 620
    if (this.preciptypeState.value !== 'none' && data.min !== undefined && data.max !== undefined) {
      // Lua 621
      this._nextlightningtime = GetRandomMinMax(data.min, data.max, this.random);
    }
    // Lua 623
    this._minlightningdelay = data.min;
    // Lua 624
    this._maxlightningdelay = data.max;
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
    // Not ported (Lua 881): noise time.
    //   SetWithPeriodicSync(_noisetime, _noisetime:value() + dt, NOISE_SYNC_PERIOD, _ismastersim)
    // Lua samples the precipitation rate before settling moisture.
    const rate = this.precipitationRate.value;
    // Not ported (Lua 884).
    //   local lunarhailrate = CalculateLunarHailRate()
    // Not ported (Lua 886-894): precipitation modes.
    //   --Update moisture and toggle precipitation
    //   if _precipmode:value() == PRECIP_MODES.always then
    //       if _ismastersim and _preciptype:value() == PRECIP_TYPES.none then
    //           StartPrecipitation(_temperature)
    //       end
    //   elseif _precipmode:value() == PRECIP_MODES.never then
    //       if _ismastersim and _preciptype:value() ~= PRECIP_TYPES.none then
    //           StopPrecipitation()
    //       end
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
    // Not ported (Lua 921-949): lunar hail.
    //   --Update _lunarhaillevel and toggle lunar hail
    //   if _world.components.riftspawner ~= nil and
    //       _world.components.riftspawner:IsLunarPortalActive() and
    //       _preciptype:value() ~= PRECIP_TYPES.lunarhail
    //   then
    //       -- Increase _lunarhaillevel
    //       local lunarhail = _lunarhaillevel:value() + LUNAR_HAIL_EVENT_RATE.COOLDOWN * dt
    //       if lunarhail >= LUNAR_HAIL_CEIL then
    //           if _ismastersim then
    //               StartLunarHail()
    //           else
    //               _lunarhaillevel:set_local(math.max(LUNAR_HAIL_CEIL - .001, _lunarhaillevel:value()))
    //           end
    //       else
    //           SetWithPeriodicSync(_lunarhaillevel, lunarhail, MOISTURE_SYNC_PERIOD, _ismastersim)
    //       end
    //   elseif _preciptype:value() == PRECIP_TYPES.lunarhail then
    //       -- Decrease _lunarhaillevel
    //       local lunarhail = math.max(_lunarhaillevel:value() - LUNAR_HAIL_EVENT_RATE.DURATION * dt, 0)
    //       if lunarhail <= LUNAR_HAIL_FLOOR then
    //           if _ismastersim then
    //               StopLunarHail()
    //           else
    //               _lunarhaillevel:set_local(math.min(LUNAR_HAIL_FLOOR + .001, _lunarhaillevel:value()))
    //           end
    //       else
    //           SetWithPeriodicSync(_lunarhaillevel, lunarhail, MOISTURE_SYNC_PERIOD, _ismastersim)
    //       end
    //   end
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
    // Not ported (Lua 964-1049): rain sounds and fx emission rates; display/rainfall and snowfall follow rainRate/snowRate.
    //   local preciprate_sound = nil
    //
    //   if _preciptype:value() == PRECIP_TYPES.rain then
    //       preciprate_sound = preciprate
    //
    //   elseif _preciptype:value() == PRECIP_TYPES.lunarhail then
    //       preciprate_sound = lunarhailrate
    //   end
    //
    //   if preciprate_sound ~= nil then
    //       if _activatedplayer == nil then
    //           StopTreeRainSound()
    //           StopUmbrellaRainSound()
    //           StopBarrierSound()
    //       elseif _activatedplayer.components.raindomewatcher ~= nil and _activatedplayer.components.raindomewatcher:IsUnderRainDome() then
    //           StopTreeRainSound()
    //           StopUmbrellaRainSound()
    //           StartBarrierSound()
    //           preciprate_sound = math.min(.1, preciprate_sound * .5)
    //       elseif _activatedplayer.replica.sheltered ~= nil and _activatedplayer.replica.sheltered:IsSheltered() then
    //           StopUmbrellaRainSound()
    //           StopBarrierSound()
    //           StartTreeRainSound(preciprate_sound)
    //           preciprate_sound = preciprate_sound - .4
    //       else
    //           StopTreeRainSound()
    //           StopBarrierSound()
    //           if _activatedplayer.replica.inventory:EquipHasTag("umbrella") then
    //               preciprate_sound = preciprate_sound - .4
    //               StartUmbrellaRainSound()
    //           else
    //               StopUmbrellaRainSound()
    //           end
    //       end
    //       if preciprate_sound > 0 then
    //           StartAmbientRainSound(preciprate_sound)
    //       else
    //           StopAmbientRainSound()
    //       end
    //   end
    //
    //   --Update precipitation effects
    //   if _preciptype:value() == PRECIP_TYPES.rain then
    //       if _hasfx then
    //           _rainfx.particles_per_tick = 5 * preciprate
    //           _rainfx.splashes_per_tick = 2 * preciprate
    //           _snowfx.particles_per_tick = 0
    //           _lunarhailfx.particles_per_tick = 0
    //           _lunarhailfx.splashes_per_tick = 0
    //       end
    //
    //   elseif _preciptype:value() == PRECIP_TYPES.lunarhail then
    //       if _hasfx then
    //           _lunarhailfx.particles_per_tick = 4 * lunarhailrate
    //           _lunarhailfx.splashes_per_tick = 2 * lunarhailrate
    //
    //           _snowfx.particles_per_tick = 0
    //           _rainfx.particles_per_tick = 0
    //           _rainfx.splashes_per_tick = 0
    //       end
    //
    //   else
    //       StopAmbientRainSound()
    //       StopTreeRainSound()
    //       StopUmbrellaRainSound()
    //
    //       if _activatedplayer ~= nil and _activatedplayer.components.raindomewatcher ~= nil and _activatedplayer.components.raindomewatcher:IsUnderRainDome() then
    //           StartBarrierSound()
    //       else
    //           StopBarrierSound()
    //       end
    //
    //       if _hasfx then
    //           _rainfx.particles_per_tick = 0
    //           _rainfx.splashes_per_tick = 0
    //
    //           _lunarhailfx.particles_per_tick = 0
    //           _lunarhailfx.splashes_per_tick = 0
    //
    //           if _preciptype:value() == PRECIP_TYPES.snow then
    //               _snowfx.particles_per_tick = 20 * preciprate
    //           else
    //               _snowfx.particles_per_tick = 0
    //           end
    //       end
    //   end
    const snowlevel = this.snowlevelState.value;
    if (this.preciptypeState.value === 'snow') {
      this.snowlevelState.set(Math.min(snowlevel + rate * dt * SNOW_ACCUM_RATE, 1));
    } else if (snowlevel > 0 && temperature > 0) {
      const meltrate = MIN_SNOW_MELT_RATE + SNOW_MELT_RATE * Math.min(temperature / 20, 1);
      this.snowlevelState.set(Math.max(snowlevel - meltrate * dt, 0));
    }
    // Lua 1062-1063 and 1085 (the snow overlay and _snowcovered) are the snowOverlay, snowCover and snowCovered memos.
    // Not ported (Lua 1065): the puddles overlay level.
    //   SetGroundOverlay(GROUND_OVERLAYS.puddles, _wetness:value() * 3 / 100) -- wetness goes from 0-100
    // Not ported (Lua 1068-1081): pollen.
    //   --Update pollen
    //   if _hasfx then
    //       if _season ~= "summer" or (ThePlayer ~= nil and _world.components.sandstorms ~= nil and _world.components.sandstorms:IsInSandstorm(ThePlayer)) then
    //           _pollenfx.particles_per_tick = 0
    //       elseif _seasonprogress < .2 then
    //           local ramp = _seasonprogress / .2
    //           _pollenfx.particles_per_tick = ramp * POLLEN_PARTICLES
    //       elseif _seasonprogress > .8 then
    //           local ramp = (1-_seasonprogress) / .2
    //           _pollenfx.particles_per_tick = ramp * POLLEN_PARTICLES
    //       else
    //           _pollenfx.particles_per_tick = POLLEN_PARTICLES
    //       end
    //   end
    this.updatePrecipitationType();
    if (this.options.lightning) {
      this.UpdateLightning(dt, rate);
    }
    // Not ported (Lua 1122): the weathertick event.
    //   PushWeather()
  }

  /** Lua 1094-1119: the lightning part of OnUpdate, with the precipitation rate it sampled first (Lua 883). */
  private UpdateLightning(dt: number, preciprate: number): void {
    const preciptype = this.preciptypeState.value;
    // Lua 1094-1097: --Update lightning
    if (
      this._lightningmode === 'always' ||
      this._lightningmode === preciptype ||
      (this._lightningmode === 'any' && preciptype !== 'none')
    ) {
      // Lua 1098
      if (this._nextlightningtime > dt) {
        // Lua 1099
        this._nextlightningtime = this._nextlightningtime - dt;
      } else {
        // Lua 1101: easing.linear(preciprate, 30, 10, 1)
        const min = this._minlightningdelay ?? 30 + 10 * preciprate;
        // Lua 1102
        const max = this._maxlightningdelay ?? min + (30 + 10 * preciprate);
        // Lua 1103
        this._nextlightningtime = GetRandomMinMax(min, max, this.random);
        // Lua 1104
        if ((preciprate > 0.75 || this._lightningmode === 'always') && this._lightningtargets.length > 0) {
          const n = this._lightningtargets.length;
          // Lua 1105: easing.inQuint(math.random(), 1, #_lightningtargets, 1), 1-based.
          const targeti = Math.min(Math.floor(n * this.random() ** 5 + 1), n);
          // Lua 1106-1108: the chosen target goes to the end of the list.
          const [target] = this._lightningtargets.splice(targeti - 1, 1);
          this._lightningtargets.push(target);

          // Lua 1110
          const { x, y, z } = target.getPosition();
          // Lua 1111: in DST units.
          const radius = dstUnitsToWorld(2 + this.random() * 8);
          // Lua 1112
          const theta = this.random() * 2 * Math.PI;
          // Lua 1113
          const pos = new Vector3(x + radius * Math.cos(theta), y, z + radius * Math.sin(theta));
          // Lua 1114
          this.world?.PushEvent('ms_sendlightningstrike', pos);
        } else {
          // Lua 1116
          this.world?.SpawnPrefab(preciprate > 0.5 ? 'thunder_close' : 'thunder_far');
        }
      }
    }
  }

  OnSave(): WeatherSaveData {
    // Not ported (Lua 1134-1141): fields of state this port does not keep, or reads from the world (temperature, season).
    //   temperature = _temperature,
    //   daylight = _daylight or nil,
    //   season = _season,
    //   noisetime = _noisetime:value(),
    //   moisturerateval = _moisturerateval,
    //   moisturerateoffset = _moisturerateoffset,
    //   moistureratemultiplier = _moistureratemultiplier,
    //   moisturerate = _moisturerate:value(),
    // Not ported (Lua 1144-1145).
    //   moistureceilmultiplier = _moistureceilmultiplier,
    //   moisturefloormultiplier = _moisturefloormultiplier,
    // Not ported (Lua 1147).
    //   precipmode = PRECIP_MODE_NAMES[_precipmode:value()],
    // Not ported (Lua 1151-1154).
    //   lunarhaillevel = _lunarhaillevel:value(),
    //   snowcovered = _snowcovered:value() or nil,
    //   startsnowthreshold = _startsnowthreshold,
    //   stopsnowthreshold = _stopsnowthreshold,
    return {
      moisture: this.moistureState.value,
      moisturefloor: this.moisturefloorState.value,
      moistureceil: this.moistureceilState.value,
      preciptype: this.preciptypeState.value,
      peakprecipitationrate: this.peakprecipitationrateState.value,
      snowlevel: this.snowlevelState.value,
      wetness: this.wetnessState.value,
      ...(this.wetState.value ? { wet: true as const } : {}),
      // Lua 1155-1158
      ...(this.options.lightning
        ? {
            lightningmode: this._lightningmode,
            ...(this._minlightningdelay === undefined ? {} : { minlightningdelay: this._minlightningdelay }),
            ...(this._maxlightningdelay === undefined ? {} : { maxlightningdelay: this._maxlightningdelay }),
            nextlightningtime: this._nextlightningtime,
          }
        : {}),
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
    // Lua 1186-1189
    const lightningmode = data.lightningmode ?? 'rain';
    if (!LIGHTNING_MODE_NAMES.includes(lightningmode)) {
      throw new RangeError(`Invalid lightning mode: ${lightningmode}`);
    }
    const minlightningdelay =
      data.minlightningdelay === undefined ? undefined : finite(data.minlightningdelay, 'minlightningdelay');
    const maxlightningdelay =
      data.maxlightningdelay === undefined ? undefined : finite(data.maxlightningdelay, 'maxlightningdelay');
    const nextlightningtime = finite(data.nextlightningtime ?? 5, 'nextlightningtime');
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
    this._lightningmode = lightningmode;
    this._minlightningdelay = minlightningdelay;
    this._maxlightningdelay = maxlightningdelay;
    this._nextlightningtime = nextlightningtime;
  }

  // Not ported: the remaining weather.lua functions, as the scaffold's signatures and holes
  // (`pnpm extract:lua --scaffold components/weather.lua`), all commented out until each is ported.

  // Partly ported: the season is read from seasonstate and its multipliers and snow thresholds are looked up
  // per season; _seasonprogress (pollen) and the moisture rate (_moisturerateval, offset, multiplier) are not.
  // Lua 510-532. A constructor local function: it closes over the constructor's locals.
  // OnSeasonTick(src: unknown, data: unknown): void {
  //   Lua 511: _season = data.season
  //   TODO<void>(511);
  //   Lua 512: _seasonprogress = data.progress
  //   TODO<void>(512);
  //   if (
  //     Lua 514: _ismastersim
  //     TODO<boolean>(514)
  //   ) {
  //     if (
  //       Lua 515: data.season == "winter" and data.elapseddaysinseason == 2
  //       TODO<boolean>(515)
  //     ) {
  //       Lua 517: _moisturerateval = 0
  //       TODO<void>(517);
  //       Lua 518: _moisturerateoffset = 50
  //       TODO<void>(518);
  //     } else {
  //       Lua 521: local p = 1 - math.sin(PI * data.progress)
  //       TODO<void>(521);
  //       Lua 522: _moisturerateval = MOISTURE_RATES.MIN[_season] + p * (MOISTURE_RATES.MAX[_season] - MOISTURE_RATES.MIN[_season])
  //       TODO<void>(522);
  //       Lua 523: _moisturerateoffset = 0
  //       TODO<void>(523);
  //     }
  //     Lua 526: _moisturerate:set(CalculateMoistureRate())
  //     TODO<void>(526);
  //     Lua 527: _moistureceilmultiplier = MOISTURE_CEIL_MULTIPLIERS[_season] or MOISTURE_CEIL_MULTIPLIERS.autumn
  //     TODO<void>(527);
  //     Lua 528: _moisturefloormultiplier = MOISTURE_FLOOR_MULTIPLIERS[_season] or MOISTURE_FLOOR_MULTIPLIERS.autumn
  //     TODO<void>(528);
  //     Lua 529: _startsnowthreshold = START_SNOW_THRESHOLDS[_season] or START_SNOW_THRESHOLDS.autumn
  //     TODO<void>(529);
  //     Lua 530: _stopsnowthreshold = STOP_SNOW_THRESHOLDS[_season] or STOP_SNOW_THRESHOLDS.autumn
  //     TODO<void>(530);
  //   }
  // }

  // Not ported (Lua 835-847): self:OnPostInit, which posts the rain, snow, lunar hail and pollen fx.
  //   if _hasfx then function self:OnPostInit()
  //       if _preciptype:value() == PRECIP_TYPES.rain then
  //           _rainfx:PostInit()
  //       elseif _preciptype:value() == PRECIP_TYPES.snow then
  //           _snowfx:PostInit()
  //       elseif _preciptype:value() == PRECIP_TYPES.lunarhail then
  //           _lunarhailfx:PostInit()
  //       end
  //
  //       if _season == "summer" then
  //           _pollenfx:PostInit()
  //       end
  //   end end
  // Not ported (Lua 853-867): self:OnRemoveEntity, which removes those fx.
  //   if _hasfx then function self:OnRemoveEntity()
  //       if _rainfx.entity:IsValid() then
  //           _rainfx:Remove()
  //       end
  //       if _snowfx.entity:IsValid() then
  //           _snowfx:Remove()
  //       end
  //       if _pollenfx.entity:IsValid() then
  //           _pollenfx:Remove()
  //       end
  //       if _lunarhailfx.entity:IsValid() then
  //           _lunarhailfx:Remove()
  //       end
  //
  //   end end
  // Not ported (Lua 1125): LongUpdate; the world only calls OnUpdate.
  //   self.LongUpdate = self.OnUpdate

  // Lua 256-270. A constructor local function: it closes over the constructor's locals.
  // StartAmbientRainSound(intensity: unknown): void {
  //   Lua 257-260: local sound =
  //     _preciptype:value() == PRECIP_TYPES.lunarhail and
  //     "rifts3/lunarhail/lunar_rainAMB" or
  //     "dontstarve/AMB/rain"
  //   TODO<void>(257);
  //   if (
  //     Lua 262: _rainsound ~= sound
  //     TODO<boolean>(262)
  //   ) {
  //     if (
  //       Lua 263: _rainsound
  //       TODO<boolean>(263)
  //     ) {
  //       Lua 264: _world.SoundEmitter:KillSound("rain")
  //       TODO<void>(264);
  //     }
  //     Lua 266: _rainsound = sound
  //     TODO<void>(266);
  //     Lua 267: _world.SoundEmitter:PlaySound(sound, "rain")
  //     TODO<void>(267);
  //   }
  //   Lua 269: _world.SoundEmitter:SetParameter("rain", "intensity", intensity)
  //   TODO<void>(269);
  // }

  // Lua 272-277. A constructor local function: it closes over the constructor's locals.
  // StopAmbientRainSound(): void {
  //   if (
  //     Lua 273: _rainsound
  //     TODO<boolean>(273)
  //   ) {
  //     Lua 274: _rainsound = nil
  //     TODO<void>(274);
  //     Lua 275: _world.SoundEmitter:KillSound("rain")
  //     TODO<void>(275);
  //   }
  // }

  // Lua 279-293. A constructor local function: it closes over the constructor's locals.
  // StartTreeRainSound(intensity: unknown): void {
  //   Lua 280-283: local sound =
  //     _preciptype:value() == PRECIP_TYPES.lunarhail and
  //     "rifts3/lunarhail/lunarhail_on_tree" or
  //     "dontstarve_DLC001/common/rain_on_tree"
  //   TODO<void>(280);
  //   if (
  //     Lua 285: _treerainsound ~= sound
  //     TODO<boolean>(285)
  //   ) {
  //     if (
  //       Lua 286: _treerainsound
  //       TODO<boolean>(286)
  //     ) {
  //       Lua 287: TheFocalPoint.SoundEmitter:KillSound("treerainsound")
  //       TODO<void>(287);
  //     }
  //     Lua 289: _treerainsound = sound
  //     TODO<void>(289);
  //     Lua 290: TheFocalPoint.SoundEmitter:PlaySound(sound, "treerainsound")
  //     TODO<void>(290);
  //   }
  //   Lua 292: TheFocalPoint.SoundEmitter:SetParameter("treerainsound", "intensity", intensity)
  //   TODO<void>(292);
  // }

  // Lua 295-300. A constructor local function: it closes over the constructor's locals.
  // StopTreeRainSound(): void {
  //   if (
  //     Lua 296: _treerainsound
  //     TODO<boolean>(296)
  //   ) {
  //     Lua 297: _treerainsound = nil
  //     TODO<void>(297);
  //     Lua 298: TheFocalPoint.SoundEmitter:KillSound("treerainsound")
  //     TODO<void>(298);
  //   }
  // }

  // Lua 302-322. A constructor local function: it closes over the constructor's locals.
  // StartUmbrellaRainSound(): void {
  //   Lua 303: local umbrella = _activatedplayer.replica.inventory:GetEquippedItem(EQUIPSLOTS.HANDS)
  //   TODO<void>(303);
  //   Lua 304-313: local sound =
  //     umbrella and umbrella:HasTag("metal") and
  //     (	_preciptype:value() == PRECIP_TYPES.lunarhail and
  //     "meta4/winona_teleumbrella/hail_on_teleumbrella" or
  //     "meta4/winona_teleumbrella/rain_on_teleumbrella"
  //     ) or
  //     (	_preciptype:value() == PRECIP_TYPES.lunarhail and
  //     "rifts3/lunarhail/hail_on_umbrella" or
  //     "dontstarve/rain/rain_on_umbrella"
  //     )
  //   TODO<void>(304);
  //   if (
  //     Lua 315: _umbrellarainsound ~= sound
  //     TODO<boolean>(315)
  //   ) {
  //     if (
  //       Lua 316: _umbrellarainsound
  //       TODO<boolean>(316)
  //     ) {
  //       Lua 317: TheFocalPoint.SoundEmitter:KillSound("umbrellarainsound")
  //       TODO<void>(317);
  //     }
  //     Lua 319: _umbrellarainsound = sound
  //     TODO<void>(319);
  //     Lua 320: TheFocalPoint.SoundEmitter:PlaySound(sound, "umbrellarainsound")
  //     TODO<void>(320);
  //   }
  // }

  // Lua 324-329. A constructor local function: it closes over the constructor's locals.
  // StopUmbrellaRainSound(): void {
  //   if (
  //     Lua 325: _umbrellarainsound
  //     TODO<boolean>(325)
  //   ) {
  //     Lua 326: _umbrellarainsound = nil
  //     TODO<void>(326);
  //     Lua 327: TheFocalPoint.SoundEmitter:KillSound("umbrellarainsound")
  //     TODO<void>(327);
  //   }
  // }

  // Lua 331-336. A constructor local function: it closes over the constructor's locals.
  // StartBarrierSound(): void {
  //   if (
  //     Lua 332: not _barriersound
  //     TODO<boolean>(332)
  //   ) {
  //     Lua 333: _barriersound = true
  //     TODO<void>(333);
  //     Lua 334: TheFocalPoint.SoundEmitter:PlaySound("meta2/voidcloth_umbrella/barrier_amb", "barriersound")
  //     TODO<void>(334);
  //   }
  // }

  // Lua 338-343. A constructor local function: it closes over the constructor's locals.
  // StopBarrierSound(): void {
  //   if (
  //     Lua 339: _barriersound
  //     TODO<boolean>(339)
  //   ) {
  //     Lua 340: _barriersound = false
  //     TODO<void>(340);
  //     Lua 341: TheFocalPoint.SoundEmitter:KillSound("barriersound")
  //     TODO<void>(341);
  //   }
  // }

  // Lua 345-354. A constructor local function: it closes over the constructor's locals.
  // SetGroundOverlay(overlay: unknown, level: unknown): void {
  //   if (
  //     Lua 346: _groundoverlay ~= overlay
  //     TODO<boolean>(346)
  //   ) {
  //     Lua 347: _groundoverlay = overlay
  //     TODO<void>(347);
  //     Lua 348: _map:SetOverlayTexture(overlay.texture)
  //     TODO<void>(348);
  //     Lua 349: _map:SetOverlayColor0(unpack(overlay.colour[1]))
  //     TODO<void>(349);
  //     Lua 350: _map:SetOverlayColor1(unpack(overlay.colour[2]))
  //     TODO<void>(350);
  //     Lua 351: _map:SetOverlayColor2(unpack(overlay.colour[3]))
  //     TODO<void>(351);
  //   }
  //   Lua 353: _map:SetOverlayLerp(level)
  //   TODO<void>(353);
  // }

  // Lua 356-376. A constructor local function: it closes over the constructor's locals.
  // SetWithPeriodicSync(netvar: unknown, val: unknown, period: unknown, ismastersim: unknown): void {
  //   if (
  //     Lua 357: netvar:value() ~= val
  //     TODO<boolean>(357)
  //   ) {
  //     Lua 358: local trunc = val > netvar:value() and "floor" or "ceil"
  //     TODO<void>(358);
  //     Lua 359: local prevperiod = math[trunc](netvar:value() / period)
  //     TODO<void>(359);
  //     Lua 360: local nextperiod = math[trunc](val / period)
  //     TODO<void>(360);
  //     if (
  //       Lua 362: prevperiod == nextperiod
  //       TODO<boolean>(362)
  //     ) {
  //       Lua 364: netvar:set_local(val)
  //       TODO<void>(364);
  //     } else if (
  //       Lua 365: ismastersim
  //       TODO<boolean>(365)
  //     ) {
  //       Lua 367: netvar:set(val)
  //       TODO<void>(367);
  //     } else {
  //       Lua 370: netvar:set_local(nextperiod * period)
  //       TODO<void>(370);
  //     }
  //   } else if (
  //     Lua 372: ismastersim
  //     TODO<boolean>(372)
  //   ) {
  //     Lua 374: netvar:set(val)
  //     TODO<void>(374);
  //   }
  // }

  // Lua 378-381. A constructor local function: it closes over the constructor's locals. Defined only when `_ismastersim`; otherwise nil.
  // ForceResync(netvar: unknown): void {
  //   Lua 379: netvar:set_local(netvar:value())
  //   TODO<void>(379);
  //   Lua 380: netvar:set(netvar:value())
  //   TODO<void>(380);
  // }

  // Lua 383-385. A constructor local function: it closes over the constructor's locals. Defined only when `_ismastersim`; otherwise nil.
  // CalculateMoistureRate(): unknown {
  //   Lua 384: return _moisturerateval * _moistureratemultiplier + _moisturerateoffset
  //   return TODO<unknown>(384);
  // }

  // Lua 411-417. A constructor local function: it closes over the constructor's locals.
  // CalculateLunarHailRate(): unknown {
  //   if (
  //     Lua 412: _preciptype:value() == PRECIP_TYPES.lunarhail
  //     TODO<boolean>(412)
  //   ) {
  //     Lua 413: local p = math.clamp(_lunarhaillevel:value() / LUNAR_HAIL_CEIL, 0, 1)
  //     TODO<void>(413);
  //     Lua 414: return math.sin(p * PI)
  //     return TODO<unknown>(414);
  //   }
  //   Lua 416: return 0
  //   return TODO<unknown>(416);
  // }

  // Lua 438-441. A constructor local function: it closes over the constructor's locals. Defined only when `_ismastersim`; otherwise nil.
  // StartLunarHail(): void {
  //   Lua 439: _lunarhaillevel:set(LUNAR_HAIL_CEIL)
  //   TODO<void>(439);
  //   Lua 440: _preciptype:set(PRECIP_TYPES.lunarhail)
  //   TODO<void>(440);
  // }

  // Lua 443-446. A constructor local function: it closes over the constructor's locals. Defined only when `_ismastersim`; otherwise nil.
  // StopLunarHail(): void {
  //   Lua 444: _lunarhaillevel:set(LUNAR_HAIL_FLOOR)
  //   TODO<void>(444);
  //   Lua 445: _preciptype:set(PRECIP_TYPES.none)
  //   TODO<void>(445);
  // }

  // Lua 448-453. A constructor local function: it closes over the constructor's locals.
  // CalculatePOP(): unknown {
  //   Lua 449-452: return (_preciptype:value() ~= PRECIP_TYPES.none and 1)
  //     or ((_moistureceil:value() <= 0 or _moisture:value() <= _moisturefloor:value()) and 0)
  //     or (_moisture:value() < _moistureceil:value() and (_moisture:value() - _moisturefloor:value()) / (_moistureceil:value() - _moisturefloor:value()))
  //     or 1
  //   return TODO<unknown>(449);
  // }

  // Lua 491-504. A constructor local function: it closes over the constructor's locals.
  // PushWeather(): void {
  //   Lua 492-502: local data =
  //     {
  //     moisture = _moisture:value(),
  //     pop = CalculatePOP(),
  //     precipitationrate = CalculatePrecipitationRate(),
  //     snowlevel = _snowlevel:value(),
  //     lunarhaillevel = _lunarhaillevel:value(),
  //     lunarhailrate = CalculateLunarHailRate(),
  //     wetness = _wetness:value(),
  //     light = CalculateLight(),
  //     }
  //   TODO<void>(492);
  //   Lua 503: _world:PushEvent("weathertick", data)
  //   TODO<void>(503);
  // }

  // Lua 542-551. A constructor local function: it closes over the constructor's locals.
  // OnPlayerActivated(src: unknown, player: unknown): void {
  //   Lua 543: _activatedplayer = player
  //   TODO<void>(543);
  //   if (
  //     Lua 544: _hasfx
  //     TODO<boolean>(544)
  //   ) {
  //     Lua 545: _rainfx.entity:SetParent(player.entity)
  //     TODO<void>(545);
  //     Lua 546: _snowfx.entity:SetParent(player.entity)
  //     TODO<void>(546);
  //     Lua 547: _pollenfx.entity:SetParent(player.entity)
  //     TODO<void>(547);
  //     Lua 548: _lunarhailfx.entity:SetParent(player.entity)
  //     TODO<void>(548);
  //     Lua 549: self:OnPostInit()
  //     TODO<void>(549);
  //   }
  // }

  // Lua 553-563. A constructor local function: it closes over the constructor's locals.
  // OnPlayerDeactivated(src: unknown, player: unknown): void {
  //   if (
  //     Lua 554: _activatedplayer == player
  //     TODO<boolean>(554)
  //   ) {
  //     Lua 555: _activatedplayer = nil
  //     TODO<void>(555);
  //   }
  //   if (
  //     Lua 557: _hasfx
  //     TODO<boolean>(557)
  //   ) {
  //     Lua 558: _rainfx.entity:SetParent(nil)
  //     TODO<void>(558);
  //     Lua 559: _snowfx.entity:SetParent(nil)
  //     TODO<void>(559);
  //     Lua 560: _pollenfx.entity:SetParent(nil)
  //     TODO<void>(560);
  //     Lua 561: _lunarhailfx.entity:SetParent(nil)
  //     TODO<void>(561);
  //   }
  // }

  // Lua 565-575. A constructor local function: it closes over the constructor's locals. Defined only when `_ismastersim`; otherwise nil.
  // OnPlayerJoined(src: unknown, player: unknown): void {
  //   Lua 566-570: for i, v in ipairs(_lightningtargets) do
  //     if v == player then
  //     return
  //     end
  //     end
  //   TODO<void>(566);
  //   if (
  //     Lua 572: player ~= nil
  //     TODO<boolean>(572)
  //   ) {
  //     Lua 573: table.insert(_lightningtargets, player)
  //     TODO<void>(573);
  //   }
  // }

  // Lua 577-584. A constructor local function: it closes over the constructor's locals. Defined only when `_ismastersim`; otherwise nil.
  // OnPlayerLeft(src: unknown, player: unknown): void {
  //   Lua 578-583: for i, v in ipairs(_lightningtargets) do
  //     if v == player then
  //     table.remove(_lightningtargets, i)
  //     return
  //     end
  //     end
  //   TODO<void>(578);
  // }

  // Lua 590-592. A constructor local function: it closes over the constructor's locals. Defined only when `_ismastersim`; otherwise nil.
  // OnSetPrecipitationMode(src: unknown, mode: unknown): void {
  //   Lua 591: _precipmode:set(PRECIP_MODES[mode] or _precipmode:value())
  //   TODO<void>(591);
  // }

  // Lua 594-597. A constructor local function: it closes over the constructor's locals. Defined only when `_ismastersim`; otherwise nil.
  // OnSetMoistureScale(src: unknown, data: unknown): void {
  //   Lua 595: _moistureratemultiplier = data or _moistureratemultiplier
  //   TODO<void>(595);
  //   Lua 596: _moisturerate:set(CalculateMoistureRate())
  //   TODO<void>(596);
  // }

  // Lua 603-605. A constructor local function: it closes over the constructor's locals. Defined only when `_ismastersim`; otherwise nil.
  // OnDeltaMoistureCeil(src: unknown, delta: unknown): void {
  //   Lua 604: _moistureceil:set(math.max(_moistureceil:value() + delta, _moisturefloor:value()))
  //   TODO<void>(604);
  // }

  // Lua 607-609. A constructor local function: it closes over the constructor's locals. Defined only when `_ismastersim`; otherwise nil.
  // OnSetSnowLevel(src: unknown, level: unknown): void {
  //   Lua 608: _snowlevel:set(math.clamp(level or _snowlevel:value(), 0, 1))
  //   TODO<void>(608);
  // }

  // Lua 611-613. A constructor local function: it closes over the constructor's locals. Defined only when `_ismastersim`; otherwise nil.
  // OnDeltaWetness(src: unknown, delta: unknown): void {
  //   Lua 612: _wetness:set(math.clamp(_wetness:value() + delta, MIN_WETNESS, MAX_WETNESS))
  //   TODO<void>(612);
  // }

  // Lua 615-617. A constructor local function: it closes over the constructor's locals. Defined only when `_ismastersim`; otherwise nil.
  // OnSetLightningMode(src: unknown, mode: unknown): void {
  //   Lua 616: _lightningmode = LIGHTNING_MODES[mode] or _lightningmode
  //   TODO<void>(616);
  // }

  // Lua 619-625. A constructor local function: it closes over the constructor's locals. Defined only when `_ismastersim`; otherwise nil.
  // OnSetLightningDelay(src: unknown, data: unknown): void {
  //   if (
  //     Lua 620: _preciptype:value() ~= PRECIP_TYPES.none and data.min and data.max
  //     TODO<boolean>(620)
  //   ) {
  //     Lua 621: _nextlightningtime = GetRandomMinMax(data.min, data.max)
  //     TODO<void>(621);
  //   }
  //   Lua 623: _minlightningdelay = data.min
  //   TODO<void>(623);
  //   Lua 624: _maxlightningdelay = data.max
  //   TODO<void>(624);
  // }

  // Lua 732-739. A constructor local function: it closes over the constructor's locals. Defined only when `_ismastersim`; otherwise nil.
  // OnSimUnpaused(): void {
  //   Lua 734: ForceResync(_noisetime)
  //   TODO<void>(734);
  //   Lua 735: ForceResync(_moisture)
  //   TODO<void>(735);
  //   Lua 736: ForceResync(_wetness)
  //   TODO<void>(736);
  //   Lua 737: ForceResync(_snowlevel)
  //   TODO<void>(737);
  //   Lua 738: ForceResync(_lunarhaillevel)
  //   TODO<void>(738);
  // }

  // Lua 1200-1219.
  // GetDebugString(): unknown {
  //   Lua 1201: local preciprate = CalculatePrecipitationRate()
  //   TODO<void>(1201);
  //   Lua 1202: local wetrate = CalculateWetnessRate(_temperature, preciprate)
  //   TODO<void>(1202);
  //   Lua 1203-1212: local str =
  //     {
  //     string.format("  temperature: %2.1f",_temperature),
  //     string.format("  moisture: %2.1f (%2.1f/%2.1f) + %2.1f", _moisture:value(), _moisturefloor:value(), _moistureceil:value(), _moisturerate:value()),
  //     string.format("  preciprate: (%2.1f of %2.1f)", preciprate, _peakprecipitationrate:value()),
  //     string.format("  snowlevel: %2.1f", _snowlevel:value()),
  //     string.format("  lunarhaillevel: %2.1f", _lunarhaillevel:value()),
  //     string.format("  wetness: %2.1f (%s %2.1f) %s", _wetness:value(), wetrate > 0 and "+" or "", wetrate, _wet:value() and " WET" or ""),
  //     string.format("  light: %2.5f", CalculateLight()),
  //     }
  //   TODO<void>(1203);
  //   if (
  //     Lua 1214: _ismastersim
  //     TODO<boolean>(1214)
  //   ) {
  //     Lua 1215: table.insert(str, string.format("  lightning:%2.1f", _nextlightningtime))
  //     TODO<void>(1215);
  //   }
  //   Lua 1218: return table.concat(str, "\n")
  //   return TODO<unknown>(1218);
  // }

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
