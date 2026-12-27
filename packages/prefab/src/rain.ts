import * as THREE from 'three';
import { GetRainDomesAtXZ, IsUnderRainDomeAtXZ } from '../../componets/src/raindome';
import { createEffect, type ReadonlySignal } from '@dontstarve-web/signals';
import {
  Rainfall,
  SpriteResources,
  type ArchiveSpriteSource,
  type PrefabDisplay,
  type RainfallJson,
  type SpriteState,
} from '@dontstarve-web/display';
import { createArchiveEntity, createEmptyEntity, type PrefabInstance } from './prefabInstance';
import type { SoundEventPath } from './sound';
import { SoundEmitter } from './soundEmitter';
import { WORLD_SCALE } from './standardcomponents';

/** prefabs/rain.lua's emitter. */
export const RAIN_FX: RainfallJson = {
  texture: 'fx/rain.tex',
  maxParticles: 4800,
  lifetime: 2,
  emitHeight: 20,
  drag: 0.2,
  gravity: 9.8,
  colourAlpha: 200 / 255,
  scale: [0.1, 10],
  // weather.lua: particles_per_tick = 5 * precipitation rate.
  particlesPerTick: 5,
};

const SOUND = 'dontstarve/AMB/rain';
/** weather.lua 312 and caveweather.lua 229: StartUmbrellaRainSound's sound. */
export const UMBRELLA_RAIN_SOUND = 'dontstarve/rain/rain_on_umbrella';
export const CAVE_UMBRELLA_RAIN_SOUND = 'dontstarve/cave/cave_rain_on_umbrella';
/** weather.lua 334 and caveweather.lua 251: StartBarrierSound's sound. */
export const BARRIER_SOUND = 'meta2/voidcloth_umbrella/barrier_amb';
const TICK_TIME = 1 / 30;
const MAX_TICKS_PER_FRAME = 10;
/** weather.lua: `splashes_per_tick = 2 * preciprate`. */
const SPLASHES_PER_TICK = 2;
// rain.lua's CreateDiscEmitter(20) reaches far off screen; this tighter area keeps the brief 7-frame
// splashes dense enough to read at the default camera.
const SPLASH_HALF_EXTENT = 10 * WORLD_SCALE;

export interface RainEffectOptions {
  scene: THREE.Scene;
  /** Directory containing `fx/rain.tex`, i.e. `${BASE_URL}dst/data`. */
  dataBaseUrl: string;
  /** Directory containing `raindrop.zip`. */
  animationBaseUrl: string;
  /** The emitter's parent: weather.lua parents the fx to the activated player. */
  getFocus: () => THREE.Vector3;
  camera: THREE.Camera;
  /** weather.lua's `CalculatePrecipitationRate()`; 0 is dry, 1 is the heaviest rain. */
  rate: ReadonlySignal<number>;
  /** _activatedplayer: its rain dome watcher, and its world to search for domes. */
  player: Pick<PrefabInstance, 'TheSim'> & {
    readonly components: { readonly raindomewatcher?: { IsUnderRainDome(): boolean } };
  };
  /** _activatedplayer.replica.inventory. */
  inventory: { EquipHasTag(tag: string): boolean };
  /** The rain on a worn umbrella: the surface's or the caves'. */
  umbrellaSound: SoundEventPath;
}

/** A pooled raindrop fx entity. */
interface Splash {
  readonly instance: PrefabInstance;
  readonly display: PrefabDisplay;
  readonly model: THREE.Group;
  readonly animation: SpriteState;
}

const unitRand = () => Math.random() * 2 - 1;

/**
 * rain.lua + the rain-driving part of weather.lua's OnUpdate: a nonpersistent FX emitter parented to the player,
 * its pooled `raindrop` splashes, the `dontstarve/AMB/rain` ambience whose `intensity` follows the rate, and the rain
 * on a worn umbrella, which quietens it. Under a rain dome no rain falls, and the dome's own sound plays.
 * Rain declares its emitter; the display draws it. The weather state machine itself is not ported; `rate` is its only input.
 */
export class RainEffect {
  private readonly options: RainEffectOptions;
  private readonly stopRate: () => void;
  /** rain.lua: the FX emitter entity; its particles are drawn under the display's model. */
  private readonly emitter = createEmptyEntity('rain');
  private readonly rainfall: Rainfall;
  /** raindrop.lua's assets, declared once for every pooled splash. */
  private readonly sprites: SpriteResources;
  private readonly raindrop: ArchiveSpriteSource;
  private readonly splashes: Splash[] = [];
  private readonly pool: Splash[] = [];
  /** TheWorld's and TheFocalPoint's emitters: both sound at the listener. */
  private readonly SoundEmitter = new SoundEmitter();
  private disposed = false;
  private tickRemainder = 0;
  private splashesPerTick = 0;
  private numSplashesToEmit = 0;
  /** rain.lua: the domes the last splash missed, whose rims get extra splashes for last_domes_ticks more splashes. */
  private last_domes?: PrefabInstance[];
  private last_domes_ticks = 0;
  private readonly splashPoint = new THREE.Vector3();

  constructor(options: RainEffectOptions) {
    this.options = options;
    this.emitter.instance.persists = false;
    this.emitter.instance.addTag('FX');
    this.sprites = new SpriteResources(options.animationBaseUrl);
    // raindrop.lua SetBuild/SetBank("raindrop"); the held one-shot is drawn by the shared batches.
    this.raindrop = this.sprites.archive(
      { animationArchive: 'raindrop.zip', buildArchives: ['raindrop.zip'], bank: 'raindrop' },
      { instancedAnimations: 'all' },
    );
    this.rainfall = new Rainfall({
      root: this.emitter.display.model,
      scene: options.scene,
      dataBaseUrl: options.dataBaseUrl,
      fx: RAIN_FX,
      getFocus: options.getFocus,
      camera: options.camera,
      rate: options.rate,
      getEmits: () => this.getEmits(),
    });
    this.stopRate = createEffect(() => this.setRate(options.rate.get()));
  }

  /** weather.lua OnUpdate: the splash rate follows the precipitation rate. */
  private setRate(rate: number): void {
    this.splashesPerTick = SPLASHES_PER_TICK * rate;
  }

  /** weather.lua OnUpdate, Lua 964-1002 and 1023-1034. */
  private updateSounds(): void {
    let preciprate_sound = this.options.rate.value;
    const underdome = this.options.player.components.raindomewatcher?.IsUnderRainDome() ?? false;
    if (preciprate_sound <= 0) {
      this.StopAmbientRainSound();
      this.StopUmbrellaRainSound();
      // Lua 1030-1034
      if (underdome) {
        this.StartBarrierSound();
      } else {
        this.StopBarrierSound();
      }
      return;
    }
    if (underdome) {
      // Lua 979-982
      this.StopUmbrellaRainSound();
      this.StartBarrierSound();
      preciprate_sound = Math.min(0.1, preciprate_sound * 0.5);
    } else {
      // Not ported (Lua 983-987): shelter under a tree (sheltered) comes next.
      this.StopBarrierSound();
      if (this.options.inventory.EquipHasTag('umbrella')) {
        preciprate_sound -= 0.4;
        this.StartUmbrellaRainSound();
      } else {
        this.StopUmbrellaRainSound();
      }
    }
    if (preciprate_sound > 0) {
      this.StartAmbientRainSound(preciprate_sound);
    } else {
      this.StopAmbientRainSound();
    }
  }

  /** Lua 256-270. Not ported: lunar hail's sound. */
  private StartAmbientRainSound(intensity: number): void {
    if (!this.SoundEmitter.PlayingSound('rain')) {
      this.SoundEmitter.PlaySound(SOUND, 'rain');
    }
    this.SoundEmitter.SetParameter('rain', 'intensity', intensity);
  }
  /** Lua 272-277. */
  private StopAmbientRainSound(): void {
    this.SoundEmitter.KillSound('rain');
  }
  /** Lua 302-322. Not ported: lunar hail's sound and those of a metal umbrella (winona_teleumbrella). */
  private StartUmbrellaRainSound(): void {
    if (!this.SoundEmitter.PlayingSound('umbrellarainsound')) {
      this.SoundEmitter.PlaySound(this.options.umbrellaSound, 'umbrellarainsound');
    }
  }
  /** Lua 324-329. */
  private StopUmbrellaRainSound(): void {
    this.SoundEmitter.KillSound('umbrellarainsound');
  }

  /** Lua 331-336. */
  private StartBarrierSound(): void {
    if (!this.SoundEmitter.PlayingSound('barriersound')) {
      this.SoundEmitter.PlaySound(BARRIER_SOUND, 'barriersound');
    }
  }
  /** Lua 338-343. */
  private StopBarrierSound(): void {
    this.SoundEmitter.KillSound('barriersound');
  }

  /**
   * rain.lua 146-152 and 172-191: the rain that falls. None lands under a dome; from under one, none is drawn between
   * the player and the camera across the width of the domes over it.
   */
  private getEmits(): (landing: THREE.Vector3) => boolean {
    const { player, camera, getFocus } = this.options;
    const under_domes = GetRainDomesAtXZ(player, getFocus());
    // Screen positions in normalized device coordinates, y up as TheSim:GetScreenPos.
    let left_sx = Infinity,
      right_sx = -Infinity,
      bottom_sy: number | undefined;
    if (under_domes.length > 0) {
      const point = new THREE.Vector3();
      bottom_sy = point.copy(getFocus()).project(camera).y;
      const right_vec = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      for (const v of under_domes) {
        const r = 16 * WORLD_SCALE;
        right_sx = Math.max(right_sx, point.copy(v.getPosition()).addScaledVector(right_vec, r).project(camera).x);
        left_sx = Math.min(left_sx, point.copy(v.getPosition()).addScaledVector(right_vec, -r).project(camera).x);
      }
    }
    return landing => {
      if (IsUnderRainDomeAtXZ(player, landing)) {
        return false;
      }
      if (bottom_sy !== undefined) {
        const { x, y } = landing.project(camera);
        return !(y < bottom_sy && x > left_sx && x < right_sx);
      }
      return true;
    };
  }

  /** rain.lua's `SpawnRaindropAtXZ`, reusing pooled instances like `GetPooledFx`. */
  private spawnRaindrop(x: number, z: number): void {
    let splash = this.pool.pop();
    if (!splash) {
      const { instance, display } = createArchiveEntity(
        'raindrop',
        this.raindrop,
        { name: 'anim', held: true, billboard: true },
        'raindrop',
      );
      instance.persists = false;
      instance.addTag('FX');
      splash = { instance, display, model: display.model, animation: instance.sprite };
    }
    splash.instance.setPosition(x, 0, z);
    if (!splash.model.parent) {
      this.options.scene.add(splash.model);
    }
    this.splashes.push(splash);
    const shown = splash;
    splash.animation.playOnce('anim', () => this.recycle(shown));
  }

  /** raindrop.lua OnAnimOver: leave the scene and wait in the pool. */
  private recycle(splash: Splash): void {
    const index = this.splashes.indexOf(splash);
    if (index < 0) {
      return;
    }
    this.splashes.splice(index, 1);
    splash.model.removeFromParent();
    if (this.disposed) {
      this.release(splash);
    } else {
      this.pool.push(splash);
    }
  }

  private release({ instance, display }: Splash): void {
    instance.remove();
    display.dispose();
  }

  /** rain.lua 211-243: two extra splashes on the rim of each dome that lately kept one off. */
  private spawnDomeRaindrops(): void {
    if (this.last_domes === undefined) {
      return;
    }
    this.last_domes = this.last_domes.filter(dome => (dome.components.raindome?.radius ?? 0) > 0 && dome.isValid());
    const point = this.splashPoint;
    for (const dome of this.last_domes) {
      const r = dome.components.raindome!.radius;
      const centre = dome.getPosition();
      let theta = Math.random() * 2 * Math.PI;
      for (let i = 1; i <= 2; i++) {
        if (i > 1) {
          theta += Math.PI * (0.5 + Math.random());
        }
        point.set(centre.x + Math.cos(theta) * r, 0, centre.z - Math.sin(theta) * r);
        if (!IsUnderRainDomeAtXZ(this.options.player, point)) {
          this.spawnRaindrop(point.x, point.z);
        }
      }
    }
    if (this.last_domes.length > 0 && this.last_domes_ticks > 1) {
      this.last_domes_ticks -= 1;
    } else {
      this.last_domes = undefined;
      this.last_domes_ticks = 0;
    }
  }

  /** The splash half of rain.lua's 30 Hz `updateFunc`; ClearPoolEnts once the rain stops. */
  private tick(): void {
    const { x, z } = this.options.getFocus();
    while (this.numSplashesToEmit > 0) {
      const point = this.splashPoint.set(x + SPLASH_HALF_EXTENT * unitRand(), 0, z + SPLASH_HALF_EXTENT * unitRand());
      // rain.lua 203-209
      const domes = GetRainDomesAtXZ(this.options.player, point);
      if (domes.length > 0) {
        this.last_domes = domes;
        this.last_domes_ticks = 30;
      } else {
        this.spawnRaindrop(point.x, point.z);
      }
      this.spawnDomeRaindrops();
      this.numSplashesToEmit -= 1;
    }
    if (this.splashesPerTick > 0) {
      this.numSplashesToEmit += this.splashesPerTick;
    } else {
      for (const splash of this.pool.splice(0)) {
        this.release(splash);
      }
    }
  }

  /** Advance by `dt` game seconds; `cameraQuaternion` orients the billboards. */
  update(dt: number, cameraQuaternion: THREE.Quaternion): void {
    if (this.disposed || !Number.isFinite(dt) || dt <= 0) {
      return;
    }
    this.updateSounds();
    this.tickRemainder = Math.min(this.tickRemainder + dt, TICK_TIME * MAX_TICKS_PER_FRAME);
    while (this.tickRemainder >= TICK_TIME) {
      this.tickRemainder -= TICK_TIME;
      this.tick();
    }
    this.rainfall.update(dt, cameraQuaternion);
    for (const splash of [...this.splashes]) {
      splash.display.update(dt);
    }
  }

  /** Active splashes, so the shared renderer sorts them with other foot-sorted billboards. */
  get renderEntities() {
    return this.splashes.map(({ model }) => ({ object: model, footPosition: model.position, cameraDepth: 0 }));
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.stopRate();
    this.SoundEmitter.KillAllSounds();
    this.rainfall.dispose();
    this.emitter.instance.remove();
    this.emitter.display.dispose();
    for (const splash of [...this.splashes, ...this.pool]) {
      this.release(splash);
    }
    this.splashes.length = 0;
    this.pool.length = 0;
    this.sprites.dispose();
  }
}
