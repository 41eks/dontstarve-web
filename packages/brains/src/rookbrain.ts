import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { BT, IfNode, PriorityNode, WhileNode } from '../../behaviours/src/behaviourtree';
import { CreateBufferedAction } from '../../behaviours/src/bufferedaction';
import { ChaseAndRam } from '../../behaviours/src/chaseandram';
import { DoAction } from '../../behaviours/src/doaction';
import { FaceEntity } from '../../behaviours/src/faceentity';
import { Follow } from '../../behaviours/src/follow';
import { RunAway } from '../../behaviours/src/runaway';
import { StandStill } from '../../behaviours/src/standstill';
import type { BrainEntity } from '../../behaviours/src/types';
import { luaFunction } from '../../componets/src/luaTrace';
import { GetHomePosition, WaitForTrader } from '../../prefab/src/clockwork_common';
import { ROOK_CONFIG as CONFIG } from '../../prefab/src/generated/rook.schema';
import { FindClosestPlayerToInst } from '../../prefab/src/simutil';
import type { RookInstance as Inst } from '../../prefab/src/rook';
import { Brain } from './brain';
import { ElectricFencePanicTrigger, PanicTrigger } from './braincommon';

// Lua 10-17
const {
  START_FACE_DIST,
  KEEP_FACE_DIST,
  MAX_CHASE_TIME,
  MAX_CHARGE_DIST,
  CHASE_GIVEUP_DIST,
  RUN_AWAY_DIST,
  STOP_RUN_AWAY_DIST,
} = CONFIG.brainConstants;
/** Lua 12: GO_HOME_DIST_SQ is 1 * 1. */
const GO_HOME_DIST_SQ = dstUnitsToWorld(1) ** 2;

// Lua 23-31
const GoHomeAction = luaFunction('GoHomeAction', (inst: Inst) => {
  if (inst.components.combat.HasTarget()) {
    return undefined;
  }
  const homePos = GetHomePosition(inst);
  return homePos !== undefined
    ? CreateBufferedAction(inst, undefined, 'WALKTO', homePos, dstUnitsToWorld(0.2))
    : undefined;
});

// Lua 33-41
const GetFaceTargetFn = luaFunction('GetFaceTargetFn', (inst: Inst): BrainEntity | undefined => {
  const homePos = GetHomePosition(inst);
  if (homePos !== undefined && inst.GetDistanceSqToPoint(homePos) > GO_HOME_DIST_SQ) {
    return undefined;
  }
  const target = FindClosestPlayerToInst(inst, dstUnitsToWorld(START_FACE_DIST), true);
  return target !== undefined && !target.hasTag('notarget') ? (target as unknown as BrainEntity) : undefined;
});

// Lua 43-48
const KeepFaceTargetFn = luaFunction('KeepFaceTargetFn', (inst: Inst, target: BrainEntity): boolean => {
  const homePos = GetHomePosition(inst);
  return (
    (homePos === undefined || inst.GetDistanceSqToPoint(homePos) <= GO_HOME_DIST_SQ) &&
    !target.hasTag('notarget') &&
    inst.IsNear(target as never, dstUnitsToWorld(KEEP_FACE_DIST))
  );
});

// Lua 50-52
const GetLeader = luaFunction('GetLeader', (inst: Inst) => inst.components.follower.GetLeader());

// Lua 54-56
const GetFaceLeaderFn = luaFunction('GetFaceLeaderFn', (inst: Inst) => GetLeader(inst));

// Lua 58-60
const KeepFaceLeaderFn = luaFunction(
  'KeepFaceLeaderFn',
  (inst: Inst, target: BrainEntity): boolean => (GetLeader(inst) as unknown) === target,
);

// Lua 62-65
const ShouldGoHome = luaFunction('ShouldGoHome', (inst: Inst): boolean => {
  const homePos = GetHomePosition(inst);
  return homePos !== undefined && inst.GetDistanceSqToPoint(homePos) > GO_HOME_DIST_SQ;
});

// Lua 67-69
const GetRunAwayTarget = luaFunction('GetRunAwayTarget', (inst: Inst) => inst.components.combat.target);

/** brains/rookbrain.lua. */
export class RookBrain extends Brain<Inst> {
  /** Lua 71-95. */
  protected override OnStart(): void {
    const inst = this.inst;
    const { combat } = inst.components;
    const root = new PriorityNode(
      [
        PanicTrigger(inst),
        ElectricFencePanicTrigger(inst),
        WaitForTrader(inst),
        WhileNode(
          () => !combat.HasTarget() || !combat.InCooldown(),
          'RamAttack',
          new ChaseAndRam(inst, MAX_CHASE_TIME, dstUnitsToWorld(CHASE_GIVEUP_DIST), dstUnitsToWorld(MAX_CHARGE_DIST)),
        ),
        WhileNode(
          () => combat.HasTarget() && combat.InCooldown() && GetLeader(inst) === undefined,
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
          new DoAction(inst, () => GoHomeAction(inst), 'Go Home', false),
        ),

        new Follow(inst, () => GetLeader(inst), dstUnitsToWorld(5), dstUnitsToWorld(7), dstUnitsToWorld(12), false),
        IfNode(
          () => GetLeader(inst) !== undefined,
          'has leader',
          new FaceEntity(
            inst,
            () => GetFaceLeaderFn(inst) as BrainEntity | undefined,
            (_, target) => KeepFaceLeaderFn(inst, target),
          ),
        ),
        new FaceEntity(
          inst,
          () => GetFaceTargetFn(inst),
          (_, target) => KeepFaceTargetFn(inst, target),
        ),
        new StandStill(inst),
      ],
      0.25,
    );

    this.bt = new BT(inst, root);
  }
}
