import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { ConditionNode, PriorityNode } from '../../behaviours/src/behaviourtree';
import { FaceEntity, type FaceEntityInst } from '../../behaviours/src/faceentity';
import type { BrainEntity } from '../../behaviours/src/types';
import { ClockworkTracker } from '../../componets/src/clockworktracker';
import type { Combat, CombatInst } from '../../componets/src/combat';
import { IsEntityDeadOrGhost } from '../../componets/src/componentutil';
import type { EventData } from '../../componets/src/entityEvents';
import type { Follower } from '../../componets/src/follower';
import { FollowerMemory } from '../../componets/src/followermemory';
import { GetTime } from '../../componets/src/gameTimeScheduler';
import type { Health } from '../../componets/src/health';
import type { KnownLocations } from '../../componets/src/knownlocations';
import { luaFunction } from '../../componets/src/luaTrace';
import { addComponent } from './components';
import { PrefabInstance, type EntityTask } from './prefabInstance';
import { FindPlayersInRangeSortedByDistance } from './simutil';
import { TheSim } from './TheSim';

/**
 * prefabs/clockwork_common.lua: what the clockwork chess pieces share. Lengths are DST units here and converted where
 * the queries take them. A clockwork's `isplayer` tests read the player tag, as combat.ts does.
 */
declare module '../../componets/src/entityEvents' {
  interface EntityEventData {
    /** TryBefriendChess, at the leader who already leads as many clockworks of the type as it can. */
    ms_maxclockworks: ClockworkInstance;
  }
}

/** TUNING.CLOCKWORK_HEALTH_REGEN, _PERIOD and _DELAY, from the schema of the prefab that calls MakeHealthRegen. */
export interface ClockworkRegen {
  readonly amount: number;
  readonly period: number;
  readonly delay: number;
}

/** A clockwork chess piece: the fields clockwork_common.lua keeps on inst. */
export abstract class ClockworkInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & {
    combat: Combat;
    follower: Follower<PrefabInstance>;
    health: Health;
    knownlocations: KnownLocations;
    followermemory: FollowerMemory;
  };
  _targetwasally?: boolean;
  /** The pending DoStartRegen task, then true while the regeneration runs. */
  _regen?: EntityTask | true;
  _brain_switchingtrader?: boolean;
  /** Set by MakeBefriendable; the stun states' befriendable tag asks for it. */
  TryBefriendChess?: (inst: ClockworkInstance, doer: PrefabInstance | undefined) => boolean;
}

/** An entity these functions meet: a clockwork, another creature or a player. */
type ChessEntity = {
  hasTag(tag: string): boolean;
  readonly components: {
    readonly follower?: { GetLeader(): unknown };
    readonly followermemory?: Pick<FollowerMemory, 'GetTrackingPlayer'>;
  };
};

/** An entity that hits as a clockwork: one, or the hit fx a bishop leaves behind, which has only its own combat. */
export type ClockworkAttacker = PrefabInstance &
  ChessEntity & { readonly components: { readonly combat: Combat; readonly electricattacks?: unknown } };

// Lua 3-5
const ForceSetNewHome = luaFunction('ForceSetNewHome', (inst: PrefabInstance): void => {
  inst.components.knownlocations!.RememberLocation('home', inst.getPosition());
});

// Lua 7-11
const DoInitHomePosition = luaFunction('DoInitHomePosition', (inst: PrefabInstance): void => {
  inst.RemoveEventCallback('entitysleep', DoInitHomePosition);
  inst.RemoveEventCallback('entitywake', DoInitHomePosition);
  inst.components.knownlocations!.RememberLocation('home', inst.getPosition(), true);
});

/** Lua 13-16. */
export const InitHomePosition = luaFunction('InitHomePosition', (inst: PrefabInstance): void => {
  inst.ListenForEvent('entitysleep', DoInitHomePosition);
  inst.ListenForEvent('entitywake', DoInitHomePosition);
});

/** Lua 18-22. */
export const GetHomePosition = luaFunction('GetHomePosition', (inst: ClockworkInstance) =>
  inst.components.follower.GetLeader() === undefined ? inst.components.knownlocations.GetLocation('home') : undefined,
);

// Lua 24-32
const SLEEP_DIST_FROMHOME = 1;
const SLEEP_DIST_FROMTHREAT = 20;
const MAX_CHASEAWAY_DIST = 40;
const MAX_TARGET_SHARES = 5;
const SHARE_TARGET_DIST = 40;
const THREAT_TAGS = ['character'];
const THREAT_NO_TAGS = ['INLIMBO'];
const THREAT_NO_TAGS_WITH_LEADERMEM = ['INLIMBO', 'player'];

/** Lua 34-58. */
export const ShouldSleep = luaFunction('ShouldSleep', (inst: ClockworkInstance): boolean => {
  const homePos = GetHomePosition(inst);
  const { combat, burnable, freezable, followermemory } = inst.components;
  if (homePos === undefined || combat.HasTarget() || burnable?.IsBurning() || freezable?.IsFrozen()) {
    return false;
  }

  if (inst.GetDistanceSqToPoint(homePos) >= dstUnitsToWorld(SLEEP_DIST_FROMHOME) ** 2) {
    return false;
  }

  // since homePos can't be nil here, we can assume no leader.
  const { x, y, z } = inst.getPosition();
  for (const v of TheSim.FindEntities(
    x,
    y,
    z,
    dstUnitsToWorld(SLEEP_DIST_FROMTHREAT),
    THREAT_TAGS,
    followermemory?.HasRememberedLeader() ? THREAT_NO_TAGS_WITH_LEADERMEM : THREAT_NO_TAGS,
  )) {
    if (v.IsVisible()) {
      return false;
    }
  }
  return true;
});

/** Lua 60-62. */
export const ShouldWake = luaFunction('ShouldWake', (inst: ClockworkInstance): boolean => !ShouldSleep(inst));

// Lua 65-68: "chess" that aren't following players
const IsWildChess = luaFunction('IsWildChess', (ent: ChessEntity, skipchesstagtest?: boolean): boolean => {
  const leader = ent.components.follower?.GetLeader() as { hasTag?(tag: string): boolean } | undefined;
  return !leader?.hasTag?.('player') && (skipchesstagtest === true || ent.hasTag('chess'));
});

// Lua 72-82: "chess" specific test, since they may not actually be following their leader even if they're available,
// due to clockworktracker max limits.
const HasSameLeaderOrMem = luaFunction('HasSameLeaderOrMem', (a: ChessEntity, b: ChessEntity): boolean => {
  const leaderOf = (ent: ChessEntity): unknown =>
    ent.components.follower?.GetLeader() ??
    (ent.hasTag('chess') ? ent.components.followermemory?.GetTrackingPlayer() : undefined) ??
    ent;
  return leaderOf(a) === leaderOf(b);
});

/** Lua 84-88. */
export const IsAlly = luaFunction(
  'IsAlly',
  (inst: ClockworkAttacker, target: CombatInst): boolean =>
    (IsWildChess(inst, true) && IsWildChess(target)) ||
    inst.components.combat.IsAlly(target) ||
    HasSameLeaderOrMem(inst, target),
);

// Lua 90-93
const RETARGET_MUST_TAGS = ['_combat'];
const RETARGET_CANT_TAGS = ['INLIMBO', 'chess', 'chessbff'];
const RETARGET_ONEOF_TAGS = ['character', 'monster'];
const CHESSFRIEND_RANGE_PERCENT = 0.5;

/**
 * Lua 94-127. `range` is DST units. Not ported (Lua 108-114): extrafilterfn, which only the YOTH knights pass.
 */
export const Retarget = luaFunction('Retarget', (inst: ClockworkInstance, range: number): CombatInst | undefined => {
  const homePos = GetHomePosition(inst);
  const worldrange = dstUnitsToWorld(range);
  if (
    (homePos !== undefined && inst.GetDistanceSqToPoint(homePos) >= worldrange * worldrange) ||
    !IsWildChess(inst, true) || // Only target things that are directed externally when following players.
    inst.components.followermemory.HasRememberedLeader()
  ) {
    return undefined;
  }

  const chessfriend_range = worldrange * CHESSFRIEND_RANGE_PERCENT;
  // simutil.lua FindEntity: the nearest visible one.
  const { x, y, z } = inst.getPosition();
  return TheSim.FindEntities(x, y, z, worldrange, RETARGET_MUST_TAGS, RETARGET_CANT_TAGS, RETARGET_ONEOF_TAGS).find(
    guy => {
      if (guy === inst || !guy.IsVisible() || (guy.hasTag('chessfriend') && !guy.IsNear(inst, chessfriend_range))) {
        return false;
      }
      const target = guy as CombatInst;
      return inst.components.combat.CanTarget(target) && !IsAlly(inst, target);
    },
  ) as CombatInst | undefined;
});

// Lua 129-130
const AOE_TAGS = RETARGET_MUST_TAGS;
const AOE_CANT_TAGS = ['INLIMBO', 'notarget', 'noattack'];

/** Lua 131-144. `position` is the source's x, z and `radius` is world units. */
export const FindAOETargetsAtXZ = luaFunction(
  'FindAOETargetsAtXZ',
  <Inst extends ClockworkAttacker>(
    inst: Inst,
    position: ReturnType<PrefabInstance['getPosition']>,
    radius: number,
    fn: (guy: PrefabInstance & CombatInst, inst: Inst) => void,
  ): void => {
    const myTarget = inst.components.combat.target;
    for (const found of TheSim.FindEntities(position.x, position.y, position.z, radius, AOE_TAGS, AOE_CANT_TAGS)) {
      const v = found as PrefabInstance & CombatInst;
      if (
        v !== (inst as PrefabInstance) &&
        v.IsVisible() &&
        inst.components.combat.CanTarget(v) &&
        (v === myTarget || v.components.combat?.TargetIs(inst) || !IsAlly(inst, v))
      ) {
        fn(v, inst);
      }
    }
  },
);

/** Lua 146-157. */
export const KeepTarget = luaFunction('KeepTarget', (inst: ClockworkInstance, target: CombatInst): boolean => {
  const from = GetHomePosition(inst) ?? inst.getPosition();
  if (target.getPosition().distanceToSquared(from) >= dstUnitsToWorld(MAX_CHASEAWAY_DIST) ** 2) {
    return false;
  }
  // don't keep target if it became an ally mid-fight
  return inst._targetwasally === true || !IsAlly(inst, target);
});

/** Lua 159-177. */
export const OnAttacked = luaFunction(
  'OnAttacked',
  (inst: ClockworkInstance, data: EventData<'attacked'> | undefined): void => {
    const attacker = data?.attacker;
    if (attacker) {
      const iswild = IsWildChess(inst, true);
      if (iswild && IsWildChess(attacker)) {
        // ignore this accidental hit?
        return;
      }
      inst.components.combat.SetTarget(attacker);

      if (iswild) {
        inst.components.combat.ShareTarget(
          attacker,
          dstUnitsToWorld(SHARE_TARGET_DIST),
          dude => dude !== attacker && IsWildChess(dude) && !HasSameLeaderOrMem(attacker, dude),
          MAX_TARGET_SHARES,
        );
      }
    }
  },
);

/** Lua 179-181. */
export const OnNewCombatTarget = luaFunction(
  'OnNewCombatTarget',
  (inst: ClockworkInstance, data: EventData<'newcombattarget'> | undefined): void => {
    inst._targetwasally = (data?.target && IsAlly(inst, data.target)) || undefined;
  },
);

/**
 * Lua 183-221. `doer.components.leader` is the source's condition; no TS player has a leader component, so in the game
 * nobody befriends a clockwork yet.
 */
const TryBefriendChess = luaFunction(
  'TryBefriendChess',
  (inst: ClockworkInstance, doer: PrefabInstance | undefined): boolean => {
    const { health, follower, followermemory, combat } = inst.components;
    if (
      !health.IsDead() &&
      follower.GetLeader() === undefined &&
      doer?.isValid() &&
      !IsEntityDeadOrGhost(doer) &&
      doer.components.leader
      // Not ported (Lua 188): doer.components.minigame_participator == nil; there are no minigames.
    ) {
      const components: PrefabInstance['components'] & { clockworktracker?: ClockworkTracker } = doer.components;
      if (
        followermemory.IsRememberedLeader(doer) &&
        components.clockworktracker &&
        !components.clockworktracker.CanAddClockwork(inst)
      ) {
        return false;
      }

      doer.PushEvent('makefriend');
      followermemory.RememberAndSetLeader(doer);

      const tracker =
        components.clockworktracker ??
        addComponent(
          doer as PrefabInstance & { readonly components: { clockworktracker?: ClockworkTracker } },
          'clockworktracker',
          ClockworkTracker,
        );
      if (tracker.CanAddClockwork(inst)) {
        tracker.AddClockwork(inst);
      } else {
        follower.SetLeader(undefined);
        doer.PushEvent('ms_maxclockworks', inst);
      }

      const target = combat.target;
      // TheNet:GetPVPEnabled() is false: the world has one player.
      if (target && (IsAlly(inst, target) || target.hasTag('player'))) {
        if (target.components.combat?.TargetIs(inst)) {
          target.components.combat.DropTarget();
        }
        combat.DropTarget();
      }

      return true;
    }
    return false;
  },
);

/** Lua 223-229. */
export const MakeBefriendable = luaFunction('MakeBefriendable', (inst: ClockworkInstance): void => {
  const followermemory = addComponent(inst, 'followermemory', FollowerMemory);
  followermemory.SetOnReuniteLeaderFn((_, player) => TryBefriendChess(inst, player));
  followermemory.SetOnLeaderLostFn(ForceSetNewHome);

  inst.TryBefriendChess = TryBefriendChess;
});

/** Lua 231-235. */
export const sgTrySetBefriendable = luaFunction('sgTrySetBefriendable', (inst: ClockworkInstance): void => {
  if (inst.TryBefriendChess) {
    inst.addTag('befriendable_clockwork');
  }
});

/** Lua 237-241. */
export const sgTryClearBefriendable = luaFunction(
  'sgTryClearBefriendable',
  (inst: ClockworkInstance & { readonly sg: { readonly statemem: { keepbefriendable?: boolean } } }): void => {
    if (inst.TryBefriendChess && !inst.sg.statemem.keepbefriendable) {
      inst.removeTag('befriendable_clockwork');
    }
  },
);

// Lua 245-254
const CancelRegen = luaFunction('CancelRegen', (inst: ClockworkInstance): void => {
  if (inst._regen) {
    if (inst._regen === true) {
      inst.components.health.RemoveRegenSource(inst);
    } else {
      inst._regen.Cancel();
    }
    inst._regen = undefined;
  }
});

// Lua 256-259
const DoStartRegen = luaFunction('DoStartRegen', (inst: ClockworkInstance, regen: ClockworkRegen): void => {
  inst._regen = true;
  inst.components.health.AddRegenSource(inst, regen.amount, regen.period);
});

// Lua 261-269
const OnHealthDelta = luaFunction('OnHealthDelta', (inst: ClockworkInstance, regen: ClockworkRegen): void => {
  if (inst.components.health.IsHurt() && !inst.components.health.IsDead()) {
    if (inst._regen === undefined) {
      inst._regen = inst.DoTaskInTime(regen.delay, () => DoStartRegen(inst, regen));
    }
  } else {
    CancelRegen(inst);
  }
});

/** Lua 281-284. The healthdelta listener is one function per inst, as Lua's OnHealthDelta reads the TUNING itself. */
export const MakeHealthRegen = luaFunction(
  'MakeHealthRegen',
  (inst: ClockworkInstance, regen: ClockworkRegen): void => {
    const onhealthdelta = () => OnHealthDelta(inst, regen);
    // Lua 271-274: StopRegenOnEnterCombat
    inst.ListenForEvent('newcombattarget', () => {
      inst.RemoveEventCallback('healthdelta', onhealthdelta);
      CancelRegen(inst);
    });
    // Lua 276-279: TryRegenOnExitCombat
    inst.ListenForEvent('droppedtarget', () => {
      inst.ListenForEvent('healthdelta', onhealthdelta);
      OnHealthDelta(inst, regen);
    });
  },
);

// Lua 288-289
const SEE_TRADER_DIST = 20;
const KEEP_TRADER_DIST = 10;

// Lua 291-300
const CanAcceptTrades = luaFunction('CanAcceptTrades', (inst: ClockworkInstance): boolean => {
  if (inst.components.follower.GetLeader()) {
    return false;
  }
  return inst.components.combat.GetLastAttackedTime() + 3 < GetTime();
});

// Lua 302-312. Not ported (Lua 308-310): playercontroller:GetRemoteInteraction, a client's action the host predicts.
const IsTradingWithMe = luaFunction('IsTradingWithMe', (inst: ClockworkInstance, guy: PrefabInstance): boolean => {
  const act = guy.bufferedaction;
  return act?.target === inst && act.action === 'USEITEMON';
});

// Lua 314-322
const FindNearestTrader = luaFunction('FindNearestTrader', (inst: ClockworkInstance): PrefabInstance | undefined =>
  FindPlayersInRangeSortedByDistance(
    inst.getPosition(),
    dstUnitsToWorld(SEE_TRADER_DIST),
    true,
    inst.worldServices,
  ).find(v => IsTradingWithMe(inst, v)),
);

// Lua 324-326
const GetTraderFn = luaFunction('GetTraderFn', (inst: ClockworkInstance): PrefabInstance | undefined =>
  CanAcceptTrades(inst) ? FindNearestTrader(inst) : undefined,
);

// Lua 328-340
const KeepTraderFn = luaFunction('KeepTraderFn', (inst: ClockworkInstance, target: PrefabInstance): boolean => {
  if (!CanAcceptTrades(inst)) {
    return false;
  } else if (IsTradingWithMe(inst, target) && inst.IsNear(target, dstUnitsToWorld(KEEP_TRADER_DIST))) {
    return true;
  }
  const trader = FindNearestTrader(inst);
  if (trader === target) {
    return true;
  }
  inst._brain_switchingtrader = trader !== undefined || undefined;
  return false;
});

/** Lua 342-357. */
export const WaitForTrader = luaFunction(
  'WaitForTrader',
  (inst: ClockworkInstance & FaceEntityInst): PriorityNode =>
    new PriorityNode(
      [
        new FaceEntity(
          inst,
          () => GetTraderFn(inst) as (PrefabInstance & BrainEntity) | undefined,
          (_, target) => KeepTraderFn(inst, target as unknown as PrefabInstance),
        ),
        new ConditionNode(() => {
          if (inst._brain_switchingtrader) {
            inst._brain_switchingtrader = undefined;
            // Purposely failed FaceEntity in order to switch targets.
            // Use SUCCESS to stop the brain here.
            return true;
          }
          return false;
        }),
      ],
      0.25,
    ),
);
