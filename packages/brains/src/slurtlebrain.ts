import { ItemEntity } from '@dontstarve-web/inventory';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { BT, PriorityNode, WhileNode } from '../../behaviours/src/behaviourtree';
import { CreateBufferedAction } from '../../behaviours/src/bufferedaction';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { DoAction } from '../../behaviours/src/doaction';
import { UseShield } from '../../behaviours/src/useshield';
import { Wander } from '../../behaviours/src/wander';
import { luaFunction } from '../../componets/src/luaTrace';
import { HasDebuff } from '../../prefab/src/debuffs';
import { SLURTLE_CONFIG } from '../../prefab/src/generated/slurtle.schema';
import { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { SlurtleInstance as Inst } from '../../prefab/src/slurtle';
import { BufferedAction } from '../../stategraphs/src/bufferedaction';
import { performPickupAction } from '../../stategraphs/src/pickup';
import { Brain } from './brain';
import { ElectricFencePanicTrigger, PanicTrigger } from './braincommon';
import {
  foodInContainer,
  foodInInventory,
  GoHomeAction,
  randomFood,
  ShouldGoHome,
  StealAction,
} from './slurtlesnailbrain';

/** brains/slurtlebrain.lua. GoHomeAction and ShouldGoHome (Lua 22-34) are the same as slurtlesnailbrain.lua's. */
// Lua 9-16
const CONFIG = SLURTLE_CONFIG.brain;
const AVOID_PROJECTILE_ATTACKS = true;
const HIDE_WHEN_SCARED = true;
const SEE_FOOD_DIST = dstUnitsToWorld(CONFIG.SEE_FOOD_DIST);

// Lua 36
const EATFOOD_CANT_TAGS = ['INLIMBO', 'outofreach'];

// Lua 37-39
const IsFoodValid = luaFunction('IsFoodValid', (item: PrefabInstance, inst: Inst): boolean => {
  const { x, y, z } = item.getPosition();
  return item.GetTimeAlive() >= 8 && inst.world.isAboveGroundAtPoint(x, y, z) && inst.components.eater.CanEat(item);
});

// Lua 40-56
const EatFoodAction = luaFunction('EatFoodAction', (inst: Inst): BufferedAction | undefined => {
  const { inventory, eater } = inst.components;
  if (inst.sg.hasStateTag('busy')) {
    return undefined;
  } else if (inventory !== undefined && eater !== undefined) {
    const target = inventory.FindItem(item => eater.CanEat(item));
    if (target) {
      return CreateBufferedAction(inst, target, 'EAT');
    }
  }

  const target = inst.world.findEntity(
    inst,
    dstUnitsToWorld(30),
    item => item instanceof PrefabInstance && IsFoodValid(item, inst),
    undefined,
    EATFOOD_CANT_TAGS,
  );
  // Only an item can be picked up, so the action on anything else would fail where Lua's does.
  if (target instanceof ItemEntity) {
    return new BufferedAction(
      'PICKUP',
      () => performPickupAction(target, inst),
      () => inst.isValid() && target.isValid(),
      { target, doer: inst, distance: dstUnitsToWorld(1.5) },
    );
  }
  return undefined;
});

// Lua 58-59
const STEALFOOD_CANT_TAGS = ['playerghost', 'fire', 'burnt', 'INLIMBO', 'outofreach', 'slurtle', 'snurtle'];
const STEALFOOD_ONEOF_TAGS = ['_inventory', '_container', 'slurtlepickable'];

// Lua 60-131
const StealFoodAction = luaFunction('StealFoodAction', (inst: Inst): BufferedAction | undefined => {
  if (inst.sg.hasStateTag('busy')) {
    return undefined;
  }
  const ents = inst.TheSim.FindEntities(
    inst.getPosition(),
    SEE_FOOD_DIST,
    undefined,
    STEALFOOD_CANT_TAGS,
    STEALFOOD_ONEOF_TAGS,
  );

  for (const v of ents) {
    if (!HasDebuff(v, 'healingsalve_acidbuff')) {
      //go through inventories and find valid food
      const carried = foodInInventory(inst, v);
      if (carried.length > 0) {
        const itemtosteal = randomFood(inst, carried);
        const { owner } = itemtosteal.components.inventoryitem;
        if (owner instanceof PrefabInstance && !owner.hasTag('slurtle')) {
          return StealAction(inst, itemtosteal);
        }
      }

      //go through containers and find valid food
      const stored = foodInContainer(inst, v);
      if (stored.length > 0) {
        return StealAction(inst, randomFood(inst, stored));
      }

      //go through slurtlepickables and find valid food
      const { pickable } = v.components;
      if (pickable && pickable.caninteractwith && pickable.canbepicked) {
        const { inventory } = inst.components;
        return new BufferedAction(
          'PICK',
          () =>
            pickable.Pick({
              picker: inst,
              giveItem: (itemId, count) => inventory.GiveItem(inst.spawnItem({ itemId, count })),
              giveEntity: entity => inventory.GiveItem(entity),
            }),
          () => inst.isValid() && v.isValid() && pickable.canbepicked,
          { target: v, doer: inst },
        );
      }
    }
  }
  return undefined;
});

export class SlurtleBrain extends Brain<Inst> {
  /** Lua 133-148. */
  protected override OnStart(): void {
    const { inst } = this;
    const root = new PriorityNode(
      [
        new UseShield(
          inst,
          SLURTLE_CONFIG.tuning.SLURTLE_DAMAGE_UNTIL_SHIELD,
          CONFIG.SHIELD_TIME,
          AVOID_PROJECTILE_ATTACKS,
          HIDE_WHEN_SCARED,
        ),
        PanicTrigger(inst),
        ElectricFencePanicTrigger(inst),
        new ChaseAndAttack(inst, CONFIG.MAX_CHASE_TIME, dstUnitsToWorld(CONFIG.MAX_CHASE_DIST)),
        new DoAction(inst, () => EatFoodAction(inst)),
        new DoAction(inst, () => StealFoodAction(inst)),
        WhileNode(
          () => ShouldGoHome(inst),
          'ShouldGoHome',
          new DoAction(inst, () => GoHomeAction(inst), 'Go Home', true),
        ),
        new Wander(inst, () => inst.components.knownlocations.GetLocation('home'), dstUnitsToWorld(40)),
      ],
      0.25,
    );
    this.bt = new BT(inst, root);
  }
}
