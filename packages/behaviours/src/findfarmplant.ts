import { luaFunction } from '../../componets/src/luaTrace';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { BehaviourNode, FAILED, READY, RUNNING, SUCCESS } from './behaviourtree';
import { CreateBufferedAction } from './bufferedaction';
import type { BrainEntity, BrainInst, Vec3 } from './types';
import { FindEntity } from './simutil';

// Lua 1
const SEE_DIST = dstUnitsToWorld(20);

// Lua 3
const genericfollowposfn = (inst: BrainInst): Vec3 => inst.getPosition();

// Lua 49-50
const FARMPLANT_MUSTTAGS = ['farmplantstress'];
const FARMPLANT_NOTAGS = ['farm_plant_killjoy'];

/** Lua 14-18 */
const IsNearFollowPos = luaFunction('IsNearFollowPos', (self: FindFarmPlant, plant: BrainEntity): boolean => {
  // Lua 15
  const followpos = self.getfollowposfn(self.inst);
  // Lua 16
  const plantpos = plant.getPosition();
  // Lua 17: both are on the ground.
  const dx = followpos.x - plantpos.x;
  const dz = followpos.z - plantpos.z;
  return dx * dx + dz * dz < SEE_DIST * SEE_DIST;
});

/** plant.components.growable == nil or plant.components.growable:GetCurrentStageData().tendable */
const IsStageTendable = ({ components: { growable } }: BrainEntity): boolean =>
  growable === undefined || !!growable.GetCurrentStageData()?.tendable;

/** behaviours/findfarmplant.lua: go to a farm plant whose happiness stressor is as wanted and act on it. */
export class FindFarmPlant extends BehaviourNode {
  readonly inst: BrainInst;
  readonly getfollowposfn: (inst: BrainInst) => Vec3;
  private readonly wantsstressed: boolean;
  private readonly action: 'INTERACT_WITH' | 'ATTACKPLANT';
  private readonly validplantfn?: (inst: BrainInst, plant: BrainEntity) => boolean;
  private readonly shouldrun?: boolean;

  // Lua 5-12
  constructor(
    inst: BrainInst,
    action: 'INTERACT_WITH' | 'ATTACKPLANT',
    wantsstressed?: boolean,
    getfollowposfn?: (inst: BrainInst) => Vec3,
    validplantfn?: (inst: BrainInst, plant: BrainEntity) => boolean,
  ) {
    super('FindFarmPlant');
    this.inst = inst;
    this.wantsstressed = wantsstressed || false;
    this.action = action;
    this.getfollowposfn = getfollowposfn || genericfollowposfn;
    this.validplantfn = validplantfn;
  }

  // Lua 20-22
  override DBString(): string {
    return `Go to farmplant ${this.inst.planttarget?.prefab}`;
  }

  // Lua 24-47
  override Visit(): void {
    if (this.status === READY) {
      this.PickTarget();
      if (this.inst.planttarget) {
        const action = CreateBufferedAction(
          this.inst,
          this.inst.planttarget,
          this.action,
          undefined,
          dstUnitsToWorld(0.1),
        );
        this.inst.components.locomotor!.PushAction(action, this.shouldrun);
        this.status = RUNNING;
      } else {
        this.status = FAILED;
      }
    }
    if (this.status === RUNNING) {
      const plant = this.inst.planttarget;
      if (
        !plant ||
        !plant.isValid() ||
        !IsNearFollowPos(this, plant) ||
        !(this.validplantfn === undefined || this.validplantfn(this.inst, plant)) ||
        !IsStageTendable(plant)
      ) {
        this.inst.planttarget = undefined;
        this.status = FAILED;
        //we don't need to test for the component, since we won't ever set clostest plant to anything that lacks that component
      } else if (plant.components.farmplantstress!.stressors.happiness !== this.wantsstressed) {
        this.inst.planttarget = undefined;
        this.status = SUCCESS;
      }
    }
  }

  // Lua 51-58
  PickTarget(): void {
    this.inst.planttarget = FindEntity(
      this.inst,
      SEE_DIST,
      plant => {
        if (
          IsNearFollowPos(this, plant) &&
          (this.validplantfn === undefined || this.validplantfn(this.inst, plant)) &&
          IsStageTendable(plant)
        ) {
          return (
            plant.components.farmplantstress !== undefined &&
            plant.components.farmplantstress.stressors.happiness === this.wantsstressed
          );
        }
        return false;
      },
      FARMPLANT_MUSTTAGS,
      FARMPLANT_NOTAGS,
    );
  }
}
