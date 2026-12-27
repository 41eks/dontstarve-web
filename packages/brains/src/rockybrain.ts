import { ItemEntity } from '@dontstarve-web/inventory';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { ActionNode, BT, LoopNode, ParallelNode, PriorityNode } from '../../behaviours/src/behaviourtree';
import { CreateBufferedAction } from '../../behaviours/src/bufferedaction';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { DoAction } from '../../behaviours/src/doaction';
import { FaceEntity } from '../../behaviours/src/faceentity';
import { Follow } from '../../behaviours/src/follow';
import type { BrainEntity } from '../../behaviours/src/types';
import { UseShield } from '../../behaviours/src/useshield';
import { Wander } from '../../behaviours/src/wander';
import { SpringCombatMod } from '../../componets/src/combat';
import { GetTime } from '../../componets/src/gameTimeScheduler';
import { luaFunction } from '../../componets/src/luaTrace';
import { ROCKY_CONFIG } from '../../prefab/src/generated/rocky.schema';
import type { RockyInstance as Inst } from '../../prefab/src/rocky';
import { FindClosestPlayerToInst } from '../../prefab/src/simutil';
import { BufferedAction } from '../../stategraphs/src/bufferedaction';
import { performPickupAction } from '../../stategraphs/src/pickup';
import { Brain } from './brain';
import { PanicTrigger } from './braincommon';

/** brains/rockybrain.lua. */
// Lua 9-22
const CONFIG = ROCKY_CONFIG.brain;
const START_FACE_DIST = dstUnitsToWorld(CONFIG.START_FACE_DIST);
const KEEP_FACE_DIST = dstUnitsToWorld(CONFIG.KEEP_FACE_DIST);
const MAX_CHASE_DIST = dstUnitsToWorld(CONFIG.MAX_CHASE_DIST);
const WANDER_DIST = dstUnitsToWorld(CONFIG.WANDER_DIST);
const MIN_FOLLOW_DIST = dstUnitsToWorld(CONFIG.MIN_FOLLOW_DIST);
const TARGET_FOLLOW_DIST = dstUnitsToWorld(CONFIG.TARGET_FOLLOW_DIST);
const MAX_FOLLOW_DIST = dstUnitsToWorld(CONFIG.MAX_FOLLOW_DIST);
const AVOID_PROJECTILE_ATTACKS = true;
const HIDE_WHEN_SCARED = true;

// Lua 24-28
const GetFaceTargetFn = luaFunction('GetFaceTargetFn', (inst: Inst) => {
  const target = FindClosestPlayerToInst(inst, START_FACE_DIST, true);
  return target !== undefined && !target.hasTag('notarget') ? target : undefined;
});

// Lua 30-32
const KeepFaceTargetFn = luaFunction(
  'KeepFaceTargetFn',
  (inst: Inst, target: BrainEntity): boolean => !target.hasTag('notarget') && inst.IsNear(target, KEEP_FACE_DIST),
);

// Lua 34-38. item:IsOnValidGround() asks the inst's map for the land under it.
const CanPickup = luaFunction('CanPickup', (item: ItemEntity, inst: Inst): boolean => {
  const { x, y, z } = item.getPosition();
  return (
    item.components.inventoryitem.canbepickedup && item.GetTimeAlive() >= 8 && inst.world.isAboveGroundAtPoint(x, y, z)
  );
});

// Lua 40-41
const EATFOOD_MUST_TAGS = ['edible_ELEMENTAL', '_inventoryitem'];
const EATFOOD_CANT_TAGS = ['INLIMBO', 'fire', 'catchable', 'outofreach'];

// Lua 43-62
const EatFoodAction = luaFunction('EatFoodAction', (inst: Inst): BufferedAction | undefined => {
  if (inst.sg.hasStateTag('busy')) {
    return undefined;
  } else if (inst.components.inventory !== undefined && inst.components.eater !== undefined) {
    const target = inst.components.inventory.GetItems().find(item => inst.components.eater.CanEat(item));
    if (target) {
      return CreateBufferedAction(inst, target, 'EAT');
    }
  }

  const target = inst.world.findEntity(
    inst,
    dstUnitsToWorld(15),
    item => item instanceof ItemEntity && CanPickup(item, inst),
    EATFOOD_MUST_TAGS,
    EATFOOD_CANT_TAGS,
  );
  if (target instanceof ItemEntity) {
    return new BufferedAction(
      'PICKUP',
      () => performPickupAction(target, inst),
      () => inst.isValid() && target.isValid() && !target.components.inventoryitem.IsHeld(),
      { target, doer: inst, distance: dstUnitsToWorld(1.5) },
    );
  }
  return undefined;
});

// Lua 65-83. TryLuckRoll is the plain chance, as there is no luck stat.
const ScaredLoseLoyalty = luaFunction('ScaredLoseLoyalty', (self: RockyBrain): void => {
  const t = GetTime();
  if (t >= self.scareendtime!) {
    self.scaredelay = undefined;
  } else if (self.scaredelay === undefined) {
    self.scaredelay = t + 3;
  } else if (t >= self.scaredelay) {
    self.scaredelay = t + 3;
    const { follower, combat } = self.inst.components;
    const leader = follower !== undefined ? follower.GetLeader() : undefined;
    if (leader !== undefined && follower.GetLoyaltyPercent() > 0 && self.inst.random() <= CONFIG.LOSE_LOYALTY_CHANCE) {
      follower.SetLeader(undefined);
      if (combat) {
        combat.SetTarget(undefined);
      }
    }
  }
});

export class RockyBrain extends Brain<Inst> {
  scareendtime?: number;
  scaredelay?: number;
  private onepicscarefn?: () => void;

  /** Lua 89-95. */
  protected override OnStop(): void {
    if (this.onepicscarefn) {
      this.onepicscarefn();
      this.onepicscarefn = undefined;
      this.scareendtime = undefined;
    }
  }

  /** Lua 97-127. */
  protected override OnStart(): void {
    const { inst } = this;
    if (this.scareendtime === undefined) {
      this.scareendtime = 0;
      this.onepicscarefn = inst.ListenForEvent('epicscare', (_inst, data) => {
        this.scareendtime = Math.max(this.scareendtime ?? 0, data.duration + GetTime() + inst.random());
      });
    }

    const root = new PriorityNode(
      [
        new ParallelNode([
          new LoopNode([new ActionNode(() => ScaredLoseLoyalty(this))]),
          new UseShield(
            inst,
            CONFIG.DAMAGE_UNTIL_SHIELD,
            CONFIG.SHIELD_TIME,
            AVOID_PROJECTILE_ATTACKS,
            HIDE_WHEN_SCARED,
          ),
        ]),
        PanicTrigger(inst),
        new ChaseAndAttack(inst, SpringCombatMod(CONFIG.MAX_CHASE_TIME), SpringCombatMod(MAX_CHASE_DIST)),
        new DoAction(inst, () => EatFoodAction(inst)),
        new Follow(
          inst,
          () => inst.components.follower.GetLeader(),
          MIN_FOLLOW_DIST,
          TARGET_FOLLOW_DIST,
          MAX_FOLLOW_DIST,
        ),
        new FaceEntity(
          inst,
          () => GetFaceTargetFn(inst),
          (_inst, target) => KeepFaceTargetFn(inst, target),
        ),
        new Wander(inst, () => inst.components.knownlocations.GetLocation('herd'), WANDER_DIST),
      ],
      0.25,
    );

    this.bt = new BT(inst, root);
  }
}
