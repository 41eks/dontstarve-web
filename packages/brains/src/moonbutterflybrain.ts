import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { BT, PriorityNode } from '../../behaviours/src/behaviourtree';
import { Brain } from './brain';
import { ElectricFencePanicTrigger, PanicTrigger } from './braincommon';
import { RunAway } from '../../behaviours/src/runaway';
import { Wander } from '../../behaviours/src/wander';
import { RUN_AWAY_PARAMS } from './butterflybrain';
import type { BrainInst } from '../../behaviours/src/types';

const RUN_AWAY_DIST = 5;
const STOP_RUN_AWAY_DIST = 10;
const MAX_WANDER_DIST = 20;

const GetHomePos = (inst: BrainInst) => inst.components.knownlocations?.GetLocation('home');

/** brains/moonbutterflybrain.lua */
export class MoonButterflyBrain extends Brain {
  protected override OnStart(): void {
    const inst = this.inst;
    const root = new PriorityNode(
      [
        PanicTrigger(inst),
        ElectricFencePanicTrigger(inst),
        new RunAway(inst, RUN_AWAY_PARAMS, dstUnitsToWorld(RUN_AWAY_DIST), dstUnitsToWorld(STOP_RUN_AWAY_DIST)),
        new Wander(inst, GetHomePos, dstUnitsToWorld(MAX_WANDER_DIST)),
      ],
      1,
    );
    this.bt = new BT(inst, root);
  }

  protected override OnInitializationComplete(): void {
    this.inst.components.knownlocations?.RememberLocation('home', this.inst.getPosition(), true);
  }
}
