import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { RABBIT_CONFIG } from '../../prefab/src/generated/rabbit.schema';
import { BT, EventNode, PriorityNode, WhileNode } from '../../behaviours/src/behaviourtree';
import { Brain } from './brain';
import { ElectricFencePanicTrigger, PanicTrigger } from './braincommon';
import { DoAction } from '../../behaviours/src/doaction';
import { RunAway } from '../../behaviours/src/runaway';
import { Wander } from '../../behaviours/src/wander';
import { CreateBufferedAction } from '../../behaviours/src/bufferedaction';
import type { BrainEntity, BrainInst } from '../../behaviours/src/types';
import { FindEntity } from '../../behaviours/src/simutil';

const { brain } = RABBIT_CONFIG;

export interface RabbitBrainInst extends BrainInst {
  readonly sg?: { hasStateTag(tag: string): boolean };
  /** homeseeker.home: spawner.lua's TakeOwnership gives one to a rabbithole's rabbit, which is not ported. */
  readonly home: BrainEntity | undefined;
  readonly world: BrainInst['world'] & { readonly isSpring: boolean };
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
  const target = FindEntity(
    inst,
    brain.bait.see * unit,
    item =>
      !!inst.components.eater?.CanEat(item) &&
      item.components.bait !== undefined &&
      !item.hasTag('planted') &&
      (item as PrefabInstance).IsOnPassablePoint() &&
      inst.isOnSamePlatform(item),
    undefined,
    brain.bait.notags,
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

/**
 * brains/rabbitbrain.lua. The second RunAway's runhome argument only matters with a homeseeker home (runaway.lua
 * ShouldGoHome), which the unported rabbithole would give; the port's RunAway has no runhome parameter.
 */
export class RabbitBrain extends Brain<RabbitBrainInst> {
  private readonly unit: number;
  constructor(inst: RabbitBrainInst, unit = 1) {
    super(inst);
    this.unit = unit;
  }
  protected override OnStart(): void {
    const inst = this.inst,
      unit = this.unit;
    const gohome = () => GoHomeAction(inst, unit);
    this.bt = new BT(
      inst,
      new PriorityNode(
        [
          PanicTrigger(inst),
          ElectricFencePanicTrigger(inst),
          new RunAway(inst, brain.hunter, brain.nearHunter.see * unit, brain.nearHunter.safe * unit),
          new RunAway(inst, brain.hunter, brain.farHunter.see * unit, brain.farHunter.safe * unit),
          new EventNode(inst, 'gohome', new DoAction(inst, gohome, 'go home', true)),
          WhileNode(() => !inst.world.isDay, 'IsNight', new DoAction(inst, gohome, 'go home', true)),
          WhileNode(() => inst.world.isSpring, 'IsSpring', new DoAction(inst, gohome, 'go home', true)),
          new DoAction(inst, () => EatFoodAction(inst, unit)),
          new Wander(inst, () => inst.components.knownlocations?.GetLocation('home'), brain.wanderDistance * unit),
        ],
        brain.period,
      ),
    );
  }
}
