import * as THREE from 'three';
import { createEffect, watchSignal, type ReadonlySignal } from '@dontstarve-web/signals';
import { transitionSeconds, watchLightingWorld, type DstLightPhase, type DstSeason } from './lightingPhase';

/** One of ambientlighting.lua's colour sets: its PHASE_COLOURS (with spring's own) and FULL_MOON_COLOUR. */
interface AmbientColourSet {
  readonly day: THREE.Vector3;
  readonly springDay: THREE.Vector3;
  readonly dusk: THREE.Vector3;
  readonly springDusk: THREE.Vector3;
  readonly night: THREE.Vector3;
  readonly fullMoon: THREE.Vector3;
}

/** ambientlighting.lua NORMAL_COLOURS. */
const NORMAL_COLOURS: AmbientColourSet = {
  day: new THREE.Vector3(255 / 255, 230 / 255, 158 / 255),
  springDay: new THREE.Vector3(255 / 255, 244 / 255, 213 / 255),
  dusk: new THREE.Vector3(150 / 255, 150 / 255, 150 / 255),
  springDusk: new THREE.Vector3(171 / 255, 146 / 255, 147 / 255),
  night: new THREE.Vector3(0, 0, 0),
  fullMoon: new THREE.Vector3(84 / 255, 122 / 255, 156 / 255),
};

/** ambientlighting.lua NIGHTVISION_COLOURS: only a default phase set, so spring uses it too. */
const NIGHTVISION_DAY = new THREE.Vector3(200 / 255, 200 / 255, 200 / 255);
const NIGHTVISION_DUSK = new THREE.Vector3(120 / 255, 120 / 255, 120 / 255);
const NIGHTVISION_COLOURS: AmbientColourSet = {
  day: NIGHTVISION_DAY,
  springDay: NIGHTVISION_DAY,
  dusk: NIGHTVISION_DUSK,
  springDusk: NIGHTVISION_DUSK,
  night: new THREE.Vector3(200 / 255, 200 / 255, 200 / 255),
  fullMoon: new THREE.Vector3(200 / 255, 200 / 255, 200 / 255),
};

/** ambientlighting.lua OnNightVision: ComputeTargetColour(_overridecolour, 0.25). */
const NIGHTVISION_BLEND_SECONDS = 0.25;

/** ComputeTargetColour's colour: the full moon's, else the season's (or default) phase colour. */
function ambientFor(colours: AmbientColourSet, season: DstSeason, phase: DstLightPhase): THREE.Vector3 {
  if (phase === 'full_moon') {
    return colours.fullMoon;
  }
  if (phase === 'night') {
    return colours.night;
  }
  if (phase === 'dusk') {
    return season === 'spring' ? colours.springDusk : colours.dusk;
  }
  return season === 'spring' ? colours.springDay : colours.day;
}

/** One of ambientlighting.lua's targetsettings: a colour lerped to its target over a time. */
class AmbientColour {
  readonly current = new THREE.Vector3();
  private readonly start = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private remaining = 0;
  private total = 0;

  constructor(initial: THREE.Vector3) {
    this.current.copy(initial);
    this.start.copy(initial);
    this.target.copy(initial);
  }

  transition(target: THREE.Vector3, duration: number): void {
    if (this.target.equals(target)) {
      return;
    }
    this.start.copy(this.current);
    this.target.copy(target);
    this.remaining = duration;
    this.total = duration;
  }

  /** Whether the colour changed. */
  update(dt: number): boolean {
    if (this.remaining <= 0) {
      return false;
    }
    this.remaining = Math.max(0, this.remaining - Math.max(0, dt));
    this.current.lerpVectors(this.start, this.target, 1 - this.remaining / this.total);
    return true;
  }
}

/** The active player's state that ambientlighting.lua follows. */
export interface AmbientLightingInputs {
  /** The player's "nightvision" events (playervision:HasNightVision()): the drawn colour uses NIGHTVISION_COLOURS. */
  nightVision?: ReadonlySignal<boolean>;
}

/**
 * components/ambientlighting.lua: the phase/season ambient colour, blended over the phase's (or a new season's) time,
 * scaled by weathertick's light. It keeps Lua's two colours: `_realcolour` (TheSim:SetAmbientColour), which light
 * levels are sampled from, and `_overridecolour` (SetVisualAmbientColour), which the player's night vision changes
 * and the world is drawn with. `apply` receives the drawn colour whenever it changes; the world materials and the
 * lightmap draw with it.
 */
export class AmbientLighting {
  /** The real colour scaled by the weather light, which light levels are sampled from. */
  readonly lit = new THREE.Vector3();
  /** The drawn (visual) colour scaled by the weather light. */
  readonly visual = new THREE.Vector3();
  private readonly real: AmbientColour;
  private readonly override: AmbientColour;
  private weatherLight = 1;
  private readonly apply: (visual: THREE.Vector3) => void;
  private readonly cleanups: (() => void)[] = [];

  constructor(apply: (visual: THREE.Vector3) => void, { nightVision }: AmbientLightingInputs = {}) {
    this.apply = apply;
    const register = (stop: () => void) => this.cleanups.push(stop);
    const world = watchLightingWorld(register);
    // The player's state outlives a world, so the colour follows it through its own bridge.
    const vision = nightVision ? watchSignal(nightVision, register) : undefined;
    const overrideColours = () => (vision?.value ? NIGHTVISION_COLOURS : NORMAL_COLOURS);
    this.real = new AmbientColour(ambientFor(NORMAL_COLOURS, world.season.value, world.phase.value));
    this.override = new AmbientColour(ambientFor(overrideColours(), world.season.value, world.phase.value));
    this.applyLit();
    let previousSeason = world.season.value;
    // OnPhaseChanged: ComputeTargetColour on both colours, each from its own set over the phase's time.
    register(
      createEffect(() => {
        const season = world.season.get();
        const phase = world.phase.get();
        const duration = transitionSeconds(phase, season !== previousSeason, false);
        previousSeason = season;
        this.real.transition(ambientFor(NORMAL_COLOURS, season, phase), duration);
        this.override.transition(ambientFor(overrideColours(), season, phase), duration);
      }),
    );
    if (vision) {
      // OnNightVision: _overridecolour.currentcolourset switches and blends over 0.25 s. Its lightpercent is the real
      // colour's: the weather light both share here.
      let previous = vision.value;
      register(
        createEffect(() => {
          const enabled = vision.get();
          if (enabled === previous) {
            return;
          }
          previous = enabled;
          this.override.transition(
            ambientFor(overrideColours(), world.season.value, world.phase.value),
            NIGHTVISION_BLEND_SECONDS,
          );
        }),
      );
    }
  }

  /**
   * OnWeatherTick: the colour is scaled by the weather's `light` (weather.lua CalculateLight) while `light` is bound.
   * Unbinding returns to full light, as caveweather.lua's constant 1.
   */
  bindWeatherLight(light: ReadonlySignal<number>): () => void {
    const stop = createEffect(() => {
      this.weatherLight = THREE.MathUtils.clamp(light.get(), 0, 1);
      this.applyLit();
    });
    return () => {
      stop();
      this.weatherLight = 1;
      this.applyLit();
    };
  }

  update(dt: number): void {
    const realChanged = this.real.update(dt);
    const overrideChanged = this.override.update(dt);
    if (realChanged || overrideChanged) {
      this.applyLit();
    }
  }

  /** PushCurrentColour: SetAmbientColour and SetVisualAmbientColour. */
  private applyLit(): void {
    this.lit.copy(this.real.current).multiplyScalar(this.weatherLight);
    this.visual.copy(this.override.current).multiplyScalar(this.weatherLight);
    this.apply(this.visual);
  }

  dispose(): void {
    this.cleanups.splice(0).forEach(stop => stop());
  }
}
