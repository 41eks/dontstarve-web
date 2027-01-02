import { SpriteState } from '@dontstarve-web/display';
import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { FindEntity } from '../../behaviours/src/simutil';
import type { BrainEntity, BrainWorld } from '../../behaviours/src/types';
import { WargBrain } from '../../brains/src/wargbrain';
import { AnimPlayback } from '../../componets/src/animPlayback';
import type { Burnable } from '../../componets/src/burnable';
import { Combat, type CombatInst } from '../../componets/src/combat';
import {
  DropDeathLoot,
  GetDeathLootLevel,
  SetDeathLootLevel,
  type DeathLootHandler,
} from '../../componets/src/deathloothandler';
import type { ErodeAway } from '../../componets/src/erodeaway';
import type { Freezable } from '../../componets/src/freezable';
import { GetTime } from '../../componets/src/gameTimeScheduler';
import { Hauntable } from '../../componets/src/hauntable';
import { Health } from '../../componets/src/health';
import { Inspectable } from '../../componets/src/inspectable';
import { Leader } from '../../componets/src/leader';
import { LocoMotor } from '../../componets/src/locomotor';
import { LootDropper, SetSharedLootTable } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import { PropHider } from '../../componets/src/prophider';
import { SanityAura } from '../../componets/src/sanityaura';
import { Sleeper } from '../../componets/src/sleeper';
import { WargStateGraph } from '../../stategraphs/src/SGwarg';
import { addComponent } from './components';
import type * as Lua from './generated/warg.schema';
import { WARG_CONFIG as CONFIG } from './generated/warg.schema';
import { BindDeathFadeAndClock, type HoundInstance } from './hound';
import { SimulateKoalefantDrops } from './koalefant';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import type { EntityPersistData } from './saveRecord';
import { FindClosestPlayer } from './simutil';
import { CreateBrainWorld } from './shadowcreature';
import type { SoundEmitter } from './soundEmitter';
import { MakeCharacterPhysics, MakeLargeBurnableCharacter, MakeLargeFreezableCharacter } from './standardcomponents';
import { TheSim } from './TheSim';
import { TheWorld } from './TheWorld';
import type { ReadonlyVector3 } from './transform';

/**
 * prefabs/warg.lua, for the warg. Not ported: the claywarg, the gingerbreadwarg and the mutatedwarg, with what only they
 * run (Lua 231-314, 407-446, 464-561, 573-715, 771-781 and their branches of MakeWarg).
 */
export const WARG_ID = CONFIG.prefab;
const { tuning } = CONFIG;

/** The hunt's end as components/hunter.lua tells it with `spawnedforhunt`; the hunter is not ported. */
export interface WargHuntData {
  readonly action: (typeof HUNT_ACTIONS)[keyof typeof HUNT_ACTIONS];
  readonly score?: number;
}
/** warg.lua OnSave writes nothing; OnLoad still reads `looted`. */
export type WargSaveData = Pick<EntityPersistData, 'looted'>;

/** constants.lua 2795-2799. */
export const HUNT_ACTIONS = { SUCCESS: 0, PROP: 1, SLEEP: 2 } as const;

// Lua 58-66
const sounds = {
  idle: 'dontstarve_DLC001/creatures/vargr/idle',
  howl: 'dontstarve_DLC001/creatures/vargr/howl',
  hit: 'dontstarve_DLC001/creatures/vargr/hit',
  attack: 'dontstarve_DLC001/creatures/vargr/attack',
  death: 'dontstarve_DLC001/creatures/vargr/death',
  sleep: 'dontstarve_DLC001/creatures/vargr/sleep',
} as const;

// Lua 98-111
SetSharedLootTable('warg', CONFIG.lootTable);

const LENGTHS = new Map<string, number>(Object.entries(CONFIG.clipSeconds));
/** Each clip's anim.bin frame rate: its frames over its seconds. */
const FRAME_RATES = new Map<string, number>(
  Object.values(CONFIG.clips).map(clip => [clip.name, clip.frames / CONFIG.clipSeconds[clip.name]]),
);

/** Lua 797-810, and frozen.zip for the frozen states' swap_frozen symbol. */
export const WARG_ART = {
  animationArchive: CONFIG.animationArchives[0],
  buildArchives: [CONFIG.animationArchives[1], 'frozen.zip'],
  bank: CONFIG.bank,
};

/** What a warg remembers as a follower's corpse: a dying hound, until the hound's corpse replaces it. */
type FollowerCorpse = PrefabInstance & { _warg?: WargInstance };

/** warg.lua's inst: the fields MakeWarg keeps on it, and the engine's AnimState clock its stategraph waits on. */
export class WargInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    inspectable: Inspectable;
    leader: Leader;
    locomotor: LocoMotor;
    combat: Combat;
    health: Health;
    sanityaura: SanityAura;
    lootdropper: LootDropper;
    sleeper: Sleeper;
    prophider: PropHider;
    burnable: Burnable;
    freezable: Freezable;
    hauntable: Hauntable;
    /** Added by DropDeathLoot. */
    deathloothandler?: DeathLootHandler;
  };
  declare sg: WargStateGraph;
  declare brain: WargBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  /** The logical clip clock behind inst.AnimState, whose animover the stategraph waits on. */
  animstate!: AnimPlayback;
  /** TheWorld as the brain reads it. */
  world!: BrainWorld;
  erosion!: ErodeAway;
  sounds!: typeof sounds;
  override_combat_fx_size?: string;
  base_hound_num!: number;
  /** Lua 217-219, 725-728: nothing sets them for a warg. */
  spawn_fewer_hounds?: boolean;
  max_hound_spawns?: number;
  /** An old save's: its loot has dropped already. */
  looted?: true;
  numfollowercorpses = 0;
  readonly followercorpses = new Set<PrefabInstance>();
  NumHoundsToSpawn!: Lua.NumHoundsToSpawn;
  SpawnHounds!: (inst: WargInstance, radius_override?: number) => HoundInstance[] | undefined;
  RememberFollowerCorpse!: (corpse: PrefabInstance) => void;
  ForgetFollowerCorpse!: (corpse: PrefabInstance) => void;

  // conventions-allow instance-method: GetTime(), read by the brain and the stategraph.
  getTime(): number {
    return GetTime();
  }

  // conventions-allow instance-method: math.random(), read by the brain and the stategraph.
  random(): number {
    return Math.random();
  }

  // conventions-allow instance-method: EntityScript:DropDeathLoot
  DropDeathLoot(): void {
    DropDeathLoot(this);
  }

  // conventions-allow instance-method: EntityScript:GetDeathLootLevel
  GetDeathLootLevel(): number {
    return GetDeathLootLevel(this);
  }
}

// Lua 169-183. Not ported: the "hidden" and "statue" state tags of the clay warg, and the gingerbread warg's
// "intro_state", in which it looks for characters alone.
const RETARGET_CANT_TAGS = ['wall', 'warg', 'hound'];
const RetargetFn: Lua.RetargetFn = luaFunction('RetargetFn', (inst: WargInstance) =>
  !inst.inlimbo
    ? (FindEntity(
        inst,
        dstUnitsToWorld(tuning.WARG_TARGETRANGE),
        luaFunction('function@176', (guy: BrainEntity) =>
          inst.components.combat.CanTarget(guy as unknown as CombatInst),
        ),
        undefined,
        RETARGET_CANT_TAGS,
      ) as unknown as CombatInst | undefined)
    : undefined,
);

// Lua 185-191
const KeepTargetFn: Lua.KeepTargetFn = luaFunction(
  'KeepTargetFn',
  (inst: WargInstance, target) =>
    target !== undefined &&
    !inst.inlimbo &&
    inst.IsNear(target as unknown as PrefabInstance, dstUnitsToWorld(40)) &&
    inst.components.combat.CanTarget(target) &&
    !target.components.health!.IsDead(),
);

// Lua 193-201. The source passes WARG_MAXHELPERS as the range and WARG_TARGETRANGE as the count; both are 10.
const OnAttacked: Lua.OnAttacked = luaFunction('OnAttacked', (inst: WargInstance, data) => {
  inst.components.combat.SetTarget(data.attacker);
  inst.components.combat.ShareTarget(
    data.attacker,
    dstUnitsToWorld(tuning.WARG_MAXHELPERS),
    luaFunction(
      'function@196',
      (dude: CombatInst): boolean =>
        !(dude.components.health !== undefined && dude.components.health.IsDead()) &&
        (dude.hasTag('hound') || dude.hasTag('warg')) &&
        data.attacker !== dude.components.follower?.GetLeader(),
    ),
    tuning.WARG_TARGETRANGE,
  );
});

// Lua 203-229
const TARGETS_MUST_TAGS = ['player'];
const TARGETS_CANT_TAGS = ['playerghost'];
const NumHoundsToSpawn: Lua.NumHoundsToSpawn = luaFunction('NumHoundsToSpawn', (inst: WargInstance) => {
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
  const numFollowers = inst.components.leader.CountFollowers() + inst.numfollowercorpses;
  let num = Math.min(numFollowers + numHounds / 2, numHounds); // only spawn half the hounds per howl
  num = Math.log(num) / 0.4 + 1; // 0.4 is approx log(1.5)

  // RoundToNearest(num, 1)
  num = Math.floor(num + 0.5);

  if (inst.max_hound_spawns !== undefined) {
    num = Math.min(num, inst.max_hound_spawns);
  }

  return num - numFollowers;
});

// Lua 316-325
const OnForceSleep_Normal: Lua.OnForceSleep_Normal = luaFunction(
  'OnForceSleep_Normal',
  (inst: WargInstance, hounds) => {
    if (inst.components.sleeper !== undefined) {
      inst.components.sleeper.AddSleepiness(10 + 3 * Math.random(), tuning.PANFLUTE_SLEEPTIME);
    }
    for (const hound of hounds) {
      if (hound.isValid() && hound.components.sleeper !== undefined) {
        hound.components.sleeper.AddSleepiness(10 + 3 * Math.random(), tuning.PANFLUTE_SLEEPTIME);
      }
    }
  },
);

// Lua 327-329
const OnVisibleFn_Normal: Lua.OnVisibleFn_Normal = luaFunction('OnVisibleFn_Normal', (inst: WargInstance) => {
  inst.sg.goToState('spawn_shake');
});

// Lua 331-338
const WillUnhideFn_Normal: Lua.WillUnhideFn_Normal = luaFunction('WillUnhideFn_Normal', (inst: WargInstance) => {
  // inst:GetNearestPlayer(true)
  const player = FindClosestPlayer(inst.getPosition(), true);
  if (player !== undefined && inst.getPosition().distanceToSquared(player.getPosition()) < dstUnitsToWorld(15) ** 2) {
    return player;
  }

  return undefined;
});

// Lua 340-346
const OnUnhideFn_Normal: Lua.OnUnhideFn_Normal = luaFunction('OnUnhideFn_Normal', (inst: WargInstance, player) => {
  if (inst.components.combat !== undefined) {
    // ReturnToScene can activate a brain and cause the warg to target something else clear it by force now.
    inst.components.combat.DropTarget();
    inst.components.combat.SuggestTarget(player as unknown as CombatInst);
  }
});

// Not ported (Lua 348-356): the koalefantcorpse_prop of prefabs/koalefant_corpse.lua.
// const PropCreationFn_Normal: Lua.PropCreationFn_Normal = inst => {
//   local ent = SpawnPrefab("koalefantcorpse_prop")
//   if TheWorld.state.iswinter then
//       ent:SetAltBuild("koalefant_winter_build")
//   end
//   ent.Transform:SetPosition(inst.Transform:GetWorldPosition())
//
//   return ent
// };

// Not ported (Lua 358-373): the koalefantcorpse of prefabs/corpses.lua.
// const CarcassCreationFn_Normal: Lua.CarcassCreationFn_Normal = (inst, score) => {
//   local ent = SpawnPrefab("koalefantcorpse")
//   if TheWorld.state.iswinter then
//       ent:SetAltBuild("koalefant_winter_build")
//   end
//   ent.Transform:SetPosition(inst.Transform:GetWorldPosition())
//   ent:StartFadeTimer(TUNING.KOALEFANT_CARCASS_DECAY_TIME)
//
//   if ent.SetMeatPct ~= nil then
//       score = math.clamp(1 - score, 0, 1)
//       score = 1 - score * score
//       ent:SetMeatPct(Remap(score, 0, 1, 1 / 3, 1))
//   end
//
//   return ent
// };

// Lua 375-405. Nothing sends `spawnedforhunt` yet: components/hunter.lua is not ported.
const OnSpawnedForHunt_Normal: Lua.OnSpawnedForHunt_Normal = luaFunction(
  'OnSpawnedForHunt_Normal',
  (inst: WargInstance, data) => {
    if (data === undefined) {
      return;
    }

    // First spawn meats from a fake koalefant.
    SimulateKoalefantDrops(inst);

    // Then check if this is spring loaded.
    if (data.action === HUNT_ACTIONS.PROP) {
      // Took too long, make it an ambush!
      if (inst.components.prophider !== undefined) {
        inst.components.prophider.HideWithProp();
      }
    } else if (data.action === HUNT_ACTIONS.SLEEP) {
      const radius = Math.random() * 2 + 6;
      // Lua passes nil on when no hound came, on which OnForceSleep_Normal would fail.
      const hounds = inst.SpawnHounds(inst, dstUnitsToWorld(radius)) ?? [];

      inst.DoTaskInTime(0, () => OnForceSleep_Normal(inst, hounds)); // Delay a frame for initialization to complete.
    } else if (data.action === HUNT_ACTIONS.SUCCESS) {
      const radius = Math.random() * 2 + 6;
      inst.SpawnHounds(inst, dstUnitsToWorld(radius));

      // Not ported (Lua 400-401): the koalefant's carcass, as above.
      //   local rescaled_score = (data.score - TUNING.HUNT_SCORE_SLEEP_RATIO) / (1 - TUNING.HUNT_SCORE_SLEEP_RATIO)
      //   CarcassCreationFn_Normal(inst, rescaled_score)
    }
  },
);

// Lua 453-462
const OnLoad: Lua.OnLoad = luaFunction('OnLoad', (inst: WargInstance, data) => {
  // Deprecated, kept for old saves
  inst.looted = data?.looted;
  if (inst.looted) {
    SetDeathLootLevel(inst, 1);
    if (inst.components.health.IsDead()) {
      inst.sg.goToState('corpse');
    }
  }
});

// Lua 543-546
const GetStatus: Lua.GetStatus = luaFunction('GetStatus', (inst: WargInstance) =>
  inst.sg.hasStateTag('statue') ? 'STATUE' : undefined,
);

// Lua 565-571
const OnDead: Lua.OnDead = luaFunction('OnDead', (inst: WargInstance) => {
  //make sure we're still burning by the time we actually reach death in stategraph
  if (inst.components.burnable.IsBurning()) {
    inst.components.burnable.SetBurnTime(undefined);
    inst.components.burnable.ExtendBurning();
  }
});

// Lua 717-744
const SpawnHounds: Lua.SpawnHounds = luaFunction('SpawnHounds', (inst: WargInstance, radius_override) => {
  let hounds: HoundInstance[] | undefined;
  const { hounded } = TheWorld.components;
  if (hounded === undefined) {
    return hounds;
  }

  let num = inst.NumHoundsToSpawn(inst);
  if (inst.max_hound_spawns !== undefined) {
    num = Math.min(num, inst.max_hound_spawns);
    inst.max_hound_spawns = inst.max_hound_spawns - num;
  }

  const pt = inst.getPosition().clone();
  for (let i = 1; i <= num; i++) {
    const hound = hounded.SummonSpawn(pt, radius_override) as HoundInstance | undefined;
    if (hound !== undefined) {
      if (hound.components.follower !== undefined) {
        hound.components.follower.SetLeader(inst);
      }
      (hounds ??= []).push(hound);
    }
  }
  return hounds;
});

// Lua 746-750
const OnCorpseRemoved: Lua.OnCorpseRemoved = luaFunction('OnCorpseRemoved', (corpse: FollowerCorpse) => {
  const inst = corpse._warg!;
  inst.followercorpses.delete(corpse);
  inst.numfollowercorpses = inst.numfollowercorpses - 1;
});

// Lua 752-759
const RememberFollowerCorpse: Lua.RememberFollowerCorpse = luaFunction(
  'RememberFollowerCorpse',
  (inst: WargInstance, corpse: FollowerCorpse) => {
    if (!inst.followercorpses.has(corpse)) {
      corpse._warg = inst;
      inst.followercorpses.add(corpse);
      inst.numfollowercorpses = inst.numfollowercorpses + 1;
      inst.ListenForEvent('onremove', OnCorpseRemoved, corpse);
    }
  },
);

// Lua 761-767
const ForgetFollowerCorpse: Lua.ForgetFollowerCorpse = luaFunction(
  'ForgetFollowerCorpse',
  (inst: WargInstance, corpse: FollowerCorpse) => {
    if (inst.followercorpses.has(corpse)) {
      inst.RemoveEventCallback('onremove', OnCorpseRemoved, corpse);
      OnCorpseRemoved(corpse);
      corpse._warg = undefined;
    }
  },
);

/** Lua 812-1059: fn on the master sim, in its order. */
function fn(position: ReadonlyVector3, sprites: { readonly archives: unknown }): WargInstance {
  const inst = new WargInstance(WARG_ID, new SpriteState({ name: CONFIG.clips.idle_loop.name, billboard: true }));
  inst.setPosition(position.x, 0, position.z);
  inst.BindWorld({});
  inst.world = CreateBrainWorld();

  // Lua 815-825. MakeCharacterPhysics is the definition's physics.
  inst.AddSoundEmitter();
  inst.AddDynamicShadow().SetSize(CONFIG.shadow.width, CONFIG.shadow.height);
  inst.SetSixFaced();

  // Lua 827-832
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  // Lua 907-909
  const archives = sprites.archives as NonNullable<Parameters<SpriteState['setAnimState']>[1]>;
  inst.animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name), FRAME_RATES);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.BindPlayback(inst.animstate);
  inst.sprite.setAnimState(inst.AnimState.json, archives);
  inst.AnimState.PlayAnimation(CONFIG.clips.idle_loop.name, true);

  // Lua 921-926
  inst.override_combat_fx_size = 'med';
  addComponent(inst, 'inspectable', Inspectable).getstatus = () => GetStatus(inst);
  addComponent(inst, 'leader', Leader);

  // Lua 928-930
  const locomotor = addComponent(inst, 'locomotor', LocoMotor);
  locomotor.runspeed = dstUnitsToWorld(CONFIG.runspeed);
  locomotor.SetShouldRun(true);

  // Lua 932-939
  const combat = addComponent(inst, 'combat', Combat);
  combat.SetDefaultDamage(CONFIG.combat.damage);
  combat.SetRange(dstUnitsToWorld(CONFIG.combat.range));
  combat.SetAttackPeriod(CONFIG.combat.attackPeriod);
  combat.SetRetargetFunction(CONFIG.combat.retargetPeriod, () => RetargetFn(inst));
  combat.SetKeepTargetFunction((_, target) => KeepTargetFn(inst, target));
  combat.lastwasattackedtime = -Infinity; //for brain
  inst.ListenForEvent('attacked', (_, data) => OnAttacked(inst, data as Parameters<Lua.OnAttacked>[1]));

  // Lua 941-949
  addComponent(inst, 'health', Health, undefined).SetMaxHealth(CONFIG.health);
  addComponent(inst, 'sanityaura', SanityAura).aura = CONFIG.sanityAura;

  // Lua 951-956
  addComponent(inst, 'lootdropper', LootDropper).SetChanceLootTable(WARG_ID);

  // Lua 958-962. OnSave (Lua 449-451) writes nothing.
  inst.base_hound_num = tuning.WARG_BASE_HOUND_AMOUNT;
  inst.OnLoad = (_, data) => OnLoad(inst, data, undefined);
  inst.SpawnHounds = SpawnHounds;

  // Lua 1018-1020
  combat.SetHurtSound(CONFIG.combat.hurtSound);
  addComponent(inst, 'sleeper', Sleeper, () => inst.random(), WORLD_SCALE);

  // Lua 1022-1026
  const prophider = addComponent(inst, 'prophider', PropHider);
  // Not ported (Lua 1023): prophider:SetPropCreationFn(PropCreationFn_Normal)
  prophider.SetOnVisibleFn(() => OnVisibleFn_Normal(inst));
  prophider.SetWillUnhideFn(() => WillUnhideFn_Normal(inst));
  prophider.SetOnUnhideFn((_, player) => OnUnhideFn_Normal(inst, player));

  // Lua 1028-1039. inst.LaunchGooIcing is the gingerbread warg's attack.
  inst.NumHoundsToSpawn = NumHoundsToSpawn;
  inst.sounds = sounds;
  MakeLargeBurnableCharacter(inst, CONFIG.burnable.fxSymbol);
  inst.ListenForEvent('death', () => OnDead(inst));
  inst.ListenForEvent('spawnedforhunt', (_, data) => OnSpawnedForHunt_Normal(inst, data as WargHuntData | undefined));

  // Lua 1042-1044
  MakeLargeFreezableCharacter(inst);

  // Lua 1045. Not ported (Lua 1053): spawn_gestalt_mutated_tuning, which the lunar rift's mutations read.
  inst.SetStateGraph(entity => WargStateGraph(entity));

  // Lua 1056-1057
  addComponent(inst, 'hauntable', Hauntable).SetHauntValue(CONFIG.hauntValue);

  // Lua 1063
  inst.SetBrain(entity => new WargBrain(entity));

  // Lua 1070-1073. The instance holds the corpses and their count.
  inst.RememberFollowerCorpse = corpse => RememberFollowerCorpse(inst, corpse);
  inst.ForgetFollowerCorpse = corpse => ForgetFollowerCorpse(inst, corpse);

  BindDeathFadeAndClock(inst);
  return inst;
}

/** Lua 1083-1088: MakeWarg of the warg. */
export function wargPrefabs(): Record<typeof WARG_ID, PrefabEntityDefinition<WargInstance>> {
  return {
    [WARG_ID]: {
      fn,
      assets: WARG_ART,
      physics: {
        make: (inst, radius) => MakeCharacterPhysics(inst, CONFIG.physics.mass, radius),
        radius: CONFIG.physics.radius,
        followBody: true,
      },
    },
  };
}

export const wargRegistration = {
  create: wargPrefabs,
  families: { wargs: definePrefabIds([WARG_ID], true) },
};
