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
import { FindEntity } from '../../behaviours/src/simutil';

/**
 * brains/houndbrain.lua. Not ported, as neither the hound nor the moonhound has the "clay" tag: TryReanimate,
 * ShouldBecomeStatue, GetClayLeaderLeashPos and FaceFormation (Lua 75-120) and the clay root of OnStart (Lua 152-193).
 */
// Lua 16-26
const FINDFOOD_CANT_TAGS = ['INLIMBO', 'outofreach'];
const SEE_DIST = dstUnitsToWorld(CONFIG.brainConstants.SEE_DIST);
const MIN_FOLLOW_LEADER = dstUnitsToWorld(CONFIG.brainConstants.MIN_FOLLOW_LEADER);
const MAX_FOLLOW_LEADER = dstUnitsToWorld(CONFIG.brainConstants.MAX_FOLLOW_LEADER);
const TARGET_FOLLOW_LEADER = (MAX_FOLLOW_LEADER + MIN_FOLLOW_LEADER) / 2;
const HOUSE_MAX_DIST = dstUnitsToWorld(CONFIG.brainConstants.HOUSE_MAX_DIST);
const HOUSE_RETURN_DIST = dstUnitsToWorld(CONFIG.brainConstants.HOUSE_RETURN_DIST);
const SIT_BOY_DIST = dstUnitsToWorld(CONFIG.brainConstants.SIT_BOY_DIST);

// Lua 28-31. item:IsOnPassablePoint(true) asks the map for passable ground, without platforms.
const IsFoodValid = luaFunction('IsFoodValid', (item: ItemEntity, inst: Inst): boolean => {
  const { x, y, z } = item.getPosition();
  return inst.components.eater.CanEat(item) && inst.world.isAboveGroundAtPoint(x, y, z);
});

// Lua 33-39
const EatFoodAction = luaFunction('EatFoodAction', (inst: Inst) => {
  if (inst.sg.hasStateTag('busy') && !inst.sg.hasStateTag('wantstoeat')) {
    return undefined;
  }
  const target = FindEntity(
    inst,
    SEE_DIST,
    item => item instanceof ItemEntity && IsFoodValid(item, inst),
    undefined,
    FINDFOOD_CANT_TAGS,
    inst.components.eater.GetEdibleTags(),
  );
  return target !== undefined ? CreateBufferedAction(inst, target, 'EAT') : undefined;
});

// Lua 41-43
const GetLeader = luaFunction(
  'GetLeader',
  (inst: Inst): PrefabInstance | undefined => inst.components.follower && inst.components.follower.GetLeader(),
);

// Lua 45-47
const GetFaceLeaderFn = luaFunction('GetFaceLeaderFn', (inst: Inst): PrefabInstance | undefined => GetLeader(inst));

// Lua 49-51
const KeepFaceLeaderFn = luaFunction(
  'KeepFaceLeaderFn',
  (inst: Inst, target: PrefabInstance): boolean => GetLeader(inst) === target,
);

// Lua 53-55
const GetHome = luaFunction('GetHome', (inst: Inst): PrefabInstance | undefined =>
  inst.components.homeseeker !== undefined ? inst.components.homeseeker.home : undefined,
);

// Lua 57-60
const GetHomePos = luaFunction('GetHomePos', (inst: Inst) => {
  const home = GetHome(inst);
  return home !== undefined ? home.getPosition() : undefined;
});

// Lua 62-64
const GetNoLeaderLeashPos = luaFunction('GetNoLeaderLeashPos', (inst: Inst) =>
  GetLeader(inst) === undefined ? GetHomePos(inst) : undefined,
);

// Lua 66-69. inst:GetNearestPlayer(true): the nearest live player, at any distance.
const GetWanderPoint = luaFunction('GetWanderPoint', (inst: Inst) => {
  const target = GetLeader(inst) ?? FindClosestPlayerToInst(inst, Infinity, true);
  return target !== undefined ? target.getPosition() : undefined;
});

// Lua 71-73. A pet without a home stands still nowhere: Lua's IsNear(nil) would fail on it.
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
// Lua 125-130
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

  /** Lua 132-135. */
  SelectCarcass(): boolean {
    const { inst } = this;
    this.carcass = FindEntity(
      inst,
      SEE_DIST,
      guy => IsCarcassValid(guy as unknown as Carcass, inst),
      CARCASS_TAGS,
      CARCASS_NO_TAGS,
    ) as unknown as Carcass | undefined;
    return this.carcass !== undefined;
  }

  /** Lua 137-142. */
  CheckCarcass(): boolean {
    const carcass = this.carcass!;
    return (
      !(carcass.components.burnable !== undefined && carcass.components.burnable.IsBurning()) &&
      carcass.isValid() &&
      carcass.hasTag('creaturecorpse') &&
      !carcass.IsMutating()
    );
  }

  /** Lua 144-146. */
  GetCarcassPos() {
    return this.CheckCarcass() ? this.carcass!.getPosition() : undefined;
  }

  /** Lua 150-255, the root without the "clay" tag. */
  protected override OnStart(): void {
    const inst = this.inst;
    // SetBrain comes before AddComponent("combat"), as in fncommon.
    const combat = () => inst.components.combat;
    const ismutated = inst.hasTag('lunar_aligned');
    const reach = () => combat().GetHitRange() + this.carcass!.getPhysicsRadius(0);

    const root = new PriorityNode(
      [
        WhileNode(
          luaFunction('function@199', () => !inst.sg.hasStateTag('jumping')),
          'NotJumpingBehaviour',
          new PriorityNode(
            [
              PanicTrigger(inst),
              ElectricFencePanicTrigger(inst),
              WhileNode(
                luaFunction('function@203', () => GetLeader(inst) === undefined),
                'NoLeader',
                new AttackWall(inst),
              ),

              //Eat carcass behaviour (for non-mutated hounds)
              WhileNode(
                luaFunction(
                  'function@207',
                  () =>
                    !ismutated &&
                    (!combat().HasTarget() ||
                      combat().GetLastAttackedTime() + CONFIG.tuning.HOUND_FIND_CARCASS_DELAY < GetTime()),
                ),
                'not attacked',
                IfNode(
                  luaFunction('function@214', () => this.SelectCarcass()),
                  'eat carcass',
                  new PriorityNode(
                    [
                      new FailIfSuccessDecorator(
                        new Leash(
                          inst,
                          luaFunction('function@218', () => this.GetCarcassPos()),
                          luaFunction('function@219', () => reach() - HALF),
                          luaFunction('function@220', () => reach() - ONE),
                          true,
                        ),
                      ),
                      IfNode(
                        luaFunction('function@222', () => this.CheckCarcass() && !combat().InCooldown()),
                        'chomp',
                        new ActionNode(() => inst.PushEventImmediate('chomp', { target: this.carcass })),
                      ),
                      new FaceEntity(
                        inst,
                        luaFunction('function@225', () => this.carcass as unknown as BrainEntity | undefined),
                        luaFunction('function@226', () => this.CheckCarcass()),
                      ),
                    ],
                    0.25,
                  ),
                ),
              ),

              WhileNode(
                luaFunction('function@230', () => inst.hasTag('pet_hound')),
                'Is Pet',
                new ChaseAndAttack(inst, 10),
              ),
              WhileNode(
                luaFunction('function@231', () => !inst.hasTag('pet_hound') && GetHome(inst) !== undefined),
                'No Pet Has Home',
                new ChaseAndAttack(inst, 10, dstUnitsToWorld(20)),
              ),
              WhileNode(
                luaFunction('function@232', () => !inst.hasTag('pet_hound') && GetHome(inst) === undefined),
                'Not Pet',
                new ChaseAndAttack(inst, 100),
              ),

              new Leash(inst, () => GetNoLeaderLeashPos(inst), HOUSE_MAX_DIST, HOUSE_RETURN_DIST),

              IfNode(
                luaFunction('function@236', () => !ismutated),
                'non-mutated hound eat food',
                new DoAction(inst, () => EatFoodAction(inst), 'eat food', true),
              ),
              new Follow(inst, () => GetLeader(inst), MIN_FOLLOW_LEADER, TARGET_FOLLOW_LEADER, MAX_FOLLOW_LEADER),
              new FaceEntity(
                inst,
                () => GetFaceLeaderFn(inst) as unknown as BrainEntity | undefined,
                (_inst, target) => KeepFaceLeaderFn(inst, target as unknown as PrefabInstance),
              ),

              new StandStill(inst, ShouldStandStill),

              WhileNode(
                luaFunction('function@243', () => GetHome(inst) !== undefined),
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
