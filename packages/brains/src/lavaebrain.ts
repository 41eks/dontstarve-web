import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { AttackWall } from '../../behaviours/src/attackwall';
import { BT, PriorityNode, WhileNode } from '../../behaviours/src/behaviourtree';
import { CreateBufferedAction } from '../../behaviours/src/bufferedaction';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { DoAction } from '../../behaviours/src/doaction';
import { StandStill } from '../../behaviours/src/standstill';
import { luaFunction } from '../../componets/src/luaTrace';
import type { LavaeInstance as Inst } from '../../prefab/src/lavae';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { Brain } from './brain';
import { PanicTrigger } from './braincommon';
import { TheSim } from '../../prefab/src/TheSim';

//Spawned with a purpose.
//If no combat target, go to nearest lava pool and despawn
// Lua 13-15
const ShouldResetFight = luaFunction('ShouldResetFight', (inst: Inst): boolean => inst.reset === true);

// Lua 17-22. GetRandomItem (util.lua 259-278) picks with math.random(#choices), or nothing of none.
const LAVA_TAGS = ['lava'];
const FIND_HOME_DIST = dstUnitsToWorld(50);
const FindHome = luaFunction('FindHome', (inst: Inst): PrefabInstance | undefined => {
  const { x, y, z } = inst.getPosition();
  const lavae_ponds = TheSim.FindEntities(x, y, z, FIND_HOME_DIST, LAVA_TAGS);
  return lavae_ponds[Math.floor(inst.random() * lavae_ponds.length)];
});

// Lua 24-32
const GoHome = luaFunction('GoHome', (inst: Inst) => CreateBufferedAction(inst, FindHome(inst) ?? inst, 'GOHOME'));

/** brains/lavaebrain.lua. */
export class LavaeBrain extends Brain<Inst> {
  /** Lua 34-46. */
  protected override OnStart(): void {
    const { inst } = this;
    const root = new PriorityNode(
      [
        WhileNode(
          () => ShouldResetFight(inst),
          'Reset Fight',
          new DoAction(inst, () => GoHome(inst), 'Go Home', undefined, 10),
        ),
        PanicTrigger(inst),
        new AttackWall(inst),
        new ChaseAndAttack(inst),
        new StandStill(inst),
      ],
      1,
    );

    this.bt = new BT(inst, root);
  }
}
