import { SpriteState } from '@dontstarve-web/display';
import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import type { WorldPhase } from '@dontstarve-web/signals';
import { Vector3 } from 'three';
import { WargBrain } from '../../brains/src/wargbrain';
import { Combat, type CombatInst } from '../../componets/src/combat';
import { Eater } from '../../componets/src/eater';
import { Embarker } from '../../componets/src/embarker';
import { EntityTracker } from '../../componets/src/entitytracker';
import { Follower } from '../../componets/src/follower';
import { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { Leader } from '../../componets/src/leader';
import { LocoMotor } from '../../componets/src/locomotor';
import { LootDropper, SetSharedLootTable } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import { SanityAura } from '../../componets/src/sanityaura';
import { DefaultWakeTest, Sleeper } from '../../componets/src/sleeper';
import { SpawnFader } from '../../componets/src/spawnfader';
import { HoundStateGraph } from '../../stategraphs/src/SGhound';
import { addComponent } from './components';
import type * as Lua from './generated/warglet.schema';
import { WARGLET_CONFIG as CONFIG } from './generated/warglet.schema';
import {
  AddAmphibiousCreature,
  BindDeathFadeAndClock,
  BindHoundWorld,
  houndArt,
  houndDefinition,
  HoundInstance,
  isDay,
  SetHoundArt,
  sounds,
  WatchDay,
  type HoundWorld,
} from './hound';
import type { PrefabEntityDefinition, PrefabInstance } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import type { EntityPersistData } from './saveRecord';
import { MakeHauntablePanic, MakeMediumBurnableCharacter, MakeMediumFreezableCharacter } from './standardcomponents';
import type { ReadonlyVector3 } from './transform';
import { TheSim } from './TheSim';
import { FindEntity } from '../../behaviours/src/simutil';

/**
 * prefabs/warglet.lua. Not ported: the "statue" branches of retargetfn and KeepTarget (Lua 72-78, 97-99), as only a clay
 * hound or warg has that state tag.
 */
export const WARGLET_ID = CONFIG.prefab;
const { tuning } = CONFIG;

// Lua 34-42
SetSharedLootTable('warglet', CONFIG.lootTable);

// Lua 44-47
const WAKE_TO_FOLLOW_DISTANCE = dstUnitsToWorld(8);
const SLEEP_NEAR_HOME_DISTANCE = dstUnitsToWorld(10);
const SHARE_TARGET_DIST = dstUnitsToWorld(CONFIG.combat.shareTarget.range);
const HOME_TELEPORT_DIST = dstUnitsToWorld(30);

/** warglet.lua OnSave's max_hound_spawns, and `reanimated`, which only OnPreLoad reads. */
export type WargletSaveData = Pick<EntityPersistData, 'max_hound_spawns' | 'reanimated'>;

export const WARGLET_ART = houndArt(CONFIG);

/** warglet.lua's inst: a hound's fields and stategraph, with the hounds it summons. */
export class WargletInstance extends HoundInstance {
  declare readonly components: HoundInstance['components'] & {
    embarker: Embarker;
    leader: Leader;
  };
  spawn_fewer_hounds?: boolean;
  base_hound_num!: number;
}

const GetLeader = (inst: WargletInstance): PrefabInstance | undefined =>
  inst.components.follower && inst.components.follower.GetLeader();

// Lua 52-54
const ShouldWakeUp = luaFunction('ShouldWakeUp', (inst: WargletInstance, cycle: WorldPhase): boolean => {
  if (DefaultWakeTest(inst, cycle)) {
    return true;
  }
  return GetLeader(inst) !== undefined && !inst.components.follower.IsNearLeader(WAKE_TO_FOLLOW_DISTANCE);
});

// Lua 56-62
const ShouldSleep: Lua.ShouldSleep = luaFunction(
  'ShouldSleep',
  (inst: WargletInstance): boolean =>
    inst.hasTag('pet_hound') &&
    !isDay(inst) &&
    !(inst.components.combat && inst.components.combat.target) &&
    !(inst.components.burnable && inst.components.burnable.IsBurning()) &&
    (!inst.components.homeseeker || inst.IsNear(inst.components.homeseeker.home, SLEEP_NEAR_HOME_DISTANCE)),
);

// Lua 64-68
const OnNewTarget: Lua.OnNewTarget = luaFunction('OnNewTarget', (inst: WargletInstance, data): void => {
  void data;
  if (inst.components.sleeper.IsAsleep()) {
    inst.components.sleeper.WakeUp();
  }
});

// Lua 70-94
const RETARGET_CANT_TAGS = ['wall', 'houndmound', 'hound', 'houndfriend'];
const retargetfn: Lua.retargetfn = luaFunction('retargetfn', (inst: WargletInstance) => {
  const leader = GetLeader(inst);
  const playerleader = leader !== undefined && leader.hasTag('player');
  const ispet = inst.hasTag('pet_hound');
  const target = luaFunction(
    'function@87',
    (guy: CombatInst): boolean => (guy as unknown) !== leader && inst.components.combat.CanTarget(guy),
  );
  return leader === undefined ||
    (ispet && !playerleader) ||
    inst.IsNear(leader, dstUnitsToWorld(tuning.HOUND_FOLLOWER_AGGRO_DIST))
    ? (FindEntity(
        inst,
        dstUnitsToWorld(ispet || leader !== undefined ? tuning.HOUND_FOLLOWER_TARGET_DIST : tuning.HOUND_TARGET_DIST),
        guy => target(guy as unknown as CombatInst),
        undefined,
        RETARGET_CANT_TAGS,
      ) as unknown as CombatInst | undefined)
    : undefined;
});

// Lua 96-109
const KeepTarget: Lua.KeepTarget = luaFunction('KeepTarget', (inst: WargletInstance, target) => {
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

/** The fn of both ShareTarget calls, Lua 114 and 123: a live hound or hound friend that does not follow the target. */
const sharesTarget = (line: 114 | 123, target: CombatInst) =>
  luaFunction(
    `function@${line}`,
    (dude: CombatInst): boolean =>
      !(dude.components.health !== undefined && dude.components.health.IsDead()) &&
      (dude.hasTag('hound') || dude.hasTag('houndfriend')) &&
      target !== dude.components.follower?.GetLeader(),
  );

// Lua 111-119
const OnAttacked: Lua.OnAttacked = luaFunction('OnAttacked', (inst: WargletInstance, data): void => {
  inst.components.combat.SetTarget(data.attacker);
  inst.components.combat.ShareTarget(
    data.attacker,
    SHARE_TARGET_DIST,
    sharesTarget(114, data.attacker),
    CONFIG.combat.shareTarget.max,
  );
});

// Lua 121-128
const OnAttackOther: Lua.OnAttackOther = luaFunction('OnAttackOther', (inst: WargletInstance, data): void => {
  inst.components.combat.ShareTarget(
    data.target,
    SHARE_TARGET_DIST,
    sharesTarget(123, data.target),
    CONFIG.combat.shareTarget.max,
  );
});

// Lua 130-135
const GetReturnPos: Lua.GetReturnPos = luaFunction('GetReturnPos', (inst: PrefabInstance): Vector3 => {
  const { x, y, z } = inst.getPosition();
  const rad = dstUnitsToWorld(2);
  const angle = Math.random() * 2 * Math.PI;
  return new Vector3(x + rad * Math.cos(angle), y, z - rad * Math.sin(angle));
});

// Lua 137-147
const DoReturn: Lua.DoReturn = luaFunction('DoReturn', (inst: WargletInstance): void => {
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

// Lua 149-153
const OnEntitySleep: Lua.OnEntitySleep = luaFunction('OnEntitySleep', (inst: WargletInstance): void => {
  if (!isDay(inst)) {
    DoReturn(inst);
  }
});

// Lua 155-159
const OnStopDay: Lua.OnStopDay = luaFunction('OnStopDay', (inst: WargletInstance): void => {
  if (inst.IsAsleep()) {
    DoReturn(inst);
  }
});

// Lua 161-163
const OnSave: Lua.OnSave = luaFunction('OnSave', (inst: WargletInstance, data): void => {
  data.max_hound_spawns = inst.max_hound_spawns;
});

// Lua 165-169. Nothing saves `reanimated` for a warglet, so a loaded one can summon its full count again.
const OnPreLoad: Lua.OnPreLoad = luaFunction('OnPreLoad', (inst: WargletInstance, data): void => {
  if (data !== undefined && data.reanimated) {
    inst.max_hound_spawns = data.max_hound_spawns;
  }
});

// Lua 171-186
const OnStartFollowing: Lua.OnStartFollowing = luaFunction('OnStartFollowing', (inst: WargletInstance, data): void => {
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

// Lua 188-195
const RestoreLeader: Lua.RestoreLeader = luaFunction('RestoreLeader', (inst: WargletInstance): void => {
  inst.leadertask = undefined;
  const leader = inst.components.entitytracker.GetEntity('leader');
  if (leader !== undefined && !leader.components.health!.IsDead()) {
    inst.components.follower.SetLeader(leader);
    leader.PushEvent('restoredfollower', { follower: inst });
  }
});

// Lua 197-205
const OnStopFollowing: Lua.OnStopFollowing = luaFunction('OnStopFollowing', (inst: WargletInstance): void => {
  inst.leader_offset = undefined;
  if (!inst.components.health.IsDead()) {
    const leader = inst.components.entitytracker.GetEntity('leader');
    if (leader !== undefined && !leader.components.health!.IsDead()) {
      inst.leadertask = inst.DoTaskInTime(0.2, () => RestoreLeader(inst));
    }
  }
});

// Lua 207-233
const TARGETS_MUST_TAGS = ['player'];
const TARGETS_CANT_TAGS = ['playerghost'];
const NumHoundsToSpawn: Lua.NumHoundsToSpawn = luaFunction('NumHoundsToSpawn', (inst: WargletInstance): number => {
  let numHounds = inst.base_hound_num;

  const { x, y, z } = inst.getPosition();
  const ents = TheSim.FindEntities(
    x,
    y,
    z,
    dstUnitsToWorld(tuning.WARG_NEARBY_PLAYERS_DIST),
    TARGETS_MUST_TAGS,
    TARGETS_CANT_TAGS,
  );
  for (const player of ents) {
    const playerAge = player.components.age!.GetAgeInDays();
    // Lerp(1, 4, playerAge/100)
    let addHounds = Math.min(Math.max(1 + (4 - 1) * (playerAge / 100), 1), 4);
    if (inst.spawn_fewer_hounds) {
      addHounds = Math.ceil(addHounds / 2);
    }
    numHounds = numHounds + addHounds;
  }
  const numFollowers = inst.components.leader.CountFollowers();
  let num = Math.min(numFollowers + numHounds / 2, numHounds); // only spawn half the hounds per howl
  num = Math.log(num) / 0.4 + 1; // 0.4 is approx log(1.5)

  // RoundToNearest(num, 1)
  num = Math.floor(num + 0.5);

  // 0 is true in Lua: a warglet that has summoned them all summons no more.
  if (inst.max_hound_spawns !== undefined) {
    num = Math.min(num, inst.max_hound_spawns);
  }

  return num - numFollowers;
});

/** Lua 235-366: fncommon on the master sim, in its order. */
function fncommon(
  world: HoundWorld,
  position: ReadonlyVector3,
  sprites: { readonly archives: unknown },
): WargletInstance {
  const { clips } = CONFIG;
  const inst = new WargletInstance(WARGLET_ID, new SpriteState({ name: clips.idle.name, billboard: true }));
  inst.setPosition(position.x, 0, position.z);
  BindHoundWorld(inst, world);

  // Lua 244-249. MakeCharacterPhysics is the definition's physics.
  inst.AddSoundEmitter();
  // Lua 241, 248
  inst.AddDynamicShadow().SetSize(2.5, 1.5);
  inst.setScale(CONFIG.scale);
  inst.setRotation(0);

  // Lua 251-257
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  // Lua 259-261
  SetHoundArt(inst, CONFIG, sprites);
  inst.AnimState.PlayAnimation(clips.idle.name);

  // Lua 263
  addComponent(inst, 'spawnfader', SpawnFader);

  // Lua 271-272
  inst.sounds = sounds;
  inst.chomp_power = CONFIG.chompPower;

  // Lua 274-275. The motor's velocity is in the entity's scaled frame, so it runs at a hound's speed.
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, {
    pathfinder: world.pathfinder,
    // Lua 306
    pathcaps: { allowocean: true },
  });
  locomotor.runspeed = dstUnitsToWorld(CONFIG.runspeed);

  // Lua 277-278
  inst.SetStateGraph(entity => HoundStateGraph(entity));
  inst.sg.mem.nolunarmutate = true;

  // Lua 280-284
  const embarker = addComponent(inst, 'embarker', Embarker, WORLD_SCALE);
  embarker.embark_speed = CONFIG.runspeed;
  embarker.antic = true;
  locomotor.SetAllowPlatformHopping(true);

  // Lua 286-304
  const amphibiouscreature = AddAmphibiousCreature(inst);
  amphibiouscreature.SetEnterWaterFn(
    luaFunction('function@291', (_inst: unknown) => {
      inst.landspeed = locomotor.runspeed;
      locomotor.runspeed = dstUnitsToWorld(CONFIG.swimspeed);
      inst.hop_distance = locomotor.hop_distance;
      locomotor.hop_distance = 4;
    }),
  );
  amphibiouscreature.SetExitWaterFn(
    luaFunction('function@298', (_inst: unknown) => {
      if (inst.landspeed) {
        locomotor.runspeed = inst.landspeed;
      }
      if (inst.hop_distance) {
        locomotor.hop_distance = inst.hop_distance;
      }
    }),
  );

  // Lua 308
  inst.SetBrain(entity => new WargBrain(entity));

  // Lua 310-312
  addComponent(inst, 'follower', Follower<PrefabInstance>, (leader, distance) => inst.IsNear(leader, distance));
  addComponent(inst, 'leader', Leader);
  addComponent(inst, 'entitytracker', EntityTracker<PrefabInstance>);

  // Lua 314-315
  addComponent(inst, 'health', Health, undefined).SetMaxHealth(CONFIG.health);

  // Lua 317-318
  addComponent(inst, 'sanityaura', SanityAura).aura = CONFIG.sanityAura;

  // Lua 320-325
  const combat = addComponent(inst, 'combat', Combat);
  combat.SetDefaultDamage(CONFIG.combat.damage);
  combat.SetAttackPeriod(CONFIG.combat.attackPeriod);
  combat.SetRetargetFunction(CONFIG.combat.retargetPeriod, () => retargetfn(inst));
  combat.SetKeepTargetFunction((_, target) => KeepTarget(inst, target));
  combat.SetHurtSound(inst.sounds.hurt);

  // Lua 327-330
  addComponent(inst, 'lootdropper', LootDropper, world.spawnLoot).SetChanceLootTable('warglet');
  addComponent(inst, 'inspectable', Inspectable);

  // Lua 332-335
  const eater = addComponent(inst, 'eater', Eater);
  eater.SetDiet(CONFIG.eater.diet, CONFIG.eater.preferredDiet);
  eater.SetCanEatHorrible();
  eater.SetStrongStomach(CONFIG.eater.strongStomach); // can eat monster meat!

  // Lua 337-341
  const sleeper = addComponent(inst, 'sleeper', Sleeper, world.getWatchWorldContent, () => inst.random(), WORLD_SCALE);
  sleeper.SetResistance(CONFIG.sleeper.resistance);
  // GetRandomWithVariance(6, 2)
  const { base, variance } = CONFIG.sleeper.testPeriod;
  sleeper.testperiod = base + (Math.random() * 2 - 1) * variance;
  sleeper.SetSleepTest(() => ShouldSleep(inst));
  sleeper.SetWakeTest((_, cycle) => ShouldWakeUp(inst, cycle));

  // Lua 343-347
  inst.spawn_fewer_hounds = true;
  inst.max_hound_spawns = tuning.WARGLET_MAX_HOUND_AMOUNT;
  inst.base_hound_num = tuning.WARGLET_BASE_HOUND_AMOUNT;
  inst.NumHoundsToSpawn = NumHoundsToSpawn as HoundInstance['NumHoundsToSpawn'];

  // Lua 349
  MakeHauntablePanic(inst);

  // Lua 351-352
  WatchDay(inst, world, () => OnStopDay(inst));
  inst.OnEntitySleep = () => OnEntitySleep(inst);

  // Lua 354-355
  inst.OnSave = OnSave;
  inst.OnPreLoad = OnPreLoad;

  // Lua 357-361
  inst.ListenForEvent('newcombattarget', (_, data) => OnNewTarget(inst, data));
  inst.ListenForEvent('attacked', (_, data) => OnAttacked(inst, data as Parameters<Lua.OnAttacked>[1]));
  inst.ListenForEvent('onattackother', (_, data) => OnAttackOther(inst, data as Parameters<Lua.OnAttackOther>[1]));
  inst.ListenForEvent('startfollowing', (_, data) =>
    OnStartFollowing(inst, data as Parameters<Lua.OnStartFollowing>[1]),
  );
  inst.ListenForEvent('stopfollowing', () => OnStopFollowing(inst));

  // Lua 363-364
  MakeMediumFreezableCharacter(inst, CONFIG.freezable.shatterSymbol);
  MakeMediumBurnableCharacter(inst, CONFIG.burnable.fxSymbol);

  BindDeathFadeAndClock(inst);
  return inst;
}

/** Lua 368. */
export function wargletPrefabs(world: HoundWorld): Record<typeof WARGLET_ID, PrefabEntityDefinition<WargletInstance>> {
  return {
    [WARGLET_ID]: {
      fn: (position, sprites) => fncommon(world, position, sprites),
      assets: WARGLET_ART,
      ...houndDefinition,
    },
  };
}

export const wargletRegistration = {
  create: wargletPrefabs,
  families: { warglets: definePrefabIds([WARGLET_ID], true) },
};
