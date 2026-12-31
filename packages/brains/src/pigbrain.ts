import { ItemEntity } from '@dontstarve-web/inventory';
import { DoAction } from '../../behaviours/src/doaction';
import { CreateBufferedAction } from '../../behaviours/src/bufferedaction';
import type { BrainEntity } from '../../behaviours/src/types';
import { FaceEntity } from '../../behaviours/src/faceentity';
import { Brain } from './brain';
import { ElectricFencePanicTrigger, NodeAssistLeaderDoAction, PanicTrigger } from './braincommon';
import { BT, PriorityNode, IfNode, WhileNode } from '../../behaviours/src/behaviourtree';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { Wander } from '../../behaviours/src/wander';
import { RunAway } from '../../behaviours/src/runaway';
import { Leash } from '../../behaviours/src/leash';
import { Follow } from '../../behaviours/src/follow';
import { luaFunction } from '../../componets/src/luaTrace';
import type { PigmanInstance as Inst } from '../../prefab/src/pigman';
import { PIGMAN_CONFIG } from '../../prefab/src/generated/pigman.schema';
import { WORLD_SCALE } from '../../prefab/src/tile';
import { FindEntity, GetClosestInstWithTag } from '../../behaviours/src/simutil';
const config = PIGMAN_CONFIG.brain['brains/pigbrain.lua'];
const GetLeader = luaFunction('GetLeader', (inst: Inst) => inst.components.follower.GetLeader());
const GetTraderFn = luaFunction('GetTraderFn', (inst: Inst) =>
  FindEntity(inst, config.TRADE_DIST * WORLD_SCALE, player => KeepTraderFn(inst, player), ['player']),
);
// Lua 59-64, 81-114
const IsFoodValid = luaFunction('IsFoodValid', (item: ItemEntity, inst: Inst) => {
  return (
    item.GetTimeAlive() >= 8 &&
    // conventions-allow prefab-id-branch: pigbrain.lua IsFoodValid explicitly excludes mandrake.
    item.prefab !== 'mandrake' &&
    !!item.components.edible &&
    (!inst.brain_noveggie || item.components.edible.foodtype === 'MEAT') &&
    item.IsOnPassablePoint() &&
    inst.components.eater.CanEat(item)
  );
});
const FindFoodAction = luaFunction('FindFoodAction', (inst: Inst) => {
  if (inst.sg.hasStateTag('busy')) {
    return;
  }
  const { inventory, eater } = inst.components;
  const held = inventory.GetItems().find(item => eater.CanEat(item));
  if (held) {
    return CreateBufferedAction(inst, held, 'EAT');
  }
  const since = eater.TimeSinceLastEating();
  if (since !== undefined && since <= PIGMAN_CONFIG.tuning.PIG_MIN_POOP_PERIOD * 2) {
    return;
  }
  inst.brain_noveggie = since !== undefined && since < PIGMAN_CONFIG.tuning.PIG_MIN_POOP_PERIOD * 4;
  const target = FindEntity(
    inst,
    config.SEE_FOOD_DIST * WORLD_SCALE,
    item => item instanceof ItemEntity && !!item.components.edible && IsFoodValid(item, inst),
    undefined,
    ['outofreach'],
  );
  inst.brain_noveggie = undefined;
  if (target) {
    return CreateBufferedAction(inst, target, 'EAT');
  }
  // Not ported (Lua 108-114): shelf.itemonshelf and TAKEITEM.
  return;
});
// Lua 125-148
const HasValidHome = luaFunction('HasValidHome', (inst: Inst) => {
  const home = inst.components.homeseeker?.home;
  return !!home && home.isValid() && !home.components.burnable?.IsBurning() && !home.hasTag('burnt');
});
const GoHomeAction = luaFunction('GoHomeAction', (inst: Inst) => {
  if (!GetLeader(inst) && HasValidHome(inst) && !inst.components.combat.target) {
    return CreateBufferedAction(inst, inst.components.homeseeker?.home, 'GOHOME');
  }
  return;
});
const GetHomePos = luaFunction('GetHomePos', (inst: Inst) =>
  HasValidHome(inst) ? inst.components.homeseeker?.GetHomePos() : undefined,
);
const GetNoLeaderHomePos = luaFunction('GetNoLeaderHomePos', (inst: Inst) =>
  !GetLeader(inst) ? GetHomePos(inst) : undefined,
);
// Lua 181-196
const GetFaceTargetFn = luaFunction('GetFaceTargetFn', (inst: Inst) => GetLeader(inst));
const KeepFaceTargetFn = luaFunction(
  'KeepFaceTargetFn',
  (inst: Inst, target: BrainEntity) => GetLeader(inst) === target,
);
const GetFaceTargetNearestPlayerFn = luaFunction('GetFaceTargetNearestPlayerFn', (inst: Inst) =>
  GetClosestInstWithTag(['player'], inst, (config.START_RUN_DIST + 1) * WORLD_SCALE),
);
const KeepFaceTargetNearestPlayerFn = luaFunction(
  'KeepFaceTargetNearestPlayerFn',
  (inst: Inst, target: BrainEntity) => GetFaceTargetNearestPlayerFn(inst) === target,
);
const ShouldRunAway = luaFunction(
  'ShouldRunAway',
  (inst: Inst, target: BrainEntity) =>
    !inst.components.trader.IsTryingToTradeWithMe(
      target as Parameters<typeof inst.components.trader.IsTryingToTradeWithMe>[0],
    ),
);
export class PigBrain extends Brain<Inst> {
  protected override OnStart() {
    OnStart(this);
  }
}
const OnStart = luaFunction('PigBrain:OnStart', (self: PigBrain) => {
  const inst = self.inst;
  // Lua 333-381
  const day = WhileNode(
    () => inst.world.isDay,
    'IsDay',
    new PriorityNode(
      [
        new DoAction(inst, () => FindFoodAction(inst)),
        NodeAssistLeaderDoAction(self, {
          action: 'CHOP', // Required.
          finder_finddist: config.SEE_TREE_DIST * WORLD_SCALE,
          keepgoing_leaderdist: config.KEEP_CHOPPING_DIST * WORLD_SCALE,
          // Not ported (Lua 349): the pigman has no talker, as with the ChattyNodes below.
          //   chatterstring = "PIG_TALK_HELP_CHOP_WOOD",
        }),
        new Follow(
          inst,
          () => GetLeader(inst),
          config.MIN_FOLLOW_DIST * WORLD_SCALE,
          config.TARGET_FOLLOW_DIST * WORLD_SCALE,
          config.MAX_FOLLOW_DIST * WORLD_SCALE,
        ),
        IfNode(
          () => !!GetLeader(inst),
          'has leader',
          new FaceEntity(
            inst,
            () => GetFaceTargetFn(inst),
            (_, target) => KeepFaceTargetFn(inst, target),
          ),
        ),
        new Leash(
          inst,
          () => GetNoLeaderHomePos(inst),
          config.LEASH_MAX_DIST * WORLD_SCALE,
          config.LEASH_RETURN_DIST * WORLD_SCALE,
        ),
        new RunAway(inst, 'player', config.START_RUN_DIST * WORLD_SCALE, config.STOP_RUN_DIST * WORLD_SCALE),
        new FaceEntity(
          inst,
          () => GetFaceTargetNearestPlayerFn(inst),
          (_, target) => KeepFaceTargetNearestPlayerFn(inst, target),
        ),
        new Wander(inst, () => GetNoLeaderHomePos(inst), config.MAX_WANDER_DIST * WORLD_SCALE),
      ],
      0.5,
    ),
  );
  const night = WhileNode(
    () => !inst.world.isDay,
    'IsNight',
    new PriorityNode(
      [
        new RunAway(inst, 'spider', 4 * WORLD_SCALE, 8 * WORLD_SCALE),
        new DoAction(inst, () => FindFoodAction(inst)),
        new RunAway(inst, 'player', config.START_RUN_DIST * WORLD_SCALE, config.STOP_RUN_DIST * WORLD_SCALE, target =>
          ShouldRunAway(inst, target),
        ),
        new DoAction(inst, () => GoHomeAction(inst), 'go home', true),
        // Not ported (Lua 366-381): cave daylight and Light:GetCalculatedRadius.
      ],
      0.5,
    ),
  );
  // Lua 384-420. ChattyNode and speech are not yet available.
  self.bt = new BT(
    inst,
    new PriorityNode(
      [
        PanicTrigger(inst),
        ElectricFencePanicTrigger(inst),
        new ChaseAndAttack(inst, config.MAX_CHASE_TIME, config.MAX_CHASE_DIST * WORLD_SCALE),
        new FaceEntity(
          inst,
          () => GetTraderFn(inst),
          (_, player) => KeepTraderFn(inst, player),
        ),
        day,
        night,
      ],
      0.5,
    ),
  );
});
const KeepTraderFn = luaFunction(
  'KeepTraderFn',
  (inst: Inst, player: BrainEntity) =>
    'playercontroller' in player.components &&
    inst.components.trader.IsTryingToTradeWithMe(
      player as Parameters<typeof inst.components.trader.IsTryingToTradeWithMe>[0],
    ),
);
