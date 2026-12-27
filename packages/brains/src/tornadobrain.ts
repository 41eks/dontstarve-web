import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { Vector3 } from 'three';
import { BT, PriorityNode } from '../../behaviours/src/behaviourtree';
import { Leash } from '../../behaviours/src/leash';
import { Wander } from '../../behaviours/src/wander';
import type { TornadoInstance as Inst } from '../../prefab/src/tornado';
import { Brain } from './brain';

// Lua 8-14
const wanderTimes = {
  minwalktime: 0.25,
  randwalktime: 0.25,
  minwaittime: 0.25,
  randwaittime: 0.25,
};

/** brains/tornadobrain.lua. */
export class TornadoBrain extends Brain<Inst> {
  /** Lua 16-24. */
  protected override OnStart(): void {
    const { inst } = this;
    /** Lua 19 and 20: function() return self.inst.components.knownlocations:GetLocation("target") end */
    const target = (): Vector3 | undefined => {
      const location = inst.components.knownlocations.GetLocation('target');
      return location && new Vector3(location.x, location.y, location.z);
    };
    const root = new PriorityNode(
      [
        new Leash(inst, target, dstUnitsToWorld(3), dstUnitsToWorld(1), true),
        new Wander(inst, target, dstUnitsToWorld(2), wanderTimes),
      ],
      0.25,
    );
    this.bt = new BT(inst, root);
  }
}
