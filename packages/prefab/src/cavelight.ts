import {
  createEffect,
  createMemo,
  WorldContentKey,
  type GetWatchWorldContent,
  type WorldContentSignal,
  type WorldMoonState,
  type WorldPhase,
} from '@dontstarve-web/signals';
import { SpriteState } from '@dontstarve-web/display';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { definePrefabIds } from './prefabRegistration';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';

export const CAVELIGHT_IDS = ['cavelight', 'cavelight_small', 'cavelight_tiny', 'cavelight_atrium'] as const;
export type CavelightId = (typeof CAVELIGHT_IDS)[number];

export interface CavelightWorld {
  readonly getWatchWorldContent?: GetWatchWorldContent;
}

type Rgb = [number, number, number];
/** One row of light_params: the radius is in DST units, `time` the seconds the fade to the row takes. */
export interface LightParams {
  radius: number;
  intensity: number;
  falloff: number;
  colour: Rgb;
  time: number;
  tint: Rgb;
}

/** Lua 56-60: each row's tint is half its colour. The ids index light_phases for the net variable; here the name does. */
export function lightParams({ colour, ...params }: Omit<LightParams, 'tint'>): Readonly<LightParams> {
  return { ...params, colour, tint: [colour[0] * 0.5, colour[1] * 0.5, colour[2] * 0.5] };
}

const light_params = {
  day: lightParams({
    radius: 5,
    intensity: 0.85,
    falloff: 0.3,
    colour: [180 / 255, 195 / 255, 150 / 255],
    time: 2,
  }),
  dusk: lightParams({
    radius: 5,
    intensity: 0.6,
    falloff: 0.6,
    colour: [91 / 255, 164 / 255, 255 / 255],
    time: 4,
  }),
  night: lightParams({ radius: 0, intensity: 0, falloff: 1, colour: [0, 0, 0], time: 6 }),
  fullmoon: lightParams({
    radius: 5,
    intensity: 0.6,
    falloff: 0.6,
    colour: [131 / 255, 194 / 255, 255 / 255],
    time: 4,
  }),
};

/** The fields cavelight.lua's and cavelightmoon.lua's common_fn set on inst. */
export class CavelightInstance extends PrefabInstance {
  declare widthscale: number;
  declare _endlight: Readonly<LightParams>;
  declare _startlight: LightParams;
  declare _currentlight: LightParams;
  /** inst._lightphase (net_tinybyte): the name of the row the light shows or fades to. */
  declare _lightphase: string;
  _lighttask?: EntityTask;
  /** TheWorld.state's cavephase and moonphase. */
  _cavephase?: WorldContentSignal<WorldPhase>;
  _moon?: WorldContentSignal<WorldMoonState>;
}

// Not ported (Lua 6-12): the looping forest_spot ambience.
// export function OnEntityWake(inst: CavelightInstance): void {
//   // Lua 7: inst.SoundEmitter:PlaySound("dontstarve/AMB/caves/forest_spot", "loop")
// }
// export function OnEntitySleep(inst: CavelightInstance): void {
//   // Lua 11: inst.SoundEmitter:KillSound("loop")
// }

/** Lua 62-77. */
export function pushparams(inst: CavelightInstance, params: Readonly<LightParams>): void {
  inst.AnimState.OverrideMultColour(...params.tint, 1);
  if (params.intensity > 0) {
    inst.light.set({
      radius: dstUnitsToWorld(params.radius * inst.widthscale),
      intensity: params.intensity,
      falloff: params.falloff,
      colour: [...params.colour],
    });
    inst.Show();
  } else {
    inst.light.set(null);
    inst.Hide();
  }
}

/** Lua 80-89: copyparams(dest, src) into a fresh table. */
export function copyparams(src: Readonly<LightParams>): LightParams {
  return { ...src, colour: [...src.colour], tint: [...src.tint] };
}

/** Lua 91-99: every field, `time` included, from pstart to pend. */
export function lerpparams(pstart: Readonly<LightParams>, pend: Readonly<LightParams>, lerpk: number): LightParams {
  const lerp = (from: number, to: number) => from * (1 - lerpk) + to * lerpk;
  const lerpcolour = (from: Rgb, to: Rgb): Rgb => [lerp(from[0], to[0]), lerp(from[1], to[1]), lerp(from[2], to[2])];
  return {
    radius: lerp(pstart.radius, pend.radius),
    intensity: lerp(pstart.intensity, pend.intensity),
    falloff: lerp(pstart.falloff, pend.falloff),
    colour: lerpcolour(pstart.colour, pend.colour),
    time: lerp(pstart.time, pend.time),
    tint: lerpcolour(pstart.tint, pend.tint),
  };
}

/** Lua 101-110. */
export function OnUpdateLight(inst: CavelightInstance, dt: number): void {
  inst._currentlight.time = inst._currentlight.time + dt;
  if (inst._currentlight.time >= inst._endlight.time) {
    inst._currentlight.time = inst._endlight.time;
    inst._lighttask!.Cancel();
    inst._lighttask = undefined;
  }
  inst._currentlight = lerpparams(
    inst._startlight,
    inst._endlight,
    inst._endlight.time > 0 ? inst._currentlight.time / inst._endlight.time : 1,
  );
  pushparams(inst, inst._currentlight);
}

/** Lua 117-123, which cavelightmoon.lua 129-135 repeats: fade from the light shown now to `params`. */
export function fadeto(inst: CavelightInstance, params: Readonly<LightParams> | undefined): void {
  if (params !== undefined && params !== inst._endlight) {
    inst._startlight = copyparams(inst._currentlight);
    inst._currentlight.time = 0;
    inst._startlight.time = 0;
    inst._endlight = params;
    if (inst._lighttask === undefined) {
      inst._lighttask = inst.DoPeriodicTask(FRAMES, () => OnUpdateLight(inst, FRAMES));
    }
  }
}

/** Lua 176-184, which cavelightmoon.lua 180-188 repeats: show `params` at once. */
export function showlight(inst: CavelightInstance, params: Readonly<LightParams> | undefined): void {
  if (params !== undefined && params !== inst._endlight) {
    inst._currentlight = copyparams(params);
    inst._endlight = params;
    if (inst._lighttask !== undefined) {
      inst._lighttask.Cancel();
      inst._lighttask = undefined;
    }
    pushparams(inst, inst._currentlight);
  }
}

/** inst:WatchWorldState(var, fn): `fn` runs when the value changes, until the entity is removed. */
export function WatchLightState<T>(inst: CavelightInstance, read: () => T, fn: (value: T) => void): void {
  const state = createMemo(read);
  let last = state.value;
  const stop = createEffect(() => {
    const value = state.get();
    if (value !== last) {
      last = value;
      fn(value);
    }
  });
  inst.onRemove(() => {
    stop();
    state.dispose();
  });
}

/** Lua 112-126. */
function OnLightPhaseDirty(inst: CavelightInstance): void {
  fadeto(inst, light_params[inst._lightphase as keyof typeof light_params]);
}

// Not ported (Lua 128-135): the hideout component, whose bats leave by day.
// function OnSpawnTask(inst: CavelightInstance, cavephase: WorldPhase): void {
//   // Lua 129: inst._spawntask = nil
//   // Lua 131: inst.components.hideout:StartSpawning()
//   // Lua 133: inst.components.hideout:StopSpawning()
// }

/** light_params' row for TheWorld.state: a full moon lights the night. */
function phasename(inst: CavelightInstance, cavephase: WorldPhase): keyof typeof light_params {
  return cavephase === 'night' && inst._moon?.value.phase === 'full' ? 'fullmoon' : cavephase;
}

/** Lua 137-147. */
function OnCavePhase(inst: CavelightInstance, cavephase: WorldPhase): void {
  inst._lightphase = phasename(inst, cavephase);
  OnLightPhaseDirty(inst);
  // Not ported (Lua 142-145): hideout.
  //   if inst._spawntask ~= nil then inst._spawntask:Cancel() end
  //   inst._spawntask = inst:DoTaskInTime(params.time, OnSpawnTask, cavephase)
}

// Not ported (Lua 149-155): nothing pushes charliecutscene yet.
// function OnCharlieCutscene(inst: CavelightInstance, isstart: boolean): void {
//   // Lua 151: OnCavePhase(inst, "day")
//   // Lua 153: OnCavePhase(inst, TheWorld.state.cavephase)
// }

/** Lua 157-186. */
function OnInit(inst: CavelightInstance): void {
  const cavephase = inst._cavephase;
  if (cavephase) {
    WatchLightState(
      inst,
      () => cavephase.get(),
      phase => OnCavePhase(inst, phase),
    );
    inst._lightphase = phasename(inst, cavephase.value);
  }
  // Not ported (Lua 164-168): hideout.
  //   if inst._lightphase:value() == light_params.day.id then inst.components.hideout:StartSpawning()
  //   else inst.components.hideout:StopSpawning() end
  showlight(inst, light_params[inst._lightphase as keyof typeof light_params]);
}

// Not ported (Lua 188-190): hideout.
// function onspawned(inst: CavelightInstance, child: PrefabInstance): void {
//   // Lua 189: child:PushEvent("fly_back")
// }

/** The entity both files' common_fn start from: the light shaft's art, its light and the world state it follows. */
export function CreateCavelight(
  prefab: string,
  world: CavelightWorld,
  widthscale: number,
  endlight: Readonly<LightParams>,
): CavelightInstance {
  const inst = new CavelightInstance(prefab, new SpriteState({ name: '', none: true, billboard: true }));
  inst.AnimState.PlayAnimation('idle_loop', false);
  inst.BindWorld({ getWatchWorldContent: world.getWatchWorldContent });
  inst.sprite.setLightOverride(1);
  // Art is made small coz of flash weirdness, the giant stage was exporting strangely.
  inst.setScale(2 * widthscale, 2, 2 * widthscale);
  inst._cavephase = world.getWatchWorldContent?.(WorldContentKey.Cycle, stop => inst.onRemove(stop));
  inst._moon = world.getWatchWorldContent?.(WorldContentKey.Moon, stop => inst.onRemove(stop));
  inst.widthscale = widthscale;
  inst._endlight = endlight;
  inst._startlight = copyparams(inst._endlight);
  inst._currentlight = copyparams(inst._endlight);
  pushparams(inst, inst._currentlight);
  return inst;
}

/** Lua 192-247. */
function common_fn(prefab: CavelightId, world: CavelightWorld, widthscale: number): CavelightInstance {
  const inst = CreateCavelight(prefab, world, widthscale, light_params.day);
  inst.addTag('NOCLICK');
  inst.addTag('FX');
  inst.addTag('daylight');
  inst.addTag('sinkhole');
  inst.addTag('batdestination');
  inst._lightphase = 'day';
  inst.DoTaskInTime(0, OnInit);
  // Not ported (Lua 236-241): the hideout component.
  //   inst._spawntask = nil
  //   inst:AddComponent("hideout")
  //   inst.components.hideout:SetSpawnPeriod(5,4)
  //   inst.components.hideout:SetSpawnedFn(onspawned)
  //   inst.components.hideout:StopSpawning()
  // Not ported (Lua 243-244): the forest_spot ambience.
  //   inst.OnEntitySleep = OnEntitySleep
  //   inst.OnEntityWake = OnEntityWake
  return inst;
}

const normalfn = (world: CavelightWorld) => common_fn('cavelight', world, 1);
const smallfn = (world: CavelightWorld) => common_fn('cavelight_small', world, 0.5);
const tinyfn = (world: CavelightWorld) => common_fn('cavelight_tiny', world, 0.2);
/** Lua 261-269. Not ported (Lua 265): inst:ListenForEvent("charliecutscene", ..., TheWorld). */
const atriumfn = (world: CavelightWorld) => common_fn('cavelight_atrium', world, 0.6);

/** SetBank("cavelight"), SetBuild("cave_exit_lightsource"); NOCLICK keeps the mouse off it. */
export function cavelightDefinition(fn: () => CavelightInstance): PrefabEntityDefinition<CavelightInstance> {
  return {
    fn,
    assets: {
      animationArchive: 'cave_exit_lightsource.zip',
      buildArchives: ['cave_exit_lightsource.zip'],
      bank: 'cavelight',
    },
    // pushparams tints the shaft.
    assetOptions: { colour: [1, 1, 1] },
    targetable: false,
  };
}

/** The Prefabs cavelight.lua returns. None saves anything the project keeps. */
export function cavelightPrefabs(
  world: CavelightWorld,
): Readonly<Record<CavelightId, PrefabEntityDefinition<CavelightInstance>>> {
  return {
    cavelight: cavelightDefinition(() => normalfn(world)),
    cavelight_small: cavelightDefinition(() => smallfn(world)),
    cavelight_tiny: cavelightDefinition(() => tinyfn(world)),
    cavelight_atrium: cavelightDefinition(() => atriumfn(world)),
  };
}

export const cavelightRegistration = {
  create: cavelightPrefabs,
  families: { cavelights: definePrefabIds(CAVELIGHT_IDS, true) },
};
