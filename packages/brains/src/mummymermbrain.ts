import { GetTime } from '@dontstarve-web/signals';
import { WORLD_SCALE } from '@dontstarve-web/animation/units';
import { BT, PriorityNode, WhileNode } from '../../behaviours/src/behaviourtree';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { Wander } from '../../behaviours/src/wander';
import { luaFunction } from '../../componets/src/luaTrace';
import { MERM_CONFIG } from '../../prefab/src/generated/merm.schema';
import type { MermInstance as Inst } from '../../prefab/src/merm';
import { Brain } from './brain';

/** brains/mummymermbrain.lua: the brain of a merm that is a mummy. */
const { MAX_WANDER_DIST, MAX_CHASE_TIME, MAX_CHASE_DIST, WANDER_TIMES } = MERM_CONFIG.mummybrain;

export class MummyMermBrain extends Brain<Inst> {
  protected override OnStart(): void {
    OnStart(this);
  }

  // Lua 51-53
  protected override OnInitializationComplete(): void {
    this.inst.components.knownlocations.RememberLocation('home', this.inst.getPosition(), true);
  }
}

// Lua 22-49
const OnStart = luaFunction('MummyMermBrain:OnStart', (self: MummyMermBrain): void => {
  const inst = self.inst;
  const root = new PriorityNode(
    [
      WhileNode(
        () => !inst.sg.hasStateTag('jumping'),
        '<busy state guard>',
        new PriorityNode(
          [
            WhileNode(
              () => {
                const target = inst.components.combat.target;
                if (target === undefined || inst.sg.hasStateTag('running')) {
                  return false;
                }
                const t = inst.sg.statemem.hn_walk_t0 as number | undefined;
                return t === undefined || t + 3 >= GetTime();
              },
              'walking',
              new ChaseAndAttack(inst, MAX_CHASE_TIME, MAX_CHASE_DIST * WORLD_SCALE, undefined, undefined, true),
            ),
            WhileNode(
              () => !inst.components.combat.InCooldown(),
              'running',
              new ChaseAndAttack(inst, MAX_CHASE_TIME, MAX_CHASE_DIST * WORLD_SCALE),
            ),
            new Wander(
              inst,
              () => inst.components.knownlocations.GetLocation('home'),
              MAX_WANDER_DIST * WORLD_SCALE,
              WANDER_TIMES,
            ),
          ],
          0.5,
        ),
      ),
    ],
    0.5,
  );

  self.bt = new BT(inst, root);
});
