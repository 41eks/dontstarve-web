import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { BT, PriorityNode, WhileNode } from '../../behaviours/src/behaviourtree';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { DoAction } from '../../behaviours/src/doaction';
import { RunAway } from '../../behaviours/src/runaway';
import type { BrainEntity } from '../../behaviours/src/types';
import { Wander } from '../../behaviours/src/wander';
import { SpringCombatMod } from '../../componets/src/combat';
import { luaFunction } from '../../componets/src/luaTrace';
import type { BeeInstance as Inst } from '../../prefab/src/bee';
import { BEE_CONFIG as CONFIG } from '../../prefab/src/generated/bee.schema';
import * as beecommon from './beecommon';
import { Brain } from './brain';
import { ElectricFencePanicTrigger, PanicTrigger } from './braincommon';

/** brains/killerbeebrain.lua. */

// Lua 9-13
const { MAX_CHASE_DIST, MAX_CHASE_TIME, RUN_AWAY_DIST, STOP_RUN_AWAY_DIST } = CONFIG.brains.killerbee;

// Lua 15-17
export const GetRunAwayTarget = luaFunction('GetRunAwayTarget', (inst: Inst) => inst.components.combat.target);

/** Lua 19-21 */
export class KillerBeeBrain extends Brain<Inst> {
  /** Lua 23-38 */
  protected override OnStart(): void {
    const inst = this.inst;
    const root = new PriorityNode(
      [
        PanicTrigger(inst),
        ElectricFencePanicTrigger(inst),
        WhileNode(
          () => !inst.components.combat.HasTarget() || !inst.components.combat.InCooldown(),
          'AttackMomentarily',
          new ChaseAndAttack(inst, SpringCombatMod(MAX_CHASE_TIME), dstUnitsToWorld(SpringCombatMod(MAX_CHASE_DIST))),
        ),
        WhileNode(
          () => inst.components.combat.HasTarget() && inst.components.combat.InCooldown(),
          'Dodge',
          new RunAway(
            inst,
            { getfn: () => GetRunAwayTarget(inst) as BrainEntity | undefined },
            dstUnitsToWorld(RUN_AWAY_DIST),
            dstUnitsToWorld(STOP_RUN_AWAY_DIST),
          ),
        ),
        new DoAction(inst, () => beecommon.GoHomeAction(inst), 'go home', true),
        new Wander(
          inst,
          () => inst.components.knownlocations.GetLocation('home'),
          dstUnitsToWorld(beecommon.MAX_WANDER_DIST),
        ),
      ],
      1,
    );

    this.bt = new BT(inst, root);
  }

  /** Lua 40-42 */
  protected override OnInitializationComplete(): void {
    this.inst.components.knownlocations.RememberLocation('home', this.inst.getPosition());
  }
}
