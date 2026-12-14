import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import type { GetWatchWorldContent, WorldContentSignal, WorldNightmarePhase } from '@dontstarve-web/signals';
import { ChildSpawner } from '../../componets/src/childspawner';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { LootDropper } from '../../componets/src/lootdropper';
import { Workable } from '../../componets/src/workable';
import { addComponent } from './components';
import { fade_to, type FadingLight, type FadingLightSettings } from './fadingLight';
import { spawnNightmareFx } from './nightmarelightfx';
import { followNightmarePhase, returnNightmares, spawnNightmares, type NightmareChild } from './nightmarePhase';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import type { SoundEmitter } from './soundEmitter';
import { ChangeToObstaclePhysics, MakeObstaclePhysics, RemovePhysicsColliders } from './standardcomponents';

export const FISSURE_ID = 'fissure' as const;
export const FISSURE_LOWER_ID = 'fissure_lower' as const;
export type FissureId = typeof FISSURE_ID | typeof FISSURE_LOWER_ID;
/** TUNING.NIGHTMAREFISSURE_*; RELEASE_TIME is seg_time. */
const RELEASE_TIME = 30;
const REGEN_TIME = 5;
export const NIGHTMAREFISSURE_MAXCHILDREN = 1;
export const FISSURE_DREADSTONE_WORK = 6;

/** The Make(name, build, lightcolour, fxname) calls; fissure_grottowar and its masterinit are not ported. */
const FISSURES = {
  [FISSURE_ID]: {
    build: 'nightmare_crack_upper',
    light: { onFrames: 15, offFrames: 10, colour: [239 / 255, 194 / 255, 194 / 255] },
    fx: 'upper_nightmarefissurefx',
  },
  [FISSURE_LOWER_ID]: {
    build: 'nightmare_crack_ruins',
    light: { onFrames: 15, offFrames: 10, colour: [1, 1, 1] },
    fx: 'nightmarefissurefx',
  },
} as const satisfies Record<FissureId, { build: string; light: FadingLightSettings; fx: string }>;
export const FISSURE_IDS = Object.keys(FISSURES) as FissureId[];
export const FISSURE_ARCHIVES = Object.values(FISSURES).flatMap(({ build }) => [`${build}.zip`, `${build}_fx.zip`]);

export interface FissureWorld {
  readonly scheduler: GameTimeScheduler;
  /** Standalone contexts without world content have no nightmare phase. */
  readonly getWatchWorldContent?: GetWatchWorldContent;
}

export class FissureInstance extends PrefabInstance implements FadingLight {
  declare readonly components: PrefabInstance['components'] & {
    childspawner: ChildSpawner<FissureInstance, NightmareChild<FissureInstance>>;
    lootdropper: LootDropper;
    workable: Workable;
  };
  readonly lightSettings: FadingLightSettings;
  _lightframe: number;
  _lightradius0 = 0;
  _lightradius1 = 0;
  _lightmaxframe: number;
  _lighttask?: EntityTask;
  /** inst._phasetask: the delayed ShowPhaseState. */
  _phasetask?: EntityTask;
  /** inst._oldfissurestate: the phase last shown. */
  _oldfissurestate?: WorldNightmarePhase;
  /** TheWorld.state.nightmarephase. */
  _nightmarephase?: WorldContentSignal<WorldNightmarePhase>;
  /** inst.fx: the fxname child. */
  declare fx: PrefabInstance;
  declare SoundEmitter: SoundEmitter;

  constructor(name: FissureId) {
    super(name, new SpriteState({ name: 'idle_closed', held: true, billboard: true }));
    this.lightSettings = FISSURES[name].light;
    this._lightframe = this._lightmaxframe = this.lightSettings.offFrames;
  }
}

/** The clip on inst and inst.fx, then the one pushed after it. */
function play(inst: FissureInstance, anim: string, next?: string): void {
  for (const { AnimState } of [inst, inst.fx]) {
    AnimState.PlayAnimation(anim);
    if (next) {
      AnimState.PushAnimation(next, false);
    }
  }
}

/** What warn, wild and dawn start with: the loop, the collider and the light. */
function open(inst: FissureInstance, radius: number, instant: boolean): void {
  if (!inst.IsAsleep() && !inst.SoundEmitter.PlayingSound('loop')) {
    inst.SoundEmitter.PlaySound('dontstarve/cave/nightmare_fissure_open_LP', 'loop');
  }
  ChangeToObstaclePhysics(inst);
  fade_to(inst, radius, instant);
}

type PhaseState = (inst: FissureInstance, instant: boolean) => void;
const calm: PhaseState = (inst, instant) => {
  inst.SoundEmitter.KillSound('loop');
  RemovePhysicsColliders(inst);
  fade_to(inst, 0, instant);
  if (instant) {
    play(inst, 'idle_closed');
  } else {
    play(inst, 'close_2', 'idle_closed');
    inst.SoundEmitter.PlaySound('dontstarve/cave/nightmare_fissure_open_warning');
  }
  returnNightmares(inst);
};
const states: Readonly<Record<WorldNightmarePhase, PhaseState>> = {
  none: calm,
  calm,
  warn: (inst, instant) => {
    open(inst, 2, instant);
    play(inst, 'open_1');
    if (!instant) {
      inst.SoundEmitter.PlaySound('dontstarve/cave/nightmare_fissure_open_warning');
    }
  },
  wild: (inst, instant) => {
    open(inst, 5, instant);
    if (instant) {
      play(inst, 'idle_open');
    } else {
      play(inst, 'open_2', 'idle_open');
      inst.SoundEmitter.PlaySound('dontstarve/cave/nightmare_fissure_open');
    }
    spawnNightmares(inst);
  },
  dawn: (inst, instant) => {
    open(inst, 2, instant);
    play(inst, 'close_1');
    if (!instant) {
      inst.SoundEmitter.PlaySound('dontstarve/cave/nightmare_fissure_open');
    }
    spawnNightmares(inst);
  },
};

function ShowPhaseState(inst: FissureInstance, phase: WorldNightmarePhase, instant: boolean): void {
  inst._phasetask = undefined;
  states[phase](inst, instant);
  inst._oldfissurestate = phase;
}

function OnNightmarePhaseChanged(inst: FissureInstance, phase: WorldNightmarePhase, instant: boolean): void {
  inst._phasetask?.Cancel();
  if (instant || inst.IsAsleep()) {
    ShowPhaseState(inst, phase, true);
  } else {
    inst._phasetask = inst.DoTaskInTime(Math.random() * 2, () => ShowPhaseState(inst, phase, false));
  }
}

function OnEntitySleep(inst: FissureInstance): void {
  inst.SoundEmitter.KillSound('loop');
  if (inst._phasetask) {
    inst._phasetask.Cancel();
    ShowPhaseState(inst, inst._nightmarephase?.value ?? 'none', true);
  }
}

/** TheWorld.state.isnightmarecalm is false in a world without a nightmare clock too, so a fissure there hums, as in Lua. */
function OnEntityWake(inst: FissureInstance): void {
  if (inst._nightmarephase?.value !== 'calm' && !inst.SoundEmitter.PlayingSound('loop')) {
    inst.SoundEmitter.PlaySound('dontstarve/cave/nightmare_fissure_open_LP', 'loop');
  }
}

/**
 * Make's fn. Not ported: what shadowthrallmanager drives (the controlled state, the dreadstone stack and its mining, temp
 * fissures), childspawner's SetRareChild and the WorldSettings_ChildSpawner_* calls (worldsettingsutil.ts): their save parser in src/prefabDefinitions.ts keeps neither the worldsettingstimer record nor the childspawner's spawning / regening / timetonext* fields, so the timers would not survive a save.
 */
function fn(name: FissureId, world: FissureWorld, sprites: SpriteResources): FissureInstance {
  const { build, fx } = FISSURES[name];
  const inst = new FissureInstance(name);
  inst.BindScheduler(world.scheduler);
  inst.AddSoundEmitter();
  // MakeObstaclePhysics(inst, 1) and RemovePhysicsColliders(inst): MakeFissurePhysics.
  inst.addTag('blocker');
  // SetFinalOffset(1): on top of spawned .fx
  inst.sprite.setDepthOffset(true);
  inst.addTag('okayforarena');
  inst.fx = spawnNightmareFx(fx, `${build}_fx`, inst, sprites);
  const childspawner = addComponent(
    inst,
    'childspawner',
    ChildSpawner<FissureInstance, NightmareChild<FissureInstance>>,
    world.scheduler,
  );
  childspawner.SetRegenPeriod(REGEN_TIME);
  childspawner.SetSpawnPeriod(RELEASE_TIME);
  childspawner.SetMaxChildren(NIGHTMAREFISSURE_MAXCHILDREN);
  childspawner.childname = 'crawlingnightmare';
  addComponent(inst, 'lootdropper', LootDropper, () => undefined);
  const workable = addComponent(inst, 'workable', Workable);
  workable.SetWorkAction('MINE');
  workable.SetMaxWork(FISSURE_DREADSTONE_WORK);
  workable.SetWorkLeft(FISSURE_DREADSTONE_WORK);
  workable.SetRequiresToughWork(true);
  workable.SetWorkable(false);
  workable.savestate = true;
  inst._nightmarephase = followNightmarePhase(inst, world.getWatchWorldContent, OnNightmarePhaseChanged);
  OnNightmarePhaseChanged(inst, inst._nightmarephase?.value ?? 'none', true);
  inst.OnEntityWake = OnEntityWake;
  inst.OnEntitySleep = OnEntitySleep;
  return inst;
}

/** The manager makes the collider after fn, so it starts in the state of the phase fn showed. */
function MakeFissurePhysics(inst: FissureInstance, radius: number): void {
  MakeObstaclePhysics(inst, radius);
  if (inst._oldfissurestate === 'calm' || inst._oldfissurestate === 'none') {
    RemovePhysicsColliders(inst);
  }
}

/** The fissure and fissure_lower Prefabs nightmarefissure.lua returns. */
export function fissurePrefabs(
  world: FissureWorld,
): Readonly<Record<FissureId, PrefabEntityDefinition<FissureInstance>>> {
  const define = (name: FissureId): PrefabEntityDefinition<FissureInstance> => {
    const { build } = FISSURES[name];
    return {
      fn: (_position, sprites) => fn(name, world, sprites),
      assets: { animationArchive: `${build}.zip`, buildArchives: [`${build}.zip`], bank: build },
      physics: { make: MakeFissurePhysics, radius: 1 },
    };
  };
  return { [FISSURE_ID]: define(FISSURE_ID), [FISSURE_LOWER_ID]: define(FISSURE_LOWER_ID) };
}

export const fissureRegistration = {
  create: fissurePrefabs,
  families: { fissures: definePrefabIds(FISSURE_IDS, true) },
};
