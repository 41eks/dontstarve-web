import { ActionNode, BT, EventNode, IfNode, PriorityNode, WhileNode } from '../../behaviours/src/behaviourtree';
import type { BrainInst } from '../../behaviours/src/types';
import { Brain } from './brain';
import { FindEntity } from '../../behaviours/src/simutil';

/** The bird as birdbrain.lua reads it. */
export interface BirdBrainInst extends BrainInst {
  readonly sg?: { hasStateTag(tag: string): boolean };
  /** inst.flyawaydistance, in source units. */
  readonly flyawaydistance: number;
  readonly world: BrainInst['world'] & { readonly isNight: boolean; readonly isLunarHailing: boolean };
  readonly components: BrainInst['components'] & { burnable?: { IsBurning(): boolean } };
}

// SHOULDFLYAWAY_MUST_TAGS is used as FindEntity's cant tags and SHOULDFLYAWAY_CANT_TAGS as its oneof tags.
const SHOULDFLYAWAY_MUST_TAGS = ['notarget', 'INLIMBO'];
const SHOULDFLYAWAY_CANT_TAGS = ['player', 'monster', 'scarytoprey'];

function ShouldFlyAway(inst: BirdBrainInst, unit: number): boolean {
  const sg = inst.sg;
  const health = inst.components.health;
  return (
    !(sg?.hasStateTag('sleeping') || sg?.hasStateTag('busy') || sg?.hasStateTag('flight')) &&
    (inst.world.isNight ||
      inst.world.isLunarHailing ||
      (health?.takingfiredamage === true && !inst.components.burnable?.IsBurning()) ||
      FindEntity(
        inst,
        inst.flyawaydistance * unit,
        undefined,
        undefined,
        SHOULDFLYAWAY_MUST_TAGS,
        SHOULDFLYAWAY_CANT_TAGS,
      ) !== undefined)
  );
}

function FlyAway(inst: BirdBrainInst): void {
  inst.PushEvent('flyaway');
}

/** brains/birdbrain.lua. The lunar_aligned bird's mutated behaviour is not part of this tree. */
export class BirdBrain extends Brain<BirdBrainInst> {
  private readonly unit: number;
  constructor(inst: BirdBrainInst, unit = 1) {
    super(inst);
    this.unit = unit;
  }
  protected override OnStart(): void {
    const inst = this.inst;
    const fly_away_fn = () => FlyAway(inst);
    const root = new PriorityNode(
      [
        WhileNode(() => inst.components.hauntable?.panic === true, 'PanicHaunted', new ActionNode(fly_away_fn)),
        IfNode(() => ShouldFlyAway(inst, this.unit), 'Threat Near', new ActionNode(fly_away_fn)),
        new EventNode(inst, 'threatnear', new ActionNode(fly_away_fn)),
        new EventNode(inst, 'gohome', new ActionNode(fly_away_fn)),
      ],
      0.25,
    );
    this.bt = new BT(inst, root);
  }
}
