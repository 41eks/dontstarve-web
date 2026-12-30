import { ItemEntity } from '@dontstarve-web/inventory';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { AttackWall } from '../../behaviours/src/attackwall';
import { BT, IfNode, PriorityNode, WhileNode } from '../../behaviours/src/behaviourtree';
import { CreateBufferedAction } from '../../behaviours/src/bufferedaction';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { DoAction } from '../../behaviours/src/doaction';
import { FaceEntity } from '../../behaviours/src/faceentity';
import { RunAway } from '../../behaviours/src/runaway';
import { UseShield } from '../../behaviours/src/useshield';
import { Follow } from '../../behaviours/src/follow';
import type { BrainEntity } from '../../behaviours/src/types';
import { Wander } from '../../behaviours/src/wander';
import { SpringCombatMod } from '../../componets/src/combat';
import { luaFunction } from '../../componets/src/luaTrace';
import { SPIDER_CONFIG as CONFIG } from '../../prefab/src/generated/spider.schema';
import type { SpiderInstance as Inst } from '../../prefab/src/spider';
import { Brain } from './brain';
import { ElectricFencePanicTrigger, PanicTrigger, PanicWhenScared } from './braincommon';
import { FindEntity } from '../../behaviours/src/simutil';

/**
 * brains/spiderbrain.lua. The hider's node runs for the spider_hider tag only, and the acid-infused spitter's for the
 * spider_spitter tag.
 */
const { SEE_FOOD_DIST, TRADE_DIST, MAX_WANDER_DIST, DAMAGE_UNTIL_SHIELD, SHIELD_TIME } = CONFIG.brainConstants;
const AVOID_PROJECTILE_ATTACKS = false;
const HIDE_WHEN_SCARED = true;
const { tuning } = CONFIG;

// Lua 27-37. FindPlayersInRangeSq(x, y, z, TRADE_DIST_SQ, true): the live players within TRADE_DIST.
const GetTraderFn = luaFunction('GetTraderFn', (inst: Inst) => {
  if (inst.components.trader !== undefined) {
    return FindEntity(
      inst,
      dstUnitsToWorld(TRADE_DIST),
      player => !player.hasTag('playerghost') && inst.components.trader.IsTryingToTradeWithMe(player as never),
      ['player'],
    );
  }
  return undefined;
});

// Lua 39-42
const KeepTraderFn = luaFunction(
  'KeepTraderFn',
  (inst: Inst, target: BrainEntity) =>
    inst.components.trader !== undefined && inst.components.trader.IsTryingToTradeWithMe(target as never),
);

// Lua 44-49
const EATFOOD_CANT_TAGS = ['INLIMBO', 'outofreach'];
const IsFoodValid = luaFunction('IsFoodValid', (item: ItemEntity, inst: Inst) => {
  const p = item.getPosition();
  return (
    inst.components.eater.CanEat(item) &&
    inst.world.isAboveGroundAtPoint(p.x, p.y, p.z) &&
    item.GetTimeAlive() > tuning.SPIDER_EAT_DELAY
  );
});

// Lua 51-54
const EatFoodAction = luaFunction('EatFoodAction', (inst: Inst) => {
  const target = FindEntity(
    inst,
    dstUnitsToWorld(SEE_FOOD_DIST),
    item => item instanceof ItemEntity && IsFoodValid(item, inst),
    undefined,
    EATFOOD_CANT_TAGS,
    inst.components.eater.GetEdibleTags(),
  );
  return target !== undefined ? CreateBufferedAction(inst, target, 'EAT') : undefined;
});

// Lua 56-71
const GoHomeAction = luaFunction('GoHomeAction', (inst: Inst) => {
  let home = inst.components.homeseeker !== undefined ? inst.components.homeseeker.home : undefined;
  if (
    home !== undefined &&
    ((home.components.burnable !== undefined && home.components.burnable.IsBurning()) ||
      (home.components.freezable !== undefined && home.components.freezable.IsFrozen()) ||
      (home.components.health !== undefined && home.components.health.IsDead()))
  ) {
    home = undefined;
  }
  return home !== undefined &&
    home.isValid() &&
    home.components.childspawner !== undefined &&
    (home.components.health === undefined || !home.components.health.IsDead())
    ? CreateBufferedAction(inst, home, 'GOHOME')
    : undefined;
});

// Lua 73-76
const InvestigateAction = luaFunction('InvestigateAction', (inst: Inst) => {
  const investigatePos =
    inst.components.knownlocations !== undefined
      ? inst.components.knownlocations.GetLocation('investigate')
      : undefined;
  return investigatePos !== undefined
    ? CreateBufferedAction(inst, undefined, 'INVESTIGATE', investigatePos, dstUnitsToWorld(1))
    : undefined;
});

// Lua 78-80
const GetLeader = luaFunction(
  'GetLeader',
  (inst: Inst) => inst.components.follower && inst.components.follower.GetLeader(),
);

// Lua 82-84
const GetFaceTargetFn = luaFunction('GetFaceTargetFn', (inst: Inst) => GetLeader(inst));

// Lua 86-88
const KeepFaceTargetFn = luaFunction(
  'KeepFaceTargetFn',
  (inst: Inst, target: BrainEntity) => GetLeader(inst) === target,
);

// Lua 92-102
const Is_AcidInfusedSpitter = luaFunction('Is_AcidInfusedSpitter', (inst: Inst) => {
  if (!inst.hasTag('spider_spitter') || inst.components.acidinfusible === undefined) {
    return false;
  }
  if (!inst.components.acidinfusible.IsInfused()) {
    return false;
  }
  return true;
});

// Lua 104-106
const AcidInfusedSpitter_GetFaceTargetFn = luaFunction('AcidInfusedSpitter_GetFaceTargetFn', (inst: Inst) =>
  Is_AcidInfusedSpitter(inst) && inst.components.combat.InCooldown()
    ? (inst.components.combat.target as BrainEntity | undefined)
    : undefined,
);

// Lua 108-110
const AcidInfusedSpitter_KeepFaceTargetFn = luaFunction(
  'AcidInfusedSpitter_KeepFaceTargetFn',
  (inst: Inst, target: BrainEntity) =>
    Is_AcidInfusedSpitter(inst) && inst.components.combat.InCooldown() && inst.components.combat.target === target,
);

// Lua 112-128
const AcidInfusedSpitter_ShouldRunAway = luaFunction(
  'AcidInfusedSpitter_ShouldRunAway',
  (hunter: BrainEntity, inst: Inst) => {
    if (!Is_AcidInfusedSpitter(inst)) {
      return false;
    }
    const target = inst.components.combat.target;
    if (target === undefined || target !== hunter) {
      return false;
    }
    if (
      inst.IsNear(hunter, dstUnitsToWorld(tuning.SPIDER_SPITTER_MELEE_RANGE)) &&
      !inst.components.combat.InCooldown()
    ) {
      return false;
    }
    return true;
  },
);

export class SpiderBrain extends Brain<Inst> {
  /** Lua 131-202. */
  protected override OnStart(): void {
    const inst = this.inst;
    // Lua 133-134
    const SPITTER_SEE_DIST = dstUnitsToWorld(tuning.SPIDER_SPITTER_ATTACK_RANGE - 0.5);
    const SPITTER_SAFE_DIST = dstUnitsToWorld(tuning.SPIDER_SPITTER_ATTACK_RANGE);
    // Lua 136-140
    const pre_nodes = new PriorityNode([
      PanicWhenScared(inst, 0.3),
      PanicTrigger(inst),
      ElectricFencePanicTrigger(inst),
    ]);
    // Lua 142-150
    const post_nodes = new PriorityNode([
      new DoAction(inst, () => InvestigateAction(inst)),
      // Not ported (Lua 145): inst._quaking, which only the quaker sets in a cave quake; no quaker is ported.
      WhileNode(
        () => inst.iscaveday?.value === true && !inst.summoned,
        'IsDay',
        new DoAction(inst, () => GoHomeAction(inst)),
      ),
      new FaceEntity(
        inst,
        () => GetTraderFn(inst),
        (_, target) => KeepTraderFn(inst, target),
      ),
      new Wander(inst, () => inst.components.knownlocations.GetLocation('home'), dstUnitsToWorld(MAX_WANDER_DIST)),
    ]);
    // Lua 152-155
    const hider_nodes = new PriorityNode([
      IfNode(
        () => inst.hasTag('spider_hider'),
        'IsHider',
        new UseShield(inst, DAMAGE_UNTIL_SHIELD, SHIELD_TIME, AVOID_PROJECTILE_ATTACKS, HIDE_WHEN_SCARED),
      ),
    ]);
    // Lua 157-166
    const attack_nodes = new PriorityNode([
      IfNode(() => !inst.bedazzled && GetLeader(inst) === undefined, 'AttackWall', new AttackWall(inst)),
      new RunAway(
        inst,
        (hunter, _inst) => AcidInfusedSpitter_ShouldRunAway(hunter, inst),
        SPITTER_SEE_DIST,
        SPITTER_SAFE_DIST,
      ),
      new FaceEntity(
        inst,
        () => AcidInfusedSpitter_GetFaceTargetFn(inst),
        (_, target) => AcidInfusedSpitter_KeepFaceTargetFn(inst, target),
      ),
      new ChaseAndAttack(inst, SpringCombatMod(tuning.SPIDER_AGGRESSIVE_MAX_CHASE_TIME)),
    ]);
    // Lua 168-172
    const aggressive_follow = new PriorityNode([
      new DoAction(inst, () => EatFoodAction(inst)),
      new Follow(
        inst,
        () => GetLeader(inst),
        dstUnitsToWorld(tuning.SPIDER_AGGRESSIVE_MIN_FOLLOW),
        dstUnitsToWorld(tuning.SPIDER_AGGRESSIVE_MED_FOLLOW),
        dstUnitsToWorld(tuning.SPIDER_AGGRESSIVE_MAX_FOLLOW),
      ),
    ]);
    // Lua 174-177
    const defensive_follow = new PriorityNode([
      new Follow(
        inst,
        () => GetLeader(inst),
        dstUnitsToWorld(tuning.SPIDER_DEFENSIVE_MIN_FOLLOW),
        dstUnitsToWorld(tuning.SPIDER_DEFENSIVE_MED_FOLLOW),
        dstUnitsToWorld(tuning.SPIDER_DEFENSIVE_MAX_FOLLOW),
      ),
    ]);
    // Lua 179-188
    const follow_nodes = new PriorityNode([
      IfNode(() => inst.defensive === true, 'DefensiveFollow', defensive_follow),
      IfNode(() => !inst.defensive, 'AggressiveFollow', aggressive_follow),
      IfNode(
        () => GetLeader(inst) !== undefined,
        'HasLeader',
        new FaceEntity(
          inst,
          () => GetFaceTargetFn(inst),
          (_, target) => KeepFaceTargetFn(inst, target),
        ),
      ),
    ]);
    // Lua 190-199
    const root = new PriorityNode([pre_nodes, hider_nodes, attack_nodes, follow_nodes, post_nodes], 1);
    // Lua 201
    this.bt = new BT(inst, root);
  }

  /** Lua 204-207. */
  protected override OnInitializationComplete(): void {
    this.inst.components.knownlocations.RememberLocation('home', this.inst.getPosition());
  }
}
