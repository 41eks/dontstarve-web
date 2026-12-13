import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { MANDRAKE_ACTIVE_CONFIG } from '../../prefab/src/generated/mandrake_active.schema';
import { BT, PriorityNode } from '../../behaviours/src/behaviourtree';
import { FaceEntity, type FaceEntityInst } from '../../behaviours/src/faceentity';
import { Follow, type FollowTarget } from '../../behaviours/src/follow';
import type { BrainEntity, BrainInst } from '../../behaviours/src/types';
import { Wander } from '../../behaviours/src/wander';
import { luaFunction } from '../../componets/src/luaTrace';
import { Brain } from './brain';
import { ElectricFencePanicTrigger, PanicTrigger } from './braincommon';

const { brain } = MANDRAKE_ACTIVE_CONFIG;

/** The mandrake as its brain reads it: its follower and what Follow and FaceEntity ask of it. */
export interface MandrakeBrainInst extends FaceEntityInst {
  getPosition(): ReturnType<FollowTarget['getPosition']>;
  GetCurrentPlatform(): unknown;
  readonly components: BrainInst['components'] & {
    readonly follower?: { GetLeader(): FollowTarget | undefined };
    readonly locomotor: NonNullable<BrainInst['components']['locomotor']>;
  };
}

/** Lua 9-11. */
const GetLeader = luaFunction(
  'GetLeader',
  (inst: MandrakeBrainInst): FollowTarget | undefined =>
    inst.components.follower && inst.components.follower.GetLeader(),
);

/** Lua 13-15. */
const KeepFaceTargetFn = luaFunction(
  'KeepFaceTargetFn',
  (inst: MandrakeBrainInst, target: BrainEntity): boolean => GetLeader(inst) === target,
);

/** brains/mandrakebrain.lua, with MIN / TARGET / MAX_FOLLOW_DIST (Lua 5-7) in world units. */
export class MandrakeBrain extends Brain<MandrakeBrainInst> {
  protected override OnStart(): void {
    OnStart(this);
  }
}

/** Lua 21-32: MandrakeBrain:OnStart. */
const OnStart = luaFunction('MandrakeBrain:OnStart', (self: MandrakeBrain): void => {
  const inst = self.inst;
  const root = new PriorityNode(
    [
      PanicTrigger(inst),
      ElectricFencePanicTrigger(inst),
      new Follow(
        inst,
        () => GetLeader(inst),
        dstUnitsToWorld(brain.follow.min),
        dstUnitsToWorld(brain.follow.target),
        dstUnitsToWorld(brain.follow.max),
      ),
      new FaceEntity(
        inst,
        () => GetLeader(inst),
        (_, target) => KeepFaceTargetFn(inst, target),
      ),
      new Wander(inst),
    ],
    brain.period,
  );
  self.bt = new BT(inst, root);
});
