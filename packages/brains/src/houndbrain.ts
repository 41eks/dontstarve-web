import { ItemEntity } from '@dontstarve-web/inventory';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { AttackWall } from '../../behaviours/src/attackwall';
import {
  ActionNode,
  BT,
  FailIfSuccessDecorator,
  IfNode,
  PriorityNode,
  WhileNode,
} from '../../behaviours/src/behaviourtree';
import { CreateBufferedAction } from '../../behaviours/src/bufferedaction';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { DoAction } from '../../behaviours/src/doaction';
import { FaceEntity } from '../../behaviours/src/faceentity';
import { Follow } from '../../behaviours/src/follow';
import { Leash } from '../../behaviours/src/leash';
import { StandStill } from '../../behaviours/src/standstill';
import type { BrainEntity } from '../../behaviours/src/types';
import { Wander } from '../../behaviours/src/wander';
import { GetTime } from '../../componets/src/gameTimeScheduler';
import { luaFunction } from '../../componets/src/luaTrace';
import { HOUND_CONFIG as CONFIG } from '../../prefab/src/generated/hound.schema';
import type { HoundInstance as Inst } from '../../prefab/src/hound';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { FindClosestPlayerToInst } from '../../prefab/src/simutil';
import { Brain } from './brain';
import { ElectricFencePanicTrigger, PanicTrigger } from './braincommon';

/**
 * brains/houndbrain.lua. Not ported, as neither the hound nor the moonhound has the "clay" tag: TryReanimate,
 * ShouldBecomeStatue, GetClayLeaderLeashPos and FaceFormation (Lua 68-117) and the clay root of OnStart (Lua 147-190).
 */
// Lua 16-28
const FINDFOOD_CANT_TAGS = ['INLIMBO', 'outofreach'];
const SEE_DIST = dstUnitsToWorld(CONFIG.brainConstants.SEE_DIST);
const MIN_FOLLOW_LEADER = dstUnitsToWorld(CONFIG.brainConstants.MIN_FOLLOW_LEADER);
const MAX_FOLLOW_LEADER = dstUnitsToWorld(CONFIG.brainConstants.MAX_FOLLOW_LEADER);
const TARGET_FOLLOW_LEADER = (MAX_FOLLOW_LEADER + MIN_FOLLOW_LEADER) / 2;
const HOUSE_MAX_DIST = dstUnitsToWorld(CONFIG.brainConstants.HOUSE_MAX_DIST);
const HOUSE_RETURN_DIST = dstUnitsToWorld(CONFIG.brainConstants.HOUSE_RETURN_DIST);
const SIT_BOY_DIST = dstUnitsToWorld(CONFIG.brainConstants.SIT_BOY_DIST);

// Lua 30-33. item:IsOnPassablePoint(true) asks the map for passable ground, without platforms.
const IsFoodValid = luaFunction('IsFoodValid', (item: ItemEntity, inst: Inst): boolean => {
  const { x, y, z } = item.getPosition();
  return inst.components.eater.CanEat(item) && inst.world.isAboveGroundAtPoint(x, y, z);
});

// Lua 35-41
const EatFoodAction = luaFunction('EatFoodAction', (inst: Inst) => {
  if (inst.sg.hasStateTag('busy') && !inst.sg.hasStateTag('wantstoeat')) {
    return undefined;
  }
  const target = inst.world.findEntity(
    inst,
    SEE_DIST,
    item => item instanceof ItemEntity && IsFoodValid(item, inst),
    undefined,
    FINDFOOD_CANT_TAGS,
    inst.components.eater.GetEdibleTags(),
  );
  return target !== undefined ? CreateBufferedAction(inst, target, 'EAT') : undefined;
});

// Lua 43-45
const GetLeader = luaFunction(
  'GetLeader',
  (inst: Inst): PrefabInstance | undefined => inst.components.follower && inst.components.follower.GetLeader(),
);

// Lua 47-49
const GetHome = luaFunction('GetHome', (inst: Inst): PrefabInstance | undefined =>
  inst.components.homeseeker !== undefined ? inst.components.homeseeker.home : undefined,
);

// Lua 51-54
const GetHomePos = luaFunction('GetHomePos', (inst: Inst) => {
  const home = GetHome(inst);
  return home !== undefined ? home.getPosition() : undefined;
});

// Lua 56-58
const GetNoLeaderLeashPos = luaFunction('GetNoLeaderLeashPos', (inst: Inst) =>
  GetLeader(inst) === undefined ? GetHomePos(inst) : undefined,
);

// Lua 60-63. inst:GetNearestPlayer(true): the nearest live player, at any distance.
const GetWanderPoint = luaFunction('GetWanderPoint', (inst: Inst) => {
  const target = GetLeader(inst) ?? FindClosestPlayerToInst(inst, Infinity, true);
  return target !== undefined ? target.getPosition() : undefined;
});

// Lua 65-67. A pet without a home stands still nowhere: Lua's IsNear(nil) would fail on it.
const ShouldStandStill = luaFunction(
  'ShouldStandStill',
  (inst: Inst): boolean =>
    inst.hasTag('pet_hound') &&
    !(inst.isday?.value ?? true) &&
    GetLeader(inst) === undefined &&
    !inst.components.combat.HasTarget() &&
    inst.IsNear(GetHome(inst), SIT_BOY_DIST),
);

/** A "creaturecorpse", which no ported prefab is yet: SelectCarcass finds none until one exists. */
interface Carcass extends PrefabInstance {
  IsMutating(): boolean;
}
// Lua 121-125
const CARCASS_TAGS = ['creaturecorpse'];
const CARCASS_NO_TAGS = ['NOCLICK', 'fire'];
const IsCarcassValid = luaFunction('IsCarcassValid', (guy: Carcass, inst: Inst): boolean => {
  void inst;
  return !guy.IsMutating();
});

const HALF = dstUnitsToWorld(0.5);
const ONE = dstUnitsToWorld(1);

export class HoundBrain extends Brain<Inst> {
  carcass?: Carcass;

  /** Lua 127-130. */
  SelectCarcass(): boolean {
    const { inst } = this;
    this.carcass = inst.world.findEntity(
      inst,
      SEE_DIST,
      guy => IsCarcassValid(guy as unknown as Carcass, inst),
      CARCASS_TAGS,
      CARCASS_NO_TAGS,
    ) as unknown as Carcass | undefined;
    return this.carcass !== undefined;
  }

  /** Lua 132-137. */
  CheckCarcass(): boolean {
    const carcass = this.carcass!;
    return (
      !(carcass.components.burnable !== undefined && carcass.components.burnable.IsBurning()) &&
      carcass.isValid() &&
      carcass.hasTag('creaturecorpse') &&
      !carcass.IsMutating()
    );
  }

  /** Lua 139-141. */
  GetCarcassPos() {
    return this.CheckCarcass() ? this.carcass!.getPosition() : undefined;
  }

  /** Lua 145-251, the root without the "clay" tag. */
  protected override OnStart(): void {
    const inst = this.inst;
    // SetBrain comes before AddComponent("combat"), as in fncommon.
    const combat = () => inst.components.combat;
    const ismutated = inst.hasTag('lunar_aligned');
    const leader = () => GetLeader(inst) as unknown as BrainEntity | undefined;
    const reach = () => combat().GetHitRange() + this.carcass!.getPhysicsRadius(0);

    const root = new PriorityNode(
      [
        WhileNode(
          luaFunction('function@191', () => !inst.sg.hasStateTag('jumping')),
          'NotJumpingBehaviour',
          new PriorityNode(
            [
              PanicTrigger(inst),
              ElectricFencePanicTrigger(inst),
              WhileNode(
                luaFunction('function@195', () => GetLeader(inst) === undefined),
                'NoLeader',
                new AttackWall(inst),
              ),

              //Eat carcass behaviour (for non-mutated hounds)
              WhileNode(
                luaFunction(
                  'function@199',
                  () =>
                    !ismutated &&
                    (!combat().HasTarget() ||
                      combat().GetLastAttackedTime() + CONFIG.tuning.HOUND_FIND_CARCASS_DELAY < GetTime()),
                ),
                'not attacked',
                IfNode(
                  luaFunction('function@206', () => this.SelectCarcass()),
                  'eat carcass',
                  new PriorityNode(
                    [
                      new FailIfSuccessDecorator(
                        new Leash(
                          inst,
                          luaFunction('function@210', () => this.GetCarcassPos()),
                          luaFunction('function@211', () => reach() - HALF),
                          luaFunction('function@212', () => reach() - ONE),
                          true,
                        ),
                      ),
                      IfNode(
                        luaFunction('function@214', () => this.CheckCarcass() && !combat().InCooldown()),
                        'chomp',
                        new ActionNode(() => inst.PushEventImmediate('chomp', { target: this.carcass })),
                      ),
                      new FaceEntity(
                        inst,
                        luaFunction('function@217', () => this.carcass as unknown as BrainEntity | undefined),
                        luaFunction('function@218', () => this.CheckCarcass()),
                      ),
                    ],
                    0.25,
                  ),
                ),
              ),

              WhileNode(
                luaFunction('function@222', () => inst.hasTag('pet_hound')),
                'Is Pet',
                new ChaseAndAttack(inst, 10),
              ),
              WhileNode(
                luaFunction('function@223', () => !inst.hasTag('pet_hound') && GetHome(inst) !== undefined),
                'No Pet Has Home',
                new ChaseAndAttack(inst, 10, dstUnitsToWorld(20)),
              ),
              WhileNode(
                luaFunction('function@224', () => !inst.hasTag('pet_hound') && GetHome(inst) === undefined),
                'Not Pet',
                new ChaseAndAttack(inst, 100),
              ),

              new Leash(inst, () => GetNoLeaderLeashPos(inst), HOUSE_MAX_DIST, HOUSE_RETURN_DIST),

              IfNode(
                luaFunction('function@228', () => !ismutated),
                'non-mutated hound eat food',
                new DoAction(inst, () => EatFoodAction(inst), 'eat food', true),
              ),
              new Follow(inst, () => GetLeader(inst), MIN_FOLLOW_LEADER, TARGET_FOLLOW_LEADER, MAX_FOLLOW_LEADER),
              // GetLeader is both getfn and keepfn: the leader is faced while there is one.
              new FaceEntity(inst, leader, () => leader() !== undefined),

              new StandStill(inst, ShouldStandStill),

              WhileNode(
                luaFunction('function@235', () => GetHome(inst) !== undefined),
                'HasHome',
                new Wander(inst, () => GetHomePos(inst), dstUnitsToWorld(8)),
              ),
              new Wander(inst, () => GetWanderPoint(inst), dstUnitsToWorld(20)),
            ],
            0.25,
          ),
        ),
      ],
      0.25,
    );

    this.bt = new BT(inst, root);
  }
}
