import { ItemEntity } from '@dontstarve-web/inventory';
import { SpriteState, type SpriteResources } from '@dontstarve-web/display';
import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import {
  GetTime,
  WorldContentKey,
  createRenderEffect,
  untrack,
  type ReadonlySignal,
  type WorldPhase,
} from '@dontstarve-web/signals';
import { Vector3 } from 'three';
import type { BrainWorld } from '../../behaviours/src/types';
import { FindEntity } from '../../behaviours/src/simutil';
import { MermBrain } from '../../brains/src/mermbrain';
import { MummyMermBrain } from '../../brains/src/mummymermbrain';
import { MermStateGraph, type MermGraph } from '../../stategraphs/src/SGmerm';
import { AnimPlayback } from '../../componets/src/animPlayback';
import type { Burnable } from '../../componets/src/burnable';
import { Combat, SpringCombatMod, type CombatInst } from '../../componets/src/combat';
import { Eater } from '../../componets/src/eater';
import { Embarker } from '../../componets/src/embarker';
import { ErodeAway } from '../../componets/src/erodeaway';
import { Follower } from '../../componets/src/follower';
import { FoodAffinity } from '../../componets/src/foodaffinity';
import type { Freezable } from '../../componets/src/freezable';
import type { Hauntable } from '../../componets/src/hauntable';
import { Health } from '../../componets/src/health';
import type { HomeSeeker } from '../../componets/src/homeseeker';
import { Inspectable } from '../../componets/src/inspectable';
import { Inventory } from '../../componets/src/inventory';
import { KnownLocations } from '../../componets/src/knownlocations';
import { LocoMotor } from '../../componets/src/locomotor';
import { LootDropper } from '../../componets/src/lootdropper';
import { luaFunction } from '../../componets/src/luaTrace';
import { MermCandidate } from '../../componets/src/mermcandidate';
import { Named } from '../../componets/src/named';
import type { Propagator } from '../../componets/src/propagator';
import { SanityAura } from '../../componets/src/sanityaura';
import { NocturnalSleepTest, NocturnalWakeTest, Sleeper } from '../../componets/src/sleeper';
import { Talker, type ResolveChatterFn } from '../../componets/src/talker';
import { Timer } from '../../componets/src/timer';
import { Trader } from '../../componets/src/trader';
import { AllPlayers } from './AllPlayers';
import { addComponent, removeComponent } from './components';
import { createInventoryEquipmentViews } from './equipmentVisual';
import { MERM_CONFIG as CONFIG } from './generated/merm.schema';
import type * as Lua from './generated/merm.schema';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { definePrefabIds } from './prefabRegistration';
import { FindClosestPlayerToInst } from './simutil';
import type { SoundEmitter } from './soundEmitter';
import {
  MakeCharacterPhysics,
  MakeHauntablePanic,
  MakeMediumBurnableCharacter,
  MakeMediumFreezableCharacter,
} from './standardcomponents';
import { STRINGS } from './strings';
import { TheSim } from './TheSim';
import { TheWorld } from './TheWorld';
import type { ReadonlyVector3 } from './transform';
import type { PrefabWorldContext } from './worldContext';

declare module '../../componets/src/entityEvents' {
  interface EntityEventData {
    /** merm.lua OnAttackedByDecidRoot, at the merms that help fell the poison birch. */
    suggest_tree_target: { readonly tree?: PrefabInstance };
    /** follower.lua AddLoyaltyTime and StopFollowing. */
    gainloyalty: { readonly leader?: PrefabInstance };
    loseloyalty: { readonly leader?: PrefabInstance };
    /** The skill tree's mermking_buff_crown; not pushed yet. */
    attackdodged: PrefabInstance | undefined;
    /** mermbrain.lua, at the merm by the throne, and by the tool shed. */
    onarrivedatthrone: undefined;
    merm_use_building: { readonly target: PrefabInstance };
    /** merm.lua, after the royal status changed. */
    onmermkingcreated: undefined;
    onmermkingdestroyed: undefined;
    onmermkingcreated_anywhere: undefined;
    onmermkingdestroyed_anywhere: undefined;
    cheer: undefined;
  }
}

export const MERM_ID = CONFIG.prefab;
const { clips, constants, mummy: MUMMY, tuning } = CONFIG;

export type MermWorld = Pick<PrefabWorldContext, 'physics'> & {
  restoreItem: PrefabWorldContext['restoreItem'];
  groundCreep: PrefabWorldContext['groundCreep'];
};

const LENGTHS = new Map(Object.entries(CONFIG.clipSeconds));
const FRAME_RATES = new Map(
  Object.values(clips).map(clip => [clip.name, clip.frames / CONFIG.clipSeconds[clip.name]] as const),
);
const [BUILD, MUMMY_BUILD] = CONFIG.buildArchives;

/** What a merm's home answers: its house's childspawner. */
type MermHome = PrefabInstance & { readonly components: { readonly burnable?: Burnable } };

/** prefabs/merm.lua: the wild merm. */
export class MermInstance extends PrefabInstance {
  OpenEquipmentView?: import('@dontstarve-web/signals').EquipmentOwner['OpenEquipmentView'];
  get id() {
    return String(this.entityId);
  }
  declare readonly components: PrefabInstance['components'] & {
    talker: Talker;
    locomotor: LocoMotor;
    embarker: Embarker;
    foodaffinity: FoodAffinity;
    health: Health;
    combat: Combat;
    lootdropper: LootDropper;
    inventory: Inventory;
    inspectable: Inspectable;
    knownlocations: KnownLocations;
    follower: Follower<PrefabInstance>;
    mermcandidate: MermCandidate;
    timer: Timer;
    trader: Trader;
    eater: Eater;
    /** Until it is a mummy. */
    sleeper?: Sleeper;
    named: Named;
    burnable: Burnable;
    propagator: Propagator;
    freezable: Freezable;
    hauntable: Hauntable;
    homeseeker?: HomeSeeker<MermHome>;
    /** Of the mummy. */
    sanityaura?: SanityAura;
  };
  declare sg: MermGraph;
  declare brain: MermBrain | MummyMermBrain | undefined;
  declare SoundEmitter: SoundEmitter;
  world!: BrainWorld;
  cycle!: ReadonlySignal<WorldPhase>;
  animstate!: AnimPlayback;
  erosion!: ErodeAway;
  sounds!: typeof CONFIG.sounds;
  ismerm!: boolean;
  /** Hallowed Nights: the merm is a mummy, and it was one before the event ended. */
  mummy?: boolean;
  wasmummy?: boolean;
  /** inst:SetPrefabNameOverride. */
  nameoverride?: string;
  displaynamefn?: Lua.common_displaynamefn;
  /** It lost its leader and goes home off-screen, and the task that brings it there. */
  wantstoteleport?: boolean;
  runhometask?: EntityTask;
  _last_leader?: PrefabInstance;
  /** What the leader's work suggested to the assist nodes (braincommon.lua). */
  tree_target?: PrefabInstance;
  stump_target?: PrefabInstance;
  /** The hit that last interrupted it (commonstates.lua hit_recovery_delay). */
  _last_hitreact_time?: number;
  /** The Year of the Beefalo contest's, set by yotb_stager.lua, which is not ported. */
  npc_stage?: PrefabInstance & { readonly current_contest_target?: PrefabInstance };
  yotb_post_to_mark?: PrefabInstance;
  yotb_prize_to_collect?: ItemEntity;
  DoCheer!: () => void;
  DoDisapproval!: () => void;
  UpdateDamageAndHealth!: Lua.UpdateDamageAndHealth;
  MakeMummyMerm!: Lua.MakeMummyMerm;
  /** The listeners MakeMummyMerm removes. */
  readonly livinglisteners: (() => void)[] = [];
  // conventions-allow instance-method: simulation clock for BrainInst.
  getTime() {
    return GetTime();
  }
  // conventions-allow instance-method: BrainInst random source.
  random() {
    return Math.random();
  }
  // conventions-allow instance-method: EntityScript death callback; inventory.lua drops everything on "death".
  DropDeathLoot() {
    this.components.inventory.DropEverything();
    this.components.lootdropper.DropLoot(this.getPosition());
  }
  // conventions-allow instance-method: default EntityScript death level.
  GetDeathLootLevel() {
    return 0;
  }
}

/** GetDistanceSqToInst against a TUNING distance, both in world units. */
const within = (a: PrefabInstance, b: CombatInst, dist: number): boolean =>
  a.getPosition().distanceToSquared(b.getPosition() as Vector3) < dstUnitsToWorld(dist) ** 2;

// Lua 115-121
const FindInvaderFn: Lua.FindInvaderFn = luaFunction('FindInvaderFn', (guy: PrefabInstance, _inst): boolean => {
  let leader_guy = (guy.components.follower as Follower<PrefabInstance> | undefined)?.GetLeader();
  if (leader_guy instanceof ItemEntity) {
    leader_guy = (leader_guy.components.inventoryitem.GetGrandOwner() ?? undefined) as PrefabInstance | undefined;
  }
  return !(leader_guy?.hasTag('merm') && !guy.HasOneOfTags(['pig', 'wonkey']));
});

// Lua 123-140. Not ported here and below: the mermguard's own numbers.
const RETARGET_MUST_TAGS = ['character'];
const RETARGET_CANT_TAGS = ['INLIMBO', 'merm', 'NPC_contestant'];
const RetargetFn: Lua.RetargetFn = luaFunction('RetargetFn', (inst: MermInstance): PrefabInstance | undefined => {
  const leader = inst.components.follower.GetLeader();
  if (
    inst.hasTag('NPC_contestant') ||
    TheWorld.components.mermkingmanager?.HasKingAnywhere() ||
    leader?.hasTag('player')
  ) {
    return undefined;
  }

  const home = inst.components.homeseeker?.home;
  const defenseTarget = home !== undefined && within(inst, home, tuning.MERM_DEFEND_DIST) ? home : inst;

  return FindEntity(
    defenseTarget,
    dstUnitsToWorld(SpringCombatMod(tuning.MERM_TARGET_DIST)),
    guy => FindInvaderFn(guy as PrefabInstance, defenseTarget),
    RETARGET_MUST_TAGS,
    RETARGET_CANT_TAGS,
  ) as PrefabInstance | undefined;
});

// Lua 142-154
const KeepTargetFn: Lua.KeepTargetFn = luaFunction('KeepTargetFn', (inst: MermInstance, target): boolean => {
  const home = inst.components.homeseeker?.home;
  const follower = inst.components.follower.GetLeader();

  if (home && !follower) {
    return within(home, target, tuning.MERM_DEFEND_DIST) && within(home, inst, tuning.MERM_DEFEND_DIST);
  } else {
    return inst.components.combat.CanTarget(target);
  }
});

// Lua 156-180
const DECIDROOTTARGET_MUST_TAGS = ['_combat', '_health', 'merm'];
const DECIDROOTTARGET_CANT_TAGS = ['INLIMBO'];
const OnAttackedByDecidRoot: Lua.OnAttackedByDecidRoot = luaFunction(
  'OnAttackedByDecidRoot',
  (inst: MermInstance, attacker): void => {
    if (inst.mummy) {
      return;
    }
    const share_target_dist = tuning.MERM_SHARE_TARGET_DIST;
    const max_target_shares = tuning.MERM_MAX_TARGET_SHARES;

    const { x, y, z } = inst.getPosition();
    const combat_helpers = TheSim.FindEntities(
      x,
      y,
      z,
      dstUnitsToWorld(SpringCombatMod(share_target_dist) * 0.5),
      DECIDROOTTARGET_MUST_TAGS,
      DECIDROOTTARGET_CANT_TAGS,
    );
    let num_helpers = 0;

    for (const helper of combat_helpers) {
      if (helper !== inst && !(helper.components.health!.IsDead() || (helper as { mummy?: boolean }).mummy)) {
        helper.PushEvent('suggest_tree_target', { tree: attacker });
        num_helpers = num_helpers + 1;
        if (num_helpers >= max_target_shares) {
          break;
        }
      }
    }
  },
);

// Lua 182-184
const IsNonPlayerMerm: Lua.IsNonPlayerMerm = luaFunction(
  'IsNonPlayerMerm',
  (_this): boolean => !(_this.hasTag('player') || (_this as { mummy?: boolean }).mummy) && _this.hasTag('merm'),
);

// Lua 186-188
const IsHost: Lua.IsHost = luaFunction('IsHost', (dude): boolean => dude.hasTag('shadowthrall_parasite_hosted'));

// Lua 194-221
const resolve_on_attacked: Lua.resolve_on_attacked = luaFunction(
  'resolve_on_attacked',
  (inst: MermInstance, attacker): void => {
    const { combat } = inst.components;
    // conventions-allow prefab-id-branch: Lua resolve_on_attacked asks for the poison birch's root.
    if (attacker.prefab === 'deciduous_root') {
      const { owner } = attacker as { owner?: PrefabInstance };
      if (owner) {
        OnAttackedByDecidRoot(inst, owner);
      }
    } else if (combat.CanTarget(attacker)) {
      if (inst.mummy) {
        //inst.components.combat:ShareTarget(attacker, TUNING.MERM_SHARE_TARGET_DIST, IsMummy, TUNING.MERM_MAX_TARGET_SHARES)
      } else if (inst.hasTag('shadowthrall_parasite_hosted')) {
        combat.ShareTarget(
          attacker,
          dstUnitsToWorld(tuning.MERM_SHARE_TARGET_DIST),
          IsHost,
          tuning.MERM_MAX_TARGET_SHARES,
        );
      } else {
        const share_target_dist = tuning.MERM_SHARE_TARGET_DIST;
        let max_target_shares: number = tuning.MERM_MAX_TARGET_SHARES;

        if (combat.HasTarget()) {
          const home = inst.components.homeseeker?.home;
          const childspawner = home?.components.childspawner;
          if (
            home &&
            childspawner &&
            inst.getPosition().distanceToSquared(home.getPosition()) <= dstUnitsToWorld(share_target_dist) ** 2
          ) {
            max_target_shares = max_target_shares - childspawner.childreninside;
            childspawner.ReleaseAllChildren(attacker as PrefabInstance);
          }
        }
        combat.ShareTarget(attacker, dstUnitsToWorld(share_target_dist), IsNonPlayerMerm, max_target_shares);
      }
      combat.SetTarget(attacker);
    }
  },
);

// Lua 223-229
const OnAttacked: Lua.OnAttacked = luaFunction('OnAttacked', (inst: MermInstance, data): void => {
  const attacker = data?.attacker;

  if (attacker !== undefined && inst.isValid()) {
    resolve_on_attacked(inst, attacker);
  }
});

// Not ported (Lua 231-235): OnAttackDodged; attackdodged is pushed only by the skill tree's mermking_buff_crown.

// Lua 239-241. Not ported (Lua 240): MERM_IGNORE_TAGS of a playermerm giver, whose food also hires guards.
const MERM_TAGS = ['_health', 'merm'];
const MERM_IGNORE_TAGS = ['FX', 'NOCLICK', 'DECOR', 'INLIMBO', 'player', 'shadowminion'];
const MERM_IGNORE_TAGS_NOGUARDS = [...MERM_IGNORE_TAGS, 'mermguard'];
// Lua 242-250
const MermSort: Lua.MermSort = luaFunction('MermSort', (a: MermInstance, b: MermInstance): boolean => {
  const ap = a.components.follower.GetLoyaltyPercent();
  const bp = b.components.follower.GetLoyaltyPercent();
  if (ap === bp) {
    // The entity ids are no numbers to order as the GUIDs are; the sort is stable, so equals stay nearest first.
    return false;
  } else {
    return ap < bp;
  }
});
/** table.sort(merms, MermSort). */
const sortMerms = (merms: MermInstance[]) => merms.sort((a, b) => (MermSort(a, b) ? -1 : MermSort(b, a) ? 1 : 0));

// Lua 251-302
const GetOtherMerms: Lua.GetOtherMerms = luaFunction(
  'GetOtherMerms',
  (inst: MermInstance, radius: number, maxcount: number, giver: PrefabInstance): MermInstance[] => {
    const { x, y, z } = inst.getPosition();

    const NO_TAGS = giver.hasTag('playermerm') ? MERM_IGNORE_TAGS : MERM_IGNORE_TAGS_NOGUARDS;
    const merms = TheSim.FindEntities(x, y, z, radius, MERM_TAGS, NO_TAGS) as MermInstance[];
    const merms_highpriority: MermInstance[] = [];
    const merms_lowpriority: MermInstance[] = [];

    // Not ported (Lua 260-266): the lunarminion a giver with wurt_lunar_allegiance_1 may hire.
    for (const merm of merms) {
      if (merm !== inst && !merm.components.health.IsDead() && !merm.hasTag('lunarminion')) {
        const follower = merm.components.follower as MermInstance['components']['follower'] | undefined;
        if (follower) {
          // No leader or about to lose loyalty is high priority.
          if (
            follower.GetLeader() === undefined ||
            follower.GetLoyaltyPercent() < tuning.MERM_LOW_LOYALTY_WARNING_PERCENT
          ) {
            merms_highpriority.push(merm);
          } else {
            merms_lowpriority.push(merm);
          }
        }
      }
    }

    sortMerms(merms_highpriority);
    sortMerms(merms_lowpriority);

    const merms_valid: MermInstance[] = [];
    let merms_count = 0;
    for (const merm of merms_highpriority) {
      if (merms_count >= maxcount) {
        break;
      }
      merms_count = merms_count + 1;
      merms_valid.push(merm);
    }
    if (merms_count < maxcount) {
      for (const merm of merms_lowpriority) {
        if (merms_count >= maxcount) {
          break;
        }
        merms_count = merms_count + 1;
        merms_valid.push(merm);
      }
    }

    return merms_valid;
  },
);

// Lua 304-370
const dohiremerms: Lua.dohiremerms = luaFunction(
  'dohiremerms',
  (inst: MermInstance, giver: PrefabInstance, item: ItemEntity): void => {
    const { mermkingmanager } = TheWorld.components;
    let loyalty_max: number = tuning.MERM_LOYALTY_MAXTIME;
    const loyalty_radius = tuning.MERM_FOLLOWER_RADIUS;
    const loyalty_count = tuning.MERM_FOLLOWER_COUNT;
    let loyalty_per_hunger: number = tuning.MERM_LOYALTY_PER_HUNGER;

    // King makes everything better! Keep it up!
    const hasking = mermkingmanager?.HasKingAnywhere() ?? false;
    if (hasking) {
      loyalty_max = loyalty_max + tuning.MERM_LOYALTY_MAXTIME_KINGBONUS;
      loyalty_per_hunger = loyalty_per_hunger + tuning.MERM_LOYALTY_PER_HUNGER_KINGBONUS;
    }

    const loyalty_time = item.components.edible!.GetHunger() * loyalty_per_hunger;

    const { leader } = giver.components;
    let hiremoremerms = false;
    if (inst.components.combat.TargetIs(giver)) {
      inst.components.combat.SetTarget(undefined);
    } else if (leader !== undefined && !mermkingmanager?.IsCandidate(inst)) {
      giver.PushEvent('makefriend');
      leader.AddFollower(inst);

      inst.components.follower.maxfollowtime = loyalty_max;
      inst.components.follower.AddLoyaltyTime(loyalty_time);

      if (item.hasTag('fish')) {
        inst.DoCheer();
      }

      hiremoremerms = true;
    }

    if (hiremoremerms) {
      // Only other merms, capped by count, and prioritized by necessity.
      const othermerms = GetOtherMerms(inst, dstUnitsToWorld(loyalty_radius), loyalty_count, giver);
      for (const othermerm of othermerms) {
        let effectdone = true;

        if (othermerm.components.combat.target === giver) {
          othermerm.components.combat.SetTarget(undefined);
        } else if (leader !== undefined && !mermkingmanager?.IsCandidate(inst)) {
          // "makefriend" event fires above no matter what do not play it again here.
          leader.AddFollower(othermerm);

          // Intentional use of cached variables here to make feeding guards better than regulars.
          othermerm.components.follower.maxfollowtime = loyalty_max;
          othermerm.components.follower.AddLoyaltyTime(loyalty_time);
        } else {
          effectdone = false;
        }

        if (effectdone) {
          if (othermerm.components.sleeper?.IsAsleep()) {
            othermerm.components.sleeper.WakeUp();
          } else {
            othermerm.DoCheer?.();
          }
        }
      }
    }
  },
);

// Lua 374-386
const IsAbleToAccept: Lua.IsAbleToAccept = luaFunction(
  'IsAbleToAccept',
  (inst: MermInstance, _item, _giver): readonly [boolean, string?] => {
    if (inst.components.health.IsDead()) {
      return [false, 'DEAD'];
    } else if (inst.sg.hasStateTag('busy')) {
      if (inst.sg.hasStateTag('sleeping')) {
        return [true];
      } else {
        return [false, 'BUSY'];
      }
    } else {
      return [true];
    }
  },
);

// Lua 388-419. Not ported (Lua 389-391, 397-411): the guard's king, and the skill tree's lunar and shadow merms.
const ShouldAcceptItem: Lua.ShouldAcceptItem = luaFunction(
  'ShouldAcceptItem',
  (inst: MermInstance, item: ItemEntity, giver: PrefabInstance): boolean => {
    if (inst.components.sleeper?.IsAsleep()) {
      inst.components.sleeper.WakeUp();
    }

    return (
      giver.hasTag('merm') &&
      (item.components.equippable?.equipslot === 'head' ||
        (!!item.components.edible && inst.components.eater.CanEat(item)) ||
        (item.hasTag('fish') && !TheWorld.components.mermkingmanager?.IsCandidate(inst)))
    );
  },
);

// Lua 421-426
const DoCheer_Act: Lua.DoCheer_Act = luaFunction('DoCheer_Act', (inst: MermInstance): void => {
  inst.PushEvent('cheer');
});
const DoCheer: Lua.DoCheer = luaFunction('DoCheer', (inst: MermInstance): void => {
  inst.DoTaskInTime(Math.random() * constants.SLIGHTDELAY, DoCheer_Act);
});

// Lua 428-435
const DoDisapproval_Act: Lua.DoDisapproval_Act = luaFunction('DoDisapproval_Act', (inst: MermInstance): void => {
  if (!inst.sg.hasStateTag('busy')) {
    inst.sg.goToState('disapproval');
  }
});
const DoDisapproval: Lua.DoDisapproval = luaFunction('DoDisapproval', (inst: MermInstance): void => {
  inst.DoTaskInTime(Math.random() * constants.SLIGHTDELAY, DoDisapproval_Act);
});

// Lua 437-453
const OnGetItemFromPlayer: Lua.OnGetItemFromPlayer = luaFunction(
  'OnGetItemFromPlayer',
  (inst: MermInstance, giver: PrefabInstance, item: ItemEntity): void => {
    if (item.components.edible !== undefined) {
      dohiremerms(inst, giver, item);
    }

    // I also wear hats
    if (item.components.equippable?.equipslot === 'head') {
      const current = inst.components.inventory.GetEquippedItem('head');
      if (current !== null) {
        inst.components.inventory.DropItem(current);
      }
      inst.components.inventory.Equip(item);
      inst.sprite.showLayer('hat');
    }
  },
);

// Lua 455-461
const OnRefuseItem: Lua.OnRefuseItem = luaFunction('OnRefuseItem', (inst: MermInstance, _item): void => {
  inst.sg.goToState('refuse');

  if (inst.components.sleeper?.IsAsleep()) {
    inst.components.sleeper.WakeUp();
  }
});

// Lua 465-470
const SuggestTreeTarget: Lua.SuggestTreeTarget = luaFunction('SuggestTreeTarget', (inst: MermInstance, data): void => {
  const ba = inst.GetBufferedAction();
  if (data?.tree !== undefined && (!ba || ba.action !== 'CHOP')) {
    inst.tree_target = data.tree;
  }
});

// Lua 474-509. Not ported (Lua 480-481, 486-488, 496-497, 503-505): the guard's, planar and lunar numbers.
const UpdateDamageAndHealth: Lua.UpdateDamageAndHealth = luaFunction(
  'UpdateDamageAndHealth',
  (inst: MermInstance): void => {
    const hasking = TheWorld.components.mermkingmanager?.HasKingAnywhere() === true;

    inst.components.combat.SetDefaultDamage(hasking ? tuning.MERM_DAMAGE_KINGBONUS : tuning.MERM_DAMAGE);

    // This could pull the merm out of death while death events were firing, which lead to very ugly bugs.
    if (!inst.components.health.IsDead()) {
      inst.components.health.SetMaxHealth(hasking ? tuning.MERM_HEALTH_KINGBONUS : tuning.MERM_HEALTH);
    }
  },
);

// Lua 511-519. Not ported (Lua 514-516): updateeyebuild, the skill tree's planar eyes.
const UpdateRoyalStatus: Lua.UpdateRoyalStatus = luaFunction(
  'UpdateRoyalStatus',
  (inst: MermInstance, scale: number): void => {
    UpdateDamageAndHealth(inst);

    inst.setScale(scale, scale, scale);
  },
);

// Lua 521-527
const RoyalUpgrade: Lua.RoyalUpgrade = luaFunction('RoyalUpgrade', (inst: MermInstance): void => {
  if (inst.components.health.IsDead()) {
    return;
  }

  UpdateRoyalStatus(inst, CONFIG.royalScale);
});

// Lua 529-535
const RoyalDowngrade: Lua.RoyalDowngrade = luaFunction('RoyalDowngrade', (inst: MermInstance): void => {
  if (inst.components.health.IsDead()) {
    return;
  }

  UpdateRoyalStatus(inst, 1);
});

// Lua 569-581. The schema has no types for the net variables the Lua reads; the talker passes their values.
const ResolveMermChatter: ResolveChatterFn = luaFunction(
  'ResolveMermChatter',
  (_inst, strid: number, strtbl: string): string | undefined => {
    const stringtable = STRINGS[strtbl];
    if (stringtable) {
      const table_at_id = stringtable[strid - 1];
      if (table_at_id !== undefined) {
        // The first value is always the translated one
        const fluency_id = AllPlayers[0]?.hasTag('mermfluent') ? 1 : 2;
        // A line without variants is a string, which Lua indexes to nil: the contest's lines are never said.
        return typeof table_at_id === 'string' ? undefined : table_at_id[fluency_id - 1];
      }
    }
    return undefined;
  },
);

// Lua 591-595. `not mermkingmanager and mermkingmanager:IsCandidate(inst)` never holds: every world of the Lua has the
// manager, so a merm sleeps only when something puts it to sleep.
const ShouldSleep: Lua.ShouldSleep = luaFunction(
  'ShouldSleep',
  (inst: MermInstance): boolean =>
    NocturnalSleepTest(inst, inst.cycle.value) && !inst.components.follower.GetLeader() && false,
);

// Lua 597-599
const ShouldWakeUp: Lua.ShouldWakeUp = luaFunction(
  'ShouldWakeUp',
  (inst: MermInstance): boolean =>
    NocturnalWakeTest(inst, inst.cycle.value) || TheWorld.components.mermkingmanager?.IsCandidate(inst) === true,
);

// Lua 601-605
const OnTimerDone: Lua.OnTimerDone = luaFunction('OnTimerDone', (inst: MermInstance, data): void => {
  if (data.name === 'facetime') {
    inst.components.timer.StartTimer('dontfacetime', 10);
  }
});

// Lua 607-628
const OnRanHome: Lua.OnRanHome = luaFunction('OnRanHome', (inst: MermInstance): void => {
  if (inst.isValid()) {
    inst.runhometask = undefined;
    inst.wantstoteleport = undefined;

    const home = inst.components.homeseeker?.home;
    if (home?.components.childspawner !== undefined) {
      const invcmp = inst.components.inventory;
      // Drop equips only and place them around home!
      const { x, z } = home.getPosition();
      const homeradius = home.getPhysicsRadius(dstUnitsToWorld(1)) + dstUnitsToWorld(1);
      for (const equipped_item of invcmp.GetEquippedItems()) {
        const angle = Math.random() * 2 * Math.PI;
        const pos = new Vector3(x + Math.cos(angle) * homeradius, 0, z - Math.sin(angle) * homeradius);
        invcmp.DropItem(equipped_item, true, true, pos);
      }
      home.components.childspawner.GoHome(inst as never);
    }
  }
});

// Lua 630-635
const CancelRunHomeTask: Lua.CancelRunHomeTask = luaFunction('CancelRunHomeTask', (inst: MermInstance): void => {
  if (inst.runhometask !== undefined) {
    inst.runhometask.Cancel();
    inst.runhometask = undefined;
  }
});

// Lua 637-652
const OnEntitySleepMerm: Lua.OnEntitySleepMerm = luaFunction('OnEntitySleepMerm', (inst: MermInstance): void => {
  CancelRunHomeTask(inst); // Cancel it here in case behaviour changes due to components.

  if (!inst.wantstoteleport) {
    return; // It did not want to teleport anyway, bail.
  }

  if (inst.components.follower.GetLeader()) {
    return; // Leader component takes care of this case by teleporting the entity to the leader.
  }

  const hometraveltime = inst.components.homeseeker?.GetHomeDirectTravelTime();
  if (hometraveltime !== undefined) {
    inst.runhometask = inst.DoTaskInTime(hometraveltime, OnRanHome);
  }
});

// Lua 654-659
const OnMarkForTeleport: Lua.OnMarkForTeleport = luaFunction('OnMarkForTeleport', (inst: MermInstance, data): void => {
  if (data?.leader) {
    // Lost loyalty with a leader, mark home for magic poofing during off-screen "traveling" when going to entitysleep.
    inst.wantstoteleport = true;
  }
});

// Lua 661-666
const OnUnmarkForTeleport: Lua.OnUnmarkForTeleport = luaFunction(
  'OnUnmarkForTeleport',
  (inst: MermInstance, data): void => {
    if (data?.leader) {
      // Gain loyalty with a leader, remove mark home for magic poofing during off-screen "traveling" when going to entitysleep.
      inst.wantstoteleport = undefined;
    }
  },
);

// Lua 668-672. Not ported (Lua 669): the guard's MERM_GUARD_BATTLECRY. The method of the combat component, whose `self`
// and target the merm's cry does not read.
const battlecry = luaFunction('battlecry', (): readonly [cry: string, strid: number] => {
  const strtbl = 'MERM_BATTLECRY';
  return [strtbl, Math.floor(Math.random() * STRINGS[strtbl]!.length) + 1];
});

// Lua 674-679
const OnSave: Lua.OnSave = luaFunction('OnSave', (inst: MermInstance, data): void => {
  if (inst.wantstoteleport) {
    data.wantstoteleport = true;
  }
  if ((inst.mummy || inst.wasmummy) && !inst.hasTag('shadowthrall_parasite_hosted')) {
    data.mummy = true;
  }
});

// Not ported (Lua 681-708, 729-738): spawn_shadow_merm and TestForShadowDeath, of wurt_shadow_allegiance_1.

// Lua 710-721. Not ported (Lua 714-715): MakeMummyMerm while Hallowed Nights is active; the port has no special events,
// so a saved mummy is a merm that was one, and stays so in its save.
const OnPreLoad: Lua.OnPreLoad = luaFunction('OnPreLoad', (inst: MermInstance, data): void => {
  if (data) {
    inst.wantstoteleport = data.wantstoteleport || inst.wantstoteleport;
    if (data.mummy) {
      inst.wasmummy = true;
    }
  }
});

// Lua 723-727
const OnLoadPostPass: Lua.OnLoadPostPass = luaFunction('OnLoadPostPass', (inst: MermInstance): void => {
  if (inst.mummy) {
    inst.components.inventory.DropEquipped();
  }
});

// Lua 740-745
const newcombattarget: Lua.newcombattarget = luaFunction('newcombattarget', (inst: MermInstance, _data): void => {
  const { inventory } = inst.components;
  const tool = inventory.GetEquippedItem('hand');
  if (tool) {
    inventory.GiveItem(inventory.Unequip('hand')!);
  }
});

// Lua 747-763
const droppedtarget: Lua.droppedtarget = luaFunction('droppedtarget', (inst: MermInstance, _data): void => {
  const { inventory } = inst.components;
  if (inventory.GetEquippedItem('hand')) {
    return;
  }

  const tool = inventory.FindItem(item => item.components.equippable?.equipslot === 'hand');
  if (tool) {
    inventory.Equip(tool);
  }
});

// Lua 765-779. Not ported (Lua 773-778): the guard's armor hats.
const itemget: Lua.itemget = luaFunction('itemget', (inst: MermInstance, data): void => {
  const { inventory } = inst.components;
  const tool = inventory.GetEquippedItem('hand');
  if (!tool && (data.item.hasTag('merm_tool') || data.item.hasTag('merm_tool_upgraded'))) {
    inventory.Equip(data.item);
  }
});

// Not ported (Lua 781-874): ShadowMerm_OnItemEquipped, DoThorns, DoLunarMutation, DoLunarRevert and
// TestForLunarMutation, of the skill tree's merms.

/** health.lua SetVal's erosion of a dead merm that leaves no corpse, and the clip clock that sleeps with the entity. */
function BindDeathFadeAndClock(inst: MermInstance): void {
  inst.erosion = new ErodeAway(
    amount => inst.sprite.setErosion(amount),
    () => inst.remove(),
    1 / 30,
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

// COMMON CODE FOR LIVING MERM, NOT SHADOW MERM
// Lua 877-892
const living_merm_common_master: Lua.living_merm_common_master = luaFunction(
  'living_merm_common_master',
  (inst: MermInstance): void => {
    const eater = addComponent(inst, 'eater', Eater);
    const [caneat, preferseating] = CONFIG.diet.map(groups => groups.map(group => group.name));
    eater.SetDiet(caneat, preferseating);

    const sleeper = addComponent(inst, 'sleeper', Sleeper, Math.random, WORLD_SCALE);
    sleeper.SetNocturnal(true);
    sleeper.SetSleepTest(() => ShouldSleep(inst));
    sleeper.SetWakeTest(() => ShouldWakeUp(inst));

    const named = addComponent(inst, 'named', Named);
    named.possiblenames = CONFIG.names;
    named.PickNewName();

    MakeMediumBurnableCharacter(inst, CONFIG.hiteffectsymbol);
    MakeMediumFreezableCharacter(inst, CONFIG.hiteffectsymbol);
  },
);

// Lua 925-940
const onunequip: Lua.onunequip = luaFunction('onunequip', (inst: MermInstance, data): void => {
  if (data.item) {
    if (data.item.components.equippable?.equipslot === 'hand') {
      inst.sprite.hideLayer('ARM_carry_up');
    }
  }
});
const equip: Lua.equip = luaFunction('equip', (inst: MermInstance, data): void => {
  if (data.item) {
    if (data.item.components.equippable?.equipslot === 'hand') {
      inst.sprite.showLayer('ARM_carry_up');
      inst.sprite.hideLayer('ARM_carry');
    }
  }
});

// Lua 961-977. Not ported (Lua 964-968, 970-972): the skill tree's merms and the guard.
const CanBeRollCalledFn: Lua.CanBeRollCalledFn = luaFunction(
  'CanBeRollCalledFn',
  (_inst, leader: PrefabInstance): boolean =>
    // Merms require player to wear disguise, or have a merm king already existing
    leader.hasTag('merm') || TheWorld.components.mermkingmanager?.HasKingAnywhere() === true,
);

// Lua 979-981
const OnChangedLeader: Lua.OnChangedLeader = luaFunction(
  'OnChangedLeader',
  (inst: MermInstance, _new_leader, prev_leader): void => {
    inst._last_leader = prev_leader; // We lose leader on death, so save it here.
  },
);

// Not ported (Lua 983-1027): SaveCorpseData and LoadCorpseData, of a mermcorpse that rises as a lunar merm.

// Lua 1192-1198
const OnEat: Lua.OnEat = luaFunction('OnEat', (inst: MermInstance, data): void => {
  if (data.food && data.food.components?.edible) {
    if (TheWorld.components.mermkingmanager?.IsCandidate(inst)) {
      inst.components.mermcandidate.AddCalories(data.food as unknown as Parameters<MermCandidate['AddCalories']>[0]);
    }
  }
});

// Not ported (Lua 1261-1288): OnAttackOther, the shadow tentacles of a leader with wurt_shadow_allegiance_2.

// Lua 1334-1337: inst:GetNearestPlayer(true) is the nearest living player at any distance.
const MummyRetargetFn: Lua.MummyRetargetFn = luaFunction(
  'MummyRetargetFn',
  (inst: MermInstance): PrefabInstance | undefined =>
    FindClosestPlayerToInst(inst, dstUnitsToWorld(Math.sqrt(tuning.HN_MONSTER_TARGET_DISTSQ)), true),
);

// Lua 1339-1341
const MummyKeepTargetFn: Lua.MummyKeepTargetFn = luaFunction(
  'MummyKeepTargetFn',
  (inst: MermInstance, target): boolean => inst.components.combat.CanTarget(target),
);

// Lua 1343-1420
const MakeMummyMerm: Lua.MakeMummyMerm = luaFunction('MakeMummyMerm', (inst: MermInstance): void => {
  const { health, combat, locomotor, lootdropper, trader, follower, talker } = inst.components;

  for (const tag of MUMMY.tags) {
    inst.addTag(tag);
  }
  inst.SetBrain(entity => new MummyMermBrain(entity));
  inst.AnimState.SetBuild(MUMMY_BUILD);
  if (inst.AnimState.IsCurrentAnimation(clips.idle_loop.name)) {
    let t = inst.AnimState.GetCurrentAnimationLength() - inst.AnimState.GetCurrentAnimationTime();
    inst.AnimState.PlayAnimation(clips.halloween_idle_loop.name, true);
    t = inst.AnimState.GetCurrentAnimationLength() - t;
    if (t > 0) {
      inst.AnimState.SetTime(t);
    }
  }
  inst.mummy = true;
  inst.sg.mem.nocorpse = true;
  inst.sg.mem.nolunarmutate = true;
  inst.sg.mem.noparasitehost = true;
  inst.sg.mem.mummy_idle_sound_delay = GetTime() + 0.1 + Math.random();

  //V2C: -clients do this in common_OnEntityReplicated using "monster" tag.
  //     -this is higher priority than "named", so we can use the halloween
  //      name without losing the saved name.
  inst.displaynamefn = undefined;
  inst.nameoverride = 'mummy_merm';

  removeComponent(inst, 'sleeper');

  health.SetMaxHealth(MUMMY.health);
  health.StopRegen();
  const [amount, period, key] = MUMMY.regen;
  health.AddRegenSource(inst, amount, period, key);

  combat.SetDefaultDamage(MUMMY.damage);
  combat.SetAttackPeriod(MUMMY.attackPeriod);
  combat.SetRange(dstUnitsToWorld(MUMMY.range[0]), dstUnitsToWorld(MUMMY.range[1]));
  combat.SetRetargetFunction(MUMMY.retargetPeriod, () => MummyRetargetFn(inst));
  combat.SetKeepTargetFunction((_, target) => MummyKeepTargetFn(inst, target));
  combat.SetTarget(undefined);

  addComponent(inst, 'sanityaura', SanityAura).aura = MUMMY.sanityaura;

  locomotor.runspeed = dstUnitsToWorld(tuning.HN_MONSTER_RUNSPEED);
  locomotor.walkspeed = dstUnitsToWorld(tuning.HN_MONSTER_WALKSPEED);

  lootdropper.SetLoot(MUMMY.loot);
  // Not ported (Lua 1391-1398): the candies, pumpkin bombs and ornament (CONFIG.mummy.candies, chanceLoot) while
  // Hallowed Nights is active; the port has no special events.

  for (const stop of inst.livinglisteners.splice(0)) {
    stop();
  }

  trader.Disable();
  follower.SetLeader(undefined);
  talker.IgnoreAll('becamemummymerm');
});

// Lua 1422-1424: STRINGS.NAMES.MERM_PRINCE.
const common_displaynamefn: Lua.common_displaynamefn = luaFunction('common_displaynamefn', (inst: MermInstance) =>
  inst.hasTag('mermprince') ? 'MERM_PRINCE' : undefined,
);

// Lua 1433-1442
const common_common: Lua.common_common = luaFunction('common_common', (inst: MermInstance): void => {
  inst.sounds = CONFIG.sounds;
  inst.AnimState.SetBuild(BUILD);

  inst.displaynamefn = common_displaynamefn;
});

// Lua 1445-1451
const on_mermking_created_upgrade: Lua.on_mermking_created_upgrade = luaFunction(
  'on_mermking_created_upgrade',
  (inst: MermInstance): void => {
    RoyalUpgrade(inst);
    inst.PushEvent('onmermkingcreated');
  },
);
const on_mermking_created_anywhere: Lua.on_mermking_created_anywhere = luaFunction(
  'on_mermking_created_anywhere',
  (inst: MermInstance): void => {
    inst.DoTaskInTime(Math.random() * constants.SLIGHTDELAY, on_mermking_created_upgrade);
  },
);

// Lua 1453-1459
const on_mermking_destroyed_downgrade: Lua.on_mermking_destroyed_downgrade = luaFunction(
  'on_mermking_destroyed_downgrade',
  (inst: MermInstance): void => {
    RoyalDowngrade(inst);
    inst.PushEvent('onmermkingdestroyed');
  },
);
const on_mermking_destroyed_anywhere: Lua.on_mermking_destroyed_anywhere = luaFunction(
  'on_mermking_destroyed_anywhere',
  (inst: MermInstance): void => {
    inst.DoTaskInTime(Math.random() * constants.SLIGHTDELAY, on_mermking_destroyed_downgrade);
  },
);

// Lua 1461-1500
const common_master: Lua.common_master = luaFunction('common_master', (inst: MermInstance): void => {
  const { locomotor, combat, lootdropper, follower } = inst.components;
  locomotor.runspeed = dstUnitsToWorld(tuning.MERM_RUN_SPEED);
  locomotor.walkspeed = dstUnitsToWorld(tuning.MERM_WALK_SPEED);

  inst.SetStateGraph(entity => MermStateGraph(entity));
  inst.SetBrain(entity => new MermBrain(entity));

  combat.SetAttackPeriod(tuning.MERM_ATTACK_PERIOD);
  combat.SetRetargetFunction(CONFIG.retargetPeriod, () => RetargetFn(inst));
  combat.SetKeepTargetFunction((_, target) => KeepTargetFn(inst, target));

  UpdateDamageAndHealth(inst);

  combat.SetAttackPeriod(tuning.MERM_ATTACK_PERIOD);

  MakeHauntablePanic(inst);

  lootdropper.SetLoot(CONFIG.loot);

  follower.maxfollowtime = tuning.MERM_LOYALTY_MAXTIME;

  inst.onRemove(TheWorld.ListenForEvent('onmermkingcreated_anywhere', () => on_mermking_created_anywhere(inst)));
  inst.onRemove(TheWorld.ListenForEvent('onmermkingdestroyed_anywhere', () => on_mermking_destroyed_anywhere(inst)));
  // Not ported (Lua 1488): "onattackother", OnAttackOther, as above.
  inst.livinglisteners.push(inst.ListenForEvent('oneat', OnEat));

  if (TheWorld.components.mermkingmanager?.HasKingAnywhere()) {
    RoyalUpgrade(inst);
  }

  inst.MakeMummyMerm = MakeMummyMerm;
});

// Lua 1031-1188
function fn(world: MermWorld, position: ReadonlyVector3, sprites: SpriteResources): MermInstance {
  // The constructor plays nothing: SGmerm's idle does as the graph starts.
  const inst = new MermInstance(CONFIG.prefab, new SpriteState({ name: clips.idle_loop.name, billboard: true }));
  inst.setPosition(position.x, position.y, position.z);
  inst.BindWorld({
    restoreItem: world.restoreItem,
    groundCreep: world.groundCreep,
  });
  inst.cycle = TheWorld.state.watch(WorldContentKey.Cycle, stop => inst.onRemove(stop));
  inst.world = {
    get isDay() {
      return inst.cycle.value === 'day';
    },
  };

  // Lua 1035-1042. MakeCharacterPhysics is the definition's physics.
  inst.AddSoundEmitter();
  inst.AddDynamicShadow().SetSize(...CONFIG.shadow);
  inst.physicsRadiusOverride = CONFIG.physics.radius;

  // Lua 1045
  inst.SetFourFaced();

  // Lua 1047-1050
  inst.AnimState.DeclareAnimationAssets(CONFIG.animationArchives, sprites.archives);
  inst.AnimState.SetBank(CONFIG.bank);
  inst.AnimState.SetBuild(BUILD);
  inst.sprite.setAnimState(inst.AnimState.json, sprites.archives);
  inst.animstate = new AnimPlayback(LENGTHS, name => inst.PushEvent(name), FRAME_RATES);
  inst.onRemove(() => inst.animstate.dispose());
  inst.AnimState.BindPlayback(inst.animstate);
  for (const layer of CONFIG.hidden) {
    inst.sprite.hideLayer(layer);
  }

  // Not ported (Lua 1052-1054): AddOverrideBuild(CONFIG.yotbBuild) in the Year of the Beefalo; the port has no special
  // events.

  // Lua 1056-1063
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }

  // Lua 1065-1070
  const talker = addComponent(inst, 'talker', Talker);
  talker.fontsize = 35;
  talker.offset = [0, -400, 0];
  talker.resolvechatterfn = ResolveMermChatter;
  talker.MakeChatter();

  // Lua 1072-1074
  common_common(inst);

  // Lua 1086
  inst.ismerm = true;

  // Lua 1091-1095
  inst.DoCheer = () => DoCheer(inst);
  inst.DoDisapproval = () => DoDisapproval(inst);
  inst.OnSave = (_inst, data) => OnSave(inst, data);
  inst.OnPreLoad = (_inst, data) => OnPreLoad(inst, data);
  inst.OnLoadPostPass = () => OnLoadPostPass(inst);

  // Lua 1097-1101. Not ported (Lua 1101): drownable, which no ported creature has.
  const locomotor = addComponent(inst, 'locomotor', LocoMotor, { arriveDistance: 0.15 * WORLD_SCALE });
  // boat hopping setup
  locomotor.SetAllowPlatformHopping(true);
  addComponent(inst, 'embarker', Embarker, WORLD_SCALE);

  // Keep in sync with Wurt + mermking! But make sure no bonuses are applied!
  // Lua 1104-1110
  const foodaffinity = addComponent(inst, 'foodaffinity', FoodAffinity);
  foodaffinity.AddFoodtypeAffinity(...CONFIG.foodAffinity.foodtype);
  for (const [prefab, bonus] of CONFIG.foodAffinity.prefabs) {
    foodaffinity.AddPrefabAffinity(prefab, bonus); // prevents the negative stats
  }

  // Lua 1112-1113
  const health = addComponent(inst, 'health', Health);
  health.StartRegen(tuning.MERM_HEALTH_REGEN_AMOUNT, tuning.MERM_HEALTH_REGEN_PERIOD);
  BindDeathFadeAndClock(inst);

  // Lua 1115-1118
  const combat = addComponent(inst, 'combat', Combat);
  combat.SetHitArc(CONFIG.hitArc);
  combat.GetBattleCryString = battlecry;
  combat.hiteffectsymbol = CONFIG.hiteffectsymbol;

  // Lua 1120-1123
  addComponent(inst, 'lootdropper', LootDropper);
  addComponent(inst, 'inventory', Inventory, 15);
  inst.OpenEquipmentView = createInventoryEquipmentViews(inst, sprites);
  addComponent(inst, 'inspectable', Inspectable);
  addComponent(inst, 'knownlocations', KnownLocations);

  // Lua 1125-1127
  const follower = addComponent(inst, 'follower', Follower<PrefabInstance>, (leader, distance) =>
    inst.IsNear(leader, distance),
  );
  follower.SetCanBeRollCalledFn((_inst, leader) => CanBeRollCalledFn(inst, leader));
  follower.OnChangedLeader = (_inst, new_leader, prev_leader) => OnChangedLeader(inst, new_leader, prev_leader);

  // Lua 1129-1131
  addComponent(inst, 'mermcandidate', MermCandidate);
  addComponent(inst, 'timer', Timer);

  // Lua 1133-1138
  const trader = addComponent(inst, 'trader', Trader);
  trader.SetAcceptTest(
    (_inst, item, giver) => item instanceof ItemEntity && ShouldAcceptItem(inst, item, giver as PrefabInstance),
  );
  trader.SetAbleToAcceptTest((_inst, item, giver) => {
    const [ok, reason] = IsAbleToAccept(inst, item as ItemEntity, giver as PrefabInstance);
    return ok ? { ok } : { ok, reason };
  });
  trader.SetOnAccept((_inst, giver, item) => {
    if (item instanceof ItemEntity) {
      OnGetItemFromPlayer(inst, giver as PrefabInstance, item);
    }
  });
  trader.SetOnRefuse((_inst, _giver, item) => OnRefuseItem(inst, item as ItemEntity));
  trader.deleteitemonaccept = false;

  // Lua 1140-1155. Not ported (Lua 1142): "attackdodged", as above.
  inst.ListenForEvent('timerdone', OnTimerDone);
  inst.ListenForEvent('attacked', OnAttacked);
  inst.livinglisteners.push(
    inst.ListenForEvent('suggest_tree_target', SuggestTreeTarget),
    inst.ListenForEvent('entitysleep', OnEntitySleepMerm),
    inst.ListenForEvent('entitywake', CancelRunHomeTask),
    // NOTES(JBK): The following events are not mutually exclusive such that `gainloyalty` can also fire off when `startfollowing` does.
    inst.ListenForEvent('loseloyalty', OnMarkForTeleport),
    inst.ListenForEvent('stopfollowing', OnMarkForTeleport),
    inst.ListenForEvent('gainloyalty', OnUnmarkForTeleport),
    inst.ListenForEvent('startfollowing', OnUnmarkForTeleport),
    inst.ListenForEvent('droppedtarget', droppedtarget),
    inst.ListenForEvent('newcombattarget', newcombattarget),
    inst.ListenForEvent('itemget', itemget),
    inst.ListenForEvent('unequip', onunequip),
    inst.ListenForEvent('equip', equip),
  );

  // Lua 1157-1166. Not ported: the skill tree's and the corpse's functions, as above.
  inst.UpdateDamageAndHealth = UpdateDamageAndHealth;

  // Lua 1168-1170
  living_merm_common_master(inst);

  // Lua 1172-1174
  common_master(inst);

  // Lua 1183-1185
  inst.sg.mem.radius = CONFIG.physics.radius;

  return inst;
}

export function mermPrefabs(world: MermWorld): Record<typeof MERM_ID, PrefabEntityDefinition<MermInstance>> {
  return {
    merm: {
      assets: {
        animationArchive: CONFIG.animationArchives[0],
        bank: CONFIG.bank,
        buildArchives: [...CONFIG.buildArchives, 'frozen.zip'],
      },
      assetOptions: { colour: [1, 1, 1], opacity: 1 },
      fn: (position, sprites) => fn(world, position, sprites),
      physics: {
        make: (inst, radius) => MakeCharacterPhysics(inst, CONFIG.physics.mass, radius),
        radius: CONFIG.physics.radius,
        followBody: true,
      },
    },
  };
}

export const mermRegistration = {
  create: mermPrefabs,
  families: { merms: definePrefabIds([MERM_ID], true) },
};
