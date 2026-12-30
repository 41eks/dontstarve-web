import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { BehaviourNode, FAILED, READY, RUNNING } from './behaviourtree';
import { CreateBufferedAction } from './bufferedaction';
import type { BrainInst } from './types';
import { FindEntity, GetClosestInstWithTag } from './simutil';

// Lua 1
const SEE_DIST = 30;
// Lua 12
const FINDFLOWER_MUST_TAGS = ['pollinator'];
// Lua 35
const FLOWER_TAGS = ['flower'];

/** behaviours/findflower.lua: pick the closest flower nobody else is heading to and go pollinate it. */
export class FindFlower extends BehaviourNode {
  private readonly inst: BrainInst;
  private readonly shouldrun?: boolean;

  // Lua 3-6
  constructor(inst: BrainInst) {
    super('FindFlower');
    this.inst = inst;
  }

  // Lua 8-10
  override DBString(): string {
    return `Go to flower ${this.inst.components.pollinator?.target?.prefab}`;
  }

  // Lua 14-33
  override Visit(): void {
    if (this.status === READY) {
      this.PickTarget();
      if (this.inst.components.pollinator && this.inst.components.pollinator.target) {
        const action = CreateBufferedAction(
          this.inst,
          this.inst.components.pollinator.target,
          'POLLINATE',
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
      const pollinator = this.inst.components.pollinator!;
      if (
        !pollinator.target ||
        !pollinator.CanPollinate(pollinator.target) ||
        FindEntity(
          pollinator.target,
          dstUnitsToWorld(2),
          guy => guy !== this.inst && guy.components.pollinator?.target === pollinator.target,
          FINDFLOWER_MUST_TAGS,
        )
      ) {
        this.status = FAILED;
      }
    }
  }

  // Lua 36-46
  PickTarget(): void {
    const closestFlower = GetClosestInstWithTag(FLOWER_TAGS, this.inst, dstUnitsToWorld(SEE_DIST));
    const pollinator = this.inst.components.pollinator;
    if (
      closestFlower &&
      pollinator &&
      pollinator.CanPollinate(closestFlower) &&
      !FindEntity(
        closestFlower,
        dstUnitsToWorld(2),
        guy => guy.components.pollinator?.target === closestFlower,
        FINDFLOWER_MUST_TAGS,
      )
    ) {
      pollinator.target = closestFlower;
    } else if (pollinator) {
      pollinator.target = undefined;
    }
  }
}
