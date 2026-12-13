import { Vector3 } from 'three';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState } from '@dontstarve-web/display';
import {
  createRenderEffect,
  untrack,
  WorldContentKey,
  type GetWatchWorldContent,
  type ReadonlySignal,
  type WorldPhase,
} from '@dontstarve-web/signals';
import type { BrainEntity, BrainWorld } from '../../behaviours/src/types';
import { FruitDragonBrain, type FruitDragonBrainInst, type FruitDragonHome } from '../../brains/src/fruitdragonbrain';
import { AnimState } from '../../componets/src/animstate';
import { Combat, type CombatActor, type CombatInst } from '../../componets/src/combat';
import type { ComponentUpdates } from '../../componets/src/componentUpdates';
import { EntityTracker } from '../../componets/src/entitytracker';
import type { EventData } from '../../componets/src/entityEvents';
import { ErodeAway } from '../../componets/src/erodeaway';
import type { Freezable } from '../../componets/src/freezable';
import { Hauntable } from '../../componets/src/hauntable';
import { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { LocoMotor } from '../../componets/src/locomotor';
import { LootDropper, SetSharedLootTable, type LootSpawn } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import { Sleeper } from '../../componets/src/sleeper';
import { Timer } from '../../componets/src/timer';
import {
  FruitDragonStateGraph,
  type FruitDragonSounds,
  type FruitDragonStateInst,
} from '../../stategraphs/src/SGfruitdragon';
import { addComponent } from './components';
import { FRUITDRAGON_CONFIG as CONFIG } from './generated/fruitdragon.schema';
import { definePrefabIds } from './prefabRegistration';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import type { EntityPersistData } from './saveRecord';
import type { SoundEmitter } from './soundEmitter';
import { MakeCharacterPhysics, MakeSmallFreezableCharacter } from './standardcomponents';
import type { ReadonlyVector3 } from './transform';
import type { PrefabWorldContext } from './worldContext';

export const FRUITDRAGON_ID = CONFIG.prefab;

/**
 * prefabs/fruitdragon.lua. Not ported: drownable (Lua 444; no drownable component), DynamicShadow (Lua 381, 384),
 * GetDebugString (Lua 348-354, 476-477; no debug string view), and MakeHauntablePanicAndIgnite's ignite branch, which
 * the source comments out.
 */

/** TheWorld and SpawnPrefab as fruitdragon.lua and its brain reach them. */
export type FruitDragonWorld = Pick<PrefabWorldContext, 'scheduler' | 'physics' | 'pathfinder'> & {
  getWatchWorldContent: GetWatchWorldContent;
  componentUpdates?: ComponentUpdates;
  fx?: Pick<import('./world_fx').WorldFx, 'shatter'>;
  /** Map:IsAboveGroundAtPoint and IsVisualGroundAtPoint: land the creature can stand on. */
  isWalkable(position: Vector3): boolean;
  spawnLoot: LootSpawn;
};

const { tuning } = CONFIG;
const LENGTHS = new Map(Object.entries(CONFIG.clipSeconds));
/** Lua 3-8, and frozen.zip for the frozen states' swap_frozen symbol. */
export const FRUITDRAGON_ART = {
  animationArchive: CONFIG.archive,
  buildArchives: [CONFIG.build, CONFIG.ripeBuild, 'frozen.zip'],
  bank: CONFIG.bank,
};

// Lua 16-24.
SetSharedLootTable('fruit_dragon', [['plantmeat', 1.0]]);
SetSharedLootTable('fruit_dragon_ripe', [['dragonfruit', 1.0]]);

/** inst.Light: Lua 393-397, in world units. */
const LIGHT = {
  radius: dstUnitsToWorld(CONFIG.light.radius),
  falloff: CONFIG.light.falloff,
  intensity: CONFIG.light.intensity,
  colour: CONFIG.light.colour,
} as const;

/** tuning.lua HAUNT_CHANCE_ALWAYS. */
const HAUNT_CHANCE_ALWAYS = 1;

type FruitDragonComponents = PrefabInstance['components'] & {
  timer: Timer;
  inspectable: Inspectable;
  health: Health;
  combat: Combat;
  entitytracker: EntityTracker<FruitDragonHomeInst>;
  lootdropper: LootDropper;
  sleeper: Sleeper;
  locomotor: LocoMotor;
  freezable: Freezable;
  hauntable: Hauntable;
};

/** A heat source the dragon can call home. */
type FruitDragonHomeInst = PrefabInstance & FruitDragonHome;

/** fruitdragon.lua's inst: the fields fn keeps on it, and the engine's AnimState clock its stategraph waits on. */
export class FruitDragonInstance extends PrefabInstance implements FruitDragonStateInst, FruitDragonBrainInst {
  declare readonly components: FruitDragonComponents;
  declare sg: ReturnType<typeof FruitDragonStateGraph>;
  declare brain: FruitDragonBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  /** The logical clip clock behind inst.AnimState, whose animover the stategraph waits on. */
  animstate!: AnimState;
  sounds: FruitDragonSounds = CONFIG.sounds;
  _sleep_interrupted = true;
  _wakeup_time = 0;
  _nap_time = -Infinity;
  sleep_variance = 0;
  _is_ripe = false;
  _ripen_pending?: boolean;
  _unripen_pending?: boolean;
  _min_challenge_attacks = 0;
  _findnewhometask?: EntityTask;
  _entitysleeptime?: number;
  /** TheWorld as the brain reads it, with TheWorld.state.isnight. */
  world!: BrainWorld & { readonly isNight: boolean };
  /** inst.Light:Enable over the light the entity declares. */
  readonly Light = { Enable: (enable: boolean) => this.light.set(enable ? LIGHT : null) };
  /** inst.MakeRipe = MakeRipe / inst.MakeUnripe = MakeUnripe, called as inst:MakeRipe(force). */
  MakeRipe!: (force?: boolean) => void;
  MakeUnripe!: (force?: boolean) => void;
  isWalkable!: FruitDragonWorld['isWalkable'];
  erosion?: ErodeAway;

  // conventions-allow instance-method: GetTime(), read by the brain and the stategraph.
  getTime(): number {
    return this.GetTime();
  }

  // conventions-allow instance-method: math.random(), read by the brain and the stategraph.
  random(): number {
    return Math.random();
  }

  // conventions-allow instance-method: EntityScript:DropDeathLoot; deathloothandler is not ported.
  DropDeathLoot(): void {
    this.components.lootdropper.DropLoot(this.getPosition());
  }

  // conventions-allow instance-method: EntityScript:GetDeathLootLevel; deathloothandler is not ported.
  GetDeathLootLevel(): number {
    return 0;
  }

  // conventions-allow instance-method: Transform:SetRotation drives the source's four facings.
  override setRotation(degrees: number): void {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, CONFIG.facings);
  }
}

/** A fruit dragon another one reads: only fruit dragons carry the "fruitdragon" tag. */
const asFruitDragon = (target: { hasTag(tag: string): boolean }) => target as unknown as FruitDragonInstance;

/** EntityScript:IsOnValidGround: visual ground at the entity's position; no platform is ported. */
const IsOnValidGround = (inst: FruitDragonInstance, entity: PrefabInstance) => inst.isWalkable(entity.getPosition());

/** Lua 26-29. */
const IsBetterHeatSource = luaFunction(
  'IsBetterHeatSource',
  (heat_source: PrefabInstance, inst: FruitDragonInstance, cur_heat: number): boolean => {
    const heat = heat_source.components.heater && heat_source.components.heater.GetHeat(inst);
    return heat !== undefined && heat_source.components.heater!.IsExothermic() && heat > cur_heat;
  },
);

/** Lua 31-32. */
const HEATSOURCE_MUST_TAGS = ['HASHEATER'];
const HEATSOURCE_CANT_TAGS = ['monster'];

/** Lua 34-69. */
const FindNewHome = luaFunction('FindNewHome', (inst: FruitDragonInstance): void => {
  if (
    inst.components.timer.TimerExists('panicing') ||
    inst.components.sleeper.IsAsleep() ||
    inst.components.combat.target !== undefined
  ) {
    return;
  }

  const home = inst.components.entitytracker.GetEntity('home');
  let new_home: FruitDragonHomeInst | undefined;
  let cur_heat = 0;
  if (home && home.components.heater && inst.IsNear(home, dstUnitsToWorld(tuning.KEEP_HOME_RANGE))) {
    const heat = home.components.heater.GetHeat(inst);
    if (heat !== undefined && home.components.heater.IsExothermic() && heat > 0 && IsOnValidGround(inst, home)) {
      new_home = home;
      cur_heat = heat;
    }
  }

  const heat_sources = inst.TheSim.FindEntities(
    inst.getPosition(),
    dstUnitsToWorld(inst.IsAsleep() ? tuning.ENTITY_SLEEP_FIND_HOME_RANGE : tuning.FIND_HOME_RANGE),
    HEATSOURCE_MUST_TAGS,
    HEATSOURCE_CANT_TAGS,
  );
  for (const v of heat_sources) {
    if (v !== inst && v !== new_home && IsBetterHeatSource(v, inst, cur_heat)) {
      new_home = v as FruitDragonHomeInst;
      break;
    }
  }

  if (new_home !== home) {
    if (home !== undefined) {
      inst.components.entitytracker.ForgetEntity('home');
    }
    if (new_home !== undefined) {
      inst.components.entitytracker.TrackEntity('home', new_home);
    }
  }
});

/** Lua 71-75. */
const OnNewTarget = luaFunction('OnNewTarget', (inst: FruitDragonInstance, data: EventData<'newcombattarget'>) => {
  if (data.target!.hasTag('fruitdragon')) {
    inst._min_challenge_attacks = inst._is_ripe ? 0 : 2;
  }
});

/** Lua 77-85. */
const KeepTarget = luaFunction('KeepTarget', (inst: FruitDragonInstance, target: CombatInst): boolean => {
  if (target.hasTag('fruitdragon')) {
    const dragon = asFruitDragon(target);
    return (
      (dragon.components.combat.target === undefined || dragon.components.combat.target.hasTag('fruitdragon')) &&
      !dragon.components.timer.TimerExists('panicing') &&
      inst.IsNear(dragon, dstUnitsToWorld(tuning.CHALLENGE_DIST))
    );
  }

  return target !== undefined; //inst:IsNear(target, TUNING.FRUITDRAGON.CHALLENGE_DIST * 2)
});

/** Lua 87-91. */
const ShouldTarget = luaFunction('ShouldTarget', (target: BrainEntity & { hasTag(tag: string): boolean }): boolean => {
  if (!target.hasTag('fruitdragon')) {
    return false;
  }
  const dragon = asFruitDragon(target);
  return !dragon.components.timer.TimerExists('panicing') && dragon.components.combat.target === undefined;
});

/** Lua 93. */
const FRUITDRAGON_TAGS = ['fruitdragon'];
/** Lua 94-106. */
const RetargetFn = luaFunction('RetargetFn', (inst: FruitDragonInstance): CombatInst | undefined => {
  if (
    (inst.components.sleeper === undefined || !inst.components.sleeper.IsAsleep()) &&
    !inst.components.timer.TimerExists('panicing')
  ) {
    if (inst.components.combat.target !== undefined && KeepTarget(inst, inst.components.combat.target)) {
      return inst.components.combat.target;
    } else if (inst.components.entitytracker.GetEntity('home') !== undefined) {
      const found =
        inst.world.findEntity(
          inst,
          dstUnitsToWorld(tuning.CHALLENGE_DIST),
          guy => ShouldTarget(asFruitDragon(guy)),
          FRUITDRAGON_TAGS,
        ) ??
        inst.world.findEntity(
          inst.components.entitytracker.GetEntity('home')!,
          dstUnitsToWorld(tuning.CHALLENGE_DIST),
          guy => guy !== inst && ShouldTarget(asFruitDragon(guy)),
          FRUITDRAGON_TAGS,
        );
      return found === undefined ? undefined : asFruitDragon(found);
    }
  }
  return undefined;
});

/** Lua 108-116. */
const OnAttacked = luaFunction('OnAttacked', (inst: FruitDragonInstance, data: EventData<'attacked'>): void => {
  const tracked = inst.components.entitytracker.GetEntity('home');
  const home =
    tracked !== undefined && tracked.components.inventoryitem !== undefined
      ? (tracked.components.inventoryitem.GetGrandOwner() ?? tracked)
      : tracked;

  if (data.attacker === home) {
    // if my home, or the thing holding it, attacked me then this is not my home any more
    inst.components.entitytracker.ForgetEntity('home');
  }
  inst.components.combat.SetTarget(data.attacker);
});

/** Lua 118-126. */
const doattack = luaFunction('doattack', (inst: FruitDragonInstance, data: EventData<'doattack'>): void => {
  if (data.target!.hasTag('fruitdragon')) {
    const target = asFruitDragon(data.target!);
    if (target.hasTag('sleeping') && target.components.sleeper !== undefined) {
      target.components.sleeper.WakeUp();
      target.PushEvent('wake_up_to_challenge');
    }
    target.components.combat.SuggestTarget(inst);
  }
});

/** Lua 128-132. */
const OnLostChallenge = luaFunction('OnLostChallenge', (inst: FruitDragonInstance): void => {
  inst.components.entitytracker.ForgetEntity('home');
  inst.components.timer.StartTimer('panicing', tuning.CHALLENGE_LOST_PANIC_TIME);
  inst.components.combat.DropTarget();
});

/** Lua 134-147. */
const onattackother = luaFunction(
  'onattackother',
  (inst: FruitDragonInstance, data: EventData<'onattackother'>): void => {
    if (data.target.hasTag('fruitdragon')) {
      if (!KeepTarget(inst, data.target)) {
        inst.components.combat.DropTarget();
      } else if (inst._min_challenge_attacks <= 0 && inst.random() < tuning.CHALLENGE_WIN_CHANCE) {
        asFruitDragon(data.target).PushEvent('lostfruitdragonchallenge');

        inst.components.combat.DropTarget();
        inst.components.combat.TryRetarget();
      }
      inst._min_challenge_attacks = inst._min_challenge_attacks - 1;
    }
  },
);

/** Lua 149-156, with the data combat.lua GetAttacked pushes with "blocked". */
const onblocked = luaFunction('onblocked', (inst: FruitDragonInstance, data: { attacker: CombatActor }): void => {
  if (data.attacker.hasTag('fruitdragon') && !inst.components.timer.TimerExists('panicing')) {
    inst.components.combat.SuggestTarget(asFruitDragon(data.attacker));
    if (inst.components.sleeper !== undefined) {
      inst.components.sleeper.WakeUp();
    }
  }
});

/** Lua 158-161. */
const GetRemainingTimeAwake = luaFunction('GetRemainingTimeAwake', (inst: FruitDragonInstance): number => {
  const max_awake_time =
    (tuning.AWAKE_TIME_MIN + inst.sleep_variance * tuning.AWAKE_TIME_VAR) *
    (inst._is_ripe ? tuning.AWAKE_TIME_RIPE_MOD : 1) *
    (inst.components.entitytracker.GetEntity('home') === undefined ? tuning.AWAKE_TIME_HOMELESS_MOD : 1);
  return max_awake_time - (inst.GetTime() - inst._wakeup_time);
});

/** Lua 163-166. */
const GetRemainingNapTime = luaFunction('GetRemainingNapTime', (inst: FruitDragonInstance): number => {
  const max_awake_time =
    (tuning.NAP_TIME_MIN + inst.sleep_variance * tuning.NAP_TIME_VAR) *
    (inst._is_ripe ? tuning.NAP_TIME_RIPE_MOD : 1) *
    (inst.components.entitytracker.GetEntity('home') ? tuning.NAP_TIME_HOMELESS_MOD : 1);
  return max_awake_time - (inst.GetTime() - inst._nap_time);
});

/** Lua 168-171. */
const StartNextNapTimer = luaFunction('StartNextNapTimer', (inst: FruitDragonInstance): void => {
  inst._wakeup_time = inst.GetTime();
  inst.sleep_variance = inst.random();
});

/** Lua 173-176. */
const StartNappingTimer = luaFunction('StartNappingTimer', (inst: FruitDragonInstance): void => {
  inst._nap_time = inst.GetTime();
  inst.sleep_variance = inst.random();
});

/** Lua 178-181. */
const QueueRipen = luaFunction('QueueRipen', (inst: FruitDragonInstance): void => {
  inst._ripen_pending = !inst._is_ripe;
  inst._unripen_pending = false;
});

/** Lua 183-193. */
const MakeRipe = luaFunction('MakeRipe', (inst: FruitDragonInstance, force?: boolean): void => {
  if (inst._ripen_pending || force) {
    inst._ripen_pending = false;
    inst._is_ripe = true;

    inst.components.lootdropper.SetChanceLootTable('fruit_dragon_ripe');
    inst.components.combat.SetDefaultDamage(tuning.RIPE_DAMAGE);

    // AnimState:SetBuild, over the art's two builds.
    inst.sprite.setBuildArchive(CONFIG.ripeBuild);
  }
});

/** Lua 195-198. */
const QueueUnripe = luaFunction('QueueUnripe', (inst: FruitDragonInstance): void => {
  inst._ripen_pending = false;
  inst._unripen_pending = inst._is_ripe;
});

/** Lua 200-210. */
const MakeUnripe = luaFunction('MakeUnripe', (inst: FruitDragonInstance, force?: boolean): void => {
  if (inst._unripen_pending || force) {
    inst._unripen_pending = false;
    inst._is_ripe = false;

    inst.components.lootdropper.SetChanceLootTable('fruit_dragon');
    inst.components.combat.SetDefaultDamage(tuning.UNRIPE_DAMAGE);

    // AnimState:SetBuild, over the art's two builds.
    inst.sprite.setBuildArchive(CONFIG.build);
  }
});

/** Lua 212-219. */
const IsHomeGoodEnough = luaFunction(
  'IsHomeGoodEnough',
  (inst: FruitDragonInstance, dist: number, min_temp: number): boolean => {
    const home = inst.components.entitytracker.GetEntity('home');
    if (home && home.components.heater && inst.IsNear(home, dstUnitsToWorld(dist))) {
      const heat = home.components.heater.GetHeat(inst);
      return heat !== undefined && home.components.heater.IsExothermic() && heat >= min_temp;
    }
    return false;
  },
);

/** Lua 221-247. */
const Sleeper_SleepTest = luaFunction('Sleeper_SleepTest', (inst: FruitDragonInstance): boolean => {
  if (
    (inst.components.combat && inst.components.combat.target) ||
    inst.sg.hasStateTag('busy') ||
    inst.components.timer.TimerExists('panicing')
  ) {
    return false;
  }

  if (inst.components.entitytracker.GetEntity('home')) {
    if (
      (inst.world.isNight || GetRemainingTimeAwake(inst) <= 0) &&
      IsHomeGoodEnough(inst, tuning.NAP_DIST_FROM_HOME, tuning.NAP_MIN_HEAT)
    ) {
      if (inst._is_ripe && !IsHomeGoodEnough(inst, tuning.NAP_DIST_FROM_HOME, tuning.RIPEN_NAP_MIN_HEAT)) {
        QueueUnripe(inst);
      }

      return true;
    }
  } else {
    if (inst.world.isNight || GetRemainingTimeAwake(inst) <= 0) {
      if (inst._is_ripe) {
        QueueUnripe(inst);
      }

      return true;
    }
  }

  return false;
});

// TODO: on lose home, call: inst.components.sleeper:WakeUp()

/** Lua 249-264. */
const Sleeper_WakeTest = luaFunction('Sleeper_WakeTest', (inst: FruitDragonInstance): boolean => {
  if (inst.components.combat !== undefined && inst.components.combat.target !== undefined) {
    return true;
  }

  if (inst.world.isNight) {
    return false;
  }

  if (GetRemainingNapTime(inst) <= 0) {
    inst._sleep_interrupted = false;
    return true;
  }

  return false;
});

/** Lua 266-271. */
const Sleeper_OnSleep = luaFunction('Sleeper_OnSleep', (inst: FruitDragonInstance): void => {
  StartNappingTimer(inst);
  if (!inst.components.health.IsDead()) {
    inst.components.health.StartRegen(tuning.NAP_REGEN_AMOUNT, tuning.NAP_REGEN_INTERVAL);
  }
});

/** Lua 273-288. */
const Sleeper_OnWakeUp = luaFunction('Sleeper_OnWakeUp', (inst: FruitDragonInstance): void => {
  if (!inst._sleep_interrupted) {
    if (
      !inst._ripen_pending &&
      !inst._is_ripe &&
      IsHomeGoodEnough(inst, tuning.NAP_DIST_FROM_HOME, tuning.RIPEN_NAP_MIN_HEAT)
    ) {
      QueueRipen(inst);
    }
  }

  if (!inst.components.health.IsDead()) {
    inst.components.health.StopRegen();
  }

  StartNextNapTimer(inst);
  inst._sleep_interrupted = true; // reseting it
});

/** Lua 290-292. */
const OnSave = luaFunction('OnSave', (inst: FruitDragonInstance, data: EntityPersistData): void => {
  data._is_ripe = inst._is_ripe;
});

/** Lua 294-298. */
const OnLoad = luaFunction('OnLoad', (inst: FruitDragonInstance, data: EntityPersistData | undefined): void => {
  if (data !== undefined && data._is_ripe) {
    inst.MakeRipe(true);
  }
});

/** Lua 300-309. */
const OnEntitySleep = luaFunction('OnEntitySleep', (inst: FruitDragonInstance): void => {
  inst.components.health.StopRegen();

  if (inst._findnewhometask !== undefined) {
    inst._findnewhometask.Cancel();
    inst._findnewhometask = undefined;
  }

  inst._entitysleeptime = inst.GetTime();
});

/** Lua 311-342. */
const OnEntityWake = luaFunction('OnEntityWake', (inst: FruitDragonInstance): void => {
  if (inst._entitysleeptime === undefined) {
    return;
  }

  const dt = inst.GetTime() - inst._entitysleeptime;
  if (dt > 1) {
    if (inst.components.entitytracker.GetEntity('home') === undefined) {
      FindNewHome(inst);
    }
    if (IsHomeGoodEnough(inst, tuning.KEEP_HOME_RANGE, tuning.RIPEN_NAP_MIN_HEAT)) {
      if (!inst._is_ripe) {
        inst.MakeRipe(true);
      }
    } else {
      if (inst._is_ripe) {
        inst.MakeUnripe(true);
      }
    }

    if (!inst.components.health.IsDead() && inst.components.health.IsHurt()) {
      const estimated_naps = Math.floor(dt / (40 + inst.random() * 20));
      inst.components.health.DoDelta(
        estimated_naps * (tuning.NAP_TIME_MIN / tuning.NAP_REGEN_INTERVAL) * tuning.NAP_REGEN_AMOUNT,
      ); // fake regen
    }
  }

  inst._findnewhometask = inst.DoPeriodicTask(3, FindNewHome, 0.1 + inst.random());

  if (!inst.components.health.IsDead() && inst.components.sleeper !== undefined && inst.components.sleeper.IsAsleep()) {
    inst.components.health.StartRegen(tuning.NAP_REGEN_AMOUNT, tuning.NAP_REGEN_INTERVAL, true);
  }
});

/** Lua 344-346. */
const GetStatus = luaFunction('GetStatus', (inst: FruitDragonInstance): string | undefined =>
  inst._is_ripe ? 'RIPE' : undefined,
);

// Not ported (Lua 348-354): no debug string view.
// local function GetDebugString(inst)
// 	return	"Home: " .. tostring(inst.components.entitytracker:GetEntity("home")) ..
// 			"\nRipe: " .. tostring(inst._is_ripe) ..
// 			(not inst:HasTag("sleeping") and ("\nSleep in: " .. tostring(GetRemainingTimeAwake(inst))) or ("\nAwake in: " .. tostring(GetRemainingNapTime(inst)))) ..
// 			"\n\n"
// 			.. inst:_GetDebugString()
// end

/** The brain's TheWorld: simutil.lua FindEntity and GetClosestInstWithTag over TheSim, the ground and the night. */
function CreateBrainWorld(inst: FruitDragonInstance, world: FruitDragonWorld, cycle: ReadonlySignal<WorldPhase>) {
  const origin = new Vector3();
  const at = (from: BrainEntity) => {
    const { x, y, z } = from.getPosition();
    return origin.set(x, y, z);
  };
  return {
    get isDay() {
      return cycle.value === 'day';
    },
    get isNight() {
      return cycle.value === 'night';
    },
    findEntity: (from, radius, fn, must, cant, oneOf) =>
      inst.TheSim.FindEntities(at(from), radius, must, cant, oneOf).find(
        entity => entity !== from && entity.IsVisible() && !entity.inlimbo && (!fn || fn(entity, from)),
      ),
    getClosestInstWithTag: (tags, from, radius) => {
      const [first, second] = inst.TheSim.FindEntities(at(from), radius, tags);
      return first !== from ? first : second;
    },
    isAboveGroundAtPoint: (x, y, z) => world.isWalkable(new Vector3(x, y, z)),
  } satisfies FruitDragonInstance['world'];
}

/** Each frame while awake: the brain and the locomotor; the physics binding moves the dragon with its body. */
function OnUpdate(inst: FruitDragonInstance, dt: number): void {
  if (inst.status.value !== 'active' || inst.components.health.IsDead()) {
    return;
  }
  inst.brain?.tick(inst.GetTime());
  inst.components.locomotor.update(dt);
}

/** Lua 374-490: fn on the master sim, in its order. */
function fn(world: FruitDragonWorld, position: ReadonlyVector3, sprites: { readonly archives: unknown }) {
  const { scheduler } = world;
  if (!scheduler) {
    throw new Error('fruitdragon needs the world scheduler');
  }
  const inst = new FruitDragonInstance(
    FRUITDRAGON_ID,
    new SpriteState({ name: CONFIG.clips[CONFIG.initialClip].name, billboard: true }),
  );
  inst.setPosition(position.x, 0, position.z);
  inst.BindScheduler(scheduler);
  inst.AddSoundEmitter();
  // Not ported (Lua 381, 384): no DynamicShadow is ported.
  // inst.entity:AddDynamicShadow()
  // inst.DynamicShadow:SetSize(2, 0.75)
  // Lua 385: Transform:SetFourFaced.
  inst.setRotation(0);

  // Lua 387: MakeCharacterPhysics is the definition's physics. Lua 389-391: SetBank / SetBuild are the definition's
  // assets; the build and symbols AnimState declares are drawn from inst.AnimState.
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives as Parameters<SpriteState['setAnimState']>[1]);
  inst.animstate = new AnimState(scheduler, LENGTHS, name => inst.PushEvent(name));
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.initialClip].name);

  // Lua 393-397: the light's settings are LIGHT; Light:Enable(false).
  inst.Light.Enable(false);

  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  const cleanup = (stop: () => void) => inst.onRemove(stop);
  inst.isWalkable = world.isWalkable;
  inst.world = CreateBrainWorld(inst, world, world.getWatchWorldContent(WorldContentKey.Cycle, cleanup));

  // Lua 411-414.
  inst.sounds = CONFIG.sounds;
  inst._sleep_interrupted = true;
  inst._wakeup_time = inst.GetTime();
  inst._nap_time = -Infinity;

  addComponent(inst, 'timer', Timer, scheduler);

  addComponent(inst, 'inspectable', Inspectable).getstatus = () => GetStatus(inst);

  const health = addComponent(inst, 'health', Health, undefined, scheduler);
  health.SetMaxHealth(tuning.HEALTH);
  health.fire_damage_scale = 0;

  const combat = addComponent(inst, 'combat', Combat, () => inst.getTime());
  combat.SetHurtSound(CONFIG.hurtSound);
  combat.hiteffectsymbol = CONFIG.hitEffectSymbol;
  combat.SetAttackPeriod(tuning.ATTACK_PERIOD);
  combat.SetDefaultDamage(tuning.UNRIPE_DAMAGE);
  combat.SetRange(dstUnitsToWorld(tuning.ATTACK_RANGE), dstUnitsToWorld(tuning.HIT_RANGE));
  combat.SetKeepTargetFunction((_inst, target) => KeepTarget(inst, target));
  combat.SetRetargetFunction(1, () => RetargetFn(inst));
  inst.ListenForEvent('doattack', (_inst, data) => doattack(inst, data as EventData<'doattack'>));
  inst.ListenForEvent('attacked', (_inst, data) => OnAttacked(inst, data as EventData<'attacked'>));
  inst.ListenForEvent('onattackother', (_inst, data) => onattackother(inst, data as EventData<'onattackother'>));
  inst.ListenForEvent('blocked', (_inst, data) => onblocked(inst, data as { attacker: CombatActor }));
  inst.ListenForEvent('newcombattarget', (_inst, data) => OnNewTarget(inst, data as EventData<'newcombattarget'>));

  addComponent(inst, 'entitytracker', EntityTracker<FruitDragonHomeInst>);

  addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot).SetChanceLootTable('fruit_dragon');

  // Not ported (Lua 444): no drownable component.
  // inst:AddComponent("drownable")

  const sleeper = addComponent(inst, 'sleeper', Sleeper, world.getWatchWorldContent, () => inst.random());
  sleeper.testperiod = CONFIG.sleeperTestPeriod;
  sleeper.SetWakeTest(() => Sleeper_WakeTest(inst));
  sleeper.SetSleepTest(() => Sleeper_SleepTest(inst));
  inst.ListenForEvent('gotosleep', () => Sleeper_OnSleep(inst));
  inst.ListenForEvent('onwakeup', () => Sleeper_OnWakeUp(inst));

  StartNextNapTimer(inst);

  const locomotor = addComponent(inst, 'locomotor', LocoMotor, {
    arriveDistance: dstUnitsToWorld(0.15),
    pathfinder: world.pathfinder,
  });
  locomotor.runspeed = dstUnitsToWorld(tuning.RUN_SPEED);
  locomotor.walkspeed = dstUnitsToWorld(tuning.WALK_SPEED);

  MakeSmallFreezableCharacter(inst, { scheduler, fx: world.fx });

  inst.MakeRipe = force => MakeRipe(inst, force);
  inst.MakeUnripe = force => MakeUnripe(inst, force);

  inst.SetBrain(entity => new FruitDragonBrain(entity));
  inst.SetStateGraph(entity => FruitDragonStateGraph(entity, scheduler));
  inst.sg.mem.burn_on_electrocute = true; //it's plant-based. will have the short stun, but won't actually burn though.

  // MakeHauntablePanicAndIgnite(inst): the ignite branch is commented out in the source.
  const hauntable = addComponent(inst, 'hauntable', Hauntable, scheduler);
  hauntable.panicable = CONFIG.hauntable.panicable;
  hauntable.SetCooldown(CONFIG.hauntable.cooldown);
  hauntable.SetOnHauntFn(() => {
    if (inst.random() <= HAUNT_CHANCE_ALWAYS) {
      hauntable.Panic(CONFIG.hauntPanicTime);
      return true;
    }
    return false;
  });

  inst._findnewhometask = inst.DoPeriodicTask(3, FindNewHome, 0.1 + inst.random());

  //    inst:ListenForEvent("moisturedelta", OnMoistureDelta)

  inst.ListenForEvent('lostfruitdragonchallenge', () => OnLostChallenge(inst));

  // Not ported (Lua 476-477): no debug string view.
  // inst._GetDebugString = inst.GetDebugString
  // inst.GetDebugString = GetDebugString

  inst.OnEntitySleep = OnEntitySleep;
  inst.OnEntityWake = OnEntityWake;
  if (inst.IsAsleep()) {
    OnEntitySleep(inst);
  }

  inst.OnSave = OnSave;
  inst.OnLoad = OnLoad;

  // health.lua SetVal: a dead fruit dragon erodes away after two seconds.
  const erosion = new ErodeAway(
    scheduler,
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    1 / 30,
  );
  inst.erosion = erosion;
  health.SetDeathFade(() => {
    inst.persists = false;
    inst.addTag('NOCLICK');
    erosion.start(2);
  });
  inst.onRemove(() => erosion.dispose());
  inst.onRemove(() => inst.light.set(null));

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
          inst.sg.pause();
          inst.animstate.pause();
        } else if (status === 'active') {
          inst.sg.resume();
          inst.animstate.resume();
        }
      });
    }),
  );
  if (world.componentUpdates) {
    inst.onRemove(world.componentUpdates.register({ OnUpdate: dt => OnUpdate(inst, dt) }));
  }
  return inst;
}

/** Prefab("fruitdragon", fn, assets, prefabs), Lua 492. */
export function fruitDragonPrefabs(
  world: FruitDragonWorld,
): Record<typeof FRUITDRAGON_ID, PrefabEntityDefinition<FruitDragonInstance>> {
  return {
    [FRUITDRAGON_ID]: {
      fn: (position, sprites) => fn(world, position, sprites),
      assets: FRUITDRAGON_ART,
      physics: {
        make: (inst, radius) => MakeCharacterPhysics(inst, CONFIG.physics.mass, radius),
        radius: CONFIG.physics.radius,
        followBody: true,
      },
      // A saved heading is the record's rotation, which the manager restores without SetRotation's facing.
      onSpawned: inst => inst.sprite.setFacingRotation(inst.transform.rotation, CONFIG.facings),
    },
  };
}

export const fruitDragonRegistration = {
  create: fruitDragonPrefabs,
  families: { fruitDragons: definePrefabIds([FRUITDRAGON_ID], true) },
};

/** fruitdragon.lua's Lua-visible pieces the tests drive. */
export { FindNewHome, IsHomeGoodEnough };
