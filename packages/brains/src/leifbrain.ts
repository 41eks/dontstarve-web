import { BT, PriorityNode } from '../../behaviours/src/behaviourtree';
import { AttackWall } from '../../behaviours/src/attackwall';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { Wander } from '../../behaviours/src/wander';
import type { LeifInstance as Inst } from '../../prefab/src/leif';
import { Brain } from './brain';

/** brains/leifbrain.lua. */
export class LeifBrain extends Brain<Inst> {
  /** Lua 12-22. */
  protected override OnStart(): void {
    const { inst } = this;
    const root = new PriorityNode([new AttackWall(inst), new ChaseAndAttack(inst), new Wander(inst)], 1);

    this.bt = new BT(inst, root);
  }
}
