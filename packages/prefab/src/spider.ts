import { Vector3 } from 'three';
import { ItemEntity } from '@dontstarve-web/inventory';
import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { createMemo, createRenderEffect, untrack, WorldContentKey, type ReadonlySignal } from '@dontstarve-web/signals';
import { SpiderBrain } from '../../brains/src/spiderbrain';
import { SpiderWaterBrain } from '../../brains/src/spider_waterbrain';
import type { BrainWorld } from '../../behaviours/src/types';
import { AcidInfusible } from '../../componets/src/acidinfusible';
import { AmphibiousCreature } from '../../componets/src/amphibiouscreature';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Combat, SpringCombatMod, type CombatActor, type CombatInst } from '../../componets/src/combat';
import { Eater } from '../../componets/src/eater';
import { Embarker } from '../../componets/src/embarker';
import { ErodeAway } from '../../componets/src/erodeaway';
import { Follower } from '../../componets/src/follower';
import { GetTime } from '../../componets/src/gameTimeScheduler';
import { Health } from '../../componets/src/health';
import { HomeSeeker } from '../../componets/src/homeseeker';
import { Inspectable } from '../../componets/src/inspectable';
import { Inventory } from '../../componets/src/inventory';
import { KnownLocations } from '../../componets/src/knownlocations';
import type { Leader } from '../../componets/src/leader';
import { LocoMotor, type PathCaps } from '../../componets/src/locomotor';
import { LootDropper } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import { SanityAura } from '../../componets/src/sanityaura';
import { Sleeper } from '../../componets/src/sleeper';
import { Timer } from '../../componets/src/timer';
import { Trader } from '../../componets/src/trader';
import { SpiderStateGraph, type SpiderGraph, type SpiderStateName } from '../../stategraphs/src/SGspider';
import {
  SpiderWaterStateGraph,
  type SpiderWaterGraph,
  type SpiderWaterStateName,
} from '../../stategraphs/src/SGspider_water';
import { addComponent, removeComponent } from './components';
import { AddDebuffable } from './debuffs';
import type { EntityPersistData } from './saveRecord';
import { SPIDER_CONFIG as CONFIG } from './generated/spider.schema';
import type * as Lua from './generated/spider.schema';
import { SPIDER_WARRIOR_CONFIG as WARRIOR } from './generated/spider_warrior.schema';
import type * as WarriorLua from './generated/spider_warrior.schema';
import { SPIDER_HEALER_CONFIG as HEALER } from './generated/spider_healer.schema';
import type * as HealerLua from './generated/spider_healer.schema';
import { SPIDER_DROPPER_CONFIG as DROPPER } from './generated/spider_dropper.schema';
import type * as DropperLua from './generated/spider_dropper.schema';
import { SPIDER_HIDER_CONFIG as HIDER } from './generated/spider_hider.schema';
import type * as HiderLua from './generated/spider_hider.schema';
import { SPIDER_SPITTER_CONFIG as SPITTER } from './generated/spider_spitter.schema';
import type * as SpitterLua from './generated/spider_spitter.schema';
import { SPIDER_WATER_CONFIG as WATER } from './generated/spider_water.schema';
import type * as WaterLua from './generated/spider_water.schema';
import { SPIDER_MOON_CONFIG as MOON } from './generated/spider_moon.schema';
import type * as MoonLua from './generated/spider_moon.schema';
import { MoonspiderSpikeInstance, MOONSPIDER_SPIKE_ID } from './moonspider_spike';
import { IsPointNearHole } from './mapEntities';
import { GetRandomWithVariance, LuaMath, shuffleArray } from './util';
import { Weapon } from '../../componets/src/weapon';
import { Equippable } from '../../componets/src/equippable';
import type { ProjectileTarget } from '../../componets/src/projectile';
import { LaunchSpiderWebSpit } from './spider_web_spit';
import { groundLootSpawner, type ItemPrefabWorld } from './groundPrefab';
import { bindItemWorld, type ItemPrefabDefinition } from './groundItems';
import { PrefabInstance } from './prefabInstance';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { CreateBrainWorld } from './shadowcreature';
import { isWorldFx } from './world_fx';
import { hasSoundEvent } from './sound';
import {
  MakeCharacterPhysics,
  MakeFeedableSmallLivestock,
  MakeFeedableSmallLivestockPristine,
  MakeHauntablePanic,
  MakeMediumBurnableCharacter,
  MakeMediumFreezableCharacter,
} from './standardcomponents';

/**
 * prefabs/spider.lua: create_common, create_spider, create_warrior, create_dropper, create_healer, create_hider,
 * create_spitter with its MakeWeapon and Spitter_OnAcidInfuse/Uninfuse, create_water with WaterSpider_SetHappyFace, OnEnterWater,
 * OnExitWater and WaterRetarget, and create_moon with spider_moon_common_init and DoSpikeAttack. The moon
 * spider's LoadCorpseData, which only a spidercorpse calls, is not ported.
 */
const { tuning, clips } = CONFIG;

/**
 * spider.lua create_common's extra_data, as SPIDER_WATER_EXTRADATA (Lua 1008-1015) fills it. `sg` and `brain` are the
 * graph and brain SetStateGraph and SetBrain make, for the Lua's stategraph name and brain class.
 */
export interface SpiderExtraData {
  readonly sg?: (inst: SpiderInstance) => SpiderInstance['sg'];
  readonly brain?: (inst: SpiderInstance) => NonNullable<SpiderInstance['brain']>;
  readonly pathcaps?: PathCaps;
  readonly SetHappyFaceFn?: Lua.SetHappyFace;
}

/** A Prefab whose fn calls create_common: its ID, ANIM archives and the clip timings of its bank's archives. */
interface SpiderPrefabConfig {
  readonly prefab: string;
  readonly bank: string;
  readonly build: string;
  readonly buildArchive: string;
  readonly animationArchives: readonly string[];
  readonly clips: Readonly<Record<string, { readonly name: string; readonly frames: number }>>;
  readonly clipSeconds: Readonly<Record<string, number>>;
}

/** A bank's clip lengths and anim.bin frame rates (frames over seconds), for its AnimPlayback. */
const bankTimings = (
  clips: SpiderPrefabConfig['clips'],
  clipSeconds: Readonly<Record<string, number>>,
): { lengths: ReadonlyMap<string, number>; frameRates: ReadonlyMap<string, number> } => ({
  lengths: new Map(Object.entries(clipSeconds)),
  frameRates: new Map(
    Object.values(clips)
      .filter(clip => clipSeconds[clip.name] !== undefined)
      .map(clip => [clip.name, clip.frames / clipSeconds[clip.name]] as const),
  ),
});
/**
 * spider.lua 1086-1093 registers each prefab with its own assets and build, so create_common's build names the Prefab
 * being spawned. Each one's clip lengths and anim.bin frame rates (frames over seconds) drive its AnimPlayback.
 */
const PREFAB_CONFIGS = new Map(
  ([CONFIG, WARRIOR, DROPPER, HEALER, HIDER, SPITTER, WATER, MOON] as readonly SpiderPrefabConfig[]).map(config => [
    config.build,
    { config, ...bankTimings(config.clips, config.clipSeconds) },
  ]),
);
/**
 * The banks a spider switches to with SetBank and their clip timings: the water spider's ocean bank, whose anim.bin
 * times its clips apart from the land bank's (amphibiouscreature.lua OnEnterOcean).
 */
const BANK_TIMINGS = new Map<string, ReturnType<typeof bankTimings>>([
  [WATER.bank, bankTimings(WATER.clips, WATER.clipSeconds)],
  [WATER.oceanBank, bankTimings(WATER.clips, WATER.oceanClipSeconds)],
]);

export class SpiderInstance extends ItemEntity {
  declare readonly components: ItemEntity['components'] & {
    locomotor: LocoMotor;
    embarker: Embarker;
    lootdropper: LootDropper;
    burnable: import('../../componets/src/burnable').Burnable;
    propagator: import('../../componets/src/propagator').Propagator;
    freezable: import('../../componets/src/freezable').Freezable;
    health: Health;
    combat: Combat;
    follower: Follower<PrefabInstance>;
    sleeper?: Sleeper;
    /** EntityScript:AddDebuff's, from a den's bedazzlement or summons. */
    debuffable?: import('./debuffs').EntityDebuffable;
    knownlocations: KnownLocations;
    eater: Eater;
    inspectable: Inspectable;
    inventory: Inventory;
    trader: Trader<ItemEntity, PrefabInstance, SpiderInstance>;
    sanityaura: SanityAura;
    acidinfusible: AcidInfusible;
    hauntable: import('../../componets/src/hauntable').Hauntable;
    /** Added by a den's childspawner; OnPickup removes it. */
    homeseeker?: HomeSeeker<PrefabInstance>;
    /** create_water's. */
    amphibiouscreature?: AmphibiousCreature;
    timer?: Timer;
  };
  /** SGspider, or the water spider's SGspider_water. */
  declare sg: SpiderGraph | SpiderWaterGraph;
  declare brain: SpiderBrain | SpiderWaterBrain | undefined;
  declare SoundEmitter: import('./soundEmitter').SoundEmitter;
  world!: BrainWorld;
  itemWorld!: ItemPrefabWorld;
  animstate!: AnimPlayback;
  erosion!: ErodeAway;
  /** TheWorld.state.iscaveday: the clock's day phase, the cave clock not being separate. */
  iscaveday?: ReadonlySignal<boolean>;
  /** OnAttacked and OnStopLeashing clear it; the brain's defensive follow distances read it. */
  defensive?: boolean;
  no_targeting?: boolean;
  bedazzled?: boolean;
  summoned?: boolean;
  /** spidermutator.lua Mutate: the prefab the mutate state spawns, and who fed the mutator. */
  mutation_target?: string;
  mutator_giver?: PrefabInstance;
  _last_leader?: PrefabInstance;
  lunar_mutation_chance?: number;
  /** The mutator recipe OnStartLeashing would teach a leader: mutator_warrior, mutator_dropper or mutator_healer. */
  recipe?: string;
  /** The healer's last DoHeal, in GetTime() seconds: SGspider's doattack heals again after SPIDER_HEALING_COOLDOWN. */
  healtime?: number;
  /** spider_waterbrain.lua EatFishAction: the fish it last went for, which WaterRetarget reads. */
  _fishtarget?: PrefabInstance;
  /** OnEnterWater: the locomotor's hop_distance on land, which OnExitWater restores. */
  hop_distance?: number;
  /** create_healer: SGspider's heal state calls it on its frame 30. */
  DoHeal?: HealerLua.DoHeal;
  /** MakeWeapon: the spitter's hidden spit thrower, which SGspider's spitter_attack equips and unequips. */
  weapon?: ItemEntity;
  /** create_moon: SGspider's spike_attack calls it on its frame 14 with the target's position. */
  DoSpikeAttack?: MoonLua.DoSpikeAttack;
  /** create_moon: childspawner.lua saves this child in a den that is not its home. */
  save_in_foreign_childspawner?: boolean;
  scrapbook_deps?: readonly string[];
  incineratesound!: string;
  spawn_lunar_mutated_tuning!: string;
  build!: string;
  SoundPath!: Lua.SoundPath;
  SetHappyFace!: Lua.SetHappyFace;
  /** entityscript.lua 1955-1961: debuffable's record has add_component_if_missing, and a spider's fn adds none. */
  // conventions-allow instance-method: EntityScript:SetPersistData, whose add_component_if_missing pass the base class has not.
  override SetPersistData(data: EntityPersistData): void {
    if (data.debuffable !== undefined && this.components.debuffable === undefined) {
      AddDebuffable(this);
    }
    super.SetPersistData(data);
  }
  /** childspawner.lua DoTakeOwnership (Lua 457-469): the den becomes the remembered home and the homeseeker's. */
  // conventions-allow instance-method: ChildSpawnerChild.setHome, which childspawner:TakeOwnership calls on the child
  setHome(home?: PrefabInstance): void {
    if (home === undefined) {
      this.components.homeseeker?.SetHome(undefined);
      return;
    }
    this.components.knownlocations.RememberLocation('home', home.getPosition());
    (this.components.homeseeker ?? addComponent(this, 'homeseeker', HomeSeeker<PrefabInstance>)).SetHome(home);
  }
  // conventions-allow instance-method: BrainInst clock
  getTime() {
    return GetTime();
  }
  // conventions-allow instance-method: BrainInst random source
  random() {
    return Math.random();
  }
  // conventions-allow instance-method: EntityScript default loot level
  GetDeathLootLevel() {
    return 0;
  }
  // conventions-allow instance-method: EntityScript death loot for CommonStates
  DropDeathLoot() {
    this.components.lootdropper.DropLoot(this.getPosition());
  }
  // conventions-allow instance-method: EntityScript:IsLightGreaterThan over TheSim:GetLightAtPoint, no LightWatcher
  IsLightGreaterThan(lightThresh: number): boolean {
    return (this.itemWorld.getLightLevel?.(this.getPosition()) ?? 0) >= lightThresh;
  }
  // conventions-allow instance-method: TheWorld.Map:IsVisualGroundAtPoint for CommonStates' amphibious hop states
  IsVisualGroundAtPoint(point: ReadonlyVector3): boolean {
    return this.itemWorld.map?.isVisualGroundAtPoint(point) ?? true;
  }
  // conventions-allow instance-method: Transform:SetFourFaced draws the heading with four facings
  override setRotation(degrees: number) {
    super.setRotation(degrees);
    this.sprite.setFacingRotation(degrees, CONFIG.facings);
  }
}

/**
 * inst.sg:GoToState(statename, data) in the callbacks create_common gives every spider, whose graph is SGspider or the
 * water spider's SGspider_water: the states they enter are in both.
 */
export function GoToState(
  inst: SpiderInstance,
  statename: SpiderStateName & SpiderWaterStateName,
  data?: unknown,
): void {
  const sg: { goToState(statename: SpiderStateName & SpiderWaterStateName, data?: unknown): void } = inst.sg;
  sg.goToState(statename, data);
}

// Lua 88-100
const ShouldAcceptItem: Lua.ShouldAcceptItem = (inst, item, giver) => {
  if (inst.components.health !== undefined && inst.components.health.IsDead()) {
    return { ok: false, reason: 'DEAD' };
  }
  if (inst.components.inventoryitem.IsHeld() && !inst.components.eater.CanEat(item)) {
    return { ok: false, reason: 'SPIDERNOHAT' };
  }
  return {
    ok:
      (giver.hasTag('spiderwhisperer') && inst.components.eater.CanEat(item)) ||
      (item.components.equippable !== undefined && item.components.equippable.equipslot === 'head'),
  };
};

const SPIDER_TAGS = ['spider'];
const SPIDER_IGNORE_TAGS = ['FX', 'NOCLICK', 'DECOR', 'INLIMBO', 'creaturecorpse'];
// Lua 104-118
const GetOtherSpiders: HealerLua.GetOtherSpiders = luaFunction(
  'GetOtherSpiders',
  (inst: SpiderInstance, radius: number, tags: readonly string[] | undefined) => {
    tags = tags ?? SPIDER_TAGS;
    const spiders = inst.TheSim.FindEntities(inst.position, dstUnitsToWorld(radius), [], SPIDER_IGNORE_TAGS, tags);
    const valid_spiders: PrefabInstance[] = [];
    for (const spider of spiders) {
      if (spider.isValid() && !RequireHealth(spider).IsDead() && !spider.hasTag('playerghost')) {
        valid_spiders.push(spider);
      }
    }
    return valid_spiders;
  },
);

/** `spider.components.health`, which every entity with GetOtherSpiders' tags has; Lua indexes it unchecked. */
function RequireHealth(spider: PrefabInstance): Health {
  const health = spider.components.health;
  if (health === undefined) {
    throw new Error(`${spider.prefab} has no health component`);
  }
  return health;
}

// Lua 120-189
const OnGetItemFromPlayer: Lua.OnGetItemFromPlayer = (inst, giver, item) => {
  if (inst.components.eater.CanEat(item)) {
    inst.components.eater.Eat(item);
    if (inst.components.inventoryitem.owner !== null) {
      GoToState(inst, 'idle');
    } else {
      GoToState(inst, 'eat', true);
    }
    // Lua 131
    // let playedfriendsfx = false;
    if (inst.components.combat.target === giver) {
      inst.components.combat.SetTarget(undefined);
    }
    // Not ported (Lua 134-141, 144-178): giver.components.leader:AddFollower and the leader's other spiders. The
    // project's leader component (leader.ts) has no AddFollower, and no giver has one.
    // elseif giver.components.leader ~= nil and inst.components.follower ~= nil then
    //     if giver.components.minigame_participator == nil then
    //         giver:PushEvent("makefriend")
    //         giver.components.leader:AddFollower(inst)
    //         playedfriendsfx = true
    //     end
    // end
    // if giver.components.leader ~= nil then ... GetOtherSpiders(inst, 15) ... end
    // I also wear hats
  } else if (item.components.equippable !== undefined && item.components.equippable.equipslot === 'head') {
    const current = inst.components.inventory.GetEquippedItem('head');
    if (current !== null) {
      inst.components.inventory.DropItem(current);
    }
    inst.components.inventory.Equip(item);
    inst.AnimState.Show('hat');
  }
};

// Lua 191-196. trader.lua calls onrefuse(inst, giver, item): the parameter Lua names `item` is the giver.
const OnRefuseItem: Lua.OnRefuseItem = (inst, item) => {
  void item;
  GoToState(inst, 'taunt');
  if (inst.components.sleeper?.IsAsleep()) {
    inst.components.sleeper.WakeUp();
  }
};

// Lua 198-206
const IsSpiderAlly: Lua.IsSpiderAlly = (inst, target) => {
  if (inst.components.combat.IsAlly(target as CombatInst)) {
    return true;
  } else if (target.hasTag('companion')) {
    const target_leader = target.components.follower && target.components.follower.GetLeader();
    return target_leader !== undefined && target_leader.hasTag('spiderwhisperer');
  }
  return false;
};

// Lua 208-224
const TARGET_MUST_TAGS = CONFIG.combat.retarget.mustTags;
const TARGET_CANT_TAGS = CONFIG.combat.retarget.cantTags;
const FindTarget: Lua.FindTarget = luaFunction('FindTarget', (inst: SpiderInstance, radius: number) => {
  if (!inst.no_targeting) {
    const found = inst.world.findEntity(
      inst,
      dstUnitsToWorld(SpringCombatMod(radius)),
      guy =>
        guy instanceof PrefabInstance &&
        !inst.bedazzled &&
        (guy.hasTag('player') || !guy.hasTag('monster')) &&
        inst.components.combat.CanTarget(guy as CombatInst) &&
        !IsSpiderAlly(inst, guy),
      TARGET_MUST_TAGS,
      TARGET_CANT_TAGS,
    );
    return found instanceof PrefabInstance ? found : undefined;
  }
  return undefined;
});

// Lua 226-228
const NormalRetarget: Lua.NormalRetarget = inst =>
  FindTarget(
    inst,
    inst.components.knownlocations.GetLocation('investigate') !== undefined
      ? tuning.SPIDER_INVESTIGATETARGET_DIST
      : tuning.SPIDER_TARGET_DIST,
  );

// Lua 230-232
const WarriorRetarget: WarriorLua.WarriorRetarget = luaFunction('WarriorRetarget', (inst: SpiderInstance) =>
  FindTarget(inst, WARRIOR.combat.retarget.dist),
);

// Lua 234-241
const keeptargetfn: Lua.keeptargetfn = (inst, target) =>
  target !== undefined &&
  target.components.combat !== undefined &&
  target.components.health !== undefined &&
  !target.components.health.IsDead() &&
  !(
    inst.components.follower !== undefined &&
    (inst.components.follower.GetLeader() === target || inst.components.follower.IsLeaderSame(target))
  );

// Lua 243-251
const BasicWakeCheck: Lua.BasicWakeCheck = inst =>
  inst.components.combat.HasTarget() ||
  (inst.components.homeseeker !== undefined && inst.components.homeseeker.HasHome()) ||
  inst.components.burnable.IsBurning() ||
  inst.components.freezable.IsFrozen() ||
  inst.components.health.takingfiredamage ||
  inst.components.follower.GetLeader() !== undefined ||
  inst.summoned === true;

// Lua 253-255
const ShouldSleep: Lua.ShouldSleep = inst => inst.iscaveday?.value === true && !BasicWakeCheck(inst);

// Lua 257-262
const ShouldWake: Lua.ShouldWake = inst =>
  !(inst.iscaveday?.value === true) ||
  BasicWakeCheck(inst) ||
  (inst.hasTag('spider_warrior') && FindTarget(inst, WARRIOR.combat.wakeRadius) !== undefined);

// Lua 264-272
const DoReturn: Lua.DoReturn = inst => {
  const home = inst.components.homeseeker !== undefined ? inst.components.homeseeker.home : undefined;
  if (
    home !== undefined &&
    home.components.childspawner !== undefined &&
    !(inst.components.follower !== undefined && inst.components.follower.GetLeader() !== undefined)
  ) {
    home.components.childspawner.GoHome(inst as never);
  }
};

// Lua 274-280
const OnIsCaveDay: Lua.OnIsCaveDay = (inst, iscaveday) => {
  if (!iscaveday) {
    inst.components.sleeper?.WakeUp();
  } else if (inst.IsAsleep()) {
    DoReturn(inst);
  }
};

// Lua 282-286
const OnEntitySleep: Lua.OnEntitySleep = inst => {
  if (inst.iscaveday?.value) {
    DoReturn(inst);
  }
};

// Lua 289-300
const SPIDERDEN_TAGS = ['spiderden'];
const SummonFriends: Lua.SummonFriends = (inst, attacker) => {
  const radius =
    inst.prefab === 'spider' || inst.prefab === 'spider_warrior'
      ? SpringCombatMod(tuning.SPIDER_SUMMON_WARRIORS_RADIUS)
      : tuning.SPIDER_SUMMON_WARRIORS_RADIUS;
  const den = inst.world.getClosestInstWithTag(SPIDERDEN_TAGS, inst, dstUnitsToWorld(radius));
  if (
    den instanceof PrefabInstance &&
    den.components.combat !== undefined &&
    den.components.combat.onhitfn !== undefined
  ) {
    den.components.combat.onhitfn(den as CombatActor, attacker, 0);
  }
};

// Lua 302-304
const IsHost: Lua.IsHost = dude => dude.hasTag('shadowthrall_parasite_hosted');

// Lua 306-330
const OnAttacked: Lua.OnAttacked = (inst, data) => {
  if (inst.no_targeting) {
    return;
  }
  inst.defensive = false;
  inst.components.combat.SetTarget(data.attacker as CombatInst);
  if (inst.hasTag('shadowthrall_parasite_hosted')) {
    inst.components.combat.ShareTarget(
      data.attacker as CombatInst,
      dstUnitsToWorld(30),
      dude => IsHost(dude as never),
      10,
    );
  } else {
    inst.components.combat.ShareTarget(
      data.attacker as CombatInst,
      dstUnitsToWorld(30),
      dude => {
        const should_share =
          dude.hasTag('spider') &&
          !dude.components.health!.IsDead() &&
          dude.components.follower !== undefined &&
          dude.components.follower.GetLeader() === inst.components.follower.GetLeader();
        if (should_share && dude instanceof SpiderInstance && dude.defensive && !dude.no_targeting) {
          dude.defensive = false;
        }
        return should_share;
      },
      10,
    );
  }
};

// Lua 332-338
const SetHappyFace: Lua.SetHappyFace = (inst, is_happy) => {
  if (is_happy) {
    inst.AnimState.OverrideSymbol('face', inst.build, 'happy_face');
  } else {
    inst.AnimState.ClearOverrideSymbol('face');
  }
};

// Lua 998-1006
const WaterSpider_SetHappyFace: WaterLua.WaterSpider_SetHappyFace = (inst, is_happy) => {
  if (is_happy) {
    inst.AnimState.OverrideSymbol('waterforest_eyes', inst.build, 'happy_face');
    inst.AnimState.OverrideSymbol('fangs', inst.build, 'happy_fangs');
  } else {
    inst.AnimState.ClearOverrideSymbol('fangs');
    inst.AnimState.ClearOverrideSymbol('waterforest_eyes');
  }
};

// Lua 1017-1022
const OnEnterWater: WaterLua.OnEnterWater = inst => {
  inst.hop_distance = inst.components.locomotor.hop_distance;
  inst.components.locomotor.hop_distance = WATER.locomotor.oceanHopDistance;

  inst.AnimState.SetBuild(WATER.oceanBuildArchive);
};

// Lua 1024-1030
const OnExitWater: WaterLua.OnExitWater = inst => {
  if (inst.hop_distance) {
    inst.components.locomotor.hop_distance = inst.hop_distance;
  }

  inst.AnimState.SetBuild(WATER.buildArchive);
};

// Lua 340-350
const OnStartLeashing: Lua.OnStartLeashing = (inst, data) => {
  void data;
  inst.SetHappyFace(inst, true);
  inst.components.inventoryitem.canbepickedup = true;
  // Not ported (Lua 345-349): teaching the leader the warrior's mutator recipe. No spider gets a leader here
  // (OnGetItemFromPlayer's leader:AddFollower is not ported), the project's Builder has no KnowsRecipe or
  // UnlockRecipe by name, and mutator_warrior (recipes.lua 329, TECH.SPIDERCRAFT_ONE) is not in its recipes.
  // if inst.recipe then
  //     local leader = inst.components.follower and inst.components.follower:GetLeader()
  //     if leader.components.builder and not leader.components.builder:KnowsRecipe(inst.recipe) and leader.components.builder:CanLearn(inst.recipe) then
  //         leader.components.builder:UnlockRecipe(inst.recipe)
  //     end
  // end
};

// Lua 352-360
const OnStopLeashing: Lua.OnStopLeashing = (inst, data) => {
  void data;
  inst.defensive = false;
  inst.no_targeting = false;
  inst.components.inventoryitem.canbepickedup = false;
  if (!inst.bedazzled) {
    inst.SetHappyFace(inst, false);
  }
};

// Lua 362-364
const OnTrapped: Lua.OnTrapped = (inst, data) => {
  void data;
  inst.components.inventory.DropEverything();
};

// Lua 366-370
const OnEat: Lua.OnEat = (inst, data) => {
  if (data.food.components?.spidermutator && data.food.components.spidermutator.CanMutate(inst)) {
    data.food.components.spidermutator.Mutate(inst);
  }
};

// Lua 372-378
const OnDropped: Lua.OnDropped = (inst, data) => {
  void data;
  if (ShouldWake(inst)) {
    GoToState(inst, 'idle');
  } else if (ShouldSleep(inst)) {
    GoToState(inst, 'sleep');
  }
};

// Lua 380-382
const OnGoToSleep: Lua.OnGoToSleep = inst => {
  inst.components.inventoryitem.canbepickedup = true;
};

// Lua 384-388
const OnWakeUp: Lua.OnWakeUp = inst => {
  if (inst.components.follower.GetLeader() === undefined) {
    inst.components.inventoryitem.canbepickedup = false;
  }
};

// Lua 390-397
const CalcSanityAura: Lua.CalcSanityAura = (inst, observer) => {
  if (
    observer.hasTag('spiderwhisperer') ||
    inst.bedazzled ||
    (inst.components.follower.GetLeader() !== undefined &&
      inst.components.follower.GetLeader()!.hasTag('spiderwhisperer'))
  ) {
    return 0;
  }
  return inst.components.sanityaura.aura;
};

// Not ported (Lua 399-408): HalloweenMoonMutate, the halloweenmoonmutable callback; halloweenmoonmutable is not ported.

// Lua 510-516
const OnPickup: Lua.OnPickup = inst => {
  inst.PushEvent('detachchild');
  if (inst.components.homeseeker) {
    inst.components.homeseeker.SetHome(undefined);
    removeComponent(inst, 'homeseeker');
  }
};

// Lua 534-547. The other branches name the unported spiders' sounds.
const SoundPath: Lua.SoundPath = (inst, event) => {
  let creature = 'spider';
  if (inst.hasTag('spider_healer')) {
    return 'webber1/creatures/spider_cannonfodder/' + event;
  } else if (inst.hasTag('spider_moon')) {
    return 'turnoftides/creatures/together/spider_moon/' + event;
  } else if (inst.hasTag('spider_warrior')) {
    creature = 'spiderwarrior';
  } else if (inst.hasTag('spider_hider') || inst.hasTag('spider_spitter')) {
    creature = 'cavespider';
  } else {
    creature = 'spider';
  }
  return 'dontstarve/creatures/' + creature + '/' + event;
};

/** `leader.components.leader` and `.combat` of the spider's leader: Lua indexes them unchecked. */
function RequireLeader(leader: PrefabInstance): Leader {
  const component = leader.components.leader;
  if (component === undefined) {
    throw new Error(`${leader.prefab} has no leader component`);
  }
  return component;
}
function RequireCombat(leader: PrefabInstance): Combat {
  const component = leader.components.combat;
  if (component === undefined) {
    throw new Error(`${leader.prefab} has no combat component`);
  }
  return component;
}

// Lua 550-552
const OnChangedLeader: Lua.OnChangedLeader = (inst, new_leader, prev_leader) => {
  void new_leader;
  inst._last_leader = prev_leader; // We lose leader on death, so save it here.
};

// Lua 554-568. Not ported: TryEntityToCorpse calls it with the spidercorpse prefab, which is not ported (its
// entitytracker).
// const SaveCorpseData: Lua.SaveCorpseData = (inst, corpse) => {
//   const leader = inst._last_leader;
//   if (leader !== undefined && leader.isValid()) {
//     corpse.components.entitytracker.TrackEntity('remember_leader', leader);
//   }
//
//   const home = inst.components.homeseeker && inst.components.homeseeker.GetHome();
//   if (home !== undefined) {
//     corpse.components.entitytracker.TrackEntity('spider_home', home);
//
//     if (home.components.childspawner && home.components.childspawner.emergencychildrenoutside.has(inst)) {
//       return { isemergencychild: true };
//     }
//   }
// };

/**
 * WatchWorldState("iscaveday", OnIsCaveDay): OnIsCaveDay in the same step as each change of the day phase, until
 * removal.
 */
function WatchIsCaveDay(inst: SpiderInstance, iscaveday: ReadonlySignal<boolean>): void {
  let previous = iscaveday.value;
  inst.onRemove(
    createRenderEffect(() => {
      const day = iscaveday.get();
      if (day !== previous) {
        previous = day;
        untrack(() => OnIsCaveDay(inst, day));
      }
    }),
  );
}

// Lua 908-913
const spider_moon_common_init: MoonLua.spider_moon_common_init = inst => {
  inst.AnimState.OverrideSymbol('web', MOON.webSymbol.build, MOON.webSymbol.symbol);
  inst.setScale(MOON.scale, MOON.scale, MOON.scale);
  inst.addTag('lunar_aligned');
  inst.addTag('soulless');
};

// Lua 915-933. Not ported: TryEntityToCorpse's corpse mutation calls it with the spidercorpse prefab, which is not
// ported (its entitytracker), and the moon spider never mutates from its own corpse (nocorpse, nolunarmutate).
// const LoadCorpseData: MoonLua.LoadCorpseData = (inst, corpse) => {
//   const data = corpse.corpsedata;
//
//   const leader = corpse.components.entitytracker.GetEntity('remember_leader');
//   if (leader !== undefined && leader.components.leader) {
//     leader.components.leader.AddFollower(inst);
//     corpse.components.entitytracker.ForgetEntity('remember_leader');
//   }
//
//   const home = corpse.components.entitytracker.GetEntity('spider_home');
//   if (home !== undefined && !home.hasTag('spidercocoon')) {
//     if (data && data.isemergencychild) {
//       home.components.childspawner.TakeEmergencyOwnership(inst);
//     } else {
//       home.components.childspawner.TakeOwnership(inst);
//     }
//     corpse.components.entitytracker.ForgetEntity('spider_home');
//   }
// };

export function spiderPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  // Lua 436-437: used by the moon spider. A file local that DoSpikeAttack's shuffleArray keeps reordering, made once
  // per load of the prefab file, as each world loads its prefabs.
  const variations = [1, 2, 3, 4, 5];

  // Lua 439-466
  const DoSpikeAttack: MoonLua.DoSpikeAttack = luaFunction('DoSpikeAttack', (inst: SpiderInstance, pt: Vector3) => {
    let { x, z } = pt;
    const inital_r = 1;

    x = GetRandomWithVariance(x, dstUnitsToWorld(inital_r));
    z = GetRandomWithVariance(z, dstUnitsToWorld(inital_r));

    shuffleArray(variations);

    const num = LuaMath.random(2, 4);
    const dtheta = (2 * Math.PI) / num;

    for (let i = 1; i <= num; i++) {
      const r = dstUnitsToWorld(1.1 + LuaMath.random() * 1.75);
      const theta = i * dtheta + LuaMath.random() * dtheta * 0.8 + dtheta * 0.2;
      const x1 = x + r * Math.cos(theta);
      const z1 = z + r * Math.sin(theta);

      const point = new Vector3(x1, 0, z1);
      if ((world.map?.isVisualGroundAtPoint(point) ?? true) && !IsPointNearHole(inst.TheSim, point)) {
        const spike = world.spawnPrefab?.(MOONSPIDER_SPIKE_ID, point);
        if (!(spike instanceof MoonspiderSpikeInstance)) {
          throw new Error(`Unable to spawn ${MOONSPIDER_SPIKE_ID}`);
        }
        // Lua 459: Transform:SetPosition(x1, 0, z1), where the world spawner put it.
        spike.SetOwner!(spike, inst);
        if (variations[i]! !== 1) {
          spike.AnimState.OverrideSymbol('spike01', 'spider_spike', 'spike0' + String(variations[i]));
        }
      }
    }
  });

  // Lua 468-476
  const SpawnHealFx: HealerLua.SpawnHealFx = luaFunction(
    'SpawnHealFx',
    (inst: PrefabInstance, fx_prefab: string, scale: number | undefined) => {
      // Lua 469: x, y, z = inst.Transform:GetWorldPosition(), which the FX is spawned at.
      const position = inst.position;
      if (!isWorldFx(fx_prefab)) {
        throw new Error(`Invalid FX prefab ${fx_prefab}`);
      }
      // SpawnPrefab(fx_prefab), the global spawner, as TheWorld's; Transform:SetNoFaced (a world FX's billboard has one
      // view), SetPosition and, as scale = scale or 1, SetScale(scale, scale, scale).
      scale = scale ?? 1;
      world.fx?.spawn(fx_prefab, position, [scale, scale, scale]);
    },
  );

  // Lua 478-508
  const DoHeal: HealerLua.DoHeal = luaFunction('DoHeal', (inst: SpiderInstance) => {
    const scale = HEALER.heal.fxScale;
    const sound = inst.SoundPath(inst, 'heal_fartcloud');
    if (!hasSoundEvent(sound)) {
      throw new Error(`No sound event ${sound}`);
    }
    inst.SoundEmitter.PlaySound(sound);
    SpawnHealFx(inst, 'spider_heal_ground_fx', scale);
    SpawnHealFx(inst, 'spider_heal_fx', scale);

    const other_spiders = GetOtherSpiders(inst, HEALER.heal.radius, HEALER.heal.tags);
    const leader = inst.components.follower.GetLeader();

    for (const spider of other_spiders) {
      const target = inst.components.combat.target;

      // Don't heal the spider if we're targetting it, or if it's targetting us or our leader.
      const targetting_us =
        target !== undefined &&
        (target === inst || (leader !== undefined && (target === leader || RequireLeader(leader).IsFollower(target))));

      // Also don't heal the spider if it's being targetted by our leader or the other spiders following our leader.
      const targetted_by_us =
        inst.components.combat.target === spider ||
        (leader !== undefined &&
          (RequireCombat(leader).TargetIs(spider) || RequireLeader(leader).IsTargetedByFollowers(spider) === true));

      if (!(targetting_us || targetted_by_us)) {
        const heal_amount = spider.hasTag('spiderwhisperer') ? HEALER.heal.whispererAmount : HEALER.heal.amount;
        RequireHealth(spider).DoDelta(heal_amount, false, inst.prefab);
        SpawnHealFx(spider, 'spider_heal_target_fx', undefined);
      }
    }

    inst.healtime = GetTime();
  });

  // Lua 572-754
  const create_common: Lua.create_common = (bank, build, tag, common_init, extra_data) => {
    // The Prefab being spawned: its ID, ANIM archives and clip timings.
    const prefab = PREFAB_CONFIGS.get(build);
    if (prefab === undefined) {
      throw new Error(`No spider prefab has the build ${build}`);
    }
    const inst = world.newItem(prefab.config.prefab, (...args) => new SpiderInstance(...args));
    inst.itemWorld = world;
    inst.AddSoundEmitter();
    // Lua 578, 583
    inst.AddDynamicShadow().SetSize(1.5, 0.5);
    MakeCharacterPhysics(inst, CONFIG.physics.mass, CONFIG.physics.radius);
    // Lua 585: Transform:SetFourFaced, in setRotation.
    inst.sprite.resetPresentation({ name: clips[CONFIG.initialClip].name, billboard: true });
    inst.sprite.setFacingRotation(inst.rotation, CONFIG.facings);
    // Lua 587-600: the tags before scrapbook_deps, in the recorded order.
    for (const t of CONFIG.tags.slice(0, 11)) {
      inst.addTag(t);
    }
    inst.scrapbook_deps = CONFIG.scrapbookDeps;
    if (tag !== undefined) {
      inst.addTag(tag);
    }
    // Lua 608: trader
    inst.addTag(CONFIG.tags[11]);
    // Lua 610-612. The clips are found across the ANIM archives; a bank SetBank switches to times its clips with its
    // own anim.bin.
    inst.animstate = new AnimPlayback(prefab.lengths, event => inst.PushEvent(event), prefab.frameRates);
    inst.AnimState.BindPlayback(inst.animstate, bank => BANK_TIMINGS.get(bank) ?? prefab);
    inst.AnimState.DeclareAnimationAssets(prefab.config.animationArchives, world.sprites.archives);
    inst.AnimState.SetBank(bank);
    inst.AnimState.SetBuild(prefab.config.buildArchive);
    inst.sprite.setAnimState(inst.AnimState.json, world.sprites.archives);
    bindItemWorld(inst, world);
    // Map:IsAboveGroundAtPoint(x, y, z, allow_water): the walkable land, and the ocean too when water is allowed.
    inst.world = CreateBrainWorld(inst, {
      isPassableAtPoint: (p, allowWater) =>
        (world.rabbitWorld?.isWalkable(p) ?? true) || (allowWater === true && world.map?.isOceanAtPoint(p) === true),
    });
    inst.AnimState.PlayAnimation(clips.idle.name);
    // Lua 614
    MakeFeedableSmallLivestockPristine(inst);
    if (common_init !== undefined) {
      common_init(inst);
    }
    // Not ported (Lua 620): spawnfader; nothing fades a spider in.

    // Lua 629
    inst.OnEntitySleep = () => OnEntitySleep(inst);
    // Lua 632-637. The pathcaps reach the path finder through the constructor's options.
    const loco = addComponent(inst, 'locomotor', LocoMotor, {
      pathfinder: world.rabbitWorld?.pathfinder,
      pathcaps: (extra_data && extra_data.pathcaps) || CONFIG.locomotor.pathcaps,
    });
    loco.SetSlowMultiplier(CONFIG.locomotor.slowMultiplier);
    loco.SetTriggersCreep(CONFIG.locomotor.triggersCreep);
    loco.SetAllowPlatformHopping(CONFIG.locomotor.allowPlatformHopping);
    addComponent(inst, 'embarker', Embarker, WORLD_SCALE);
    // Not ported (Lua 640): drownable.
    inst.SetStateGraph((extra_data && extra_data.sg) || (i => SpiderStateGraph(i)));
    // Lua 644-649
    const { spawnGroundItem } = world;
    const loot = addComponent(
      inst,
      'lootdropper',
      LootDropper,
      spawnGroundItem ? groundLootSpawner({ spawnGroundItem }) : () => undefined,
    );
    for (const [prefab, weight] of CONFIG.loot.random) {
      loot.AddRandomLoot(prefab, weight);
    }
    for (const [prefab, weight] of CONFIG.loot.hauntedRandom) {
      loot.AddRandomHauntedLoot(prefab, weight);
    }
    loot.numrandomloot = CONFIG.loot.count;
    // Lua 652-654
    MakeMediumBurnableCharacter(inst, CONFIG.burnable.fxSymbol);
    MakeMediumFreezableCharacter(inst, CONFIG.freezable.shatterSymbol);
    inst.components.burnable.flammability = tuning.SPIDER_FLAMMABILITY;
    // Lua 657-661
    const health = addComponent(inst, 'health', Health);
    // health.lua SetVal: a dead spider that is not a corpse erodes away after two seconds.
    inst.erosion = new ErodeAway(
      amount => inst.sprite.setErosion(amount),
      () => inst.remove(),
      1 / 30,
      inst,
    );
    health.SetDeathFade(() => {
      inst.persists = false;
      inst.addTag('NOCLICK');
      inst.erosion.start(2);
    });
    inst.onRemove(() => inst.erosion.dispose());
    const combat = addComponent(inst, 'combat', Combat);
    combat.hiteffectsymbol = CONFIG.combat.hitEffectSymbol;
    combat.SetKeepTargetFunction((_, target) => keeptargetfn(inst, target));
    combat.SetOnHit((_, attacker) => SummonFriends(inst, attacker));
    // Lua 663-665
    const follower = addComponent(inst, 'follower', Follower<PrefabInstance>);
    follower.OnChangedLeader = (_, new_leader, prev_leader) => OnChangedLeader(inst, new_leader, prev_leader);
    // Lua 669-673
    const watch = world.getWatchWorldContent;
    if (watch) {
      const sleeper = addComponent(inst, 'sleeper', Sleeper, watch, () => inst.random(), WORLD_SCALE);
      sleeper.watchlight = CONFIG.sleeper.watchlight;
      sleeper.SetResistance(CONFIG.sleeper.resistance);
      sleeper.SetSleepTest(() => ShouldSleep(inst));
      sleeper.SetWakeTest(() => ShouldWake(inst));
    }
    // Lua 676
    addComponent(inst, 'knownlocations', KnownLocations);
    // Lua 680-684
    const eater = addComponent(inst, 'eater', Eater);
    eater.SetDiet(CONFIG.eater.diet, CONFIG.eater.preferredDiet);
    eater.SetCanEatHorrible();
    eater.SetStrongStomach(CONFIG.eater.strongStomach); // can eat monster meat!
    eater.SetCanEatRawMeat(CONFIG.eater.canEatRawMeat);
    // Lua 688
    addComponent(inst, 'inspectable', Inspectable);
    // Lua 692-699
    addComponent(inst, 'inventory', Inventory, 15, world.dropItem ?? (() => undefined), world.spawnItem);
    const trader = addComponent(inst, 'trader', Trader<ItemEntity, PrefabInstance, SpiderInstance>);
    trader.SetAcceptTest((_, item, giver) => ShouldAcceptItem(inst, item, giver!).ok);
    trader.SetAbleToAcceptTest((_, item, giver) => ShouldAcceptItem(inst, item, giver!));
    trader.SetOnAccept((_, giver, item) => OnGetItemFromPlayer(inst, giver!, item));
    trader.SetOnRefuse((_, giver) => OnRefuseItem(inst, giver!));
    trader.deleteitemonaccept = CONFIG.trader.deleteItemOnAccept;
    // Lua 703-707
    const item = inst.components.inventoryitem;
    item.nobounce = CONFIG.inventoryitem.nobounce;
    item.canbepickedup = CONFIG.inventoryitem.canbepickedup;
    item.canbepickedupalive = CONFIG.inventoryitem.canbepickedupalive;
    item.SetSinks(CONFIG.inventoryitem.sinks);
    // Lua 711-712
    addComponent(inst, 'sanityaura', SanityAura).aurafn = (_, observer) =>
      CalcSanityAura(inst, observer as PrefabInstance);
    // Lua 716-718
    const acid = addComponent(inst, 'acidinfusible', AcidInfusible, world.getWatchWorldContent);
    acid.SetFXLevel(CONFIG.acidinfusible.fxLevel);
    acid.SetMultipliers(CONFIG.acidinfusible.multipliers);
    // Lua 722-723
    MakeFeedableSmallLivestock(inst, tuning.SPIDER_PERISH_TIME);
    MakeHauntablePanic(inst);
    // Lua 725
    inst.SetBrain((extra_data && extra_data.brain) || (i => new SpiderBrain(i)));
    // Lua 727-740
    inst.ListenForEvent('attacked', (_, data) => OnAttacked(inst, data));
    inst.ListenForEvent('startleashing', (_, data) => OnStartLeashing(inst, data));
    inst.ListenForEvent('stopleashing', (_, data) => OnStopLeashing(inst, data));
    inst.ListenForEvent('ontrapped', (_, data) => OnTrapped(inst, data));
    inst.ListenForEvent('oneat', (_, data) => OnEat(inst, data));
    inst.ListenForEvent('ondropped', (_, data) => OnDropped(inst, data));
    inst.ListenForEvent('gotosleep', () => OnGoToSleep(inst));
    inst.ListenForEvent('onwakeup', () => OnWakeUp(inst));
    inst.ListenForEvent('onpickup', () => OnPickup(inst));
    // Lua 742-743
    if (watch) {
      const cleanups: (() => void)[] = [];
      const cycle = watch(WorldContentKey.Cycle, stop => cleanups.push(stop));
      const iscaveday = createMemo(() => cycle.get() === 'day');
      inst.iscaveday = iscaveday;
      inst.onRemove(() => {
        iscaveday.dispose();
        cleanups.forEach(stop => stop());
      });
      WatchIsCaveDay(inst, iscaveday);
      OnIsCaveDay(inst, iscaveday.value);
    }
    // Lua 744-751
    inst.SoundPath = SoundPath;
    // Not ported (Lua 745): inst.SaveCorpseData, read only by TryEntityToCorpse's spidercorpse.
    inst.incineratesound = SoundPath(inst, 'die');
    inst.spawn_lunar_mutated_tuning = CONFIG.spawnLunarMutatedTuning;
    inst.build = build;
    inst.SetHappyFace = (extra_data && extra_data.SetHappyFaceFn) || SetHappyFace;
    inst.onRemove(() => inst.animstate.dispose());
    return inst;
  };

  // Lua 756-781
  const create_spider: Lua.create_spider = () => {
    const inst = create_common(CONFIG.bank, CONFIG.build, undefined, undefined, undefined);
    inst.lunar_mutation_chance = tuning.SPIDER_PRERIFT_MUTATION_SPAWN_CHANCE;
    inst.components.health.SetMaxHealth(tuning.SPIDER_HEALTH);
    inst.components.combat.SetDefaultDamage(tuning.SPIDER_DAMAGE);
    inst.components.combat.SetAttackPeriod(tuning.SPIDER_ATTACK_PERIOD);
    inst.components.combat.SetRetargetFunction(CONFIG.combat.retarget.period, () => NormalRetarget(inst));
    inst.components.locomotor.walkspeed = dstUnitsToWorld(tuning.SPIDER_WALK_SPEED);
    inst.components.locomotor.runspeed = dstUnitsToWorld(tuning.SPIDER_RUN_SPEED);
    inst.components.sanityaura.aura = -tuning.SANITYAURA_SMALL;
    // Not ported (Lua 775-777): halloweenmoonmutable (SetPrefabMutated("spider_moon"), HalloweenMoonMutate).
    return inst;
  };

  // Lua 783-811
  const create_warrior: WarriorLua.create_warrior = () => {
    const inst = create_common(WARRIOR.bank, WARRIOR.build, 'spider_warrior', undefined, undefined);
    inst.lunar_mutation_chance = WARRIOR.lunarMutationChance;
    inst.components.health.SetMaxHealth(WARRIOR.health);
    inst.components.combat.SetDefaultDamage(WARRIOR.combat.damage);
    inst.components.combat.SetAttackPeriod(
      WARRIOR.combat.attackPeriod.base + Math.random() * WARRIOR.combat.attackPeriod.random,
    );
    inst.components.combat.SetRange(
      dstUnitsToWorld(WARRIOR.combat.attackRange),
      dstUnitsToWorld(WARRIOR.combat.hitRange),
    );
    inst.components.combat.SetRetargetFunction(WARRIOR.combat.retarget.period, () => WarriorRetarget(inst));
    inst.components.locomotor.walkspeed = dstUnitsToWorld(WARRIOR.locomotor.walkspeed);
    inst.components.locomotor.runspeed = dstUnitsToWorld(WARRIOR.locomotor.runspeed);
    inst.components.sanityaura.aura = WARRIOR.sanityAura;
    // Not ported (Lua 804-806): halloweenmoonmutable (SetPrefabMutated("spider_moon"), HalloweenMoonMutate), as the
    // spider's.
    inst.recipe = WARRIOR.recipe;
    return inst;
  };

  // Lua 878-906. The spider_warrior tag gives the dropper the warrior's SGspider branches, sounds and wake test.
  const create_dropper: DropperLua.create_dropper = () => {
    const inst = create_common(DROPPER.bank, DROPPER.build, 'spider_warrior', undefined, undefined);
    inst.lunar_mutation_chance = DROPPER.lunarMutationChance;
    inst.components.health.SetMaxHealth(DROPPER.health);
    inst.components.combat.SetDefaultDamage(DROPPER.combat.damage);
    inst.components.combat.SetAttackPeriod(
      DROPPER.combat.attackPeriod.base + Math.random() * DROPPER.combat.attackPeriod.random,
    );
    inst.components.combat.SetRange(
      dstUnitsToWorld(DROPPER.combat.attackRange),
      dstUnitsToWorld(DROPPER.combat.hitRange),
    );
    inst.components.combat.SetRetargetFunction(DROPPER.combat.retarget.period, () => WarriorRetarget(inst));
    inst.components.locomotor.walkspeed = dstUnitsToWorld(DROPPER.locomotor.walkspeed);
    inst.components.locomotor.runspeed = dstUnitsToWorld(DROPPER.locomotor.runspeed);
    inst.components.sanityaura.aura = DROPPER.sanityAura;
    // Not ported (Lua 898-900): halloweenmoonmutable (SetPrefabMutated("spider_moon"), HalloweenMoonMutate), as the
    // spider's.
    inst.recipe = DROPPER.recipe;
    return inst;
  };

  // Lua 813-840. The spider_hider tag gives it spiderbrain's UseShield, hit_stunlock and cavespider sounds.
  const create_hider: HiderLua.create_hider = () => {
    const inst = create_common(HIDER.bank, HIDER.build, 'spider_hider', undefined, undefined);

    inst.lunar_mutation_chance = HIDER.lunarMutationChance;

    inst.components.health.SetMaxHealth(HIDER.health);

    inst.components.combat.SetDefaultDamage(HIDER.combat.damage);
    inst.components.combat.SetAttackPeriod(HIDER.combat.attackPeriod);
    inst.components.combat.SetRetargetFunction(HIDER.combat.retarget.period, () => WarriorRetarget(inst));

    inst.components.locomotor.walkspeed = dstUnitsToWorld(HIDER.locomotor.walkspeed);
    inst.components.locomotor.runspeed = dstUnitsToWorld(HIDER.locomotor.runspeed);

    inst.components.sanityaura.aura = HIDER.sanityAura;

    // Not ported (Lua 833-835): halloweenmoonmutable (SetPrefabMutated("spider_moon"), HalloweenMoonMutate), as the
    // spider's.

    inst.recipe = HIDER.recipe;

    return inst;
  };

  // Lua 411-435
  const MakeWeapon: SpitterLua.MakeWeapon = inst => {
    if (inst.components.inventory !== undefined) {
      // CreateEntity(): no registered prefab, world art or save record, as monkey.lua's weapons.
      const weapon = new ItemEntity({ itemId: 'spider_spitter_weapon', count: 1 }, undefined, prefab =>
        world.spawnItem({ itemId: prefab, count: 1 }),
      );
      // Not ported (Lua 416): MakeInventoryPhysics; the weapon never leaves the spitter's inventory but to be removed.

      const weaponComponent = addComponent(weapon, 'weapon', Weapon<ItemEntity>);
      weaponComponent.SetDamage(SPITTER.weapon.damage);
      weaponComponent.SetRange(
        inst.components.combat.attackrange,
        inst.components.combat.attackrange + dstUnitsToWorld(SPITTER.weapon.range[1] - SPITTER.weapon.range[0]),
      );
      weaponComponent.SetProjectile(SPITTER.weapon.projectile, LaunchSpit);

      // ItemEntity has its inventoryitem.
      weapon.persists = false;
      weapon.components.inventoryitem.SetOnDroppedFn(() => weapon.remove());

      weapon.projectiledelay = SPITTER.weapon.projectileDelay;

      addComponent(weapon, 'equippable', Equippable<ItemEntity>, 'hand');
      weapon.addTag('nosteal');
      inst.weapon = weapon;
      inst.components.inventory.Equip(inst.weapon);
      inst.components.inventory.Unequip('hand');
    }
  };

  /** weapon.lua LaunchProjectile for the spitter's weapon: SpawnPrefab(self.projectile), the world's spawner. */
  const LaunchSpit = (weapon: ItemEntity, attacker: CombatActor, target: ProjectileTarget) => {
    const projectile = weapon.components.weapon?.projectile;
    if (world.spawnPrefab === undefined || projectile === undefined) {
      return undefined;
    }
    return LaunchSpiderWebSpit(world.spawnPrefab, projectile, weapon, target, attacker);
  };

  // Lua 518-524
  const Spitter_OnAcidInfuse: SpitterLua.Spitter_OnAcidInfuse = inst => {
    if (inst.weapon === undefined) {
      return;
    }

    inst.weapon.components.weapon!.SetProjectile(SPITTER.weapon.acidProjectile, LaunchSpit);
  };

  // Lua 526-532
  const Spitter_OnAcidUninfuse: SpitterLua.Spitter_OnAcidUninfuse = inst => {
    if (inst.weapon === undefined) {
      return;
    }

    inst.weapon.components.weapon!.SetProjectile(SPITTER.weapon.projectile, LaunchSpit);
  };

  // Lua 842-876. The spider_spitter tag gives it SGspider's spitter_attack, the warrior's hit, and cavespider sounds.
  const create_spitter: SpitterLua.create_spitter = () => {
    const inst = create_common(SPITTER.bank, SPITTER.build, 'spider_spitter', undefined, undefined);

    // Lua 845: the same list create_common sets.
    inst.scrapbook_deps = CONFIG.scrapbookDeps;

    inst.lunar_mutation_chance = SPITTER.lunarMutationChance;

    inst.components.acidinfusible.SetOnInfuseFn(() => Spitter_OnAcidInfuse(inst));
    inst.components.acidinfusible.SetOnUninfuseFn(() => Spitter_OnAcidUninfuse(inst));

    inst.components.health.SetMaxHealth(SPITTER.health);

    inst.components.combat.SetDefaultDamage(SPITTER.combat.damage);
    inst.components.combat.SetAttackPeriod(
      SPITTER.combat.attackPeriod.base + Math.random() * SPITTER.combat.attackPeriod.random,
    );
    inst.components.combat.SetRange(
      dstUnitsToWorld(SPITTER.combat.attackRange),
      dstUnitsToWorld(SPITTER.combat.hitRange),
    );
    inst.components.combat.SetRetargetFunction(SPITTER.combat.retarget.period, () => WarriorRetarget(inst));

    inst.components.locomotor.walkspeed = dstUnitsToWorld(SPITTER.locomotor.walkspeed);
    inst.components.locomotor.runspeed = dstUnitsToWorld(SPITTER.locomotor.runspeed);

    inst.components.sanityaura.aura = SPITTER.sanityAura;
    MakeWeapon(inst);

    // Not ported (Lua 869-871): halloweenmoonmutable (SetPrefabMutated("spider_moon"), HalloweenMoonMutate), as the
    // spider's.

    inst.recipe = SPITTER.recipe;

    return inst;
  };

  // Lua 966-996
  const create_healer: HealerLua.create_healer = () => {
    const inst = create_common(HEALER.bank, HEALER.build, 'spider_healer', undefined, undefined);
    inst.lunar_mutation_chance = HEALER.lunarMutationChance;
    inst.components.health.SetMaxHealth(HEALER.health);
    inst.components.combat.SetDefaultDamage(HEALER.combat.damage);
    inst.components.combat.SetAttackPeriod(HEALER.combat.attackPeriod);
    inst.components.combat.SetRetargetFunction(HEALER.combat.retarget.period, () => NormalRetarget(inst));
    inst.components.locomotor.walkspeed = dstUnitsToWorld(HEALER.locomotor.walkspeed);
    inst.components.locomotor.runspeed = dstUnitsToWorld(HEALER.locomotor.runspeed);
    inst.components.sanityaura.aura = HEALER.sanityAura;
    // Not ported (Lua 986-988): halloweenmoonmutable (SetPrefabMutated("spider_moon"), HalloweenMoonMutate), as the
    // spider's.
    inst.DoHeal = DoHeal;
    inst.recipe = HEALER.recipe;
    return inst;
  };

  // Lua 1032-1039
  const WaterRetarget: WaterLua.WaterRetarget = luaFunction('WaterRetarget', (inst: SpiderInstance) => {
    const dist =
      (inst._fishtarget !== undefined && inst._fishtarget.isValid() && WATER.combat.retarget.fishDist) ||
      (inst.components.knownlocations.GetLocation('investigate') !== undefined &&
        WATER.combat.retarget.investigateDist) ||
      WATER.combat.retarget.dist;

    return FindTarget(inst, dist);
  });

  // Lua 1008-1015. Custom SG and brain for amphibious creature support.
  const SPIDER_WATER_EXTRADATA: SpiderExtraData = {
    sg: i => SpiderWaterStateGraph(i),
    brain: i => new SpiderWaterBrain(i as never),
    pathcaps: WATER.pathcaps,
    SetHappyFaceFn: WaterSpider_SetHappyFace,
  };

  // Lua 1041-1084
  const create_water: WaterLua.create_water = () => {
    const inst = create_common(WATER.bank, WATER.build, 'spider_water', undefined, SPIDER_WATER_EXTRADATA);

    inst.lunar_mutation_chance = WATER.lunarMutationChance;

    const amphibiouscreature = addComponent(inst, 'amphibiouscreature', AmphibiousCreature, {
      IsPassableAtPoint: p => world.map?.isPassableAtPoint(p, false) ?? true,
      IsVisualGroundAtPoint: p => inst.IsVisualGroundAtPoint(p),
    });
    amphibiouscreature.SetBanks(WATER.bank, WATER.oceanBank);
    amphibiouscreature.SetEnterWaterFn(() => OnEnterWater(inst));
    amphibiouscreature.SetExitWaterFn(() => OnExitWater(inst));

    // Used to time the period between eating actions.
    addComponent(inst, 'timer', Timer, ['eat_cooldown', 'investigating']);

    // Water spiders are a bit stronger than normal spiders.
    inst.components.combat.SetDefaultDamage(WATER.combat.damage);
    inst.components.combat.SetAttackPeriod(
      WATER.combat.attackPeriod.base + Math.random() * WATER.combat.attackPeriod.randomSpan,
    );
    inst.components.combat.SetRange(dstUnitsToWorld(WATER.combat.hitRange));
    inst.components.combat.SetRetargetFunction(WATER.combat.retarget.period, () => WaterRetarget(inst));

    // Water spiders are a bit faster than normal spiders.
    inst.components.locomotor.walkspeed = dstUnitsToWorld(WATER.locomotor.walkspeed);
    inst.components.locomotor.runspeed = dstUnitsToWorld(WATER.locomotor.runspeed);

    // The amphibious creature component handles getting in and out of the water.
    inst.components.embarker.embark_speed = inst.components.locomotor.runspeed;

    // Water spiders float.
    inst.components.inventoryitem.SetSinks(false);

    inst.components.sanityaura.aura = WATER.sanityAura;

    inst.components.health.SetMaxHealth(WATER.health);

    inst.recipe = WATER.recipe;

    return inst;
  };

  // Lua 935-963
  const create_moon: MoonLua.create_moon = () => {
    const inst = create_common(MOON.bank, MOON.build, 'spider_moon', spider_moon_common_init, undefined);

    inst.DoSpikeAttack = DoSpikeAttack;
    // Not ported (Lua 943): inst.LoadCorpseData = LoadCorpseData; see LoadCorpseData above.

    inst.components.health.SetMaxHealth(MOON.health);

    inst.components.combat.SetDefaultDamage(MOON.combat.damage);
    inst.components.combat.SetAttackPeriod(MOON.combat.attackPeriod);
    inst.components.combat.SetRange(dstUnitsToWorld(MOON.combat.attackRange), dstUnitsToWorld(MOON.combat.hitRange));
    inst.components.combat.SetRetargetFunction(MOON.combat.retarget.period, () => WarriorRetarget(inst));

    inst.components.locomotor.walkspeed = dstUnitsToWorld(MOON.locomotor.walkspeed);
    inst.components.locomotor.runspeed = dstUnitsToWorld(MOON.locomotor.runspeed);

    inst.components.sanityaura.aura = MOON.sanityAura;

    inst.recipe = MOON.recipe;

    (inst.sg as SpiderGraph).mem.nocorpse = true;
    (inst.sg as SpiderGraph).mem.nolunarmutate = true;
    inst.save_in_foreign_childspawner = true;

    return inst;
  };

  /** `animationArchive` holds the prefab's bank: the hider's and the spitter's banks are in their second ANIM archive. */
  const definition = (
    config:
      | typeof CONFIG
      | typeof WARRIOR
      | typeof DROPPER
      | typeof HEALER
      | typeof HIDER
      | typeof SPITTER
      | typeof WATER
      | typeof MOON,
    fn: () => SpiderInstance,
    animationArchive: string = config.animationArchives[0],
  ): ItemPrefabDefinition => ({
    fn,
    assets: {
      animationArchive,
      bank: config.bank,
      buildArchives: [
        'oceanBuildArchive' in config
          ? [config.buildArchive, config.oceanBuildArchive, 'frozen.zip']
          : 'webSymbol' in config
            ? [config.buildArchive, config.webSymbol.archive, 'frozen.zip']
            : [config.buildArchive, 'frozen.zip'],
      ].flat(),
    },
    onSpawned(inst) {
      if (!(inst instanceof SpiderInstance)) {
        return;
      }
      world.configureItem(inst);
      if (world.physics) {
        inst.bindPhysics(world.physics, () => inst.getPosition(), true);
      }
    },
  });
  // Lua 1086-1094
  return {
    [CONFIG.prefab]: definition(CONFIG, create_spider),
    [WARRIOR.prefab]: definition(WARRIOR, create_warrior),
    [DROPPER.prefab]: definition(DROPPER, create_dropper),
    [HEALER.prefab]: definition(HEALER, create_healer),
    [HIDER.prefab]: definition(HIDER, create_hider, HIDER.buildArchive),
    [SPITTER.prefab]: definition(SPITTER, create_spitter, SPITTER.buildArchive),
    [WATER.prefab]: definition(WATER, create_water),
    // Lua 1092: the spider_moon bank is in ds_spider_moon, the second of its ANIM archives.
    [MOON.prefab]: definition(MOON, create_moon, MOON.animationArchives[1]),
  };
}
