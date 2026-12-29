import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import {
  createRenderEffect,
  untrack,
  type GetWatchWorldContent,
  type WorldContentSignal,
  type WorldNightmarePhase,
} from '@dontstarve-web/signals';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { ChildSpawner, type ChildSpawnerTimerName } from '../../componets/src/childspawner';
import { ErodeAway } from '../../componets/src/erodeaway';
import { Inspectable } from '../../componets/src/inspectable';
import { KnownLocations } from '../../componets/src/knownlocations';
import { LootDropper, type LootSpawn } from '../../componets/src/lootdropper';
import { STRINGS } from '../../componets/src/stringutil';
import { Workable } from '../../componets/src/workable';
import type { WorldSettingsTimer } from '../../componets/src/worldsettingstimer';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { addComponent, removeComponent } from './components';
import { fade_to, SetLightColour, type FadingLight, type FadingLightSettings } from './fadingLight';
import { FISSURE_CONFIG as CONFIG } from './generated/fissure.schema';
import type * as Lua from './generated/fissure.schema';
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
import { ChangeToObstaclePhysics, MakeObstaclePhysics, RemovePhysicsColliders } from './standardcomponents';
import {
  WorldSettings_ChildSpawner_PreLoad,
  WorldSettings_ChildSpawner_RegenPeriod,
  WorldSettings_ChildSpawner_SpawnPeriod,
} from './worldsettingsutil';
import type { WorldFx } from './world_fx';

export { CONFIG as FISSURE_CONFIG };
export type FissureId = keyof typeof CONFIG.prefabs;
export const FISSURE_IDS = Object.keys(CONFIG.prefabs) as FissureId[];
export const FISSURE_ARCHIVES = [
  ...new Set(Object.values(CONFIG.prefabs).flatMap(({ archives, fx }) => [...archives, fx.archive])),
];
/** A key of nightmarefissure.lua's `states`: the nightmare phases and the shadowthrallmanager's `controlled`. */
export type FissurePhase = WorldNightmarePhase | 'controlled';
export type FissureChild = NightmareChild<FissureInstance> & {
  readonly components: { readonly knownlocations?: Pick<KnownLocations, 'RememberLocation'> };
};

/** The clip lengths of each bank a fissure plays: `controlled` switches to nightmare_crack_upper. */
const BANK_LENGTHS: ReadonlyMap<string, ReadonlyMap<string, number>> = new Map(
  Object.entries(CONFIG.banks).map(([bank, { clipSeconds }]) => [bank, new Map(Object.entries(clipSeconds))]),
);
/** Every clip but idle_open_rift is in all six banks. */
const CLIPS = CONFIG.banks[CONFIG.controlled.bank].clips;
const STACK_SYMBOLS = CONFIG.controlled.hiddenSymbols;

/**
 * TheWorld.components.shadowthrallmanager as a fissure calls it. components/shadowthrallmanager.lua is not ported, so the
 * game injects none: nothing controls a fissure, grows its dreadstone or makes a temp one.
 */
export interface ShadowThrallManager {
  GetControlledFissure(): FissureInstance | undefined;
  RegisterFissure(fissure: FissureInstance): void;
  UnregisterFissure(fissure: FissureInstance): void;
  OnFissureAnimationsFinished(fissure: FissureInstance): void;
  OnFissureMinedFinished(fissure: FissureInstance): void;
}

export interface FissureWorld extends NightmareChildWorld<FissureChild> {
  /** Standalone contexts without world content have no nightmare phase. */
  readonly getWatchWorldContent?: GetWatchWorldContent;
  readonly shadowthrallmanager?: ShadowThrallManager;
  /** TheWorld.components.riftspawner, which is not ported. */
  readonly riftspawner?: { IsShadowPortalActive(): boolean };
  /** SpawnPrefab of dreadstone_spawn_fx. */
  readonly fx?: Pick<WorldFx, 'attach'>;
  /** lootdropper:SpawnLootPrefab. */
  readonly spawnLoot?: LootSpawn;
}

export class FissureInstance extends PrefabInstance implements FadingLight {
  declare readonly components: PrefabInstance['components'] & {
    childspawner: ChildSpawner<FissureInstance, FissureChild>;
    worldsettingstimer: WorldSettingsTimer<ChildSpawnerTimerName>;
    lootdropper?: LootDropper;
    workable?: Workable<FissureInstance>;
    inspectable?: Inspectable;
    knownlocations?: KnownLocations;
  };
  lightSettings: FadingLightSettings;
  _lightframe: number;
  _lightradius0 = 0;
  _lightradius1 = 0;
  _lightmaxframe: number;
  _lighttask?: EntityTask;
  /** inst._phasetask: the delayed ShowPhaseState. */
  _phasetask?: EntityTask;
  /** inst._oldfissurestate: the phase last shown. */
  _oldfissurestate?: FissurePhase;
  _nofissurechildren?: boolean;
  /** inst.temp: shadowthrallmanager made it for one fight. */
  temp?: boolean;
  _default_fissure_build: (typeof CONFIG.prefabs)[FissureId]['bank'];
  _default_light_values: FadingLightSettings['colour'];
  /** TheWorld.state.nightmarephase. */
  _nightmarephase?: WorldContentSignal<WorldNightmarePhase>;
  /** inst:StopWatchingWorldState("nightmarephase", inst.OnNightmarePhaseChanged). */
  StopWatchingNightmarePhase?: () => void;
  /** inst.fx: the fxname child. */
  declare fx: PrefabInstance;
  declare SoundEmitter: SoundEmitter;
  /** SetPrefabNameOverride: the examine line of the dreadstone. */
  nameoverride?: string;
  world: FissureWorld;
  displaynamefn?: Lua.displaynamefn;
  OnNightmarePhaseChanged!: Lua.OnNightmarePhaseChanged;
  OnDreadstoneMineCooldown?: Lua.OnDreadstoneMineCooldown;
  OnReleasedFromControl?: Lua.OnReleasedFromControl;
  MakeTempFissure!: Lua.MakeTempFissure;

  constructor(name: FissureId, world: FissureWorld) {
    const { initialClip, bank, light } = CONFIG.prefabs[name];
    super(name, new SpriteState({ name: initialClip, held: true, billboard: true }));
    this.world = world;
    this._default_fissure_build = bank;
    this._default_light_values = light.colour;
    this.lightSettings = {
      onFrames: CONFIG.light.onFrames,
      offFrames: CONFIG.light.offFrames,
      colour: light.colour,
    };
    this._lightframe = this._lightmaxframe = CONFIG.light.offFrames;
  }
}

/** Lua 69-78 */
const spawnchildren: Lua.spawnchildren = inst => {
  // Lua 70-71: OnNightmarePhaseChanged sets it only with `controlled`, which never spawns.
  if (inst._nofissurechildren) {
    return;
  }
  // Lua 74-77
  spawnNightmares(inst);
};

/** Lua 80-86, with returnchildren (Lua 52-67) */
const killchildren: Lua.killchildren = inst => {
  returnNightmares(inst);
};

/** Lua 88-96 */
const OnAnimOverControlled: Lua.OnAnimOverControlled = inst => {
  if (inst.AnimState.IsCurrentAnimation(CLIPS.idle_open_rift.name)) {
    inst.RemoveEventCallback('animover', OnAnimOverControlled);
    inst.world.shadowthrallmanager?.OnFissureAnimationsFinished(inst);
  }
};

/** Lua 98-109 */
const DisableTempFissure: Lua.DisableTempFissure = inst => {
  if (inst.persists) {
    inst.persists = false;
    inst.OnEntityWake = undefined;
    inst.OnEntitySleep = undefined;
    inst.StopWatchingNightmarePhase?.();
    inst.world.shadowthrallmanager?.UnregisterFissure(inst);
  }
};

/** `if not (inst:IsAsleep() or inst.SoundEmitter:PlayingSound("loop"))` of warn, wild, dawn and controlled. */
function playLoop(inst: FissureInstance): void {
  if (!(inst.IsAsleep() || inst.SoundEmitter.PlayingSound('loop'))) {
    inst.SoundEmitter.PlaySound('dontstarve/cave/nightmare_fissure_open_LP', 'loop');
  }
}

type PhaseState = (inst: FissureInstance, instant: boolean | undefined, oldstate: FissurePhase | undefined) => void;

/** Lua 113-140 */
const calm: PhaseState = (inst, instant, oldstate) => {
  inst.SoundEmitter.KillSound('loop');

  RemovePhysicsColliders(inst);
  fade_to(inst, 0, instant);

  if (instant) {
    inst.AnimState.PlayAnimation(CLIPS.idle_closed.name, false);
    inst.fx.AnimState.PlayAnimation(CLIPS.idle_closed.name, false);
  } else {
    if (oldstate === 'controlled') {
      // Lua 124-128 omit the loop of close_1 and close_2: what is pushed after them ends either way.
      inst.AnimState.PushAnimation(CLIPS.close_1.name, false);
      inst.fx.AnimState.PushAnimation(CLIPS.close_1.name, false);

      inst.AnimState.PushAnimation(CLIPS.close_2.name, false);
      inst.AnimState.PushAnimation(CLIPS.idle_closed.name, false);
      inst.fx.AnimState.PushAnimation(CLIPS.close_2.name, false);
      inst.fx.AnimState.PushAnimation(CLIPS.idle_closed.name, false);
    } else {
      inst.AnimState.PlayAnimation(CLIPS.close_2.name, false);
      inst.AnimState.PushAnimation(CLIPS.idle_closed.name, false);
      inst.fx.AnimState.PlayAnimation(CLIPS.close_2.name, false);
      inst.fx.AnimState.PushAnimation(CLIPS.idle_closed.name, false);
    }
    inst.SoundEmitter.PlaySound('dontstarve/cave/nightmare_fissure_open_warning');
  }

  killchildren(inst);
};

const states: Readonly<Record<FissurePhase, PhaseState>> = {
  /** `states[phase] or states.calm` of a world without a nightmare clock. */
  none: calm,
  calm,

  /** Lua 142-163 */
  warn: (inst, instant, oldstate) => {
    playLoop(inst);

    ChangeToObstaclePhysics(inst);
    fade_to(inst, 2, instant);

    if (oldstate === 'controlled') {
      inst.AnimState.PushAnimation(CLIPS.open_1.name, false);
      inst.fx.AnimState.PushAnimation(CLIPS.open_1.name, false);
    } else {
      inst.AnimState.PlayAnimation(CLIPS.open_1.name, false);
      inst.fx.AnimState.PlayAnimation(CLIPS.open_1.name, false);
    }

    if (!instant) {
      inst.SoundEmitter.PlaySound('dontstarve/cave/nightmare_fissure_open_warning');
    }
  },

  /** Lua 165-185 */
  wild: (inst, instant) => {
    playLoop(inst);

    ChangeToObstaclePhysics(inst);
    fade_to(inst, 5, instant);

    if (instant) {
      inst.AnimState.PlayAnimation(CLIPS.idle_open.name, false);
      inst.fx.AnimState.PlayAnimation(CLIPS.idle_open.name, false);
    } else {
      inst.AnimState.PlayAnimation(CLIPS.open_2.name, false);
      inst.AnimState.PushAnimation(CLIPS.idle_open.name, false);
      inst.fx.AnimState.PlayAnimation(CLIPS.open_2.name, false);
      inst.fx.AnimState.PushAnimation(CLIPS.idle_open.name, false);
      inst.SoundEmitter.PlaySound('dontstarve/cave/nightmare_fissure_open');
    }

    spawnchildren(inst);
  },

  /** Lua 187-208 */
  dawn: (inst, instant, oldstate) => {
    playLoop(inst);

    ChangeToObstaclePhysics(inst);
    fade_to(inst, 2, instant);

    if (oldstate === 'controlled') {
      inst.AnimState.PushAnimation(CLIPS.close_1.name, false);
      inst.fx.AnimState.PushAnimation(CLIPS.close_1.name, false);
    } else {
      inst.AnimState.PlayAnimation(CLIPS.close_1.name, false);
      inst.fx.AnimState.PlayAnimation(CLIPS.close_1.name, false);
    }

    if (!instant) {
      inst.SoundEmitter.PlaySound('dontstarve/cave/nightmare_fissure_open');
    }

    spawnchildren(inst);
  },

  /** Lua 210-260 */
  controlled: (inst, instant, oldstate) => {
    // This state assumes instant is from a loading state.
    if (oldstate === 'controlled') {
      return;
    }

    playLoop(inst);

    ChangeToObstaclePhysics(inst);
    fade_to(inst, 3, false);
    SetLightColour(inst, CONFIG.controlled.lightColour);

    inst.fx.AnimState.SetMultColour(...CONFIG.controlled.fxColour);

    inst.AnimState.SetBank(CONFIG.controlled.bank);
    inst.AnimState.SetBuild(`${CONFIG.controlled.bank}.zip`);
    for (const symbol of STACK_SYMBOLS) {
      inst.AnimState.HideSymbol(symbol);
    }

    // Lua 232
    inst.removeTag('nightmarecorruptable');

    if (instant) {
      inst.AnimState.PlayAnimation(CLIPS.idle_open_rift.name, true);
      inst.fx.AnimState.PlayAnimation(CLIPS.open_2.name, false); // open_2 intentional
    } else {
      // These animation selections were simplified down from the state changes.
      if (oldstate === 'calm') {
        inst.AnimState.PushAnimation(CLIPS.open_1.name, false);
        inst.fx.AnimState.PushAnimation(CLIPS.open_1.name, false);
      }
      if (oldstate !== 'wild') {
        inst.AnimState.PushAnimation(CLIPS.open_2.name, false);
        inst.AnimState.PushAnimation(CLIPS.idle_open.name, false);
        inst.fx.AnimState.PushAnimation(CLIPS.open_2.name, false);
        inst.fx.AnimState.PushAnimation(CLIPS.idle_open.name, false);
      }

      // The fx has no idle_open_rift and stays on what it plays.
      inst.AnimState.PushAnimation(CLIPS.idle_open_rift.name, true);

      inst.ListenForEvent('animover', OnAnimOverControlled);
    }

    for (const [symbol, light] of Object.entries(CONFIG.controlled.symbolLight)) {
      inst.AnimState.SetSymbolLightOverride(symbol, light);
    }

    killchildren(inst);
  },
};

/** Lua 263-269 */
const ShowPhaseState: Lua.ShowPhaseState = (inst, phase, instant) => {
  inst._phasetask = undefined;

  states[phase](inst, instant, inst._oldfissurestate);
  inst._oldfissurestate = phase;
};

/** Lua 273-299 */
const OnNightmarePhaseChanged: Lua.OnNightmarePhaseChanged = (inst, phase, instant, instanttask) => {
  if (inst.world.shadowthrallmanager?.GetControlledFissure() === inst) {
    // Force phase to controlled if it is being controlled and do not play any animations.
    phase = 'controlled';
    instant = true;
    inst._nofissurechildren = true;
  } else {
    if (inst.temp && phase !== 'controlled') {
      phase = 'calm';
    }
    inst._nofissurechildren = undefined;
  }

  inst._phasetask?.Cancel();
  if (instant || inst.IsAsleep()) {
    ShowPhaseState(inst, phase, true);
  } else if (instanttask) {
    ShowPhaseState(inst, phase, undefined);
  } else {
    inst._phasetask = inst.DoTaskInTime(Math.random() * CONFIG.phaseDelay.max, () =>
      ShowPhaseState(inst, phase, undefined),
    );
  }
};

/** AllowShadowThralls[inst.prefab] (Lua 295-298): the fissures with a dreadstone to grow. */
const AllowShadowThralls = (inst: FissureInstance): boolean => CONFIG.prefabs[inst.prefab as FissureId].dreadstone;

/** Lua 300-312 */
const OnEntitySleep: Lua.OnEntitySleep = inst => {
  inst.SoundEmitter.KillSound('loop');
  if (inst._phasetask) {
    inst._phasetask.Cancel();
    ShowPhaseState(inst, inst.temp ? 'calm' : (inst._nightmarephase?.value ?? 'none'), true);
  }
  if (AllowShadowThralls(inst)) {
    inst.world.shadowthrallmanager?.UnregisterFissure(inst);
  }
};

/**
 * Lua 314-324. TheWorld.state.isnightmarecalm is false in a world without a nightmare clock too, so a fissure there hums,
 * as in Lua.
 */
const OnEntityWake: Lua.OnEntityWake = inst => {
  if (!(inst._nightmarephase?.value === 'calm' || inst.SoundEmitter.PlayingSound('loop'))) {
    inst.SoundEmitter.PlaySound('dontstarve/cave/nightmare_fissure_open_LP', 'loop');
  }
  if (AllowShadowThralls(inst)) {
    inst.world.shadowthrallmanager?.RegisterFissure(inst);
  }
};

/** Lua 326-331 */
const OnPreLoad: Lua.OnPreLoad = (inst, data) => {
  WorldSettings_ChildSpawner_PreLoad(
    inst,
    data,
    CONFIG.tuning.NIGHTMAREFISSURE_RELEASE_TIME,
    CONFIG.tuning.NIGHTMAREFISSURE_REGEN_TIME,
  );
  if (data?.temp) {
    inst.MakeTempFissure(inst);
  }
};

/** Lua 333-335 */
const OnSave: Lua.OnSave = (inst, data) => {
  if (inst.temp) {
    data.temp = inst.temp;
  }
};

/** Lua 337-354 */
const OnFissureMinedFinished: Lua.OnFissureMinedFinished = inst => {
  if (inst.components.inspectable) {
    removeComponent(inst, 'inspectable');
  }
  inst.nameoverride = undefined;
  for (const symbol of STACK_SYMBOLS) {
    inst.AnimState.HideSymbol(symbol);
  }
  const pt = inst.getPosition();
  for (let i = 1; i <= CONFIG.dreadstone.lootCount; i++) {
    inst.components.lootdropper!.SpawnLootPrefab(CONFIG.dreadstone.loot, pt);
  }
  inst.SoundEmitter.PlaySound('dontstarve/impacts/lava_arena/fossilized_break');
  inst.world.shadowthrallmanager?.OnFissureMinedFinished(inst);
};

/** Lua 356-364 */
const ShowStack: Lua.ShowStack = inst => {
  if (!inst.components.inspectable) {
    addComponent(inst, 'inspectable', Inspectable);
  }
  inst.nameoverride = CONFIG.dreadstone.nameOverride;
  for (const symbol of STACK_SYMBOLS) {
    inst.AnimState.ShowSymbol(symbol);
  }
};

/** Lua 366-382 */
const OnDreadstoneMineCooldown: Lua.OnDreadstoneMineCooldown = (inst, fromload) => {
  const workable = inst.components.workable;
  workable?.SetWorkable(true);
  if (!fromload) {
    workable?.SetWorkLeft(CONFIG.tuning.FISSURE_DREADSTONE_WORK);
    inst.SoundEmitter.PlaySound('dontstarve/sanity/shadowrock_up');
    inst.world.fx?.attach(CONFIG.dreadstone.fx, { parent: inst });
    inst.DoTaskInTime(CONFIG.dreadstone.delay, ShowStack);
  } else {
    ShowStack(inst);
  }
};

/** Lua 384-404 */
const OnReleasedFromControl_Animation: Lua.OnReleasedFromControl_Animation = inst => {
  // SetBankAndPlayAnimation(inst._default_fissure_build, "open_2")
  inst.AnimState.SetBank(inst._default_fissure_build);
  inst.AnimState.PlayAnimation(CLIPS.open_2.name, false);
  inst.AnimState.SetBuild(`${inst._default_fissure_build}.zip`);
  for (const symbol of STACK_SYMBOLS) {
    inst.AnimState.HideSymbol(symbol);
  }

  inst.fx.AnimState.SetMultColour(1, 1, 1, 1);
  SetLightColour(inst, inst._default_light_values);

  for (const symbol of Object.keys(CONFIG.controlled.symbolLight)) {
    inst.AnimState.SetSymbolLightOverride(symbol, 0);
  }

  // Lua 403
  inst.addTag('nightmarecorruptable');

  inst.OnNightmarePhaseChanged(inst, inst._nightmarephase?.value ?? 'none', false, undefined);
  if (inst.temp) {
    const erosion = new ErodeAway(
      amount => inst.sprite.setErosion(amount),
      () => inst.remove(),
      FRAMES,
    );
    inst.onRemove(() => erosion.dispose());
    // The first animqueueover's ErodeAway thread removes inst before one started by a later event could.
    const stop = inst.ListenForEvent('animqueueover', () => {
      stop();
      erosion.start();
    });
    DisableTempFissure(inst);
  }
};

/** Lua 406-428 */
const OnReleasedFromControl: Lua.OnReleasedFromControl = inst => {
  inst.RemoveEventCallback('animover', OnAnimOverControlled);
  let played_animation = false;
  const workable = inst.components.workable;
  if (workable) {
    if (workable.CanBeWorked() && !inst.IsAsleep()) {
      inst.SoundEmitter.PlaySound('dontstarve/sanity/shadowrock_down');
      inst.world.fx?.attach(CONFIG.dreadstone.fx, { parent: inst });
      inst.DoTaskInTime(CONFIG.dreadstone.delay, OnReleasedFromControl_Animation);
      played_animation = true;
    }
    workable.SetWorkable(false);
  }
  if (inst.components.inspectable) {
    removeComponent(inst, 'inspectable');
  }
  inst.nameoverride = undefined;

  if (!played_animation) {
    OnReleasedFromControl_Animation(inst);
  }
};

/** Lua 430-433 */
const MakeTempFissure: Lua.MakeTempFissure = inst => {
  inst.temp = true;
  inst.OnNightmarePhaseChanged(inst, 'calm', true, undefined);
};

/** Lua 435-438 */
const displaynamefn: Lua.displaynamefn = inst => {
  // This is a hack relying on the inspectable tag to flag if the object has dreadstone and should change if this is no longer the case.
  return inst.hasTag('inspectable') ? STRINGS.NAMES.DREADSTONE_STACK : undefined;
};

/** Lua 440-447. TryLuckRoll is the plain chance: the project has no luck stat. */
const GetRareChildFn: Lua.GetRareChildFn = inst => {
  const rift_active = inst.world.riftspawner?.IsShadowPortalActive() ?? false;
  const ruinsnightmare_chance = rift_active
    ? CONFIG.tuning.RUINSNIGHTMARE_SPAWN_CHANCE_RIFTS
    : CONFIG.tuning.RUINSNIGHTMARE_SPAWN_CHANCE;

  const { lucky, otherwise } = CONFIG.childSpawner.rareChildren;
  return Math.random() <= ruinsnightmare_chance ? lucky : otherwise;
};

/** Lua 570-574 */
function grottowar_onchildspawned(inst: FissureInstance, child: FissureChild): void {
  child.components.knownlocations?.RememberLocation(
    'war_home',
    inst.components.knownlocations!.GetLocation('war_home'),
  );
}

/** Lua 576-579 */
const grottowar_masterinit: Lua.grottowar_masterinit = inst => {
  addComponent(inst, 'knownlocations', KnownLocations);
  inst.components.childspawner.SetSpawnedFn(grottowar_onchildspawned);
};

/** The clip clock behind animover and animqueueover, which stops while the fissure sleeps, as its AnimState does. */
function BindClipClock(inst: FissureInstance): void {
  const lengths = (bank: string) => ({ lengths: BANK_LENGTHS.get(bank)! });
  const playback = new AnimPlayback(lengths(inst._default_fissure_build).lengths, event => inst.PushEvent(event));
  inst.onRemove(() => playback.dispose());
  inst.AnimState.BindPlayback(playback, lengths);
  let shownStatus = inst.status.value;
  inst.onRemove(
    createRenderEffect(() => {
      const status = inst.status.get();
      if (status === shownStatus) {
        return;
      }
      shownStatus = status;
      untrack(() => {
        if (status === 'asleep') {
          playback.pause();
        } else if (status === 'active') {
          playback.resume();
        }
      });
    }),
  );
}

/** Make's fn (Lua 471-560). Not ported (Lua 495): Light:EnableClientModulation, a client prediction flag. */
function fn(
  name: FissureId,
  world: FissureWorld,
  sprites: SpriteResources,
  masterinit?: Lua.grottowar_masterinit,
): FissureInstance {
  const { bank, archive, archives, dreadstone, fx } = CONFIG.prefabs[name];
  // The Light's radius 0, colour and Enable(false), and the light net variables, are FissureInstance's.
  const inst = new FissureInstance(name, world);
  inst.AddSoundEmitter();

  // Lua 480-481. MakeObstaclePhysics(inst, 1) and RemovePhysicsColliders(inst): MakeFissurePhysics.
  inst.addTag('blocker');

  // Lua 483-486
  BindClipClock(inst);
  inst.AnimState.DeclareAnimationAssets(archives, sprites.archives);
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  inst.AnimState.SetBuild(archive);
  inst.AnimState.SetBank(bank);
  // PlayAnimation("idle_closed") is the constructor's clip; OnNightmarePhaseChanged below plays the phase's.
  inst.sprite.setDepthOffset(CONFIG.finalOffset > 0); //on top of spawned .fx

  // Lua 504-506
  if (dreadstone) {
    inst.displaynamefn = displaynamefn;
  }

  // Lua 508
  inst.addTag('okayforarena');
  inst.addTag('nightmarecorruptable');

  // Lua 521-522
  inst.fx = spawnNightmareFx(fx.prefab, fx.bank, inst, sprites);

  // Lua 524-535
  const childspawner = addComponent(inst, 'childspawner', ChildSpawner<FissureInstance, FissureChild>);
  childspawner.SetRegenPeriod(CONFIG.childSpawner.regenPeriod);
  childspawner.SetSpawnPeriod(CONFIG.childSpawner.spawnPeriod);
  childspawner.SetMaxChildren(CONFIG.childSpawner.maxChildren);
  const { ChildSpawner_SpawnPeriod: spawn, ChildSpawner_RegenPeriod: regen } = CONFIG.timers;
  WorldSettings_ChildSpawner_SpawnPeriod(inst, spawn.duration, spawn.enabled);
  WorldSettings_ChildSpawner_RegenPeriod(inst, regen.duration, regen.enabled);
  if (!CONFIG.tuning.NIGHTMAREFISSURE_ENABLED) {
    childspawner.childreninside = 0;
  }
  childspawner.childname = CONFIG.childSpawner.child;
  childspawner.SetRareChild(GetRareChildFn, CONFIG.childSpawner.rareChance);
  childspawner.ConfigureRelease({
    valid: () => inst.isValid(),
    // No emergency children (maxemergencychildren 0), whose commit is what counts the players near.
    nearbyPlayers: () => 0,
    spawn: prefab => spawnNightmareChild(inst, world, prefab),
    resolve: child => world.resolveChild?.(child),
  });

  // Lua 537-549
  if (dreadstone) {
    addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot ?? (() => undefined));
    const workable = addComponent(inst, 'workable', Workable<FissureInstance>);
    workable.SetWorkAction(CONFIG.workable.action);
    workable.SetOnFinishCallback(OnFissureMinedFinished);
    workable.SetMaxWork(CONFIG.workable.maxWork);
    workable.SetWorkLeft(CONFIG.workable.maxWork);
    workable.SetRequiresToughWork(true);
    workable.SetWorkable(false);
    workable.savestate = CONFIG.workable.savestate;
    inst.OnDreadstoneMineCooldown = OnDreadstoneMineCooldown;
    inst.OnReleasedFromControl = OnReleasedFromControl;
  }

  // Lua 551-553
  inst.OnNightmarePhaseChanged = OnNightmarePhaseChanged;
  const watch = followNightmarePhase(inst, world.getWatchWorldContent, (inst, phase, instant) =>
    OnNightmarePhaseChanged(inst, phase, instant, undefined),
  );
  inst._nightmarephase = watch?.phase;
  inst.StopWatchingNightmarePhase = watch?.StopWatchingWorldState;
  inst.OnNightmarePhaseChanged(inst, inst._nightmarephase?.value ?? 'none', true, undefined);

  // Lua 555-558
  inst.OnEntityWake = OnEntityWake;
  inst.OnEntitySleep = OnEntitySleep;
  inst.MakeTempFissure = MakeTempFissure;

  // Lua 560-562
  masterinit?.(inst);

  // Lua 564-565
  inst.OnPreLoad = OnPreLoad;
  inst.OnSave = OnSave;

  return inst;
}

/** The manager makes the collider after fn, so it starts in the state of the phase fn showed. */
function MakeFissurePhysics(inst: FissureInstance, radius: number, height?: number): void {
  MakeObstaclePhysics(inst, radius, height);
  if (inst._oldfissurestate === 'calm' || inst._oldfissurestate === 'none') {
    RemovePhysicsColliders(inst);
  }
}

/** The three Prefabs nightmarefissure.lua returns (Lua 582-584). */
export function fissurePrefabs(
  world: FissureWorld,
): Readonly<Record<FissureId, PrefabEntityDefinition<FissureInstance>>> {
  const Make = (name: FissureId, masterinit?: Lua.grottowar_masterinit): PrefabEntityDefinition<FissureInstance> => {
    const { bank, archive } = CONFIG.prefabs[name];
    return {
      fn: (_position, sprites) => fn(name, world, sprites, masterinit),
      assets: { animationArchive: archive, buildArchives: [archive], bank },
      physics: { make: MakeFissurePhysics, radius: CONFIG.physics.radius, height: CONFIG.physics.height },
    };
  };
  return {
    fissure: Make('fissure'),
    fissure_lower: Make('fissure_lower'),
    fissure_grottowar: Make('fissure_grottowar', grottowar_masterinit),
  };
}

export const fissureRegistration = {
  create: fissurePrefabs,
  families: { fissures: definePrefabIds(FISSURE_IDS, true) },
};
