import { GRASSGEKKO_CONFIG } from '../../prefab/src/generated/grassgekko.schema';
import { WORLD_SCALE } from '../../prefab/src/tile';
import { BT, PriorityNode } from '../../behaviours/src/behaviourtree';
import { RunAway } from '../../behaviours/src/runaway';
import { Wander } from '../../behaviours/src/wander';
import type { BrainInst } from '../../behaviours/src/types';
import { luaFunction } from '../../componets/src/luaTrace';
import { Brain } from './brain';
import { ElectricFencePanicTrigger, PanicTrigger } from './braincommon';

const { brain } = GRASSGEKKO_CONFIG;

/** MAX_WANDER_DIST, in world units. */
const GetWanderDistFn = luaFunction(
  'GetWanderDistFn',
  (_inst: BrainInst): number => brain.wanderDistance * WORLD_SCALE,
);

/**
 * brains/grassgekkobrain.lua, with its distances in world units. The second RunAway passes fix_overhang = NO_TAGS as
 * its seventh argument, which only matters at an ocean edge; no ocean is ported, and the ported RunAway takes no such
 * argument.
 */
export class GrassGekkoBrain extends Brain<BrainInst> {
  protected override OnStart(): void {
    OnStart(this);
  }
}

/** GrassgekkoBrain:OnStart. */
const OnStart = luaFunction('GrassgekkoBrain:OnStart', (self: GrassGekkoBrain): void => {
  const inst = self.inst;
  const root = new PriorityNode(
    [
      PanicTrigger(inst),
      ElectricFencePanicTrigger(inst),
      new RunAway(
        inst,
        'scarytoprey',
        brain.scaryToPrey.see * WORLD_SCALE,
        brain.scaryToPrey.safe * WORLD_SCALE,
        luaFunction('function@39', () => true),
      ),
      new RunAway(inst, 'player', brain.player.see * WORLD_SCALE, brain.player.safe * WORLD_SCALE),
      new Wander(
        inst,
        luaFunction('function@42', () => inst.components.knownlocations?.GetLocation('herd')),
        GetWanderDistFn,
      ),
    ],
    brain.period,
  );
  self.bt = new BT(inst, root);
});
