import { ItemEntity } from '@dontstarve-web/inventory';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { BT, PriorityNode, WhileNode } from '../../behaviours/src/behaviourtree';
import { CreateBufferedAction } from '../../behaviours/src/bufferedaction';
import { DoAction } from '../../behaviours/src/doaction';
import { RunAway, type RunAwayHunterParams } from '../../behaviours/src/runaway';
import { UseShield } from '../../behaviours/src/useshield';
import { Wander } from '../../behaviours/src/wander';
import { Container } from '../../componets/src/container';
import { GetTime } from '../../componets/src/gameTimeScheduler';
import { luaFunction } from '../../componets/src/luaTrace';
import { HasDebuff } from '../../prefab/src/debuffs';
import { SNURTLE_CONFIG } from '../../prefab/src/generated/snurtle.schema';
import { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { SlurtleInstance as Inst } from '../../prefab/src/slurtle';
import { BufferedAction } from '../../stategraphs/src/bufferedaction';
import { performPickupAction } from '../../stategraphs/src/pickup';
import { performStealAction } from '../../stategraphs/src/steal';
import { Brain } from './brain';
import { ElectricFencePanicTrigger, PanicTrigger } from './braincommon';
import { TheSim } from '../../prefab/src/TheSim';
import { FindEntity } from '../../behaviours/src/simutil';

/** brains/slurtlesnailbrain.lua. */
// Lua 10-22. Not ported (Lua 10-14): START_FACE_DIST, KEEP_FACE_DIST, GO_HOME_DIST and MAX_CHASE_*, which nothing reads.
const CONFIG = SNURTLE_CONFIG.brain;
const RUN_AWAY_DIST = dstUnitsToWorld(CONFIG.RUN_AWAY_DIST);
const STOP_RUN_AWAY_DIST = dstUnitsToWorld(CONFIG.STOP_RUN_AWAY_DIST);
const SEE_FOOD_DIST = dstUnitsToWorld(CONFIG.SEE_FOOD_DIST);
const AVOID_PROJECTILE_ATTACKS = true;
const HIDE_WHEN_SCARED = true;

// Lua 29-37, and slurtlebrain.lua 22-30
export const GoHomeAction = luaFunction('GoHomeAction', (inst: Inst): BufferedAction | undefined => {
  const homeseeker = inst.components.homeseeker;
  if (
    homeseeker &&
    homeseeker.home &&
    homeseeker.home.isValid() &&
    (!homeseeker.home.components.burnable || !homeseeker.home.components.burnable.IsBurning())
  ) {
    return CreateBufferedAction(inst, homeseeker.home, 'GOHOME');
  }
  return undefined;
});

// Lua 39-41, and slurtlebrain.lua 32-34
export const ShouldGoHome = luaFunction(
  'ShouldGoHome',
  (inst: Inst): boolean => GetTime() - inst.lastmeal > CONFIG.HUNGER_TOLERANCE,
);

// Lua 43-50
const HUNTER_PARAMS: RunAwayHunterParams = {
  tags: ['character'],
  notags: ['notarget'],
  fn: guy => !(guy instanceof PrefabInstance && HasDebuff(guy, 'healingsalve_acidbuff')),
};
// Lua 51
const EATFOOD_CANT_TAGS = ['INLIMBO', 'outofreach'];

// Lua 53-79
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

  const target = FindEntity(
    inst,
    dstUnitsToWorld(30),
    item => {
      if (!(item instanceof PrefabInstance)) {
        return false;
      }
      const { x, y, z } = item.getPosition();
      return item.GetTimeAlive() >= 8 && inst.world.isAboveGroundAtPoint(x, y, z) && eater.CanEat(item);
    },
    undefined,
    EATFOOD_CANT_TAGS,
  );
  // Only an item can be picked up, so the action on anything else would fail where Lua's does.
  if (target instanceof ItemEntity) {
    return new BufferedAction(
      'PICKUP',
      () => performPickupAction(target, inst),
      () => inst.isValid() && target.isValid(),
      { target, doer: inst },
    );
  }
  return undefined;
});

// Lua 81-82
const STEALFOOD_CANT_TAGS = ['playerghost', 'fire', 'burnt', 'INLIMBO', 'outofreach'];
const STEALFOOD_ONEOF_TAGS = ['player', '_container'];

/** item and item.components.edible and inst.components.eater:CanEat(item) */
const isFood = (inst: Inst, item: unknown): item is ItemEntity =>
  item instanceof ItemEntity && item.components.edible !== undefined && inst.components.eater.CanEat(item);

/** math.random(1, #validfood). */
export const randomFood = (inst: Inst, validfood: readonly ItemEntity[]): ItemEntity =>
  validfood[Math.floor(inst.random() * validfood.length)];

/** What `v`'s worn pack and its own slots hold that the slurtle eats: Lua 90-109, and slurtlebrain.lua 70-89. */
export function foodInInventory(inst: Inst, v: PrefabInstance): ItemEntity[] {
  const inv = 'inventory' in v.components ? v.components.inventory : undefined;
  const { x, y, z } = v.getPosition();
  if (!inv || !inst.world.isAboveGroundAtPoint(x, y, z)) {
    return [];
  }
  const pack = inv.GetEquippedItem('body')?.components.container;
  const held = 'itemslots' in inv ? inv.itemslots.map(slot => slot.getEntity()) : inv.GetItems();
  return [...(pack instanceof Container ? pack.GetAllItems() : []), ...held].filter(item => isFood(inst, item));
}

/** What the container `v` holds that the slurtle eats: Lua 119-128, and slurtlebrain.lua 105-114. */
export function foodInContainer(inst: Inst, v: PrefabInstance): ItemEntity[] {
  const container = 'container' in v.components ? v.components.container : undefined;
  return container instanceof Container
    ? (container.GetAllItems() as unknown[]).filter((item): item is ItemEntity => isFood(inst, item))
    : [];
}

/** Lua 112-115 and 131-134, and slurtlebrain.lua 96-99 and 117-120: an attack that takes one of the food at random, while someone still holds it. */
export function StealAction(inst: Inst, itemtosteal: ItemEntity): BufferedAction {
  return new BufferedAction(
    'STEAL',
    () => performStealAction(inst, itemtosteal, true),
    () => inst.isValid() && itemtosteal.isValid() && itemtosteal.components.inventoryitem.IsHeld(),
    { target: itemtosteal, doer: inst },
  );
}

// Lua 83-145
const StealFoodAction = luaFunction('StealFoodAction', (inst: Inst): BufferedAction | undefined => {
  if (inst.sg.hasStateTag('busy')) {
    return undefined;
  }
  const { x, y, z } = inst.getPosition();
  const ents = TheSim.FindEntities(x, y, z, SEE_FOOD_DIST, undefined, STEALFOOD_CANT_TAGS, STEALFOOD_ONEOF_TAGS);

  for (const v of ents) {
    if (!HasDebuff(v, 'healingsalve_acidbuff')) {
      //go through player inv and find valid food
      const carried = foodInInventory(inst, v);
      if (carried.length > 0) {
        return StealAction(inst, randomFood(inst, carried));
      }

      const stored = foodInContainer(inst, v);
      if (stored.length > 0) {
        return StealAction(inst, randomFood(inst, stored));
      }
    }
  }
  return undefined;
});

export class SlurtleSnailBrain extends Brain<Inst> {
  /** Lua 147-163. */
  protected override OnStart(): void {
    const { inst } = this;
    const root = new PriorityNode(
      [
        new UseShield(
          inst,
          SNURTLE_CONFIG.tuning.SNURTLE_DAMAGE_UNTIL_SHIELD,
          CONFIG.SHIELD_TIME,
          AVOID_PROJECTILE_ATTACKS,
          HIDE_WHEN_SCARED,
        ),
        PanicTrigger(inst),
        ElectricFencePanicTrigger(inst),
        new RunAway(inst, HUNTER_PARAMS, RUN_AWAY_DIST, STOP_RUN_AWAY_DIST),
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
