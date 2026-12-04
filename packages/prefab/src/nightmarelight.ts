import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import type { GetWatchWorldContent, WorldContentSignal, WorldNightmarePhase } from '@dontstarve-web/signals';
import { ChildSpawner, type ChildSpawnerChild } from '../../componets/src/childspawner';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { Inspectable } from '../../componets/src/inspectable';
import { RoseInspectable } from '../../componets/src/pandoraschestSignatures';
import { SanityAura } from '../../componets/src/sanityaura';
import { addComponent } from './components';
import { fade_to, type FadingLight, type FadingLightSettings } from './fadingLight';
import { spawnNightmareFx } from './nightmarelightfx';
import { followNightmarePhase, returnNightmares, spawnNightmares } from './nightmarePhase';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import type { SoundEmitter } from './soundEmitter';
import { MakeObstaclePhysics } from './standardcomponents';

export const NIGHTMARELIGHT_ID = 'nightmarelight' as const;
export const NIGHTMARELIGHT_ARCHIVES = ['rock_light.zip', 'rock_light_fx.zip'];
/** TUNING.NIGHTMARELIGHT_*; RELEASE_TIME is seg_time. */
const RELEASE_TIME = 30;
const REGEN_TIME = 5;
const MINCHILDREN = 1;
export const NIGHTMARELIGHT_MAXCHILDREN = 2;
/** TUNING.SANITY_SMALL / SANITY_MED. */
const SANITY_SMALL = 10;
const SANITY_MED = 15;
const LIGHT: FadingLightSettings = { onFrames: 15, offFrames: 30, colour: [1, 1, 1] };

export interface NightmareLightWorld {
  readonly scheduler: GameTimeScheduler;
  /** Standalone contexts without world content have no nightmare phase. */
  readonly getWatchWorldContent?: GetWatchWorldContent;
}

export class NightmareLightInstance extends PrefabInstance implements FadingLight {
  declare readonly components: PrefabInstance['components'] & {
    sanityaura: SanityAura;
    childspawner: ChildSpawner<NightmareLightInstance, ChildSpawnerChild<NightmareLightInstance>>;
    inspectable: Inspectable;
    roseinspectable: RoseInspectable;
  };
  readonly lightSettings = LIGHT;
  _lightframe = LIGHT.offFrames;
  _lightradius0 = 0;
  _lightradius1 = 0;
  _lightmaxframe = LIGHT.offFrames;
  _lighttask?: EntityTask;
  /** inst._phasetask: the delayed ShowPhaseState. */
  _phasetask?: EntityTask;
  /** TheWorld.state.nightmarephase. */
  _nightmarephase?: WorldContentSignal<WorldNightmarePhase>;
  /** inst.fx: the nightmarelightfx child. */
  declare fx: PrefabInstance;
  declare SoundEmitter: SoundEmitter;
}

/** The clip on inst and inst.fx, then the one pushed after it. */
function play(inst: NightmareLightInstance, anim: string, next?: string): void {
  for (const { AnimState } of [inst, inst.fx]) {
    AnimState.PlayAnimation(anim);
    if (next) {
      AnimState.PushAnimation(next, false);
    }
  }
}

function loop(inst: NightmareLightInstance, name: 'warnLP' | 'nightmareLP'): void {
  if (!inst.IsAsleep() && !inst.SoundEmitter.PlayingSound(name)) {
    inst.SoundEmitter.PlaySound(
      name === 'warnLP' ? 'dontstarve/cave/nightmare_spawner_warning_LP' : 'dontstarve/cave/nightmare_spawner_open_LP',
      name,
    );
  }
}

type PhaseState = (inst: NightmareLightInstance, instant: boolean) => void;
const calm: PhaseState = (inst, instant) => {
  inst.SoundEmitter.KillSound('warnLP');
  inst.SoundEmitter.KillSound('nightmareLP');
  inst.components.sanityaura.aura = 0;
  fade_to(inst, 0, instant);
  if (instant) {
    play(inst, 'idle_closed');
  } else {
    play(inst, 'close_2', 'idle_closed');
    inst.SoundEmitter.PlaySound('dontstarve/cave/nightmare_spawner_close');
  }
  returnNightmares(inst);
};
const states: Readonly<Record<WorldNightmarePhase, PhaseState>> = {
  none: calm,
  calm,
  warn: (inst, instant) => {
    inst.SoundEmitter.KillSound('nightmareLP');
    loop(inst, 'warnLP');
    inst.components.sanityaura.aura = -SANITY_SMALL;
    fade_to(inst, 3, instant);
    play(inst, 'open_1');
    if (!instant) {
      inst.SoundEmitter.PlaySound('dontstarve/cave/nightmare_spawner_open_warning');
    }
  },
  wild: (inst, instant) => {
    inst.SoundEmitter.KillSound('warnLP');
    loop(inst, 'nightmareLP');
    inst.components.sanityaura.aura = -SANITY_MED;
    fade_to(inst, 6, instant);
    if (instant) {
      play(inst, 'idle_open');
    } else {
      play(inst, 'open_2', 'idle_open');
      inst.SoundEmitter.PlaySound('dontstarve/cave/nightmare_spawner_open');
    }
    spawnNightmares(inst);
  },
  dawn: (inst, instant) => {
    inst.SoundEmitter.KillSound('warnLP');
    loop(inst, 'nightmareLP');
    inst.components.sanityaura.aura = -SANITY_SMALL;
    fade_to(inst, 3, instant);
    play(inst, 'close_1');
    if (!instant) {
      inst.SoundEmitter.PlaySound('dontstarve/cave/nightmare_spawner_open');
    }
    spawnNightmares(inst);
  },
};

function ShowPhaseState(inst: NightmareLightInstance, phase: WorldNightmarePhase, instant: boolean): void {
  inst._phasetask = undefined;
  states[phase](inst, instant);
}

function OnNightmarePhaseChanged(inst: NightmareLightInstance, phase: WorldNightmarePhase, instant: boolean): void {
  inst._phasetask?.Cancel();
  if (instant || inst.IsAsleep()) {
    ShowPhaseState(inst, phase, true);
  } else {
    inst._phasetask = inst.DoTaskInTime(Math.random() * 2, () => ShowPhaseState(inst, phase, false));
  }
}

function OnEntitySleep(inst: NightmareLightInstance): void {
  if (inst._phasetask) {
    inst._phasetask.Cancel();
    ShowPhaseState(inst, inst._nightmarephase?.value ?? 'none', true);
  }
  inst.SoundEmitter.KillSound('warnLP');
  inst.SoundEmitter.KillSound('nightmareLP');
}

/** The source tests PlayingSound("nigtmareLP"), a misspelling that is never playing, so the open loop always restarts. */
function OnEntityWake(inst: NightmareLightInstance): void {
  const phase = inst._nightmarephase?.value;
  if (phase === 'warn') {
    loop(inst, 'warnLP');
  } else if (phase === 'wild' || phase === 'dawn') {
    inst.SoundEmitter.PlaySound('dontstarve/cave/nightmare_spawner_open_LP', 'nightmareLP');
  }
}

/** Not ported: childspawner's SetRareChild and the WorldSettings_ChildSpawner_* external timers. */
function fn(world: NightmareLightWorld, sprites: SpriteResources): NightmareLightInstance {
  const inst = new NightmareLightInstance(
    NIGHTMARELIGHT_ID,
    new SpriteState({ name: 'idle_closed', held: true, billboard: true }),
  );
  inst.BindScheduler(world.scheduler);
  inst.AddSoundEmitter();
  // SetFinalOffset(1): on top of spawned .fx
  inst.sprite.setDepthOffset(true);
  inst.addTag('blocker');
  inst.fx = spawnNightmareFx('nightmarelightfx', 'rock_light_fx', inst, sprites);
  addComponent(inst, 'sanityaura', SanityAura);
  const childspawner = addComponent(
    inst,
    'childspawner',
    ChildSpawner<NightmareLightInstance, ChildSpawnerChild<NightmareLightInstance>>,
    world.scheduler,
  );
  childspawner.SetRegenPeriod(REGEN_TIME);
  childspawner.SetSpawnPeriod(RELEASE_TIME);
  childspawner.SetMaxChildren(MINCHILDREN + Math.floor(Math.random() * (NIGHTMARELIGHT_MAXCHILDREN - MINCHILDREN + 1)));
  childspawner.childname = 'crawlingnightmare';
  addComponent(inst, 'inspectable', Inspectable);
  inst._nightmarephase = followNightmarePhase(inst, world.getWatchWorldContent, OnNightmarePhaseChanged);
  OnNightmarePhaseChanged(inst, inst._nightmarephase?.value ?? 'none', true);
  inst.OnEntityWake = OnEntityWake;
  inst.OnEntitySleep = OnEntitySleep;
  // MakeRoseTarget_CreateFuel_IncreasedHorror.
  addComponent(inst, 'roseinspectable', RoseInspectable);
  return inst;
}

/** The Prefab nightmarelight.lua returns. */
export function nightmareLightPrefabs(
  world: NightmareLightWorld,
): Readonly<Record<typeof NIGHTMARELIGHT_ID, PrefabEntityDefinition<NightmareLightInstance>>> {
  return {
    [NIGHTMARELIGHT_ID]: {
      fn: (_position, sprites) => fn(world, sprites),
      assets: { animationArchive: 'rock_light.zip', buildArchives: ['rock_light.zip'], bank: 'rock_light' },
      physics: { make: MakeObstaclePhysics, radius: 1 },
      minimapIcon: 'nightmarelight.png',
    },
  };
}

export const nightmareLightRegistration = {
  create: nightmareLightPrefabs,
  families: { nightmareLights: definePrefabIds([NIGHTMARELIGHT_ID], true) },
};
