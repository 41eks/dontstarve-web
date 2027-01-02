import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { AttackWall } from '../../behaviours/src/attackwall';
import { BT, IfNode, PriorityNode, SequenceNode } from '../../behaviours/src/behaviourtree';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { FaceEntity } from '../../behaviours/src/faceentity';
import { RunAway } from '../../behaviours/src/runaway';
import type { BrainEntity } from '../../behaviours/src/types';
import { Wander } from '../../behaviours/src/wander';
import { luaFunction } from '../../componets/src/luaTrace';
import { LIGHTNINGGOAT_CONFIG as CONFIG } from '../../prefab/src/generated/lightninggoat.schema';
import type { LightningGoatInstance as Inst } from '../../prefab/src/lightninggoat';
import { FindClosestPlayerToInst } from '../../prefab/src/simutil';
import { TheWorld } from '../../prefab/src/TheWorld';
import { Brain } from './brain';
import { PanicTrigger } from './braincommon';

// Lua 12-21
const {
  WANDER_DIST_DAY,
  WANDER_DIST_NIGHT,
  MAX_CHASE_TIME,
  RUN_AWAY_DIST,
  STOP_RUN_AWAY_DIST,
  START_FACE_DIST,
  KEEP_FACE_DIST,
} = CONFIG.brainConstants;

const HUNTER_PARAMS = { tags: ['character'], notags: ['notarget'] } as const;

// Lua 25-30. Not ported (Lua 26): BrainCommon.ShouldSeekSalt, always false without a salt lick, which is not ported.
const GetFaceTargetFn = luaFunction('GetFaceTargetFn', (inst: Inst): BrainEntity | undefined => {
  const target = FindClosestPlayerToInst(inst, dstUnitsToWorld(START_FACE_DIST), true);
  return target !== undefined && !target.hasTag('notarget') ? (target as unknown as BrainEntity) : undefined;
});

// Lua 32-36. Not ported (Lua 33): BrainCommon.ShouldSeekSalt.
const KeepFaceTargetFn = luaFunction(
  'KeepFaceTargetFn',
  (inst: Inst, target: BrainEntity): boolean =>
    !target.hasTag('notarget') && inst.IsNear(target as never, dstUnitsToWorld(KEEP_FACE_DIST)),
);

// Lua 38-40
const GetWanderDistFn = luaFunction('GetWanderDistFn', (_inst: Inst): number =>
  dstUnitsToWorld(TheWorld.state.isday.value ? WANDER_DIST_DAY : WANDER_DIST_NIGHT),
);

/** brains/lightninggoatbrain.lua. */
export class LightningGoatBrain extends Brain<Inst> {
  /** Lua 46-65. */
  protected override OnStart(): void {
    const { inst } = this;
    const faceTarget = () => GetFaceTargetFn(inst);
    const keepFacing = (_: unknown, target: BrainEntity) => KeepFaceTargetFn(inst, target);
    const root = new PriorityNode(
      [
        PanicTrigger(inst),
        IfNode(() => inst.components.combat.target !== undefined, 'hastarget', new AttackWall(inst)),
        new ChaseAndAttack(inst, MAX_CHASE_TIME),
        new SequenceNode([
          new FaceEntity(inst, faceTarget, keepFacing, 0.25),
          new RunAway(inst, HUNTER_PARAMS, dstUnitsToWorld(RUN_AWAY_DIST), dstUnitsToWorld(STOP_RUN_AWAY_DIST)),
        ]),
        new FaceEntity(inst, faceTarget, keepFacing),
        // Not ported (Lua 60): BrainCommon.AnchorToSaltlick(self.inst); salt licks are not ported.
        new Wander(
          inst,
          () => inst.components.knownlocations.GetLocation('herd'),
          () => GetWanderDistFn(inst),
        ),
      ],
      0.25,
    );

    this.bt = new BT(inst, root);
  }

  /** Lua 67-69. */
  protected override OnInitializationComplete(): void {
    this.inst.components.knownlocations.RememberLocation('spawnpoint', this.inst.getPosition());
  }
}
