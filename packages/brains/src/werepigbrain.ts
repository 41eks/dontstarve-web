import { ItemEntity } from '@dontstarve-web/inventory';
import { DoAction } from '../../behaviours/src/doaction';
import { CreateBufferedAction } from '../../behaviours/src/bufferedaction';
import { Brain } from './brain';
import { ElectricFencePanicTrigger, IpecacsyrupPanicTrigger, PanicTrigger } from './braincommon';
import { BT, PriorityNode, WhileNode } from '../../behaviours/src/behaviourtree';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { Wander } from '../../behaviours/src/wander';
import { luaFunction } from '../../componets/src/luaTrace';
import type { PigmanInstance as Inst } from '../../prefab/src/pigman';
import { PIGMAN_CONFIG } from '../../prefab/src/generated/pigman.schema';
import { WORLD_SCALE } from '../../prefab/src/tile';
import { SpringCombatMod } from '../../componets/src/combat';
import { PrefabInstance } from '../../prefab/src/prefabInstance';
import { FindEntity } from '../../behaviours/src/simutil';
const c = PIGMAN_CONFIG.brain['brains/werepigbrain.lua'];
const FINDFOOD_CANT_TAGS = ['INLIMBO', 'outofreach'];
const IsFoodValid = luaFunction('IsFoodValid', (item: ItemEntity, inst: Inst) => {
  return inst.components.eater.CanEat(item) && item.IsOnPassablePoint();
});
const FindFoodAction = luaFunction('FindFoodAction', (inst: Inst) => {
  const target = FindEntity(
    inst,
    c.SEE_FOOD_DIST * WORLD_SCALE,
    item => item instanceof ItemEntity && IsFoodValid(item, inst),
    undefined,
    FINDFOOD_CANT_TAGS,
    inst.components.eater.GetEdibleTags(),
  );
  if (target) {
    return CreateBufferedAction(inst, target, 'EAT');
  }
  return;
});
const TargetIsAggressive = luaFunction('TargetIsAggressive', (inst: Inst) => {
  const target = inst.components.combat.target;
  return (
    target instanceof PrefabInstance &&
    !!target.components.combat &&
    target.components.combat.defaultdamage > 0 &&
    target.components.combat.target === inst
  );
});
export class WerePigBrain extends Brain<Inst> {
  protected override OnStart() {
    OnStart(this);
  }
  protected override OnInitializationComplete() {
    OnInitializationComplete(this);
  }
}
const OnStart = luaFunction('WerePigBrain:OnStart', (self: WerePigBrain) => {
  const inst = self.inst;
  // Lua 37-53
  const root = new PriorityNode(
    [
      WhileNode(
        luaFunction('function@39', () => !inst.sg.hasStateTag('jumping')),
        '<busy state guard>',
        new PriorityNode(
          [
            PanicTrigger(inst),
            ElectricFencePanicTrigger(inst),
            IpecacsyrupPanicTrigger(inst),
            WhileNode(
              luaFunction('function@44', () => !TargetIsAggressive(inst)),
              'SafeToEat',
              new DoAction(
                inst,
                luaFunction('function@45', () => FindFoodAction(inst)),
                'EatMeat',
                true,
              ),
            ),
            new ChaseAndAttack(
              inst,
              SpringCombatMod(c.MAX_CHASE_TIME),
              SpringCombatMod(c.MAX_CHASE_DIST) * WORLD_SCALE,
            ),
            new Wander(
              inst,
              luaFunction('function@48', () => inst.components.knownlocations.GetLocation('home')),
              c.MAX_WANDER_DIST * WORLD_SCALE,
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
const OnInitializationComplete = luaFunction('WerePigBrain:OnInitializationComplete', (self: WerePigBrain) => {
  self.inst.components.knownlocations.RememberLocation('home', self.inst.getPosition(), true);
});
