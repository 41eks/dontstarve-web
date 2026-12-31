import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import type { WorldContentSignal, WorldNightmarePhase } from '@dontstarve-web/signals';
import { ChildSpawner, type ChildSpawnerTimerName } from '../../componets/src/childspawner';
import { Inspectable } from '../../componets/src/inspectable';
import type { RoseInspectable } from '../../componets/src/pandoraschestSignatures';
import { MakeRoseTarget_CreateFuel_IncreasedHorror } from '../../componets/src/componentutil';
import { SanityAura } from '../../componets/src/sanityaura';
import { StalkerInspectable } from '../../componets/src/stalkerinspectable';
import type { WorldSettingsTimer } from '../../componets/src/worldsettingstimer';
import { addComponent } from './components';
import { fade_to, type FadingLight, type FadingLightSettings } from './fadingLight';
import { spawnNightmareFx } from './nightmarelightfx';
import {
  followNightmarePhase,
  returnNightmares,
  spawnNightmareChild,
  spawnNightmares,
  type NightmareChild,
  type NightmareChildWorld,
} from './nightmarePhase';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import type { SoundEmitter } from './soundEmitter';
import type { EntityPersistData } from './saveRecord';
import { MakeObstaclePhysics } from './standardcomponents';
import { TheWorld } from './TheWorld';
import {
  WorldSettings_ChildSpawner_PreLoad,
  WorldSettings_ChildSpawner_RegenPeriod,
  WorldSettings_ChildSpawner_SpawnPeriod,
} from './worldsettingsutil';

export const NIGHTMARELIGHT_ID = 'nightmarelight' as const;
export const NIGHTMARELIGHT_ARCHIVES = ['rock_light.zip', 'rock_light_fx.zip'];
/** TUNING.NIGHTMARELIGHT_*; RELEASE_TIME is seg_time. */
const RELEASE_TIME = 30;
const REGEN_TIME = 5;
const MINCHILDREN = 1;
export const NIGHTMARELIGHT_MAXCHILDREN = 2;
const NIGHTMARELIGHT_ENABLED = true;
/** TUNING.RUINSNIGHTMARE_SPAWN_CHANCE and RUINSNIGHTMARE_SPAWN_CHANCE_RIFTS. */
const RUINSNIGHTMARE_SPAWN_CHANCE = 0.4;
const RUINSNIGHTMARE_SPAWN_CHANCE_RIFTS = 0.9;
/** TUNING.SANITY_SMALL / SANITY_MED. */
const SANITY_SMALL = 10;
const SANITY_MED = 15;
const LIGHT: FadingLightSettings = { onFrames: 15, offFrames: 30, colour: [1, 1, 1] };

export interface NightmareLightWorld extends NightmareChildWorld<NightmareLightChild> {}

export type NightmareLightChild = NightmareChild<NightmareLightInstance>;

export class NightmareLightInstance extends PrefabInstance implements FadingLight {
  declare readonly components: PrefabInstance['components'] & {
    sanityaura: SanityAura;
    childspawner: ChildSpawner<NightmareLightInstance, NightmareLightChild>;
    worldsettingstimer: WorldSettingsTimer<ChildSpawnerTimerName>;
    inspectable: Inspectable;
    roseinspectable: RoseInspectable;
    stalkerinspectable: StalkerInspectable;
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

/** Lua 209-211 */
function OnPreLoad(inst: NightmareLightInstance, data: EntityPersistData): void {
  WorldSettings_ChildSpawner_PreLoad(inst, data, RELEASE_TIME, REGEN_TIME);
}

/** Lua 213-220. TryLuckRoll is the plain chance: the project has no luck stat. */
function GetRareChildFn(): string {
  const rift_active = TheWorld.components.riftspawner?.IsShadowPortalActive() ?? false;
  const ruinsnightmare_chance = rift_active ? RUINSNIGHTMARE_SPAWN_CHANCE_RIFTS : RUINSNIGHTMARE_SPAWN_CHANCE;

  return Math.random() <= ruinsnightmare_chance ? 'ruinsnightmare' : 'nightmarebeak';
}

function fn(world: NightmareLightWorld, sprites: SpriteResources): NightmareLightInstance {
  const inst = new NightmareLightInstance(
    NIGHTMARELIGHT_ID,
    new SpriteState({ name: 'idle_closed', held: true, billboard: true }),
  );
  inst.AddSoundEmitter();
  // SetFinalOffset(1): on top of spawned .fx
  inst.sprite.setDepthOffset(true);
  inst.addTag('blocker');
  inst.fx = spawnNightmareFx('nightmarelightfx', 'rock_light_fx', inst, sprites);
  addComponent(inst, 'sanityaura', SanityAura);
  const childspawner = addComponent(inst, 'childspawner', ChildSpawner<NightmareLightInstance, NightmareLightChild>);
  childspawner.SetRegenPeriod(REGEN_TIME);
  childspawner.SetSpawnPeriod(RELEASE_TIME);
  childspawner.SetMaxChildren(MINCHILDREN + Math.floor(Math.random() * (NIGHTMARELIGHT_MAXCHILDREN - MINCHILDREN + 1)));
  WorldSettings_ChildSpawner_SpawnPeriod(inst, RELEASE_TIME, NIGHTMARELIGHT_ENABLED);
  WorldSettings_ChildSpawner_RegenPeriod(inst, REGEN_TIME, NIGHTMARELIGHT_ENABLED);
  if (!NIGHTMARELIGHT_ENABLED) {
    childspawner.childreninside = 0;
  }
  childspawner.childname = 'crawlingnightmare';
  childspawner.SetRareChild(GetRareChildFn, 0.35);
  childspawner.ConfigureRelease({
    valid: () => inst.isValid(),
    spawn: prefab => spawnNightmareChild<NightmareLightChild>(inst, prefab),
    resolve: child => world.resolveChild?.(child),
  });
  addComponent(inst, 'inspectable', Inspectable);
  addComponent(inst, 'stalkerinspectable', StalkerInspectable);
  inst._nightmarephase = followNightmarePhase(inst, OnNightmarePhaseChanged).phase;
  OnNightmarePhaseChanged(inst, inst._nightmarephase?.value ?? 'none', true);
  inst.OnEntityWake = OnEntityWake;
  inst.OnEntitySleep = OnEntitySleep;
  inst.OnPreLoad = OnPreLoad;
  MakeRoseTarget_CreateFuel_IncreasedHorror(inst);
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
