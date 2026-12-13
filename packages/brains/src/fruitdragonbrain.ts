import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { BT, IfNode, PriorityNode, WhileNode } from '../../behaviours/src/behaviourtree';
import { ChaseAndAttack, type ChaseAndAttackInst } from '../../behaviours/src/chaseandattack';
import { FaceEntity, type FaceEntityInst } from '../../behaviours/src/faceentity';
import { Follow, type FollowTarget } from '../../behaviours/src/follow';
import { RunAway } from '../../behaviours/src/runaway';
import type { BrainComponents, BrainEntity, BrainWorld } from '../../behaviours/src/types';
import { Wander, type WanderTimes } from '../../behaviours/src/wander';
import type { TrackedEntity } from '../../componets/src/entitytracker';
import { luaFunction } from '../../componets/src/luaTrace';
import { FRUITDRAGON_CONFIG } from '../../prefab/src/generated/fruitdragon.schema';
import { Brain } from './brain';
import { ElectricFencePanicTrigger, PanicTrigger } from './braincommon';

const { brain, tuning } = FRUITDRAGON_CONFIG;

/**
 * brains/fruitdragonbrain.lua. Its `require "behaviours/leash"` loads a behaviour the brain never builds, so no Leash is
 * ported here.
 */

/** Lua 7-15. Distances are DST units. */
const CHALLENGE_LOST_RUN_AWAY_DIST = brain.lostChallenge.see;
const CHALLENGE_LOST_STOP_RUN_AWAY_DIST = brain.lostChallenge.safe;

const MAX_HOME_WANDER_DIST = brain.maxHomeWanderDist;

const MAX_CHASE_DIST = brain.maxChaseDist;

const TARGET_FOLLOW_DIST = brain.follow.target;
const MAX_FOLLOW_DIST = brain.follow.max;

/** The heater a fruit dragon tracks as "home": held items lead to their owner, which may walk. */
export interface FruitDragonHome extends FollowTarget, TrackedEntity {
  readonly components: BrainComponents & {
    inventoryitem?: { GetGrandOwner(): { readonly components: { readonly locomotor?: unknown } } | undefined };
  };
}

/** The fruit dragon as its brain and behaviours read it. */
export type FruitDragonBrainInst = FaceEntityInst &
  ChaseAndAttackInst & {
    readonly world: BrainWorld & { readonly isNight: boolean };
    GetCurrentPlatform(): unknown;
    readonly components: {
      readonly locomotor: NonNullable<FaceEntityInst['components']['locomotor']>;
      readonly timer: { TimerExists(name: string): boolean };
      readonly entitytracker: { GetEntity(name: 'home'): FruitDragonHome | undefined };
    };
  };

/** Lua 17-19. */
const GetHome = luaFunction('GetHome', (inst: FruitDragonBrainInst): FruitDragonHome | undefined =>
  inst.components.entitytracker.GetEntity('home'),
);

/** Lua 21-25. */
const IsHomeMoveable = luaFunction('IsHomeMoveable', (inst: FruitDragonBrainInst): boolean => {
  const tracked = inst.components.entitytracker.GetEntity('home');
  const home =
    tracked !== undefined && tracked.components.inventoryitem !== undefined
      ? (tracked.components.inventoryitem.GetGrandOwner() ?? tracked)
      : tracked;
  return home !== undefined && home.components.locomotor !== undefined;
});

/** Lua 27-29. */
const KeepFaceTargetFn = luaFunction(
  'KeepFaceTargetFn',
  (inst: FruitDragonBrainInst, target: BrainEntity): boolean =>
    inst.components.entitytracker.GetEntity('home') === target,
);

/** Lua 31-33. */
const GetHomePos = luaFunction('GetHomePos', (inst: FruitDragonBrainInst) =>
  inst.components.entitytracker.GetEntity('home')
    ? inst.components.entitytracker.GetEntity('home')!.getPosition()
    : undefined,
);

/** Lua 35-37. */
export class FruitDragonBrain extends Brain<FruitDragonBrainInst> {
  protected override OnStart(): void {
    OnStart(this);
  }
}

/** Lua 39. */
const wander_timing: WanderTimes = { minwalktime: 4, randwalktime: 4, randwaittime: 1 };

/** FruitDragonBrain:OnStart, Lua 41-70. */
const OnStart = luaFunction('FruitDragonBrain:OnStart', (self: FruitDragonBrain): void => {
  const inst = self.inst;
  // Lua 42-68.
  const root = new PriorityNode(
    [
      PanicTrigger(inst),
      ElectricFencePanicTrigger(inst),
      WhileNode(
        luaFunction('function@46', () => inst.components.timer.TimerExists('panicing')),
        'LostChallenge',
        new RunAway(
          inst,
          'fruitdragon',
          dstUnitsToWorld(CHALLENGE_LOST_RUN_AWAY_DIST),
          dstUnitsToWorld(CHALLENGE_LOST_STOP_RUN_AWAY_DIST),
        ),
      ),
      new ChaseAndAttack(inst, undefined, dstUnitsToWorld(MAX_CHASE_DIST)),

      WhileNode(
        luaFunction('function@50', () => GetHome(inst) !== undefined),
        'HasHome',
        new PriorityNode([
          IfNode(
            luaFunction('function@52', () => IsHomeMoveable(inst)),
            'MoveableHome',
            new PriorityNode([
              new Follow(
                inst,
                luaFunction('function@54', () => GetHome(inst)),
                0,
                dstUnitsToWorld(TARGET_FOLLOW_DIST),
                dstUnitsToWorld(MAX_FOLLOW_DIST),
              ),
              new FaceEntity(
                inst,
                () => GetHome(inst),
                (_inst, target) => KeepFaceTargetFn(inst, target),
              ),
            ]),
          ),

          WhileNode(
            luaFunction('function@58', () => GetHome(inst) !== undefined),
            'HasHome',
            new PriorityNode([
              WhileNode(
                luaFunction('function@60', () => inst.world.isNight),
                'IsNight',
                new Wander(inst, () => GetHomePos(inst), dstUnitsToWorld(tuning.NAP_DIST_FROM_HOME), wander_timing),
              ),
              new Wander(inst, () => GetHomePos(inst), dstUnitsToWorld(MAX_HOME_WANDER_DIST), wander_timing),
            ]),
          ),
        ]),
      ),

      new Wander(inst, undefined, undefined, wander_timing),
    ],
    brain.period,
  );
  // Lua 69.
  self.bt = new BT(inst, root);
});
