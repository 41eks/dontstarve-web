import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { BT, PriorityNode } from '../../behaviours/src/behaviourtree';
import { CreateBufferedAction } from '../../behaviours/src/bufferedaction';
import { DoAction } from '../../behaviours/src/doaction';
import { FaceEntity, type FaceEntityInst } from '../../behaviours/src/faceentity';
import { Follow, type FollowTarget } from '../../behaviours/src/follow';
import type { BrainEntity, BrainInst } from '../../behaviours/src/types';
import { Wander } from '../../behaviours/src/wander';
import { luaFunction } from '../../componets/src/luaTrace';
import { GLOMMER_CONFIG as CONFIG } from '../../prefab/src/generated/glommer.schema';
import { Brain } from './brain';
import { ElectricFencePanicTrigger, PanicTrigger } from './braincommon';

/** The entity brains/glommerbrain.lua reads. */
export interface GlommerBrainInst extends FaceEntityInst {
  getPosition(): ReturnType<FollowTarget['getPosition']>;
  GetCurrentPlatform(): unknown;
  /** glommer.lua's inst.ShouldLeaveWorld. */
  readonly ShouldLeaveWorld?: boolean;
  readonly components: BrainInst['components'] & {
    readonly follower: { GetLeader(): FollowTarget | undefined };
    readonly locomotor: NonNullable<BrainInst['components']['locomotor']>;
  };
}
type Inst = GlommerBrainInst;

// Lua 6-10
const MIN_FOLLOW_DIST = dstUnitsToWorld(CONFIG.brain.follow.min);
const MAX_FOLLOW_DIST = dstUnitsToWorld(CONFIG.brain.follow.max);
const TARGET_FOLLOW_DIST = dstUnitsToWorld(CONFIG.brain.follow.target);

const MAX_WANDER_DIST = dstUnitsToWorld(CONFIG.brain.wanderDistance);

/** Lua 12-14. glommer.lua always adds the follower. */
export const GetLeader = luaFunction('GetLeader', (inst: Inst): FollowTarget | undefined =>
  inst.components.follower.GetLeader(),
);

/** Lua 16-18. */
export const GetFaceTargetFn = luaFunction('GetFaceTargetFn', (inst: Inst): FollowTarget | undefined =>
  GetLeader(inst),
);

/** Lua 20-22. */
export const KeepFaceTargetFn = luaFunction(
  'KeepFaceTargetFn',
  (inst: Inst, target: BrainEntity): boolean => GetLeader(inst) === target,
);

/** Lua 24-28. */
export const GetFollowPos = luaFunction('GetFollowPos', (inst: Inst) => {
  const leader = GetLeader(inst);
  return leader !== undefined ? leader.getPosition() : inst.getPosition();
});

/** Lua 30-34. */
export const WanderOff = luaFunction('WanderOff', (inst: Inst) => {
  if (inst.ShouldLeaveWorld) {
    return CreateBufferedAction(inst, undefined, 'GOHOME');
  }
  return undefined;
});

/** brains/glommerbrain.lua `GlommerBrain`. */
export class GlommerBrain extends Brain<Inst> {
  // Lua 40-52
  protected override OnStart(): void {
    const { inst } = this;
    const root = new PriorityNode(
      [
        PanicTrigger(inst),
        ElectricFencePanicTrigger(inst),
        new DoAction(inst, () => WanderOff(inst)),
        new Follow(inst, () => GetLeader(inst), MIN_FOLLOW_DIST, TARGET_FOLLOW_DIST, MAX_FOLLOW_DIST),
        new FaceEntity(
          inst,
          () => GetFaceTargetFn(inst),
          (_, target) => KeepFaceTargetFn(inst, target),
        ),
        new Wander(inst, () => GetFollowPos(inst), MAX_WANDER_DIST),
      ],
      CONFIG.brain.period,
    );
    this.bt = new BT(inst, root);
  }
}
