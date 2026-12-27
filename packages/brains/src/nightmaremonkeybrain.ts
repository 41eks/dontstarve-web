import { Brain } from './brain';
import { ElectricFencePanicTrigger, PanicTrigger } from './braincommon';
import { BT, PriorityNode, SequenceNode, ActionNode } from '../../behaviours/src/behaviourtree';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { Wander } from '../../behaviours/src/wander';
import { luaFunction } from '../../componets/src/luaTrace';
import type { MonkeyInstance } from '../../prefab/src/monkey';
import { MONKEY_CONFIG } from '../../prefab/src/generated/monkey.schema';
import { WORLD_SCALE } from '../../prefab/src/tile';
const config = MONKEY_CONFIG.brain['brains/nightmaremonkeybrain.lua'];
const EquipWeapon = luaFunction(
  'EquipWeapon',
  (inst: MonkeyInstance, weapon: import('@dontstarve-web/inventory').ItemEntity) => {
    if (!weapon.components.equippable?.IsEquipped()) {
      inst.components.inventory.Equip(weapon);
    }
  },
);
export class NightmareMonkeyBrain extends Brain<MonkeyInstance> {
  protected override OnStart() {
    OnStart(this);
  }
}
const OnStart = luaFunction('NightmareMonkeyBrain:OnStart', (self: NightmareMonkeyBrain) => {
  const inst = self.inst;
  const root = new PriorityNode(
    [
      PanicTrigger(inst),
      ElectricFencePanicTrigger(inst),
      new SequenceNode([
        new ActionNode(() => EquipWeapon(inst, inst.weaponitems.hitter), 'Equip hitter'),
        new ChaseAndAttack(inst, config.MAX_CHASE_TIME, config.MAX_CHASE_DIST * WORLD_SCALE),
      ]),
      new Wander(inst, () => inst.components.knownlocations.GetLocation('home'), config.MAX_WANDER_DIST * WORLD_SCALE),
    ],
    0.25,
  );
  self.bt = new BT(inst, root);
});
