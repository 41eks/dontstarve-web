import { CHESTER_CONFIG as CONFIG } from '../../prefab/src/generated/chester.schema';
import { BT, PriorityNode } from '../../behaviours/src/behaviourtree';
import { FaceEntity, type FaceEntityInst } from '../../behaviours/src/faceentity';
import { Follow, type FollowTarget } from '../../behaviours/src/follow';
import { Wander } from '../../behaviours/src/wander';
import { Brain } from './brain';
import { ElectricFencePanicTrigger, PanicTrigger } from './braincommon';
import type { BrainEntity, BrainInst } from '../../behaviours/src/types';
import type { KnownLocations } from '../../componets/src/knownlocations';

export interface ChesterBrainInst extends FaceEntityInst {
  getPosition(): ReturnType<FollowTarget['getPosition']>;
  GetCurrentPlatform(): unknown;
  readonly components: BrainInst['components'] & {
    readonly follower: { GetLeader(): FollowTarget | undefined };
    readonly knownlocations: KnownLocations;
    readonly locomotor: NonNullable<BrainInst['components']['locomotor']>;
  };
}

/** chesterbrain.lua:12. */
function GetLeader(inst: ChesterBrainInst): FollowTarget | undefined {
  return inst.components.follower.GetLeader();
}

/** chesterbrain.lua:15. */
function GetFaceTargetFn(inst: ChesterBrainInst): FollowTarget | undefined {
  return GetLeader(inst);
}

/** chesterbrain.lua:19. */
function KeepFaceTargetFn(inst: ChesterBrainInst, target: BrainEntity): boolean {
  return GetLeader(inst) === target;
}

export class ChesterBrain extends Brain<ChesterBrainInst> {
  private readonly unit: number;

  constructor(inst: ChesterBrainInst, unit: number) {
    super(inst);
    this.unit = unit;
  }

  protected override OnStart(): void {
    const inst = this.inst;
    const { brain } = CONFIG;
    const root = new PriorityNode(
      [
        PanicTrigger(inst),
        ElectricFencePanicTrigger(inst),
        new Follow(
          inst,
          () => GetLeader(inst),
          brain.MIN_FOLLOW_DIST * this.unit,
          brain.TARGET_FOLLOW_DIST * this.unit,
          brain.MAX_FOLLOW_DIST * this.unit,
        ),
        new FaceEntity(
          inst,
          () => GetFaceTargetFn(inst),
          (_, target) => KeepFaceTargetFn(inst, target),
        ),
        new Wander(inst, () => inst.components.knownlocations.GetLocation('home'), brain.MAX_WANDER_DIST * this.unit),
      ],
      brain.period,
    );
    this.bt = new BT(inst, root);
  }
}
