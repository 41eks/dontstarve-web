import { BT, EventNode, PriorityNode, WhileNode } from './behaviourtree';
import { Brain } from './brain';
import { ElectricFencePanicTrigger, PanicTrigger } from './braincommon';
import { DoAction } from './behaviours/doaction';
import { RunAway, type RunAwayHunterParams } from './behaviours/runaway';
import { Wander } from './behaviours/wander';
import { CreateBufferedAction } from './bufferedaction';
import type { BrainEntity, BrainInst } from './types';

const STOP_RUN_DIST = 10;
const SEE_PLAYER_DIST = 5;
const AVOID_PLAYER_DIST = 3;
const AVOID_PLAYER_STOP = 6;
const SEE_BAIT_DIST = 20;
const MAX_WANDER_DIST = 20;
const FINDFOOD_CANT_TAGS = ['INLIMBO', 'outofreach'];

export interface RabbitBrainInst extends BrainInst {
  readonly sg?: { hasStateTag(tag: string): boolean };
  /** homeseeker.home: spawner.lua's TakeOwnership gives one to a rabbithole's rabbit, which is not ported. */
  readonly home: BrainEntity | undefined;
  readonly world: BrainInst['world'] & { readonly isSpring: boolean };
  /** item:IsOnPassablePoint(). */
  isOnPassablePoint(item: BrainEntity): boolean;
  /** item:GetCurrentPlatform() == inst:GetCurrentPlatform(). */
  isOnSamePlatform(item: BrainEntity): boolean;
}

/** GoHomeAction */
function GoHomeAction(inst: RabbitBrainInst, unit: number) {
  const home = inst.home;
  if (home?.isValid() && inst.sg?.hasStateTag('trapped') === false) {
    return CreateBufferedAction(inst, home, 'GOHOME', undefined, unit);
  }
  return undefined;
}

/** EatFoodAction */
function EatFoodAction(inst: RabbitBrainInst, unit: number) {
  const target = inst.world.findEntity(
    inst,
    SEE_BAIT_DIST * unit,
    item =>
      !!inst.components.eater?.CanEat(item) &&
      item.components.bait !== undefined &&
      !item.hasTag('planted') &&
      inst.isOnPassablePoint(item) &&
      inst.isOnSamePlatform(item),
    undefined,
    FINDFOOD_CANT_TAGS,
  );
  if (target) {
    return CreateBufferedAction(
      inst,
      target,
      'EAT',
      undefined,
      undefined,
      () => target.components.inventoryitem?.owner == null,
    );
  }
  return undefined;
}

const HunterParams: RunAwayHunterParams = {
  tags: ['scarytoprey'],
  notags: ['INLIMBO', 'NOCLICK', 'rabbitdisguise'],
};

/**
 * brains/rabbitbrain.lua. The second RunAway's runhome argument only matters with a homeseeker home (runaway.lua
 * ShouldGoHome), which the unported rabbithole would give; the port's RunAway has no runhome parameter.
 */
export class RabbitBrain extends Brain {
  private readonly rabbit: RabbitBrainInst;
  private readonly unit: number;
  constructor(inst: RabbitBrainInst, unit = 1) {
    super(inst);
    this.rabbit = inst;
    this.unit = unit;
  }
  protected override OnStart(): void {
    const inst = this.rabbit,
      unit = this.unit;
    const gohome = () => GoHomeAction(inst, unit);
    this.bt = new BT(
      inst,
      new PriorityNode(
        [
          PanicTrigger(inst),
          ElectricFencePanicTrigger(inst),
          new RunAway(inst, HunterParams, AVOID_PLAYER_DIST * unit, AVOID_PLAYER_STOP * unit),
          new RunAway(inst, HunterParams, SEE_PLAYER_DIST * unit, STOP_RUN_DIST * unit),
          new EventNode(inst, 'gohome', new DoAction(inst, gohome, 'go home', true)),
          WhileNode(() => !inst.world.isDay, 'IsNight', new DoAction(inst, gohome, 'go home', true)),
          WhileNode(() => inst.world.isSpring, 'IsSpring', new DoAction(inst, gohome, 'go home', true)),
          new DoAction(inst, () => EatFoodAction(inst, unit)),
          new Wander(inst, () => inst.components.knownlocations?.GetLocation('home'), MAX_WANDER_DIST * unit),
        ],
        0.25,
      ),
    );
  }
}
