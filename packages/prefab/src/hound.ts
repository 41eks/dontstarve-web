import { SpriteState } from '@dontstarve-web/display';
import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { createRenderEffect, GetTime, untrack, type ReadonlySignal, type WorldPhase } from '@dontstarve-web/signals';
import { Vector3 } from 'three';
import type { BrainWorld } from '../../behaviours/src/types';
import { HoundBrain } from '../../brains/src/houndbrain';
import type { WargBrain } from '../../brains/src/wargbrain';
import { MoonBeastBrain } from '../../brains/src/moonbeastbrain';
import { AmphibiousCreature } from '../../componets/src/amphibiouscreature';
import { AnimPlayback } from '../../componets/src/animPlayback';
import type { Burnable } from '../../componets/src/burnable';
import { Combat, type CombatInst } from '../../componets/src/combat';
import { Eater } from '../../componets/src/eater';
import { Embarker } from '../../componets/src/embarker';
import { EntityTracker } from '../../componets/src/entitytracker';
import { ErodeAway } from '../../componets/src/erodeaway';
import { Follower } from '../../componets/src/follower';
import type { Freezable } from '../../componets/src/freezable';
import type { Hauntable } from '../../componets/src/hauntable';
import { Health } from '../../componets/src/health';
import { HomeSeeker } from '../../componets/src/homeseeker';
import { Inspectable } from '../../componets/src/inspectable';
import { InventoryPhysics } from '../../componets/src/inventoryphysics';
import { LocoMotor } from '../../componets/src/locomotor';
import { LootDropper, SetSharedLootTable } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import type { Propagator } from '../../componets/src/propagator';
import { SanityAura } from '../../componets/src/sanityaura';
import { DefaultWakeTest, Sleeper } from '../../componets/src/sleeper';
import { SpawnFader } from '../../componets/src/spawnfader';
import { HoundStateGraph, type HoundStateGraph as HoundGraph } from '../../stategraphs/src/SGhound';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { WorldContentKey } from '../../signals/src/worldContent';
import { addComponent, removeComponent } from './components';
import type { GargoyleInstance } from './gargoyles';
import { HOUNDCORPSE_CONFIG } from './generated/houndcorpse.schema';
import { DeathLootHandler, DropDeathLoot, GetDeathLootLevel } from '../../componets/src/deathloothandler';
import { FIREHOUND_CONFIG } from './generated/firehound.schema';
import { HOUND_CONFIG } from './generated/hound.schema';
import { ICEHOUND_CONFIG } from './generated/icehound.schema';
import { MOONHOUND_CONFIG } from './generated/moonhound.schema';
import type * as Lua from './generated/moonhound.schema';
import { MUTATEDHOUND_CONFIG } from './generated/mutatedhound.schema';
import { definePrefabIds } from './prefabRegistration';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import type { EntityPersistData } from './saveRecord';
import { CreateBrainWorld } from './shadowcreature';
import type { SoundEventPath } from './sound';
import type { SoundEmitter } from './soundEmitter';
import {
  MakeCharacterPhysics,
  MakeHauntableChangePrefab,
  MakeHauntablePanic,
  MakeInventoryPhysics,
  MakeLargeBurnable,
  MakeLargePropagator,
  MakeMediumBurnableCharacter,
  MakeMediumFreezableCharacter,
} from './standardcomponents';
import type { ReadonlyVector3 } from './transform';
import type { WargInstance } from './warg';
import { TheWorld } from './TheWorld';
import { TheSim } from './TheSim';
import { FindEntity } from '../../behaviours/src/simutil';
import { SpawnPrefab } from './SpawnPrefab';

/**
 * prefabs/hound.lua: fndefault (hound), fnfire (firehound), fncold (icehound), fnmoon (moonhound) and fnmutated
 * (mutatedhound) over fncommon, and fnfiredrop (houndfire). Not ported:
 * - clayhound and hedgehound with their functions and fncommon's "clay" branches (Lua 344-384, 485-489, 565-571,
 *   756-788, 856 onwards).
 */
export const HOUND_ID = HOUND_CONFIG.prefab;
export const MOONHOUND_ID = MOONHOUND_CONFIG.prefab;
export const FIREHOUND_ID = FIREHOUND_CONFIG.prefab;
export const ICEHOUND_ID = ICEHOUND_CONFIG.prefab;
export const MUTATEDHOUND_ID = MUTATEDHOUND_CONFIG.prefab;
export const HOUNDFIRE_ID = FIREHOUND_CONFIG.houndfire.prefab;
export type HoundId =
  | typeof HOUND_ID
  | typeof FIREHOUND_ID
  | typeof ICEHOUND_ID
  | typeof MOONHOUND_ID
  | typeof MUTATEDHOUND_ID;

const CONFIG = HOUND_CONFIG;
const { tuning } = MOONHOUND_CONFIG;

// Lua 52-63; warglet.lua 5-16 has the same table.
export const sounds = {
  pant: 'dontstarve/creatures/hound/pant',
  attack: 'dontstarve/creatures/hound/attack',
  bite: 'dontstarve/creatures/hound/bite',
  bark: 'dontstarve/creatures/hound/bark',
  death: 'dontstarve/creatures/hound/death',
  sleep: 'dontstarve/creatures/hound/sleep',
  growl: 'dontstarve/creatures/hound/growl',
  howl: 'dontstarve/creatures/together/clayhound/howl',
  hurt: CONFIG.combat.hurtSound,
} as const;
type Sounds = Readonly<Record<keyof typeof sounds, SoundEventPath>>;

// Lua 78-89
const sounds_mutated: Sounds = {
  pant: 'turnoftides/creatures/together/mutated_hound/pant',
  attack: 'turnoftides/creatures/together/mutated_hound/attack',
  bite: 'turnoftides/creatures/together/mutated_hound/bite',
  bark: 'turnoftides/creatures/together/mutated_hound/bark',
  death: 'turnoftides/creatures/together/mutated_hound/death',
  sleep: 'dontstarve/creatures/hound/sleep',
  growl: 'turnoftides/creatures/together/mutated_hound/growl',
  howl: 'dontstarve/creatures/together/clayhound/howl',
  hurt: 'turnoftides/creatures/together/mutated_hound/hurt',
};

// Lua 108-112
SetSharedLootTable('hound', CONFIG.lootTable);
// Lua 114-119
SetSharedLootTable('hound_fire', FIREHOUND_CONFIG.lootTable);
// Lua 121-127
SetSharedLootTable('hound_cold', ICEHOUND_CONFIG.lootTable);
// Lua 137-142
SetSharedLootTable('mutatedhound', MUTATEDHOUND_CONFIG.lootTable);

// Lua 142-145
const WAKE_TO_FOLLOW_DISTANCE = dstUnitsToWorld(8);
const SLEEP_NEAR_HOME_DISTANCE = dstUnitsToWorld(10);
const SHARE_TARGET_DIST = dstUnitsToWorld(CONFIG.combat.shareTarget.range);
const HOME_TELEPORT_DIST = dstUnitsToWorld(30);

/** hound.lua OnSave: whether a houndmound or warg owns it as a pet, and the hedgehound's item. */
export type HoundSaveData = EntityPersistData;

/** TheWorld and SpawnPrefab as hound.lua, SGhound.lua and the two brains reach them. */

/** A bank's clip lengths and anim.bin frame rates (frames over seconds), for its AnimPlayback. */
const bankTimings = (
  clips: Readonly<Record<string, { readonly name: string; readonly frames: number }>>,
  clipSeconds: Readonly<Record<string, number>>,
) => ({
  lengths: new Map(Object.entries(clipSeconds)),
  frameRates: new Map(Object.values(clips).map(clip => [clip.name, clip.frames / clipSeconds[clip.name]] as const)),
});
const { corpse, mutated_hound_spawn } = HOUNDCORPSE_CONFIG.clips;
const LAND_TIMINGS = bankTimings(
  { ...CONFIG.clips, corpse, mutated_hound_spawn },
  { ...CONFIG.clipSeconds, ...HOUNDCORPSE_CONFIG.clipSeconds },
);
/** The bank amphibiouscreature.lua OnEnterOcean sets, whose anim.bin times its clips apart from the land bank's. */
const WATER_BANK = `${CONFIG.bank}_water`;
const WATER_TIMINGS = bankTimings(CONFIG.oceanClips, CONFIG.oceanClipSeconds);

/** The archive of the clip a mutatedhound comes out of a houndcorpse with, which the engine has from the corpse's assets. */
const [TRANSFORMATION_ARCHIVE] = HOUNDCORPSE_CONFIG.archives;
/** An `animationArchives`' third archive holds only the build. */
const bankArchives = (config: { readonly animationArchives: readonly string[]; readonly buildArchive: string }) => [
  ...config.animationArchives.slice(0, 2),
  ...(config.buildArchive === MUTATEDHOUND_CONFIG.buildArchive ? [TRANSFORMATION_ARCHIVE] : []),
];

/**
 * The ANIM archives with banks hound and hound_water, which amphibiouscreature.lua swaps to, the build, frozen.zip for
 * the frozen states' swap_frozen symbol, and hound_ocean.zip for the ripples another build overrides (Lua 503-506).
 */
export const houndArt = (config: {
  readonly animationArchives: readonly string[];
  readonly buildArchive: string;
  readonly bank: string;
}) => ({
  animationArchive: config.animationArchives[0],
  extraAnimationArchives: bankArchives(config).slice(1),
  buildArchives: [
    config.buildArchive,
    'frozen.zip',
    ...(config.buildArchive === CONFIG.buildArchive ? [] : [CONFIG.buildArchive]),
  ],
  bank: config.bank,
});
export const HOUND_ART = {
  [HOUND_ID]: houndArt(HOUND_CONFIG),
  [FIREHOUND_ID]: houndArt(FIREHOUND_CONFIG),
  [ICEHOUND_ID]: houndArt(ICEHOUND_CONFIG),
  [MOONHOUND_ID]: houndArt(HOUND_CONFIG),
  [MUTATEDHOUND_ID]: houndArt(MUTATEDHOUND_CONFIG),
};

/** hound.lua's inst: the fields fncommon keeps on it, and the engine's AnimState clock its stategraph waits on. */
export class HoundInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    spawnfader: SpawnFader;
    locomotor: LocoMotor;
    /** The moonhound is not amphibious. */
    embarker?: Embarker;
    amphibiouscreature?: AmphibiousCreature;
    follower: Follower<PrefabInstance>;
    entitytracker: EntityTracker<PrefabInstance>;
    health: Health;
    sanityaura: SanityAura;
    combat: Combat;
    lootdropper: LootDropper;
    inspectable: Inspectable;
    eater: Eater;
    sleeper: Sleeper;
    hauntable: Hauntable;
    /** The icehound has none until DoIceExplosion. */
    freezable?: Freezable;
    /** The firehound has no fire of its own. */
    burnable?: Burnable;
    propagator?: Propagator;
    /** Added by the childspawner of the den it comes from. */
    homeseeker?: HomeSeeker<PrefabInstance>;
    /** Added by DropDeathLoot. */
    deathloothandler?: DeathLootHandler;
  };
  declare sg: HoundGraph;
  declare brain: HoundBrain | MoonBeastBrain | WargBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  /** A clay hound's net_bool, which none of these prefabs has. */
  _eyeflames?: { set(on: boolean): void };
  /** The logical clip clock behind inst.AnimState, whose animover the stategraph waits on. */
  animstate!: AnimPlayback;
  /** TheWorld as the brains read it. */
  world!: BrainWorld;
  erosion!: ErodeAway;
  /** TheWorld.state.isday. */
  isday?: ReadonlySignal<boolean>;
  sounds!: Sounds & { readonly hit?: undefined };
  nameoverride?: string;
  /** The pending RestoreLeader. */
  leadertask?: EntityTask;
  /** The formation offset a clay warg gives its hounds; only OnStopFollowing touches it here. */
  leader_offset?: Vector3;
  hedgeitem?: string;
  forcemutate?: boolean;
  wargleader?: PrefabInstance;
  /** The TUNING name that lets the corpse mutate. */
  spawn_lunar_mutated_tuning?: string;
  SaveCorpseData?: (corpse: PrefabInstance) => void;
  LoadCorpseData?: (corpse: PrefabInstance) => void;
  /** fnmutated: childspawner.lua keeps this child in a den whose children are others. */
  save_in_foreign_childspawner?: boolean;
  /** OnEnterWater: the run speed and hop distance OnExitWater restores. */
  landspeed?: number;
  hop_distance?: number;
  /** warglet.lua's, which SGhound reads. */
  chomp_power?: number;
  max_hound_spawns?: number;
  NumHoundsToSpawn?: (inst: HoundInstance) => number;

  /** ChildSpawnerChild.id. */
  get id(): string {
    return String(this.entityId);
  }

  /** childspawner.lua DoTakeOwnership (Lua 457-469): a hound has no knownlocations, only the homeseeker's home. */
  // conventions-allow instance-method: ChildSpawnerChild.setHome, which childspawner:TakeOwnership calls on the child
  setHome(home?: PrefabInstance): void {
    if (home === undefined) {
      this.components.homeseeker?.SetHome(undefined);
      return;
    }
    (this.components.homeseeker ?? addComponent(this, 'homeseeker', HomeSeeker<PrefabInstance>)).SetHome(home);
  }

  // conventions-allow instance-method: GetTime(), read by the brains and the stategraph.
  getTime(): number {
    return GetTime();
  }

  // conventions-allow instance-method: math.random(), read by the brains and the stategraph.
  random(): number {
    return Math.random();
  }

  // conventions-allow instance-method: TheWorld.Map:IsVisualGroundAtPoint for CommonStates' amphibious hop states
  IsVisualGroundAtPoint(point: ReadonlyVector3): boolean {
    return TheWorld.Map.IsVisualGroundAtPoint(point.x, point.y, point.z);
  }

  // conventions-allow instance-method: EntityScript:DropDeathLoot
  DropDeathLoot(): void {
    DropDeathLoot(this);
  }

  // conventions-allow instance-method: EntityScript:GetDeathLootLevel
  GetDeathLootLevel(): number {
    return GetDeathLootLevel(this);
  }

  /** entityscript.lua 1955-1961: deathloothandler's record has add_component_if_missing, and a hound's fn adds none. */
  // conventions-allow instance-method: EntityScript:SetPersistData, whose add_component_if_missing pass the base class has not.
  override SetPersistData(data: EntityPersistData): void {
    if (data.deathloothandler !== undefined && this.components.deathloothandler === undefined) {
      addComponent(this, 'deathloothandler', DeathLootHandler);
    }
    super.SetPersistData(data);
  }
}

/** TheWorld.state.isday, true in a world that has no clock. */
export const isDay = (inst: HoundInstance): boolean => inst.isday?.value ?? true;
const GetLeader = (inst: HoundInstance): PrefabInstance | undefined =>
  inst.components.follower && inst.components.follower.GetLeader();
const isDead = (inst: PrefabInstance): boolean =>
  inst.components.health !== undefined && inst.components.health.IsDead();

// Lua 152-158
const ShouldWakeUp = luaFunction('ShouldWakeUp', (inst: HoundInstance, cycle: WorldPhase): boolean => {
  if (DefaultWakeTest(inst, cycle)) {
    return true;
  }
  const leader = GetLeader(inst);
  return leader !== undefined && !inst.components.follower.IsNearLeader(WAKE_TO_FOLLOW_DISTANCE);
});

// Lua 160-166
const ShouldSleep: Lua.ShouldSleep = luaFunction(
  'ShouldSleep',
  (inst: HoundInstance): boolean =>
    inst.hasTag('pet_hound') &&
    !isDay(inst) &&
    !(inst.components.combat && inst.components.combat.target) &&
    !(inst.components.burnable && inst.components.burnable.IsBurning()) &&
    (!inst.components.homeseeker || inst.IsNear(inst.components.homeseeker.home, SLEEP_NEAR_HOME_DISTANCE)),
);

// Lua 168-172
const OnNewTarget: Lua.OnNewTarget = luaFunction('OnNewTarget', (inst: HoundInstance, data): void => {
  void data;
  if (inst.components.sleeper.IsAsleep()) {
    inst.components.sleeper.WakeUp();
  }
});

// Lua 174-183
const RETARGET_CANT_TAGS = ['wall', 'houndmound', 'hound', 'houndfriend'];
const IsValidTarget: Lua.IsValidTarget = luaFunction('IsValidTarget', (guy: CombatInst, inst: HoundInstance) => {
  // Horror hounds won't attack our reviver! (Crystal-Crested Buzzards)
  if (inst.hasTag('lunar_aligned') && guy.hasTag('mutantdominant')) {
    return false;
  }
  //
  const leader = GetLeader(inst);
  return (guy as unknown) !== leader && inst.components.combat.CanTarget(guy);
});

/** FindEntity(inst, radius, fn, nil, canttags) for a combat target. */
const FindTarget = (
  inst: HoundInstance,
  radius: number,
  fn: (guy: CombatInst) => boolean,
  cantTags: readonly string[],
): CombatInst | undefined =>
  FindEntity(inst, dstUnitsToWorld(radius), guy => fn(guy as unknown as CombatInst), undefined, cantTags) as
    | CombatInst
    | undefined;

// Lua 185-200. Not ported (Lua 186-192): the "statue" state tag is a clay hound's or a clay warg's.
const retargetfn: Lua.retargetfn = luaFunction('retargetfn', (inst: HoundInstance) => {
  const leader = GetLeader(inst);
  const playerleader = leader !== undefined && leader.hasTag('player');
  const ispet = inst.hasTag('pet_hound');
  return leader === undefined ||
    (ispet && !playerleader) ||
    inst.IsNear(leader, dstUnitsToWorld(tuning.HOUND_FOLLOWER_AGGRO_DIST))
    ? FindTarget(
        inst,
        ispet || leader !== undefined ? tuning.HOUND_FOLLOWER_TARGET_DIST : tuning.HOUND_TARGET_DIST,
        guy => IsValidTarget(guy, inst),
        RETARGET_CANT_TAGS,
      )
    : undefined;
});

// Lua 202-215. Not ported (Lua 203-205): the "statue" state tag is a clay hound's.
const KeepTarget: Lua.KeepTarget = luaFunction('KeepTarget', (inst: HoundInstance, target) => {
  const leader = GetLeader(inst);
  const playerleader = leader !== undefined && leader.hasTag('player');
  const ispet = inst.hasTag('pet_hound');
  return (
    (leader === undefined ||
      (ispet && !playerleader) ||
      inst.IsNear(leader, dstUnitsToWorld(tuning.HOUND_FOLLOWER_RETURN_DIST))) &&
    inst.components.combat.CanTarget(target as CombatInst) &&
    (!(ispet || leader !== undefined) ||
      inst.IsNear(target as unknown as PrefabInstance, dstUnitsToWorld(tuning.HOUND_FOLLOWER_TARGET_KEEP)))
  );
});

// Lua 217-220
const IsNearMoonBase: Lua.IsNearMoonBase = luaFunction('IsNearMoonBase', (inst: HoundInstance, dist: number) => {
  const moonbase = inst.components.entitytracker.GetEntity('moonbase');
  return moonbase === undefined || inst.IsNear(moonbase, dstUnitsToWorld(dist));
});

// Lua 222-235
const MOON_RETARGET_CANT_TAGS = ['wall', 'houndmound', 'hound', 'houndfriend', 'moonbeast'];
const moon_retargetfn: Lua.moon_retargetfn = luaFunction('moon_retargetfn', (inst: HoundInstance) =>
  IsNearMoonBase(inst, tuning.MOONHOUND_AGGRO_DIST)
    ? FindTarget(
        inst,
        tuning.HOUND_FOLLOWER_TARGET_DIST,
        luaFunction('function@228', (guy: CombatInst) => inst.components.combat.CanTarget(guy)),
        MOON_RETARGET_CANT_TAGS,
      )
    : undefined,
);

// Lua 237-241
const moon_keeptargetfn: Lua.moon_keeptargetfn = luaFunction(
  'moon_keeptargetfn',
  (inst: HoundInstance, target) =>
    IsNearMoonBase(inst, tuning.MOONHOUND_RETURN_DIST) &&
    inst.components.combat.CanTarget(target as CombatInst) &&
    inst.IsNear(target as unknown as PrefabInstance, dstUnitsToWorld(tuning.HOUND_FOLLOWER_TARGET_KEEP)),
);

/** The fn of both ShareTarget calls, Lua 246 and 256: a live hound or hound friend that does not follow the target. */
const sharesTarget = (line: 246 | 256, target: CombatInst) =>
  luaFunction(
    `function@${line}`,
    (dude: CombatInst): boolean =>
      !(dude.components.health !== undefined && dude.components.health.IsDead()) &&
      (dude.hasTag('hound') || dude.hasTag('houndfriend')) &&
      target !== dude.components.follower?.GetLeader(),
  );

// Lua 243-251
const OnAttacked: Lua.OnAttacked = luaFunction('OnAttacked', (inst: HoundInstance, data): void => {
  inst.components.combat.SetTarget(data.attacker);
  inst.components.combat.ShareTarget(
    data.attacker,
    SHARE_TARGET_DIST,
    sharesTarget(246, data.attacker),
    CONFIG.combat.shareTarget.max,
  );
});

// Lua 253-260
const OnAttackOther: Lua.OnAttackOther = luaFunction('OnAttackOther', (inst: HoundInstance, data): void => {
  inst.components.combat.ShareTarget(
    data.target,
    SHARE_TARGET_DIST,
    sharesTarget(256, data.target),
    CONFIG.combat.shareTarget.max,
  );
});

// Lua 262-267
const GetReturnPos: Lua.GetReturnPos = luaFunction('GetReturnPos', (inst: PrefabInstance): Vector3 => {
  const { x, y, z } = inst.getPosition();
  const rad = dstUnitsToWorld(2);
  const angle = Math.random() * 2 * Math.PI;
  return new Vector3(x + rad * Math.cos(angle), y, z - rad * Math.sin(angle));
});

// Lua 269-280
const DoReturn: Lua.DoReturn = luaFunction('DoReturn', (inst: HoundInstance): void => {
  const { homeseeker } = inst.components;
  if (homeseeker !== undefined && homeseeker.HasHome()) {
    const home = homeseeker.home!;
    if (inst.hasTag('pet_hound')) {
      if (home.IsAsleep() && !inst.IsNear(home, HOME_TELEPORT_DIST)) {
        const { x, y, z } = GetReturnPos(home);
        inst.setPosition(x, y, z);
      }
    } else if (home.components.childspawner !== undefined) {
      home.components.childspawner.GoHome(inst as never);
    }
  }
});

// Lua 282-287
const OnEntitySleep: Lua.OnEntitySleep = luaFunction('OnEntitySleep', (inst: HoundInstance): void => {
  if (!isDay(inst)) {
    DoReturn(inst);
  }
});

// Lua 289-294
const OnStopDay: Lua.OnStopDay = luaFunction('OnStopDay', (inst: HoundInstance): void => {
  if (inst.IsAsleep()) {
    DoReturn(inst);
  }
});

// Lua 296-300
const OnSpawnedFromHaunt: Lua.OnSpawnedFromHaunt = luaFunction('OnSpawnedFromHaunt', (inst: HoundInstance): void => {
  if (inst.components.hauntable !== undefined) {
    inst.components.hauntable.Panic();
  }
});

// Lua 302-307
const OnEnterWater: Lua.OnEnterWater = luaFunction('OnEnterWater', (inst: HoundInstance): void => {
  const { locomotor } = inst.components;
  inst.landspeed = locomotor.runspeed;
  locomotor.runspeed = dstUnitsToWorld(CONFIG.tuning.HOUND_SWIM_SPEED);
  inst.hop_distance = locomotor.hop_distance;
  locomotor.hop_distance = 4;
});

// Lua 309-316
const OnExitWater: Lua.OnExitWater = luaFunction('OnExitWater', (inst: HoundInstance): void => {
  if (inst.landspeed) {
    inst.components.locomotor.runspeed = inst.landspeed;
  }
  if (inst.hop_distance) {
    inst.components.locomotor.hop_distance = inst.hop_distance;
  }
});

// Lua 318-322
const OnSave: Lua.OnSave = luaFunction('OnSave', (inst: HoundInstance, data): void => {
  if (inst.hasTag('pet_hound')) {
    data.ispet = true;
  }
  if (inst.hedgeitem !== undefined) {
    data.hedgeitem = inst.hedgeitem;
  }
});

// Lua 324-337
const OnLoad: Lua.OnLoad = luaFunction('OnLoad', (inst: HoundInstance, data): void => {
  if (data !== undefined) {
    if (data.ispet) {
      inst.addTag('pet_hound');
      if (inst.sg !== undefined) {
        inst.sg.goToState('idle');
      }
    }
    if (data.hedgeitem) {
      inst.hedgeitem = data.hedgeitem;
    }
  }
});

// Lua 339-342. Only a clay hound has the "statue" state tag.
const GetStatus: Lua.GetStatus = luaFunction('GetStatus', (inst: HoundInstance) =>
  inst.sg.hasStateTag('statue') ? 'STATUE' : undefined,
);

// Lua 386-401
const OnStartFollowing: Lua.OnStartFollowing = luaFunction('OnStartFollowing', (inst: HoundInstance, data): void => {
  if (inst.leadertask !== undefined) {
    inst.leadertask.Cancel();
    inst.leadertask = undefined;
  }
  if (data === undefined || data.leader === undefined) {
    inst.components.follower.maxfollowtime = undefined;
  } else if (data.leader.hasTag('player')) {
    inst.components.follower.maxfollowtime = tuning.HOUNDWHISTLE_EFFECTIVE_TIME * 1.5;
  } else {
    inst.components.follower.maxfollowtime = undefined;
    if (inst.components.entitytracker.GetEntity('leader') === undefined) {
      inst.components.entitytracker.TrackEntity('leader', data.leader);
    }
  }
});

// Lua 403-410
const RestoreLeader: Lua.RestoreLeader = luaFunction('RestoreLeader', (inst: HoundInstance): void => {
  inst.leadertask = undefined;
  const leader = inst.components.entitytracker.GetEntity('leader');
  if (leader !== undefined && !isDead(leader)) {
    inst.components.follower.SetLeader(leader);
    leader.PushEvent('restoredfollower', { follower: inst });
  }
});

// Lua 412-430
const OnStopFollowing: Lua.OnStopFollowing = luaFunction('OnStopFollowing', (inst: HoundInstance, data): void => {
  inst.leader_offset = undefined;
  let leader = inst.components.entitytracker.GetEntity('leader');
  if (!inst.components.health.IsDead()) {
    if (leader !== undefined && !isDead(leader)) {
      inst.leadertask = inst.DoTaskInTime(0.2, () => RestoreLeader(inst));
    }
  } else {
    //temp bridge until replaced by an actual hound_corpse.
    //otherwise, there's a tiny window during the death anim for too many
    //hounds to be summoned.
    if (leader === undefined && data?.leader?.isValid()) {
      leader = data.leader;
    }
    // Lua fails here without any leader.
    if (inst.isValid()) {
      (leader as Partial<WargInstance> | undefined)?.RememberFollowerCorpse?.(inst);
    }
  }
});

// Lua 432-445. Not ported (Lua 435-438): the mutatedwarg leader, and with it Follower:KeepLeaderOnAttacked; no follower
// here keeps its leader on an attack, so LoseLeaderOnAttacked (Lua 442) has nothing to undo.
const OnChangedLeader: Lua.OnChangedLeader = luaFunction('OnChangedLeader', (inst: HoundInstance, _new): void => {
  //ignore if new is nil, (always nil upon death)
  if (_new !== undefined) {
    inst.forcemutate = undefined;
    inst.wargleader = undefined;
  }
});

/** The entitytracker of a houndcorpse. */
const corpseTracker = (corpse: PrefabInstance) =>
  (corpse.components as { entitytracker: EntityTracker<PrefabInstance> }).entitytracker;

// Lua 447-457. Not ported (Lua 448-451): the warg, as wargleader is never set without the mutatedwarg.
const SaveCorpseData: Lua.SaveCorpseData = luaFunction('SaveCorpseData', (inst: HoundInstance, corpse): void => {
  const home = inst.components.homeseeker && inst.components.homeseeker.GetHome();
  if (home !== undefined) {
    corpseTracker(corpse).TrackEntity('hound_home', home);
  }
});

/** What a hound's and a warglet's fn bind of the world. */
export function BindHoundWorld(inst: HoundInstance): void {
  inst.BindWorld({});
  // Map:IsAboveGroundAtPoint(x, y, z, allow_water): the walkable land, and the ocean too when water is allowed.
  inst.world = CreateBrainWorld();
}

/** AnimState:SetBank and SetBuild with the prefab's ANIM assets, and the clip clock of the bank it is on. */
export function SetHoundArt(
  inst: HoundInstance,
  config: { readonly animationArchives: readonly string[]; readonly buildArchive: string; readonly bank: string },
  sprites: { readonly archives: unknown },
): void {
  const archives = sprites.archives as NonNullable<Parameters<SpriteState['setAnimState']>[1]>;
  inst.animstate = new AnimPlayback(LAND_TIMINGS.lengths, name => inst.PushEvent(name), LAND_TIMINGS.frameRates);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.BindPlayback(inst.animstate, bank => (bank === WATER_BANK ? WATER_TIMINGS : LAND_TIMINGS));
  inst.AnimState.DeclareAnimationAssets(bankArchives(config), archives);
  inst.AnimState.SetBank(config.bank);
  inst.AnimState.SetBuild(config.buildArchive);
  inst.sprite.setAnimState(inst.AnimState.json, archives);
}

/** AddComponent("amphibiouscreature") with SetBanks(bank, bank.."_water"). */
export function AddAmphibiousCreature(inst: HoundInstance): AmphibiousCreature {
  const amphibiouscreature = addComponent(inst, 'amphibiouscreature', AmphibiousCreature, {
    IsPassableAtPoint: p => TheWorld.Map.IsPassableAtPoint(p.x, p.y, p.z),
    IsVisualGroundAtPoint: p => inst.IsVisualGroundAtPoint(p),
  });
  amphibiouscreature.SetBanks(CONFIG.bank, WATER_BANK);
  return amphibiouscreature;
}

/** TheWorld.state.isday, and WatchWorldState("stopday", OnStopDay), which runs as the day ends. */
export function WatchDay(inst: HoundInstance, onstopday: () => void): void {
  const cycle = TheWorld.state.watch(WorldContentKey.Cycle, stop => inst.onRemove(stop));
  inst.isday = {
    get value() {
      return cycle.value === 'day';
    },
    get: () => cycle.get() === 'day',
  } as ReadonlySignal<boolean>;
  let wasday = isDay(inst);
  inst.onRemove(
    createRenderEffect(() => {
      const day = cycle.get() === 'day';
      if (day !== wasday) {
        wasday = day;
        if (!day) {
          untrack(onstopday);
        }
      }
    }),
  );
}

/** health.lua SetVal's erosion of a dead hound that leaves no corpse, and the clip clock that sleeps with the entity. */
export function BindDeathFadeAndClock(
  inst: PrefabInstance & { erosion: ErodeAway; animstate: AnimPlayback; readonly components: { health: Health } },
): void {
  inst.erosion = new ErodeAway(
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    FRAMES,
    inst,
  );
  inst.components.health.SetDeathFade(() => {
    inst.persists = false;
    inst.addTag('NOCLICK');
    inst.erosion.start(2);
  });
  inst.onRemove(() => inst.erosion.dispose());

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
          inst.animstate.pause();
        } else if (status === 'active') {
          inst.animstate.resume();
        }
      });
    }),
  );
}

/** The parts of a definition a hound and a warglet share. */
export const houndDefinition = {
  // spawnfader OverrideMultColour: each hound draws with its own colour and opacity.
  assetOptions: { colour: [1, 1, 1], opacity: 1 },
  physics: {
    make: (inst: PrefabInstance, radius: number) => MakeCharacterPhysics(inst, CONFIG.physics.mass, radius),
    radius: CONFIG.physics.radius,
    followBody: true,
  },
} satisfies Partial<PrefabEntityDefinition<HoundInstance>>;

/** The arguments of fncommon that the prefabs differ in. */
interface HoundVariant {
  readonly prefab: HoundId;
  /** The build, and the archives that hold it and the bank. */
  readonly art: Parameters<typeof houndArt>[0];
  /** What a haunt can change it into. */
  readonly morphlist?: readonly HoundId[];
  readonly brain: (inst: HoundInstance) => HoundBrain | MoonBeastBrain;
  readonly tag?: string;
  readonly amphibious?: boolean;
  readonly canlunarmutate?: boolean;
}

/** Lua 459-608: fncommon on the master sim, in its order. */
function fncommon(
  position: ReadonlyVector3,
  sprites: { readonly archives: unknown },
  { prefab, art, morphlist, brain, tag, amphibious = false, canlunarmutate = false }: HoundVariant,
): HoundInstance {
  const { clips } = CONFIG;
  const inst = new HoundInstance(prefab, new SpriteState({ name: clips.idle.name, billboard: true }));
  inst.setPosition(position.x, 0, position.z);
  BindHoundWorld(inst);

  // Lua 464-473. MakeCharacterPhysics is the definition's physics.
  inst.AddSoundEmitter();
  // Lua 467, 472
  inst.AddDynamicShadow().SetSize(2.5, 1.5);
  inst.SetFourFaced();

  // Lua 475-480
  for (const name of CONFIG.tags) {
    inst.addTag(name);
  }
  // Lua 482-493
  if (tag !== undefined) {
    inst.addTag(tag);
    if (tag === 'lunar_aligned') {
      inst.addTag('soulless'); // no wortox souls
    }
  }

  // Lua 499-506
  SetHoundArt(inst, art, sprites);
  inst.AnimState.PlayAnimation(clips.idle.name);
  if (amphibious && art.buildArchive !== CONFIG.buildArchive) {
    inst.AnimState.OverrideSymbol('shadow_ripple', CONFIG.build, 'shadow_ripple');
    inst.AnimState.OverrideSymbol('water_ripple', CONFIG.build, 'water_ripple');
  }

  // Lua 508
  addComponent(inst, 'spawnfader', SpawnFader);

  // Lua 519
  inst.sounds = sounds;

  // Lua 521-522. The components the stategraph and the brains reach are added before either runs, below.
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, {
    pathcaps: amphibious ? { allowocean: true } : undefined,
  });
  locomotor.runspeed = dstUnitsToWorld(tuning.HOUND_SPEED);

  // Lua 524-525
  inst.SetStateGraph(entity => HoundStateGraph(entity));
  inst.sg.mem.nolunarmutate = !canlunarmutate;

  // Lua 527-543. The pathcaps reach the path finder through the locomotor's options.
  if (amphibious) {
    const embarker = addComponent(inst, 'embarker', Embarker, WORLD_SCALE);
    embarker.embark_speed = tuning.HOUND_SPEED;
    embarker.antic = true;
    locomotor.SetAllowPlatformHopping(true);
    const amphibiouscreature = AddAmphibiousCreature(inst);
    amphibiouscreature.SetEnterWaterFn(() => OnEnterWater(inst));
    amphibiouscreature.SetExitWaterFn(() => OnExitWater(inst));
  }

  // Lua 545
  inst.SetBrain(brain);

  // Lua 547-550
  const follower = addComponent(inst, 'follower', Follower<PrefabInstance>, (leader, distance) =>
    inst.IsNear(leader, distance),
  );
  follower.OnChangedLeader = (_, new_leader, prev_leader) => OnChangedLeader(inst, new_leader, prev_leader);
  addComponent(inst, 'entitytracker', EntityTracker<PrefabInstance>);

  // Lua 552-553
  const health = addComponent(inst, 'health', Health, undefined);
  health.SetMaxHealth(CONFIG.health);

  // Lua 555-556
  addComponent(inst, 'sanityaura', SanityAura).aura = CONFIG.sanityAura;

  // Lua 558-564
  const combat = addComponent(inst, 'combat', Combat);
  combat.SetDefaultDamage(CONFIG.combat.damage);
  combat.SetAttackPeriod(CONFIG.combat.attackPeriod);
  combat.SetRetargetFunction(CONFIG.combat.retargetPeriod, () => retargetfn(inst));
  combat.SetKeepTargetFunction((_, target) => KeepTarget(inst, target));
  combat.SetHurtSound(inst.sounds.hurt);
  combat.lastwasattackedtime = -Infinity; //for brain

  // Lua 566-570
  addComponent(inst, 'lootdropper', LootDropper).SetChanceLootTable('hound');
  addComponent(inst, 'inspectable', Inspectable).getstatus = () => GetStatus(inst);

  // Lua 580-583
  const eater = addComponent(inst, 'eater', Eater);
  eater.SetDiet(CONFIG.eater.diet, CONFIG.eater.preferredDiet);
  eater.SetCanEatHorrible();
  eater.SetStrongStomach(CONFIG.eater.strongStomach); // can eat monster meat!

  // Lua 585-590
  const sleeper = addComponent(inst, 'sleeper', Sleeper, () => inst.random(), WORLD_SCALE);
  sleeper.SetResistance(CONFIG.sleeper.resistance);
  // GetRandomWithVariance(6, 2)
  const { base, variance } = CONFIG.sleeper.testPeriod;
  sleeper.testperiod = base + (Math.random() * 2 - 1) * variance;
  sleeper.SetSleepTest(() => ShouldSleep(inst));
  sleeper.SetWakeTest((_, cycle) => ShouldWakeUp(inst, cycle));
  inst.ListenForEvent('newcombattarget', (_, data) => OnNewTarget(inst, data));

  // Lua 592-598
  if (morphlist !== undefined) {
    MakeHauntableChangePrefab(inst, morphlist);
    inst.components.hauntable.panicable = true;
    inst.ListenForEvent('spawnedfromhaunt', () => OnSpawnedFromHaunt(inst));
  } else {
    MakeHauntablePanic(inst);
  }

  // Lua 601-602
  WatchDay(inst, () => OnStopDay(inst));
  inst.OnEntitySleep = () => OnEntitySleep(inst);

  // Lua 606-607
  inst.OnSave = OnSave;
  inst.OnLoad = OnLoad;
  inst.SaveCorpseData = corpse => SaveCorpseData(inst, corpse);

  // Lua 609-612
  inst.ListenForEvent('attacked', (_, data) => OnAttacked(inst, data as Parameters<Lua.OnAttacked>[1]));
  inst.ListenForEvent('onattackother', (_, data) => OnAttackOther(inst, data as Parameters<Lua.OnAttackOther>[1]));
  inst.ListenForEvent('startfollowing', (_, data) =>
    OnStartFollowing(inst, data as Parameters<Lua.OnStartFollowing>[1]),
  );
  inst.ListenForEvent('stopfollowing', (_, data) => OnStopFollowing(inst, data as Parameters<Lua.OnStopFollowing>[1]));

  BindDeathFadeAndClock(inst);
  return inst;
}

type Fn = (position: ReadonlyVector3, sprites: { readonly archives: unknown }) => HoundInstance;

// Lua 610-629
const fndefault: Fn = (position, sprites) => {
  const inst = fncommon(position, sprites, {
    prefab: HOUND_ID,
    art: HOUND_CONFIG,
    morphlist: [FIREHOUND_ID, ICEHOUND_ID],
    brain: entity => new HoundBrain(entity),
    amphibious: true,
    canlunarmutate: true,
  });

  MakeMediumFreezableCharacter(inst, HOUND_CONFIG.freezable.shatterSymbol);
  MakeMediumBurnableCharacter(inst, HOUND_CONFIG.burnable.fxSymbol);

  // Not ported (Lua 623-624): halloweenmoonmutable into "mutatedhound"; that component is not ported.
  inst.spawn_lunar_mutated_tuning = HOUNDCORPSE_CONFIG.mutatedTuning;
  return inst;
};

// Lua 631-641
const NUM_HOUND_FIRE = FIREHOUND_CONFIG.explosion.count;
const DoFireExplosion: Lua.DoFireExplosion = luaFunction('DoFireExplosion', (inst: HoundInstance, data): void => {
  const loading = data !== undefined && data.cause === 'file_load';
  if (loading) {
    return;
  }

  inst.SoundEmitter.PlaySound(FIREHOUND_CONFIG.explosion.sound);
  for (let i = 1; i <= NUM_HOUND_FIRE; i++) {
    inst.components.lootdropper.SpawnLootPrefab(HOUNDFIRE_ID);
  }
});

// Lua 643-664
const fnfire: Fn = (position, sprites) => {
  const inst = fncommon(position, sprites, {
    prefab: FIREHOUND_ID,
    art: FIREHOUND_CONFIG,
    morphlist: FIREHOUND_CONFIG.hauntPrefabs,
    brain: entity => new HoundBrain(entity),
    amphibious: true,
  });
  const { tuning } = FIREHOUND_CONFIG;

  const freezable = MakeMediumFreezableCharacter(inst, FIREHOUND_CONFIG.freezable.shatterSymbol);
  freezable.SetResistance(FIREHOUND_CONFIG.freezable.resistance); //because fire

  const { combat, locomotor, health, lootdropper } = inst.components;
  combat.SetDefaultDamage(tuning.FIREHOUND_DAMAGE);
  combat.SetAttackPeriod(tuning.FIREHOUND_ATTACK_PERIOD);
  locomotor.runspeed = dstUnitsToWorld(tuning.FIREHOUND_SPEED);
  health.SetMaxHealth(tuning.FIREHOUND_HEALTH);
  lootdropper.SetChanceLootTable('hound_fire');

  inst.ListenForEvent('death', (_, data) => DoFireExplosion(inst, data));
  return inst;
};

// Lua 666-686
const DoIceExplosion: Lua.DoIceExplosion = luaFunction('DoIceExplosion', (inst: HoundInstance, data): void => {
  const loading = data !== undefined && data.cause === 'file_load';
  if (loading) {
    return;
  }

  const { explosion } = ICEHOUND_CONFIG;
  const freezable = inst.components.freezable ?? MakeMediumFreezableCharacter(inst, explosion.shatterSymbol);
  freezable.SpawnShatterFX();
  removeComponent(inst, 'freezable');
  const { x, y, z } = inst.getPosition();
  const ents = TheSim.FindEntities(x, y, z, dstUnitsToWorld(explosion.radius), explosion.mustTags, explosion.cantTags);
  for (const v of ents) {
    if (v.components.freezable !== undefined) {
      v.components.freezable.AddColdness(explosion.coldness);
    }
  }

  inst.SoundEmitter.PlaySound(explosion.sound);
});

// Lua 688-708
const fncold: Fn = (position, sprites) => {
  const inst = fncommon(position, sprites, {
    prefab: ICEHOUND_ID,
    art: ICEHOUND_CONFIG,
    morphlist: ICEHOUND_CONFIG.hauntPrefabs,
    brain: entity => new HoundBrain(entity),
    amphibious: true,
  });
  const { tuning } = ICEHOUND_CONFIG;

  MakeMediumBurnableCharacter(inst, ICEHOUND_CONFIG.burnable.fxSymbol);

  const { combat, locomotor, health, lootdropper } = inst.components;
  combat.SetDefaultDamage(tuning.ICEHOUND_DAMAGE);
  combat.SetAttackPeriod(tuning.ICEHOUND_ATTACK_PERIOD);
  locomotor.runspeed = dstUnitsToWorld(tuning.ICEHOUND_SPEED);
  health.SetMaxHealth(tuning.ICEHOUND_HEALTH);
  lootdropper.SetChanceLootTable('hound_cold');

  inst.ListenForEvent('death', (_, data) => DoIceExplosion(inst, data));
  return inst;
};

// Lua 710-720
const OnMoonPetrify: Lua.OnMoonPetrify = luaFunction('OnMoonPetrify', (inst: HoundInstance): void => {
  if (!inst.components.health.IsDead() && (!inst.sg.hasStateTag('busy') || inst.IsAsleep())) {
    const pos = inst.getPosition();
    const rot = inst.rotation;
    inst.remove();
    const { gargoyles } = MOONHOUND_CONFIG;
    const gargoyle = SpawnPrefab(gargoyles[Math.floor(Math.random() * gargoyles.length)], pos) as GargoyleInstance;
    gargoyle.setRotation(rot);
    gargoyle.Petrify();
  }
});

// Lua 722-727
const OnMoonTransformed: Lua.OnMoonTransformed = luaFunction('OnMoonTransformed', (inst: HoundInstance, data): void => {
  if (data.old.prefab !== 'hound') {
    SpawnPrefab('small_puff', inst.getPosition());
  }
  inst.sg.goToState('taunt');
});

// Lua 729-754
const fnmoon: Fn = (position, sprites) => {
  const inst = fncommon(position, sprites, {
    prefab: MOONHOUND_ID,
    art: HOUND_CONFIG,
    brain: entity => new MoonBeastBrain(entity),
    tag: 'moonbeast',
  });

  // inst:SetPrefabNameOverride("hound")
  inst.nameoverride = HOUND_ID;

  const freezable = MakeMediumFreezableCharacter(inst, MOONHOUND_CONFIG.freezable.shatterSymbol);
  MakeMediumBurnableCharacter(inst, MOONHOUND_CONFIG.burnable.fxSymbol);

  freezable.SetDefaultWearOffTime(tuning.MOONHOUND_FREEZE_WEAR_OFF_TIME);

  const { combat, locomotor, health } = inst.components;
  combat.SetDefaultDamage(tuning.MOONHOUND_DAMAGE);
  combat.SetAttackPeriod(tuning.MOONHOUND_ATTACK_PERIOD);
  combat.SetRetargetFunction(MOONHOUND_CONFIG.combat.retargetPeriod, () => moon_retargetfn(inst));
  combat.SetKeepTargetFunction((_, target) => moon_keeptargetfn(inst, target));
  locomotor.runspeed = dstUnitsToWorld(tuning.MOONHOUND_SPEED);
  health.SetMaxHealth(tuning.MOONHOUND_HEALTH);

  inst.ListenForEvent('moonpetrify', () => OnMoonPetrify(inst));
  inst.ListenForEvent('moontransformed', (_, data) =>
    OnMoonTransformed(inst, data as Parameters<Lua.OnMoonTransformed>[1]),
  );
  return inst;
};

// Lua 791-804. Not ported (Lua 792-797): the warg, as in SaveCorpseData.
const LoadCorpseData: Lua.LoadCorpseData = luaFunction('LoadCorpseData', (inst: HoundInstance, corpse): void => {
  const home = corpseTracker(corpse).GetEntity('hound_home');
  if (home !== undefined) {
    (
      home.components as unknown as { childspawner: { TakeOwnership(child: PrefabInstance): void } }
    ).childspawner.TakeOwnership(inst);
    corpseTracker(corpse).ForgetEntity('hound_home');
  }
});

// Lua 806-830
const fnmutated: Fn = (position, sprites) => {
  const inst = fncommon(position, sprites, {
    prefab: MUTATEDHOUND_ID,
    art: MUTATEDHOUND_CONFIG,
    brain: entity => new HoundBrain(entity),
    tag: 'lunar_aligned',
    amphibious: true,
  });
  const { tuning } = MUTATEDHOUND_CONFIG;

  inst.sounds = sounds_mutated;
  inst.sg.mem.nocorpse = true;
  inst.save_in_foreign_childspawner = true;
  inst.LoadCorpseData = corpse => LoadCorpseData(inst, corpse);

  MakeMediumFreezableCharacter(inst, MUTATEDHOUND_CONFIG.freezable.shatterSymbol);
  MakeMediumBurnableCharacter(inst, MUTATEDHOUND_CONFIG.burnable.fxSymbol);

  const { combat, health, lootdropper } = inst.components;
  health.SetMaxHealth(tuning.MUTATEDHOUND_HEALTH);

  combat.SetDefaultDamage(tuning.MUTATEDHOUND_DAMAGE);
  combat.SetAttackPeriod(tuning.MUTATEDHOUND_ATTACK_PERIOD);

  lootdropper.SetChanceLootTable('mutatedhound');

  return inst;
};

/** The fire a dying firehound throws: only its burnable's flames are drawn. */
export class HoundFireInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    inventoryphysics: InventoryPhysics;
    burnable: Burnable;
    propagator: Propagator;
  };
}

// Lua 832-855
function fnfiredrop(position: ReadonlyVector3): HoundFireInstance {
  const CONFIG = FIREHOUND_CONFIG.houndfire;
  const inst = new HoundFireInstance(HOUNDFIRE_ID, new SpriteState({ name: '', none: true, billboard: true }));
  inst.setPosition(position.x, 0, position.z);
  inst.BindWorld({});

  MakeInventoryPhysics(inst, CONFIG.physics.mass, CONFIG.physics.radius);
  addComponent(inst, 'inventoryphysics', InventoryPhysics, WORLD_SCALE);

  MakeLargeBurnable(inst, CONFIG.burnTime.base + Math.random() * CONFIG.burnTime.variance);
  MakeLargePropagator(inst);

  //Remove the default handlers that toggle persists flag
  inst.components.burnable.SetOnIgniteFn(undefined);
  inst.components.burnable.SetOnExtinguishFn(() => inst.remove());
  inst.components.burnable.Ignite();
  return inst;
}

/** The hound, firehound, icehound, moonhound, mutatedhound and houndfire of the Prefab list, Lua 919-927. */
export function houndPrefabs(): Record<HoundId, PrefabEntityDefinition<HoundInstance>> & {
  [HOUNDFIRE_ID]: PrefabEntityDefinition<HoundFireInstance>;
} {
  const definition = (prefab: HoundId, fn: Fn): PrefabEntityDefinition<HoundInstance> => ({
    fn: (position, sprites) => fn(position, sprites),
    assets: HOUND_ART[prefab],
    ...houndDefinition,
  });
  return {
    [HOUND_ID]: definition(HOUND_ID, fndefault),
    [FIREHOUND_ID]: definition(FIREHOUND_ID, fnfire),
    [ICEHOUND_ID]: definition(ICEHOUND_ID, fncold),
    [MOONHOUND_ID]: definition(MOONHOUND_ID, fnmoon),
    [MUTATEDHOUND_ID]: definition(MUTATEDHOUND_ID, fnmutated),
    [HOUNDFIRE_ID]: { fn: position => fnfiredrop(position), targetable: false },
  };
}

export const houndRegistration = {
  create: houndPrefabs,
  families: {
    hounds: definePrefabIds([HOUND_ID, FIREHOUND_ID, ICEHOUND_ID, MOONHOUND_ID, MUTATEDHOUND_ID], true),
    houndfires: definePrefabIds([HOUNDFIRE_ID], true),
  },
};
