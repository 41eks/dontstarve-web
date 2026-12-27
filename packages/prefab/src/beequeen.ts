import { SpriteState } from '@dontstarve-web/display';
import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { GetTime } from '@dontstarve-web/signals';
import { Vector3 } from 'three';
import type { BrainWorld } from '../../behaviours/src/types';
import { BeeQueenBrain } from '../../brains/src/beequeenbrain';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat, type CombatInst } from '../../componets/src/combat';
import { Commander } from '../../componets/src/commander';
import {
  ExplosiveResist,
  GroupTargeter,
  HealthTrigger,
  Inspectable,
  StuckDetection,
} from '../../componets/src/dragonflySignatures';
import { EpicScare } from '../../componets/src/epicscare';
import { ErodeAway } from '../../componets/src/erodeaway';
import type { Freezable } from '../../componets/src/freezable';
import { Health } from '../../componets/src/health';
import { KnownLocations } from '../../componets/src/knownlocations';
import { LocoMotor } from '../../componets/src/locomotor';
import { LootDropper, SetSharedLootTable, type LootSpawn } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import { SanityAura } from '../../componets/src/sanityaura';
import { Sleeper } from '../../componets/src/sleeper';
import { Timer } from '../../componets/src/timer';
import { BeeQueenStateGraph, type BeeQueenStateGraph as BeeQueenGraph } from '../../stategraphs/src/SGbeequeen';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { BEEGUARD_ID, beeGuardPrefabs, pauseAsleep, type BeeGuardInstance } from './beeguard';
import { addComponent } from './components';
import { BEEQUEEN_CONFIG as CONFIG } from './generated/beequeen.schema';
import type { BeeQueenHiveBaseInstance } from './beequeenhivegrown';
import type * as Lua from './generated/beequeen.schema';
import { HONEY_TRAIL_ID, honeyTrailPrefabs, type HoneyTrailInstance } from './honey_trail';
import { PrefabInstance, prefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { CreateBrainWorld } from './shadowcreature';
import { FindPlayersInRange } from './simutil';
import type { SoundEmitter } from './soundEmitter';
import {
  MakeFlyingGiantCharacterPhysics,
  MakeHugeFreezableCharacter,
  MakeLargeBurnableCharacter,
} from './standardcomponents';
import type { ReadonlyVector3 } from './transform';
import type { PrefabWorldContext } from './worldContext';

declare module '../../componets/src/entityEvents' {
  interface EntityEventData {
    /** beequeenbrain.lua's special moves and its and the guards' flight, at the bee itself. */
    screech: undefined;
    spawnguards: undefined;
    focustarget: undefined;
    flee: undefined;
  }
}

/**
 * prefabs/beequeen.lua. Not ported: PushMusic and _playingmusic (Lua 340-349, 393-396), as DynamicMusic has no
 * triggeredevent; inspectable:RecordViews (Lua 403).
 */
export const BEEQUEEN_ID = CONFIG.prefab;

const { tuning: TUNING } = CONFIG;

/** TheWorld, SpawnPrefab and TheCamera as the queen's and her guards' prefabs, stategraphs and brains reach them. */
export type BeeQueenWorld = Pick<PrefabWorldContext, 'physics' | 'pathfinder' | 'fire'> &
  Required<Pick<PrefabWorldContext, 'getWatchWorldContent' | 'player' | 'worldEvents'>> & {
    fx: Pick<import('./world_fx').WorldFx, 'spawn' | 'shatter' | 'collapse'>;
    /** Map:IsPassableAtPoint, which takes the ocean for passable when water is allowed. */
    isPassableAtPoint(position: Vector3, allowWater?: boolean): boolean;
    /** Map:IsOceanAtPoint. */
    isOceanAtPoint(position: ReadonlyVector3): boolean;
    spawnLoot: LootSpawn;
    /** SpawnPrefab, for the guards and the honey. */
    spawnPrefab(prefab: string, position: ReadonlyVector3): PrefabInstance;
    /** ShakeAllCameras(mode, duration, speed, scale, inst, maxDist), in world units. */
    shakeCamera?(position: ReadonlyVector3, duration: number, speed: number, scale: number, maxDist: number): void;
  };

const LENGTHS = new Map<string, number>(Object.entries(CONFIG.clipSeconds));
const ATTACK_RANGE = dstUnitsToWorld(TUNING.BEEQUEEN_ATTACK_RANGE);
const AGGRO_DIST = dstUnitsToWorld(TUNING.BEEQUEEN_AGGRO_DIST);
const DEAGGRO_DIST = dstUnitsToWorld(TUNING.BEEQUEEN_DEAGGRO_DIST);

/** Lua 1-6, and frozen.zip for the frozen states' swap_frozen symbol. */
export const BEEQUEEN_ART = {
  animationArchive: CONFIG.archives[0],
  extraAnimationArchives: CONFIG.archives.slice(1),
  buildArchives: [`${CONFIG.build}.zip`, 'frozen.zip'],
  bank: CONFIG.bank,
};

// Lua 23-42.
SetSharedLootTable(BEEQUEEN_ID, CONFIG.lootTable);

// Lua 50-73
const MAX_HONEY_VARIATIONS = 7;
const MAX_RECENT_HONEY = 4;
const HONEY_PERIOD = 0.2;
const HONEY_LEVELS = [
  { min_scale: 0.5, max_scale: 0.8, threshold: 8, duration: 1.2 },
  { min_scale: 0.5, max_scale: 1.1, threshold: 2, duration: 2 },
  { min_scale: 1, max_scale: 1.3, threshold: 1, duration: 4 },
] as const;

/** beequeen.lua's inst: the fields fn keeps on it, and the engine's AnimState clock its stategraph waits on. */
export class BeeQueenInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    combat: Combat;
    commander: Commander;
    epicscare: EpicScare;
    explosiveresist: ExplosiveResist;
    freezable: Freezable;
    grouptargeter: GroupTargeter<PrefabInstance>;
    health: Health;
    healthtrigger: HealthTrigger<BeeQueenInstance>;
    inspectable: Inspectable;
    knownlocations: KnownLocations;
    locomotor: LocoMotor;
    lootdropper: LootDropper;
    sanityaura: SanityAura;
    sleeper: Sleeper;
    stuckdetection: StuckDetection;
    timer: Timer;
  };
  declare sg: BeeQueenGraph;
  declare brain: BeeQueenBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  declare DynamicShadow: import('./dynamicShadow').DynamicShadow;
  /** The logical clip clock behind inst.AnimState, whose animover the stategraph waits on. */
  animstate!: AnimPlayback;
  /** TheWorld as the brain reads it. */
  world!: BrainWorld;
  /** The beequeenhive base she holds back from growing (beequeenhive.lua DoSpawnQueen, OnBaseLoadPostPass). */
  hivebase?: BeeQueenHiveBaseInstance;
  beeWorld!: BeeQueenWorld;
  shakeCamera?: BeeQueenWorld['shakeCamera'];
  erosion!: ErodeAway;
  hit_recovery: number = TUNING.BEEQUEEN_HIT_RECOVERY;
  spawnguards_chain = 0;
  /** SetPhaseLevel's. */
  focustarget_cd = 0;
  spawnguards_cd = 0;
  spawnguards_maxchain = 0;
  spawnguards_threshold = 1;
  commanderboost = false;
  commandertask?: EntityTask;
  _sleeptask?: EntityTask;
  honeytask?: EntityTask;
  honeycount = 0;
  honeythreshold = 0;
  usedhoney: number[] = [];
  availablehoney: number[] = [];
  BoostCommanderRange!: Lua.BoostCommanderRange;
  StartHoney!: Lua.StartHoney;
  StopHoney!: Lua.StopHoney;

  // conventions-allow instance-method: GetTime(), read by the brain and the stategraph.
  getTime(): number {
    return GetTime();
  }

  // conventions-allow instance-method: math.random(), read by the brain and the stategraph.
  random(): number {
    return Math.random();
  }

  // conventions-allow instance-method: math.random(m, n), read by the prefab and the stategraph.
  randomInt(min: number, max: number): number {
    return min + Math.floor(this.random() * (max - min + 1));
  }

  // conventions-allow instance-method: AllPlayers; the world has one player.
  AllPlayers(): readonly PrefabInstance[] {
    const player = prefabInstance<PrefabInstance>(this.worldServices?.player);
    return player === undefined ? [] : [player];
  }

  // conventions-allow instance-method: SpawnPrefab("beeguard"), which the stategraph then places.
  SpawnGuard(position: ReadonlyVector3): BeeGuardInstance {
    return this.beeWorld.spawnPrefab(BEEGUARD_ID, position) as BeeGuardInstance;
  }

  // conventions-allow instance-method: EntityScript:DropDeathLoot; deathloothandler is not ported.
  DropDeathLoot(): void {
    this.components.lootdropper.DropLoot(this.getPosition());
  }

  // conventions-allow instance-method: EntityScript:GetDeathLootLevel; deathloothandler is not ported.
  GetDeathLootLevel(): number {
    return 0;
  }

  // conventions-allow instance-method: Transform:SetRotation draws the heading with six facings (Lua 365).
  override setRotation(degrees: number): void {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, CONFIG.facings);
  }
}

/** knownlocations:GetLocation("spawnpoint"), which the brain remembers first of all. */
const GetSpawnPoint = (inst: BeeQueenInstance): Vector3 => {
  const { x, y, z } = inst.components.knownlocations.GetLocation('spawnpoint') ?? inst.getPosition();
  return new Vector3(x, y, z);
};

// Lua 75-83
const PickHoney: Lua.PickHoney = luaFunction('PickHoney', (inst: BeeQueenInstance): number => {
  const rand = inst.availablehoney.splice(inst.randomInt(1, inst.availablehoney.length) - 1, 1)[0];
  inst.usedhoney.push(rand);
  if (inst.usedhoney.length > MAX_RECENT_HONEY) {
    inst.availablehoney.push(inst.usedhoney.shift()!);
  }
  return rand;
});

// Lua 85-93
const TrySpawnHoney: Lua.TrySpawnHoney = luaFunction(
  'TrySpawnHoney',
  (inst: BeeQueenInstance, x, z, min_scale, max_scale, duration): void => {
    const position = new Vector3(x, 0, z);
    if (inst.beeWorld.isPassableAtPoint(position)) {
      const fx = inst.beeWorld.spawnPrefab(HONEY_TRAIL_ID, position) as HoneyTrailInstance;
      const variation = PickHoney(inst);
      const scale = min_scale + inst.random() * (max_scale - min_scale);
      fx.SetVariation(fx, variation, scale, duration + inst.random() * 0.5);
    } else {
      inst.beeWorld.fx.spawn(inst.random() < 0.5 ? 'ocean_splash_ripple1' : 'ocean_splash_ripple2', position);
    }
  },
);

// Lua 95-117
const DoHoneyTrail: Lua.DoHoneyTrail = luaFunction('DoHoneyTrail', (inst: BeeQueenInstance): void => {
  const level =
    HONEY_LEVELS[
      !inst.sg.hasStateTag('moving')
        ? 0
        : inst.components.locomotor.walkspeed <= dstUnitsToWorld(TUNING.BEEQUEEN_SPEED)
          ? 1
          : 2
    ];

  inst.honeycount = inst.honeycount + 1;

  if (inst.honeythreshold > level.threshold) {
    inst.honeythreshold = level.threshold;
  }

  if (inst.honeycount >= inst.honeythreshold) {
    const { x: hx, z: hz } = inst.getPosition();
    inst.honeycount = 0;
    if (inst.honeythreshold < level.threshold) {
      inst.honeythreshold = Math.ceil((inst.honeythreshold + level.threshold) * 0.5);
    }

    TrySpawnHoney(inst, hx, hz, level.min_scale, level.max_scale, level.duration);
  }
});

// Lua 119-125
const StartHoney: Lua.StartHoney = luaFunction('StartHoney', (inst: BeeQueenInstance): void => {
  if (inst.honeytask === undefined) {
    inst.honeythreshold = HONEY_LEVELS[0].threshold;
    inst.honeycount = Math.ceil(inst.honeythreshold * 0.5);
    inst.honeytask = inst.DoPeriodicTask(HONEY_PERIOD, () => DoHoneyTrail(inst), 0);
  }
});

// Lua 127-132
const StopHoney: Lua.StopHoney = luaFunction('StopHoney', (inst: BeeQueenInstance): void => {
  if (inst.honeytask !== undefined) {
    inst.honeytask.Cancel();
    inst.honeytask = undefined;
  }
});

// Lua 136-158
const UpdatePlayerTargets: Lua.UpdatePlayerTargets = luaFunction(
  'UpdatePlayerTargets',
  (inst: BeeQueenInstance): void => {
    const toadd: PrefabInstance[] = [];
    const toremove = new Set(inst.components.grouptargeter.GetTargets().keys());
    for (const v of FindPlayersInRange(GetSpawnPoint(inst), DEAGGRO_DIST, true, inst.worldServices)) {
      if (!toremove.delete(v)) {
        toadd.push(v);
      }
    }

    for (const k of toremove) {
      inst.components.grouptargeter.RemoveTarget(k);
    }
    for (const v of toadd) {
      inst.components.grouptargeter.AddTarget(v);
    }
  },
);

// Lua 160-182
const RetargetFn: Lua.RetargetFn = luaFunction(
  'RetargetFn',
  (inst: BeeQueenInstance): [CombatInst | undefined, boolean] => {
    UpdatePlayerTargets(inst);

    const target = inst.components.combat.target as PrefabInstance | undefined;
    const inrange = target !== undefined && inst.IsNear(target, ATTACK_RANGE + target.getPhysicsRadius(0));
    const range = (player: PrefabInstance) => (inrange ? ATTACK_RANGE + player.getPhysicsRadius(0) : AGGRO_DIST);

    if (target !== undefined && target.hasTag('player')) {
      const newplayer = inst.components.grouptargeter.TryGetNewTarget();
      return [newplayer !== undefined && newplayer.IsNear(inst, range(newplayer)) ? newplayer : undefined, true];
    }

    const nearplayers: PrefabInstance[] = [];
    for (const k of inst.components.grouptargeter.GetTargets().keys()) {
      if (inst.IsNear(k, range(k))) {
        nearplayers.push(k);
      }
    }
    return [nearplayers.length > 0 ? nearplayers[inst.randomInt(1, nearplayers.length) - 1] : undefined, true];
  },
);

// Lua 184-187
const KeepTargetFn: Lua.KeepTargetFn = luaFunction(
  'KeepTargetFn',
  (inst: BeeQueenInstance, target): boolean =>
    inst.components.combat.CanTarget(target) &&
    target.getPosition().distanceToSquared(GetSpawnPoint(inst)) < DEAGGRO_DIST * DEAGGRO_DIST,
);

// Lua 189-191
const bonus_damage_via_allergy: Lua.bonus_damage_via_allergy = luaFunction(
  'bonus_damage_via_allergy',
  (_inst: BeeQueenInstance, target): number => (target.hasTag('allergictobees') ? TUNING.BEE_ALLERGY_EXTRADAMAGE : 0),
);

// Lua 193-203
const OnAttacked: Lua.OnAttacked = luaFunction('OnAttacked', (inst: BeeQueenInstance, data): void => {
  if (data.attacker !== undefined) {
    const target = inst.components.combat.target as PrefabInstance | undefined;
    if (
      !(
        target !== undefined &&
        target.hasTag('player') &&
        target.IsNear(
          inst,
          inst.focustarget_cd > 0 || inst.components.stuckdetection.IsStuck()
            ? ATTACK_RANGE + target.getPhysicsRadius(0)
            : AGGRO_DIST,
        )
      )
    ) {
      inst.components.combat.SetTarget(data.attacker);
    }
    inst.components.commander.ShareTargetToAllSoldiers(data.attacker);
  }
});

// Lua 205-212
const OnAttackOther: Lua.OnAttackOther = luaFunction('OnAttackOther', (inst: BeeQueenInstance, data): void => {
  inst.components.stuckdetection.Reset();

  if (data.target !== undefined) {
    const { x, z } = data.target.getPosition();
    TrySpawnHoney(inst, x, z, 1, 1.3, 4);
  }
});

// Lua 214-220
const OnMissOther: Lua.OnMissOther = luaFunction('OnMissOther', (inst: BeeQueenInstance): void => {
  let { x, z } = inst.getPosition();
  const angle = (-inst.rotation * Math.PI) / 180;
  x = x + ATTACK_RANGE * Math.cos(angle);
  z = z + ATTACK_RANGE * Math.sin(angle);
  TrySpawnHoney(inst, x, z, 1, 1.3, 4);
});

// Lua 224-225: commander.trackingdist is in world units, and the saved boost in DST units.
const DEFAULT_COMMANDER_RANGE = 40;
const BOOSTED_COMMANDER_RANGE = 80;
const trackingDist = (inst: BeeQueenInstance): number => inst.components.commander.trackingdist / WORLD_SCALE;

// Lua 227-236
const UpdateCommanderRange: Lua.UpdateCommanderRange = luaFunction(
  'UpdateCommanderRange',
  (inst: BeeQueenInstance): void => {
    const range = trackingDist(inst) - 4;
    if (range > DEFAULT_COMMANDER_RANGE) {
      inst.components.commander.SetTrackingDistance(dstUnitsToWorld(range));
    } else {
      inst.components.commander.SetTrackingDistance(dstUnitsToWorld(DEFAULT_COMMANDER_RANGE));
      inst.commandertask!.Cancel();
      inst.commandertask = undefined;
    }
  },
);

// Lua 238-251
const BoostCommanderRange: Lua.BoostCommanderRange = luaFunction(
  'BoostCommanderRange',
  (inst: BeeQueenInstance, boost): void => {
    inst.commanderboost = boost;
    if (boost) {
      if (inst.commandertask !== undefined) {
        inst.commandertask.Cancel();
        inst.commandertask = undefined;
      }
      inst.components.commander.SetTrackingDistance(dstUnitsToWorld(BOOSTED_COMMANDER_RANGE));
    } else if (trackingDist(inst) > DEFAULT_COMMANDER_RANGE && inst.commandertask === undefined && !inst.IsAsleep()) {
      inst.commandertask = inst.DoPeriodicTask(1, () => UpdateCommanderRange(inst));
    }
  },
);

// Lua 255-257
const [PHASE2_HEALTH, PHASE3_HEALTH, PHASE4_HEALTH] = CONFIG.healthTriggers;

// Lua 259-264
const SetPhaseLevel: Lua.SetPhaseLevel = luaFunction('SetPhaseLevel', (inst: BeeQueenInstance, phase): void => {
  inst.focustarget_cd = TUNING.BEEQUEEN_FOCUSTARGET_CD[phase - 1];
  inst.spawnguards_cd = TUNING.BEEQUEEN_SPAWNGUARDS_CD[phase - 1];
  inst.spawnguards_maxchain = TUNING.BEEQUEEN_SPAWNGUARDS_CHAIN[phase - 1];
  inst.spawnguards_threshold = phase > 1 ? TUNING.BEEQUEEN_TOTAL_GUARDS : 1;
});

// Lua 266-269
const EnterPhase2Trigger: Lua.EnterPhase2Trigger = luaFunction('EnterPhase2Trigger', (inst: BeeQueenInstance): void => {
  SetPhaseLevel(inst, 2);
  inst.PushEvent('screech');
});

// Lua 271-274
const EnterPhase3Trigger: Lua.EnterPhase3Trigger = luaFunction('EnterPhase3Trigger', (inst: BeeQueenInstance): void => {
  SetPhaseLevel(inst, 3);
  inst.PushEvent('screech');
});

// Lua 276-279
const EnterPhase4Trigger: Lua.EnterPhase4Trigger = luaFunction('EnterPhase4Trigger', (inst: BeeQueenInstance): void => {
  SetPhaseLevel(inst, 4);
  inst.PushEvent('screech');
});

// Lua 281-283
const OnSave: Lua.OnSave = luaFunction('OnSave', (inst: BeeQueenInstance, data): void => {
  if (trackingDist(inst) > DEFAULT_COMMANDER_RANGE) {
    data.boost = Math.ceil(trackingDist(inst));
  }
});

// Lua 285-303
const OnLoad: Lua.OnLoad = luaFunction('OnLoad', (inst: BeeQueenInstance, data): void => {
  const healthpct = inst.components.health.GetPercent();
  SetPhaseLevel(
    inst,
    healthpct > PHASE2_HEALTH ? 1 : healthpct > PHASE3_HEALTH ? 2 : healthpct > PHASE4_HEALTH ? 3 : 4,
  );

  if (data?.boost !== undefined && data.boost > trackingDist(inst)) {
    inst.components.commander.SetTrackingDistance(dstUnitsToWorld(data.boost));
    if (!(inst.commanderboost || inst.IsAsleep())) {
      BoostCommanderRange(inst, false);
    }
  }
});

// Lua 307-309
const ShouldSleep: Lua.ShouldSleep = luaFunction('ShouldSleep', (_inst: BeeQueenInstance): boolean => false);

// Lua 311-313
const ShouldWake: Lua.ShouldWake = luaFunction('ShouldWake', (_inst: BeeQueenInstance): boolean => true);

// Lua 317-327
const OnEntitySleep: Lua.OnEntitySleep = luaFunction('OnEntitySleep', (inst: BeeQueenInstance): void => {
  if (inst._sleeptask !== undefined) {
    inst._sleeptask.Cancel();
  }
  inst._sleeptask = !inst.components.health.IsDead() ? inst.DoTaskInTime(10, () => inst.remove()) : undefined;

  if (inst.commandertask !== undefined) {
    inst.commandertask.Cancel();
    inst.commandertask = undefined;
  }
});

// Lua 329-336
const OnEntityWake: Lua.OnEntityWake = luaFunction('OnEntityWake', (inst: BeeQueenInstance): void => {
  if (inst._sleeptask !== undefined) {
    inst._sleeptask.Cancel();
    inst._sleeptask = undefined;
  }

  BoostCommanderRange(inst, inst.commanderboost);
});

/** Lua 353-495: fn on the master sim, in its order. */
function fn(
  world: BeeQueenWorld,
  position: ReadonlyVector3,
  sprites: { readonly archives: unknown },
): BeeQueenInstance {
  const inst = new BeeQueenInstance(BEEQUEEN_ID, new SpriteState({ name: CONFIG.initialClip, billboard: true }));
  inst.setPosition(position.x, 0, position.z);
  inst.BindWorld({
    getWatchWorldContent: world.getWatchWorldContent,
    fx: world.fx,
    fire: world.fire,
    player: world.player,
    worldEvents: world.worldEvents,
  });
  inst.beeWorld = world;
  inst.world = CreateBrainWorld(inst, world);
  inst.shakeCamera = world.shakeCamera;

  // Lua 356-370. MakeFlyingGiantCharacterPhysics (Lua 370) is the definition's physics.
  inst.AddSoundEmitter();
  // Lua 359, 366
  inst.AddDynamicShadow().SetSize(4, 2);
  inst.setRotation(0);
  inst.setScale(CONFIG.scale);

  // Lua 372-374
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives as Parameters<SpriteState['setAnimState']>[1]);
  inst.animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name));
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.PlayAnimation(CONFIG.initialClip, true);

  // Lua 376-386
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  // Lua 388
  inst.SoundEmitter.PlaySound(...CONFIG.flyingSound);

  // Lua 402-406
  addComponent(inst, 'inspectable', Inspectable);
  addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot).SetChanceLootTable(BEEQUEEN_ID);

  // Lua 408-412
  const sleeper = addComponent(inst, 'sleeper', Sleeper, world.getWatchWorldContent, () => inst.random(), WORLD_SCALE);
  sleeper.SetResistance(CONFIG.sleeperResistance);
  sleeper.SetSleepTest(() => ShouldSleep(inst));
  sleeper.SetWakeTest(() => ShouldWake(inst));
  sleeper.diminishingreturns = true;

  // Lua 414-418
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, {
    pathfinder: world.pathfinder,
    pathcaps: { ignorewalls: true, allowocean: true },
  });
  locomotor.EnableGroundSpeedMultiplier(false);
  locomotor.SetTriggersCreep(false);
  locomotor.walkspeed = dstUnitsToWorld(TUNING.BEEQUEEN_SPEED);

  // Lua 420-422
  const health = addComponent(inst, 'health', Health, undefined);
  health.SetMaxHealth(TUNING.BEEQUEEN_HEALTH);
  health.nofadeout = true;

  // Lua 424-427
  const healthtrigger = addComponent(inst, 'healthtrigger', HealthTrigger<BeeQueenInstance>);
  healthtrigger.AddTrigger(PHASE2_HEALTH, EnterPhase2Trigger);
  healthtrigger.AddTrigger(PHASE3_HEALTH, EnterPhase3Trigger);
  healthtrigger.AddTrigger(PHASE4_HEALTH, EnterPhase4Trigger);

  // Lua 429-438
  const combat = addComponent(inst, 'combat', Combat);
  combat.SetDefaultDamage(TUNING.BEEQUEEN_DAMAGE);
  combat.SetAttackPeriod(TUNING.BEEQUEEN_ATTACK_PERIOD);
  combat.playerdamagepercent = CONFIG.playerdamagepercent;
  combat.SetRange(ATTACK_RANGE, dstUnitsToWorld(TUNING.BEEQUEEN_HIT_RANGE));
  combat.SetRetargetFunction(CONFIG.retargetPeriod, () => RetargetFn(inst));
  combat.SetKeepTargetFunction((_, target) => target !== undefined && KeepTargetFn(inst, target));
  combat.battlecryenabled = false;
  combat.hiteffectsymbol = CONFIG.hiteffectsymbol;
  combat.bonusdamagefn = (_attacker, target, damage, weapon) =>
    bonus_damage_via_allergy(inst, target as CombatInst, damage, weapon);

  // Lua 440-443
  addComponent(inst, 'stuckdetection', StuckDetection, WORLD_SCALE).SetTimeToStuck(CONFIG.timeToStuck);
  addComponent(inst, 'explosiveresist', ExplosiveResist);

  // Lua 445-447
  addComponent(inst, 'grouptargeter', GroupTargeter<PrefabInstance>, () => inst.random());
  addComponent(inst, 'commander', Commander).SetTrackingDistance(dstUnitsToWorld(DEFAULT_COMMANDER_RANGE));

  // Lua 449-456
  addComponent(inst, 'timer', Timer);
  addComponent(inst, 'sanityaura', SanityAura);
  addComponent(inst, 'epicscare', EpicScare).SetRange(dstUnitsToWorld(TUNING.BEEQUEEN_EPICSCARE_RANGE));
  addComponent(inst, 'knownlocations', KnownLocations);

  // Lua 458-460
  MakeLargeBurnableCharacter(inst, 'swap_fire');
  MakeHugeFreezableCharacter(inst, CONFIG.hiteffectsymbol);
  inst.components.freezable.diminishingreturns = true;

  // Lua 462-463
  inst.SetStateGraph(entity => BeeQueenStateGraph(entity));
  inst.SetBrain(entity => new BeeQueenBrain(entity));

  // Lua 465-467
  inst.hit_recovery = TUNING.BEEQUEEN_HIT_RECOVERY;
  inst.spawnguards_chain = 0;
  SetPhaseLevel(inst, 1);

  // Lua 469-476
  inst.BoostCommanderRange = BoostCommanderRange;
  inst.commanderboost = false;
  inst.OnSave = OnSave;
  inst.OnLoad = OnLoad;
  inst.OnEntitySleep = OnEntitySleep;
  inst.OnEntityWake = OnEntityWake;

  // Lua 478-488
  inst.StartHoney = StartHoney;
  inst.StopHoney = StopHoney;
  for (let i = 1; i <= MAX_HONEY_VARIATIONS; i++) {
    inst.availablehoney.push(i);
  }
  inst.StartHoney(inst);

  // Lua 490-492
  inst.ListenForEvent('attacked', (_, data) => OnAttacked(inst, data));
  inst.ListenForEvent('onattackother', (_, data) => OnAttackOther(inst, data));
  inst.ListenForEvent('onmissother', () => OnMissOther(inst));

  // ErodeAway(inst), which the death state starts itself.
  inst.erosion = new ErodeAway(
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    FRAMES,
    inst,
  );
  inst.onRemove(() => inst.erosion.dispose());
  pauseAsleep(inst);
  return inst;
}

/** Prefab("beequeen", fn, assets, prefabs), Lua 497, with the guards and the honey it spawns. */
export function beeQueenPrefabs(
  world: BeeQueenWorld,
): Record<typeof BEEQUEEN_ID, PrefabEntityDefinition<BeeQueenInstance>> &
  ReturnType<typeof beeGuardPrefabs> &
  ReturnType<typeof honeyTrailPrefabs> {
  return {
    [BEEQUEEN_ID]: {
      fn: (position, sprites) => fn(world, position, sprites),
      assets: BEEQUEEN_ART,
      // freezable.lua tints it and its erosion fades it.
      assetOptions: { colour: [1, 1, 1], opacity: 1 },
      physics: {
        make: (inst, radius) => MakeFlyingGiantCharacterPhysics(inst, CONFIG.physics.mass, radius),
        radius: CONFIG.physics.radius,
        followBody: true,
        followHeight: true,
      },
      // A saved heading is the record's rotation, which the manager restores without SetRotation's facing.
      onSpawned: inst => inst.sprite.setFacingRotation(inst.transform.rotation, CONFIG.facings),
    },
    ...beeGuardPrefabs(world),
    ...honeyTrailPrefabs(),
  };
}

export const beeQueenRegistration = {
  create: beeQueenPrefabs,
  families: { beeQueens: definePrefabIds([BEEQUEEN_ID], true), beeGuards: definePrefabIds([BEEGUARD_ID], true) },
};
