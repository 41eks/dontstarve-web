import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import {
  BT,
  ConditionWaitNode,
  IfNode,
  ParallelNodeAny,
  PriorityNode,
  WhileNode,
} from '../../behaviours/src/behaviourtree';
import { CreateBufferedAction } from '../../behaviours/src/bufferedaction';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { DoAction } from '../../behaviours/src/doaction';
import { FaceEntity } from '../../behaviours/src/faceentity';
import { Follow } from '../../behaviours/src/follow';
import { RunAway } from '../../behaviours/src/runaway';
import { StandStill } from '../../behaviours/src/standstill';
import type { BrainEntity } from '../../behaviours/src/types';
import { luaFunction } from '../../componets/src/luaTrace';
import { GetHomePosition, WaitForTrader } from '../../prefab/src/clockwork_common';
import { KNIGHT_CONFIG as CONFIG } from '../../prefab/src/generated/knight.schema';
import type { KnightInstance as Inst } from '../../prefab/src/knight';
import { FindClosestPlayerToInst } from '../../prefab/src/simutil';
import { Brain } from './brain';
import { ElectricFencePanicTrigger, PanicTrigger } from './braincommon';

/**
 * brains/knightbrain.lua for the knight. Not ported: the gilded knight's (knight_yoth's) nodes and the functions only
 * they reach: GetNearestPlayer, AreDifferentPlatforms, TryJoust (Lua 98-109) and the formation and stage functions (Lua 86-290).
 */

// Lua 10-20. The GILDED_* distances (Lua 22-26) are knight_yoth's.
const {
  START_FACE_DIST,
  KEEP_FACE_DIST,
  MAX_CHASE_TIME,
  MAX_CHASE_DIST,
  RUN_AWAY_DIST,
  STOP_RUN_AWAY_DIST,
  FOLLOW_MIN_DIST,
  FOLLOW_TARGET_DIST,
  FOLLOW_MAX_DIST,
} = CONFIG.brainConstants;
/** Lua 12, squared world units. */
const GO_HOME_DIST_SQ = CONFIG.brainConstants.GO_HOME_DIST_SQ * dstUnitsToWorld(1) ** 2;

// Lua 32-40
const GoHomeAction = luaFunction('GoHomeAction', (inst: Inst) => {
  if (inst.components.combat.HasTarget()) {
    return undefined;
  }
  const homePos = GetHomePosition(inst);
  return homePos !== undefined
    ? CreateBufferedAction(inst, undefined, 'WALKTO', homePos, dstUnitsToWorld(0.2))
    : undefined;
});

// Lua 42-45
const GetFaceTargetFn = luaFunction('GetFaceTargetFn', (inst: Inst): BrainEntity | undefined => {
  const target = FindClosestPlayerToInst(inst, dstUnitsToWorld(START_FACE_DIST), true);
  return target !== undefined && !target.hasTag('notarget') ? (target as unknown as BrainEntity) : undefined;
});

// Lua 47-49
const KeepFaceTargetFn = luaFunction(
  'KeepFaceTargetFn',
  (inst: Inst, target: BrainEntity): boolean =>
    !target.hasTag('notarget') && inst.IsNear(target as never, dstUnitsToWorld(KEEP_FACE_DIST)),
);

// Lua 51-53
const GetLeader = luaFunction('GetLeader', (inst: Inst) => inst.components.follower.GetLeader());

// Lua 55-57
const GetFaceLeaderFn = luaFunction('GetFaceLeaderFn', (inst: Inst) => GetLeader(inst));

// Lua 59-61
const KeepFaceLeaderFn = luaFunction(
  'KeepFaceLeaderFn',
  (inst: Inst, target: BrainEntity): boolean => (GetLeader(inst) as unknown) === target,
);

// Lua 63-66
const ShouldGoHome = luaFunction('ShouldGoHome', (inst: Inst): boolean => {
  const homePos = GetHomePosition(inst);
  return homePos !== undefined && inst.GetDistanceSqToPoint(homePos) > GO_HOME_DIST_SQ;
});

// Lua 68-75
const ShouldDodge = luaFunction('ShouldDodge', (inst: Inst): boolean => {
  if (inst.components.combat.HasTarget() && inst.components.combat.InCooldown()) {
    inst.hit_recovery = CONFIG.dodgeHitRecovery;
    return true;
  }
  inst.hit_recovery = undefined;
  return false;
});

// Lua 77-80
const ShouldAttack = luaFunction('ShouldAttack', (inst: Inst): boolean => {
  inst.hit_recovery = undefined;
  return !ShouldDodge(inst);
});

// Lua 82-84
const GetRunAwayTarget = luaFunction('GetRunAwayTarget', (inst: Inst) => inst.components.combat.target);

/** brains/knightbrain.lua. */
export class KnightBrain extends Brain<Inst> {
  /** Lua 292-388, for a knight that is not gilded: CHASE_DIST is MAX_CHASE_DIST and the FOLLOW_* distances its own. */
  protected override OnStart(): void {
    const inst = this.inst;
    const root = new PriorityNode(
      [
        WhileNode(
          () => !inst.sg.hasStateTag('jumping'),
          '<jousting state guard>',
          new PriorityNode(
            [
              PanicTrigger(inst),
              ElectricFencePanicTrigger(inst),
              WaitForTrader(inst),
              WhileNode(
                () => ShouldAttack(inst),
                'AttackMomentarily',
                new ParallelNodeAny([
                  new ChaseAndAttack(inst, MAX_CHASE_TIME, dstUnitsToWorld(MAX_CHASE_DIST)),
                  new ConditionWaitNode(() => {
                    // Not ported (Lua 337): TryJoust, which jousts only when knight_yoth sets canjoust.
                    return false;
                  }, 'Joust'),
                ]),
              ),
              WhileNode(
                () => ShouldDodge(inst),
                'Dodge',
                new RunAway(
                  inst,
                  { getfn: () => GetRunAwayTarget(inst) as BrainEntity | undefined },
                  dstUnitsToWorld(RUN_AWAY_DIST),
                  dstUnitsToWorld(STOP_RUN_AWAY_DIST),
                ),
              ),
              WhileNode(
                () => ShouldGoHome(inst),
                'ShouldGoHome',
                new DoAction(inst, () => GoHomeAction(inst), 'Go Home', true),
              ),
              // Not ported (Lua 345-353): TryToEngageCombatWithGroup's node, which only knight_yoth defines, and the
              // gilded stage and formation nodes, which fail for a knight that is not gilded.
              new Follow(
                inst,
                () => GetLeader(inst),
                dstUnitsToWorld(FOLLOW_MIN_DIST),
                dstUnitsToWorld(FOLLOW_TARGET_DIST),
                dstUnitsToWorld(FOLLOW_MAX_DIST),
              ),

              IfNode(
                () => GetLeader(inst) !== undefined,
                'has leader',
                new FaceEntity(
                  inst,
                  () => GetFaceLeaderFn(inst) as BrainEntity | undefined,
                  (_, target) => KeepFaceLeaderFn(inst, target),
                ),
              ),

              // Not ported (Lua 360-381): the GildedWander node, which fails for a knight that is not gilded.

              new FaceEntity(
                inst,
                () => GetFaceTargetFn(inst),
                (_, target) => KeepFaceTargetFn(inst, target),
              ),
              new StandStill(inst),
            ],
            0.25,
          ),
        ),
      ],
      0.25,
    );

    this.bt = new BT(inst, root);
  }
}
