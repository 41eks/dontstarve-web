import { ItemEntity } from '@dontstarve-web/inventory';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import {
  ActionNode,
  BT,
  EventNode,
  FailIfSuccessDecorator,
  LoopNode,
  ParallelNode,
  PriorityNode,
  WhileNode,
} from '../../behaviours/src/behaviourtree';
import { CreateBufferedAction } from '../../behaviours/src/bufferedaction';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { DoAction } from '../../behaviours/src/doaction';
import { FaceEntity } from '../../behaviours/src/faceentity';
import { Follow, type FollowTarget } from '../../behaviours/src/follow';
import type { BrainEntity } from '../../behaviours/src/types';
import { UseShield, type UseShieldData } from '../../behaviours/src/useshield';
import { Wander } from '../../behaviours/src/wander';
import { SpringCombatMod, type CombatInst } from '../../componets/src/combat';
import { GetTime } from '../../componets/src/gameTimeScheduler';
import { luaFunction } from '../../componets/src/luaTrace';
import { ROCKY_CONFIG } from '../../prefab/src/generated/rocky.schema';
import type { RockyInstance as Inst } from '../../prefab/src/rocky';
import { FindClosestPlayerToInst } from '../../prefab/src/simutil';
import { BufferedAction } from '../../stategraphs/src/bufferedaction';
import { performPickupAction } from '../../stategraphs/src/pickup';
import { Brain } from './brain';
import { PanicTrigger } from './braincommon';
import { FindEntity } from '../../behaviours/src/simutil';

/** brains/rockybrain.lua. */
// Lua 9-26
const { brain: CONFIG, tuning } = ROCKY_CONFIG;
const START_FACE_DIST = dstUnitsToWorld(CONFIG.START_FACE_DIST);
const KEEP_FACE_DIST = dstUnitsToWorld(CONFIG.KEEP_FACE_DIST);
const MAX_CHASE_DIST = dstUnitsToWorld(CONFIG.MAX_CHASE_DIST);
const WANDER_DIST = dstUnitsToWorld(CONFIG.WANDER_DIST);
const MIN_FOLLOW_DIST = dstUnitsToWorld(CONFIG.MIN_FOLLOW_DIST);
const TARGET_FOLLOW_DIST = dstUnitsToWorld(CONFIG.TARGET_FOLLOW_DIST);
const MAX_FOLLOW_DIST = dstUnitsToWorld(CONFIG.MAX_FOLLOW_DIST);
const MIN_FOLLOW_CONTENDER_DIST = dstUnitsToWorld(CONFIG.MIN_FOLLOW_CONTENDER_DIST);
const TARGET_FOLLOW_CONTENDER_DIST = dstUnitsToWorld(CONFIG.TARGET_FOLLOW_CONTENDER_DIST);
const MAX_FOLLOW_CONTENDER_DIST = dstUnitsToWorld(CONFIG.MAX_FOLLOW_CONTENDER_DIST);
const AVOID_PROJECTILE_ATTACKS = true;
const HIDE_WHEN_SCARED = true;

// Lua 28-30
const GetLeader = luaFunction('GetLeader', (inst: Inst) => inst.components.follower.GetLeader());

// Lua 32-39
const ShouldShield = luaFunction('ShouldShield', (inst: Inst): readonly [boolean, number] | undefined => {
  // Not ported (Lua 33-35): TheWorld.net.components.quaker:IsQuaking(); no quaker is ported.
  if (!inst.components.timer.TimerExists('bouldercd') && !inst.components.combat.HasTarget() && !GetLeader(inst)) {
    return [true, tuning.ROCKY_SHIELD_TIME + tuning.ROCKY_SHIELD_TIME_VARIANCE * inst.random()];
  }
  return undefined;
});

// Lua 41-46: to continue with remaining usual emerge checks.
// Not ported (Lua 42-44): it never emerges while the quaker is quaking.
const ShouldEmerge = luaFunction('ShouldEmerge', (_inst: Inst): boolean | undefined => undefined);

// Lua 48-50: this applies if we shielded for a custom time, not the default shield on attacked behaviour
const ShouldEmergeFromShieldEnd = luaFunction(
  'ShouldEmergeFromShieldEnd',
  (inst: Inst): boolean => GetLeader(inst) !== undefined || inst.components.combat.HasTarget(),
);

// Lua 52-57
const use_shield_data = (inst: Inst): UseShieldData => ({
  shouldshieldfn: () => ShouldShield(inst),
  shouldemergefn: () => ShouldEmerge(inst),
  shouldemergefromshieldendfn: () => ShouldEmergeFromShieldEnd(inst),
});

// Lua 59-63
const GetFaceTargetFn = luaFunction('GetFaceTargetFn', (inst: Inst) => {
  const target = FindClosestPlayerToInst(inst, START_FACE_DIST, true);
  return target !== undefined && !target.hasTag('notarget') ? target : undefined;
});

// Lua 65-67
const KeepFaceTargetFn = luaFunction(
  'KeepFaceTargetFn',
  (inst: Inst, target: BrainEntity): boolean => !target.hasTag('notarget') && inst.IsNear(target, KEEP_FACE_DIST),
);

// Lua 69-71
const GetFaceCombatTargetFn = luaFunction(
  'GetFaceCombatTargetFn',
  (inst: Inst) => inst.components.combat.target as BrainEntity | undefined,
);

// Lua 73-75
const KeepFaceCombatTargetFn = luaFunction('KeepFaceCombatTargetFn', (inst: Inst, target: BrainEntity): boolean =>
  inst.components.combat.TargetIs(target as unknown as CombatInst),
);

// Lua 77-81. item:IsOnValidGround() asks the inst's map for the land under it.
const CanPickup = luaFunction('CanPickup', (item: ItemEntity, inst: Inst): boolean => {
  const { x, y, z } = item.getPosition();
  return (
    item.components.inventoryitem.canbepickedup && item.GetTimeAlive() >= 8 && inst.world.isAboveGroundAtPoint(x, y, z)
  );
});

// Lua 83-84
const EATFOOD_MUST_TAGS = ['edible_ELEMENTAL', '_inventoryitem'];
const EATFOOD_CANT_TAGS = ['INLIMBO', 'fire', 'catchable', 'outofreach'];

// Lua 86-109
const EatFoodAction = luaFunction('EatFoodAction', (inst: Inst): BufferedAction | undefined => {
  if (inst.sg.hasStateTag('busy')) {
    return undefined;
  } else if (inst.components.inventory !== undefined && inst.components.eater !== undefined) {
    const target = inst.components.inventory.GetItems().find(item => inst.components.eater.CanEat(item));
    if (target) {
      return CreateBufferedAction(inst, target, 'EAT');
    }
  }

  if (inst.sg.hasStateTag('doing')) {
    return undefined;
  }

  const target = FindEntity(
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

// Lua 111-130. TryLuckRoll is the plain chance, as there is no luck stat.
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

// Lua 132-134
const GetFollowContenderTarget = luaFunction(
  'GetFollowContenderTarget',
  (inst: Inst) => inst.components.combat.target as FollowTarget | undefined,
);

// Lua 136-138
const GetFollowTarget = luaFunction('GetFollowTarget', (inst: Inst) => GetLeader(inst));

// Lua 140-142
const GetWanderLocation = luaFunction('GetWanderLocation', (inst: Inst) =>
  inst.components.knownlocations.GetLocation('herd'),
);

export class RockyBrain extends Brain<Inst> {
  scareendtime?: number;
  scaredelay?: number;
  private onepicscarefn?: () => void;

  /** Lua 148-154. */
  protected override OnStop(): void {
    if (this.onepicscarefn) {
      this.onepicscarefn();
      this.onepicscarefn = undefined;
      this.scareendtime = undefined;
    }
  }

  /** Lua 156-194. */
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
          new PriorityNode(
            [
              new EventNode(inst, 'breakshield', new ActionNode(() => {})),
              new UseShield(
                inst,
                CONFIG.DAMAGE_UNTIL_SHIELD,
                CONFIG.SHIELD_TIME,
                AVOID_PROJECTILE_ATTACKS,
                HIDE_WHEN_SCARED,
                use_shield_data(inst),
              ),
            ],
            0.25,
          ),
        ]),
        PanicTrigger(inst),
        WhileNode(
          () => inst.IsTargetFightingBoss(),
          'is rocky boss fighting target',
          new PriorityNode(
            [
              new FailIfSuccessDecorator(
                new Follow(
                  inst,
                  () => GetFollowContenderTarget(inst),
                  MIN_FOLLOW_CONTENDER_DIST,
                  TARGET_FOLLOW_CONTENDER_DIST,
                  MAX_FOLLOW_CONTENDER_DIST,
                  false,
                ),
              ),
              new FaceEntity(
                inst,
                () => GetFaceCombatTargetFn(inst),
                (_inst, target) => KeepFaceCombatTargetFn(inst, target),
              ),
            ],
            0.25,
          ),
        ),
        new ChaseAndAttack(
          inst,
          SpringCombatMod(CONFIG.MAX_CHASE_TIME),
          SpringCombatMod(MAX_CHASE_DIST),
          undefined,
          undefined,
          true,
        ),
        new DoAction(inst, () => EatFoodAction(inst)),
        new Follow(inst, () => GetFollowTarget(inst), MIN_FOLLOW_DIST, TARGET_FOLLOW_DIST, MAX_FOLLOW_DIST, false),
        new FaceEntity(
          inst,
          () => GetFaceTargetFn(inst),
          (_inst, target) => KeepFaceTargetFn(inst, target),
        ),
        new Wander(inst, () => GetWanderLocation(inst), WANDER_DIST),
      ],
      0.25,
    );

    this.bt = new BT(inst, root);
  }
}
