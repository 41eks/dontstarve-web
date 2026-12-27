import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { BT, IfNode, PriorityNode, WhileNode } from '../../behaviours/src/behaviourtree';
import { CreateBufferedAction } from '../../behaviours/src/bufferedaction';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { DoAction } from '../../behaviours/src/doaction';
import { FaceEntity } from '../../behaviours/src/faceentity';
import { Follow } from '../../behaviours/src/follow';
import { StandStill } from '../../behaviours/src/standstill';
import type { BrainEntity } from '../../behaviours/src/types';
import { luaFunction } from '../../componets/src/luaTrace';
import { GetHomePosition, WaitForTrader } from '../../prefab/src/clockwork_common';
import { BISHOP_CONFIG as CONFIG } from '../../prefab/src/generated/bishop.schema';
import { FindClosestPlayerToInst } from '../../prefab/src/simutil';
import type { BishopInstance as Inst } from '../../prefab/src/bishop';
import { Brain } from './brain';
import { ElectricFencePanicTrigger, PanicTrigger } from './braincommon';

// Lua 8-14. RUN_AWAY_DIST and STOP_RUN_AWAY_DIST (Lua 13-14) are unused in the source.
const { START_FACE_DIST, KEEP_FACE_DIST, MAX_CHASE_TIME, MAX_CHASE_DIST } = CONFIG.brainConstants;
/** Lua 10, squared world units. */
const GO_HOME_DIST_SQ = CONFIG.brainConstants.GO_HOME_DIST_SQ * dstUnitsToWorld(1) ** 2;

// Lua 20-28
const GoHomeAction = luaFunction('GoHomeAction', (inst: Inst) => {
  if (inst.components.combat.HasTarget()) {
    return undefined;
  }
  const homePos = GetHomePosition(inst);
  return homePos !== undefined
    ? CreateBufferedAction(inst, undefined, 'WALKTO', homePos, dstUnitsToWorld(0.2))
    : undefined;
});

// Lua 30-33
const GetFaceTargetFn = luaFunction('GetFaceTargetFn', (inst: Inst): BrainEntity | undefined => {
  const target = FindClosestPlayerToInst(inst, dstUnitsToWorld(START_FACE_DIST), true);
  return target !== undefined && !target.hasTag('notarget') ? (target as unknown as BrainEntity) : undefined;
});

// Lua 35-37
const KeepFaceTargetFn = luaFunction(
  'KeepFaceTargetFn',
  (inst: Inst, target: BrainEntity): boolean =>
    !target.hasTag('notarget') && inst.IsNear(target as never, dstUnitsToWorld(KEEP_FACE_DIST)),
);

// Lua 39-41
const GetLeader = luaFunction('GetLeader', (inst: Inst) => inst.components.follower.GetLeader());

// Lua 43-45
const GetFaceLeaderFn = luaFunction('GetFaceLeaderFn', (inst: Inst) => GetLeader(inst));

// Lua 47-49
const KeepFaceLeaderFn = luaFunction(
  'KeepFaceLeaderFn',
  (inst: Inst, target: BrainEntity): boolean => (GetLeader(inst) as unknown) === target,
);

// Lua 51-54
const ShouldGoHome = luaFunction('ShouldGoHome', (inst: Inst): boolean => {
  const homePos = GetHomePosition(inst);
  return homePos !== undefined && inst.GetDistanceSqToPoint(homePos) > GO_HOME_DIST_SQ;
});

/** brains/bishopbrain.lua. */
export class BishopBrain extends Brain<Inst> {
  /** Lua 56-75. */
  protected override OnStart(): void {
    const inst = this.inst;
    const root = new PriorityNode(
      [
        PanicTrigger(inst),
        ElectricFencePanicTrigger(inst),
        WaitForTrader(inst),
        // true to walk instead of run
        new ChaseAndAttack(inst, MAX_CHASE_TIME, dstUnitsToWorld(MAX_CHASE_DIST), undefined, undefined, true),
        WhileNode(
          () => ShouldGoHome(inst),
          'ShouldGoHome',
          new DoAction(inst, () => GoHomeAction(inst), 'Go Home', true),
        ),
        new Follow(inst, () => GetLeader(inst), dstUnitsToWorld(5), dstUnitsToWorld(7), dstUnitsToWorld(12)),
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
