import { GRASSGEKKO_CONFIG } from '../../prefab/src/generated/grassgekko.schema';
import type { GrassGekkoInstance } from '../../prefab/src/grassgekko';
import { WORLD_SCALE } from '../../prefab/src/tile';
import { BT, PriorityNode } from '../../behaviours/src/behaviourtree';
import { RunAway, type RunAwayHunterParams } from '../../behaviours/src/runaway';
import { Wander } from '../../behaviours/src/wander';
import type { BrainEntity, BrainInst } from '../../behaviours/src/types';
import { luaFunction } from '../../componets/src/luaTrace';
import { Brain } from './brain';
import { ElectricFencePanicTrigger, PanicTrigger } from './braincommon';

const { brain } = GRASSGEKKO_CONFIG;

/** MAX_WANDER_DIST, in world units. */
const GetWanderDistFn = luaFunction(
  'GetWanderDistFn',
  (_inst: BrainInst): number => brain.wanderDistance * WORLD_SCALE,
);

/** Lua 25-31. FindClosestPlayer(x, y, z), as the gekko's own GetNearestPlayer looks: alive or not, at any distance. */
const RUNAWAY_FROM_PLAYER_PARAMS: RunAwayHunterParams = {
  getfn: luaFunction(
    'function@28',
    (inst: BrainInst) => (inst as unknown as GrassGekkoInstance).GetNearestPlayer() as BrainEntity | undefined,
  ),
};

/** brains/grassgekkobrain.lua, with its distances in world units. */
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
      new RunAway(inst, 'scarytoprey', brain.scaryToPrey.see * WORLD_SCALE, brain.scaryToPrey.safe * WORLD_SCALE),
      new RunAway(inst, RUNAWAY_FROM_PLAYER_PARAMS, brain.player.see * WORLD_SCALE, brain.player.safe * WORLD_SCALE),
      new Wander(
        inst,
        luaFunction('function@47', () => inst.components.knownlocations?.GetLocation('herd')),
        GetWanderDistFn,
      ),
    ],
    brain.period,
  );
  self.bt = new BT(inst, root);
});
