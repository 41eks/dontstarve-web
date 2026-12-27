import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { BT, PriorityNode } from '../../behaviours/src/behaviourtree';
import { FaceEntity, type FaceEntityInst } from '../../behaviours/src/faceentity';
import { FindFarmPlant } from '../../behaviours/src/findfarmplant';
import { Follow, type FollowTarget } from '../../behaviours/src/follow';
import type { BrainEntity, BrainInst } from '../../behaviours/src/types';
import { Wander } from '../../behaviours/src/wander';
import { luaFunction } from '../../componets/src/luaTrace';
import { FRIENDLYFRUITFLY_CONFIG as CONFIG } from '../../prefab/src/generated/friendlyfruitfly.schema';
import { Brain } from './brain';
import { ElectricFencePanicTrigger, PanicTrigger } from './braincommon';

export interface FriendlyFruitFlyBrainInst extends FaceEntityInst {
  getPosition(): ReturnType<FollowTarget['getPosition']>;
  GetCurrentPlatform(): unknown;
  readonly components: BrainInst['components'] & {
    readonly follower: { GetLeader(): FollowTarget | undefined };
    readonly locomotor: NonNullable<BrainInst['components']['locomotor']>;
  };
}

// Lua 7-11
const MIN_FOLLOW_DIST = dstUnitsToWorld(CONFIG.brain.follow.min);
const MAX_FOLLOW_DIST = dstUnitsToWorld(CONFIG.brain.follow.max);
const TARGET_FOLLOW_DIST = dstUnitsToWorld(CONFIG.brain.follow.target);

const MAX_WANDER_DIST = dstUnitsToWorld(CONFIG.brain.wanderDistance);

// Lua 13-15
const GetLeader = luaFunction('GetLeader', (inst: FriendlyFruitFlyBrainInst): FollowTarget | undefined =>
  inst.components.follower.GetLeader(),
);

// Lua 17-19
const GetFaceTargetFn = luaFunction('GetFaceTargetFn', (inst: FriendlyFruitFlyBrainInst): FollowTarget | undefined =>
  GetLeader(inst),
);

// Lua 21-23
const KeepFaceTargetFn = luaFunction(
  'KeepFaceTargetFn',
  (inst: FriendlyFruitFlyBrainInst, target: BrainEntity): boolean => GetLeader(inst) === target,
);

// Lua 25-29
const GetFollowPos = luaFunction('GetFollowPos', (inst: FriendlyFruitFlyBrainInst) => {
  const leader = GetLeader(inst);
  return leader !== undefined ? leader.getPosition() : inst.getPosition();
});

/** brains/friendlyfruitflybrain.lua */
export class FriendlyFruitFlyBrain extends Brain<FriendlyFruitFlyBrainInst> {
  // Lua 35-49
  protected override OnStart(): void {
    const { inst } = this;
    const root = new PriorityNode(
      [
        PanicTrigger(inst),
        ElectricFencePanicTrigger(inst),
        new FindFarmPlant(inst, 'INTERACT_WITH', true, () => GetFollowPos(inst)),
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
