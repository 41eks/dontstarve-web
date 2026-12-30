import { ItemEntity } from '@dontstarve-web/inventory';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { AttackWall } from '../../behaviours/src/attackwall';
import { BT, IfNode, PriorityNode, WhileNode } from '../../behaviours/src/behaviourtree';
import { CreateBufferedAction } from '../../behaviours/src/bufferedaction';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { DoAction } from '../../behaviours/src/doaction';
import { FaceEntity } from '../../behaviours/src/faceentity';
import { Follow } from '../../behaviours/src/follow';
import type { BrainEntity } from '../../behaviours/src/types';
import { Wander } from '../../behaviours/src/wander';
import { SpringCombatMod } from '../../componets/src/combat';
import { luaFunction } from '../../componets/src/luaTrace';
import type { Timer } from '../../componets/src/timer';
import { SPIDER_WATER_CONFIG as CONFIG } from '../../prefab/src/generated/spider_water.schema';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { SpiderInstance } from '../../prefab/src/spider';
import { Brain } from './brain';
import { ElectricFencePanicTrigger, PanicTrigger, PanicWhenScared } from './braincommon';
import { FindEntity } from '../../behaviours/src/simutil';

/**
 * brains/spider_waterbrain.lua. Its requires of runaway, avoidlight and useshield (Lua 2, 5, 7) build no node.
 */
type Inst = SpiderInstance & { readonly components: SpiderInstance['components'] & { timer: Timer } };

const {
  TRADE_DIST,
  SEE_FOOD_DIST,
  SEE_FISH_DISTANCE,
  MAX_CHASE_TIME,
  DEF_MIN_FOLLOW_DIST,
  DEF_TARGET_FOLLOW_DIST,
  DEF_MAX_FOLLOW_DIST,
  AGG_MIN_FOLLOW_DIST,
  AGG_TARGET_FOLLOW_DIST,
  AGG_MAX_FOLLOW_DIST,
  MAX_WANDER_DIST,
} = CONFIG.brainConstants;
const { tuning } = CONFIG;

// Lua 17-27. FindPlayersInRangeSq(x, y, z, TRADE_DIST_SQ, true): the live players within TRADE_DIST.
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

// Lua 29-32
const KeepTraderFn = luaFunction(
  'KeepTraderFn',
  (inst: Inst, target: BrainEntity) =>
    inst.components.trader !== undefined && inst.components.trader.IsTryingToTradeWithMe(target as never),
);

// Lua 34-43
const GoHomeAction = luaFunction('GoHomeAction', (inst: Inst) => {
  const home = inst.components.homeseeker !== undefined ? inst.components.homeseeker.home : undefined;
  return home !== undefined &&
    home.isValid() &&
    home.components.childspawner !== undefined &&
    (home.components.health === undefined || !home.components.health.IsDead()) &&
    (home.components.burnable === undefined || !home.components.burnable.IsBurning())
    ? CreateBufferedAction(inst, home, 'GOHOME')
    : undefined;
});

// Lua 45-48
const InvestigateAction = luaFunction('InvestigateAction', (inst: Inst) => {
  const investigatePos =
    inst.components.knownlocations !== undefined
      ? inst.components.knownlocations.GetLocation('investigate')
      : undefined;
  return investigatePos !== undefined
    ? CreateBufferedAction(inst, undefined, 'INVESTIGATE', investigatePos, dstUnitsToWorld(1))
    : undefined;
});

// Lua 50-52
const GetLeader = luaFunction(
  'GetLeader',
  (inst: Inst) => inst.components.follower && inst.components.follower.GetLeader(),
);

// Lua 54-56
const GetFaceTargetFn = luaFunction('GetFaceTargetFn', (inst: Inst) => GetLeader(inst));

// Lua 58-60
const KeepFaceTargetFn = luaFunction(
  'KeepFaceTargetFn',
  (inst: Inst, target: BrainEntity) => GetLeader(inst) === target,
);

// Lua 62-66: ba.target is the fish EatFishAction found.
const fish_target_valid_on_action = (target: BrainEntity | undefined): boolean => {
  const inventoryitem = (target as { components: { inventoryitem?: { IsHeld(): boolean } } } | undefined)?.components
    .inventoryitem;
  return target !== undefined && !(inventoryitem && inventoryitem.IsHeld());
};

// Lua 68-74
const EATFOOD_CANT_TAGS = ['INLIMBO', 'outofreach'];
const IsFoodValid = luaFunction('IsFoodValid', (item: ItemEntity, inst: Inst) => {
  // item:IsOnPassablePoint(true): Map:IsPassableAtPoint with water allowed.
  const p = item.getPosition();
  return (
    inst.components.eater.CanEat(item) &&
    inst.world.isAboveGroundAtPoint(p.x, p.y, p.z, true) &&
    item.GetTimeAlive() > tuning.SPIDER_EAT_DELAY
  );
});

// Lua 76-83
const EatFoodAction = luaFunction('EatFoodAction', (inst: Inst) => {
  if (inst.components.timer.TimerExists('eat_cooldown')) {
    return undefined;
  }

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

// Lua 85-91
const OCEANFISH_TAGS = ['oceanfish'];
const IsFishValid = luaFunction('IsFishValid', (fish: BrainEntity, inst: Inst) =>
  // TheWorld.Map:IsOceanAtPoint(fish.Transform:GetWorldPosition())
  inst.itemWorld.map !== undefined ? inst.itemWorld.map.isOceanAtPoint((fish as PrefabInstance).position) : false,
);

// Lua 93-110
const EatFishAction = luaFunction('EatFishAction', (inst: Inst) => {
  if (inst.components.timer.TimerExists('eat_cooldown')) {
    return undefined;
  }

  // Look for fish in the area, and try to eat them!
  const target_fish = FindEntity(
    inst,
    dstUnitsToWorld(SEE_FISH_DISTANCE),
    fish => IsFishValid(fish, inst),
    OCEANFISH_TAGS,
  );
  if (!target_fish) {
    return undefined;
  }

  inst._fishtarget = target_fish as PrefabInstance;

  // eat_action.validfn = fish_target_valid_on_action
  const eat_action = CreateBufferedAction(inst, target_fish, 'EAT', undefined, undefined, () =>
    fish_target_valid_on_action(target_fish),
  );
  return eat_action;
});

export class SpiderWaterBrain extends Brain<Inst> {
  /** Lua 120-183. */
  protected override OnStart(): void {
    const inst = this.inst;
    // Lua 121-180
    const root = new PriorityNode(
      [
        PanicWhenScared(inst, 0.3),
        PanicTrigger(inst),
        ElectricFencePanicTrigger(inst),
        IfNode(() => !inst.bedazzled && GetLeader(inst) === undefined, 'AttackWall', new AttackWall(inst)),
        new ChaseAndAttack(inst, SpringCombatMod(MAX_CHASE_TIME)),

        IfNode(
          () => inst.defensive === true,
          'DefensiveFollow',
          new Follow(
            inst,
            () => GetLeader(inst),
            dstUnitsToWorld(DEF_MIN_FOLLOW_DIST),
            dstUnitsToWorld(DEF_TARGET_FOLLOW_DIST),
            dstUnitsToWorld(DEF_MAX_FOLLOW_DIST),
          ),
        ),

        IfNode(
          () => !inst.defensive,
          'AggressiveOrNoFollow',
          new PriorityNode(
            [
              new DoAction(inst, () => EatFishAction(inst), 'Try Eating A Fish', undefined, 15),
              new DoAction(inst, () => EatFoodAction(inst), 'Try Eating Food', undefined, 15),
              new Follow(
                inst,
                () => GetLeader(inst),
                dstUnitsToWorld(AGG_MIN_FOLLOW_DIST),
                dstUnitsToWorld(AGG_TARGET_FOLLOW_DIST),
                dstUnitsToWorld(AGG_MAX_FOLLOW_DIST),
              ),
            ],
            1.0,
          ),
        ),

        IfNode(
          () => GetLeader(inst) !== undefined,
          'HasLeader',
          new FaceEntity(
            inst,
            () => GetFaceTargetFn(inst),
            (_, target) => KeepFaceTargetFn(inst, target),
          ),
        ),

        new DoAction(inst, () => InvestigateAction(inst)),

        // Not ported (Lua 163): self.inst._quaking, which only the quaker sets in a cave quake; no quaker is ported.
        WhileNode(
          () => inst.iscaveday?.value === true && !inst.summoned && !inst.components.timer.TimerExists('investigating'),
          'IsDay',
          new DoAction(inst, () => GoHomeAction(inst)),
        ),

        new FaceEntity(
          inst,
          () => GetTraderFn(inst),
          (_, target) => KeepTraderFn(inst, target),
        ),

        new Wander(
          inst,
          () => {
            const kl = inst.components.knownlocations;
            return (kl !== undefined && kl.GetLocation('home')) || undefined;
          },
          dstUnitsToWorld(MAX_WANDER_DIST),
        ),
      ],
      1.0,
    );

    // Lua 182
    this.bt = new BT(inst, root);
  }

  /** Lua 185-187. */
  protected override OnInitializationComplete(): void {
    this.inst.components.knownlocations.RememberLocation('home', this.inst.getPosition());
  }
}
