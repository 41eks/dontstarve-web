import { ItemEntity } from '@dontstarve-web/inventory';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { Vector3 } from 'three';
import { BT, PriorityNode, WhileNode } from '../../behaviours/src/behaviourtree';
import { CreateBufferedAction } from '../../behaviours/src/bufferedaction';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { DoAction } from '../../behaviours/src/doaction';
import { Leash } from '../../behaviours/src/leash';
import { StandStill } from '../../behaviours/src/standstill';
import { Wander } from '../../behaviours/src/wander';
import { GetTime } from '../../componets/src/gameTimeScheduler';
import { luaFunction } from '../../componets/src/luaTrace';
import { WORM_CONFIG } from '../../prefab/src/generated/worm.schema';
import type { WormInstance as Inst } from '../../prefab/src/worm';
import { BufferedAction } from '../../stategraphs/src/bufferedaction';
import { performPickupAction } from '../../stategraphs/src/pickup';
import { Brain } from './brain';
import { ElectricFencePanicTrigger, PanicTrigger } from './braincommon';

/** brains/wormbrain.lua. Not ported (Lua 11-16): LayInWait, which nothing calls. */
const { tuning } = WORM_CONFIG;

/** knownlocations:GetLocation("home"). */
const GetHome = (inst: Inst): Vector3 | undefined => {
  const home = inst.components.knownlocations.GetLocation('home');
  return home && new Vector3(home.x, home.y, home.z);
};

// Lua 18-29
const GoHomeAction = luaFunction('GoHomeAction', (inst: Inst): BufferedAction | undefined => {
  if (inst.components.combat.HasTarget() || GetTime() - inst.lastluretime < tuning.WORM_LURE_COOLDOWN) {
    return undefined;
  }

  const homePos = GetHome(inst);
  if (homePos !== undefined) {
    const ba = CreateBufferedAction(inst, undefined, 'WALKTO', homePos, dstUnitsToWorld(5));
    ba.addSuccessAction(() => inst.PushEvent('dolure'));
    return ba;
  }
  return undefined;
});

// Lua 31-40
const EAT_CANT_TAGS = ['INLIMBO', 'outofreach'];
const EAT_ONEOF_TAGS = [
  'edible_GENERIC',
  'edible_VEGGIE',
  'edible_INSECT',
  'edible_SEEDS',
  'edible_MEAT',
  'pickable',
  'harvestable',
];

// Lua 41-91
const EatFoodAction = luaFunction('EatFoodAction', (inst: Inst): BufferedAction | undefined => {
  const { inventory, eater } = inst.components;
  const sinceeating = eater.TimeSinceLastEating();
  if (inst.sg.hasStateTag('busy') || (sinceeating !== undefined && sinceeating < tuning.WORM_EATING_COOLDOWN)) {
    return undefined;
  }
  const target = inventory.FindItem(item => eater.CanEat(item));
  if (target !== undefined) {
    return CreateBufferedAction(inst, target, 'EAT');
  }
  if (inventory.IsFull()) {
    return undefined;
  }

  const ents = inst.TheSim.FindEntities(
    inst.getPosition(),
    dstUnitsToWorld(tuning.WORM_FOOD_DIST),
    undefined,
    EAT_CANT_TAGS,
    EAT_ONEOF_TAGS,
  );

  //Look for food on the ground, pick it up
  for (const item of ents) {
    const { x, y, z } = item.getPosition();
    if (
      item instanceof ItemEntity &&
      item.GetTimeAlive() > 8 &&
      item.components.inventoryitem.canbepickedup &&
      !item.components.inventoryitem.IsHeld() &&
      inst.world.isAboveGroundAtPoint(x, y, z) &&
      eater.CanEat(item)
    ) {
      return new BufferedAction(
        'PICKUP',
        () => performPickupAction(item, inst),
        () => inst.isValid() && item.isValid(),
        { target: item, doer: inst },
      );
    }
  }

  for (const item of ents) {
    const { pickable } = item.components;
    if (item.prefab !== inst.prefab && pickable && pickable.caninteractwith && pickable.canbepicked) {
      return new BufferedAction(
        'PICK',
        () =>
          pickable.Pick({
            picker: inst,
            giveItem: (itemId, count) => inventory.GiveItem(inst.spawnItem({ itemId, count })),
            giveEntity: entity => inventory.GiveItem(entity),
          }),
        () => inst.isValid() && item.isValid() && pickable.canbepicked,
        { target: item, doer: inst },
      );
    }
  }

  for (const item of ents) {
    const { crop } = item.components;
    if (crop && crop.IsReadyForHarvest()) {
      return new BufferedAction(
        'HARVEST',
        () => crop.Harvest(inst)?.[0] === true,
        () => inst.isValid() && item.isValid(),
        { target: item, doer: inst },
      );
    }
  }
  return undefined;
});

export class WormBrain extends Brain<Inst> {
  /** Lua 93-118. */
  protected override OnStart(): void {
    const { inst } = this;
    const home = () => GetHome(inst);
    // Lua 104 reads the home once, as the brain starts: one found later leashes the worm when its brain next starts.
    const leashhome = home();
    const root = new PriorityNode(
      [
        //Don't do anything while you're in the lure state. You're basically a plant at this point.
        WhileNode(() => inst.sg.hasStateTag('lure'), 'Lure', new StandStill(inst)),

        WhileNode(
          () => home() !== undefined,
          'Has Home',
          //Worm has found hunting grounds at this point.
          new PriorityNode([
            PanicTrigger(inst),
            ElectricFencePanicTrigger(inst),
            // Don't go too far from your hunting grounds.
            new Leash(
              inst,
              () => leashhome,
              dstUnitsToWorld(tuning.WORM_CHASE_DIST),
              dstUnitsToWorld(tuning.WORM_CHASE_DIST - 15),
            ),
            new ChaseAndAttack(inst, tuning.WORM_CHASE_TIME, dstUnitsToWorld(tuning.WORM_CHASE_DIST)),
            new DoAction(inst, () => GoHomeAction(inst)), //Go home and set up your lure if conditions are met.
            new DoAction(inst, () => EatFoodAction(inst)), //Eat food if conditions are met.
            new Wander(inst, home, dstUnitsToWorld(tuning.WORM_WANDER_DIST)),
            new StandStill(inst),
          ]),
        ),

        new ChaseAndAttack(inst, tuning.WORM_CHASE_TIME, dstUnitsToWorld(tuning.WORM_CHASE_DIST)),
        new Wander(inst, () => inst.getPosition(), dstUnitsToWorld(tuning.WORM_WANDER_DIST)),
        new StandStill(inst),
      ],
      0.25,
    );
    this.bt = new BT(inst, root);
  }
}
