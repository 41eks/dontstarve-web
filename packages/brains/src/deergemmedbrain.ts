import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { Vector3 } from 'three';
import { AttackWall } from '../../behaviours/src/attackwall';
import { AvoidElectricFence } from '../../behaviours/src/avoidelectricfence';
import {
  ActionNode,
  BT,
  NotDecorator,
  PriorityNode,
  SequenceNode,
  WaitNode,
  WhileNode,
} from '../../behaviours/src/behaviourtree';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { FaceEntity } from '../../behaviours/src/faceentity';
import { Leash } from '../../behaviours/src/leash';
import { Panic } from '../../behaviours/src/panic';
import { StandStill } from '../../behaviours/src/standstill';
import type { BrainEntity } from '../../behaviours/src/types';
import type { Health } from '../../componets/src/health';
import { luaFunction } from '../../componets/src/luaTrace';
import type { DeerInstance as Inst } from '../../prefab/src/deer';
import { DEER_RED_CONFIG } from '../../prefab/src/generated/deer_red.schema';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { GetRandomMinMax } from '../../prefab/src/util';
import { Brain } from './brain';
import { ShouldAvoidElectricFence, ShouldTriggerPanic } from './braincommon';

const { brain: CONFIG } = DEER_RED_CONFIG;
// Lua 9: 7 * 7
const FAR_DIST_SQ = dstUnitsToWorld(7) ** 2;
const RESET_COMBAT_DELAY = CONFIG.resetCombatDelay;
const [LOST_KEEPER_MIN_DELAY, LOST_KEEPER_MAX_DELAY] = CONFIG.lostKeeperDelay;

//Not enslaved
const MAX_CHASE_TIME = CONFIG.maxChaseTime;

/** klaus.lua's inst, as the brain reads it. */
type Keeper = PrefabInstance & {
  readonly IsUnchained?: () => boolean;
  readonly components: PrefabInstance['components'] & { readonly health?: Health };
};

// Lua 23-25
const GetKeeper = luaFunction(
  'GetKeeper',
  (inst: Inst): Keeper | undefined => inst.components.entitytracker!.GetEntity('keeper') as Keeper | undefined,
);

// Lua 27-30
const GetKeeperPos = luaFunction('GetKeeperPos', (inst: Inst): Vector3 | undefined => GetKeeper(inst)?.getPosition());

// Lua 32-34
const GetKeeperOffset = luaFunction('GetKeeperOffset', (inst: Inst) =>
  inst.components.knownlocations.GetLocation('keeperoffset'),
);

// Lua 36-42
const GetSlavePos = luaFunction('GetSlavePos', (inst: Inst): Vector3 | undefined => {
  const pos = GetKeeperPos(inst);
  if (pos !== undefined) {
    const offset = GetKeeperOffset(inst);
    return offset !== undefined ? pos.clone().add(offset) : pos;
  }
  return undefined;
});

// Lua 44-50
const IsFarFromKeeper = luaFunction('IsFarFromKeeper', (self: DeerGemmedBrain): boolean => {
  if (!self._farfromkeeper) {
    const pos = GetSlavePos(self.inst);
    self._farfromkeeper = pos !== undefined && self.inst.getPosition().distanceToSquared(pos) >= FAR_DIST_SQ;
  }
  return self._farfromkeeper;
});

// Lua 52-54
const GetFaceTargetFn = luaFunction(
  'GetFaceTargetFn',
  (inst: Inst): BrainEntity | undefined => inst.components.combat.target as unknown as BrainEntity | undefined,
);

// Lua 56-58
const KeepFaceTargetFn = luaFunction('KeepFaceTargetFn', (inst: Inst, target: BrainEntity): boolean =>
  inst.components.combat.TargetIs(target as never),
);

// Lua 60-66
const ShouldPanic = luaFunction('ShouldPanic', (self: DeerGemmedBrain): boolean => {
  if (self.inst.shouldavoidmagic) {
    self.inst.shouldavoidmagic = undefined;
    return true;
  }
  return ShouldTriggerPanic(self.inst);
});

// Lua 68-87
const ShouldChase = luaFunction('ShouldChase', (self: DeerGemmedBrain): boolean => {
  const keeper = GetKeeper(self.inst);
  if (keeper === undefined) {
    //Not enslaved; uses ChaseAndAttack with MAX_CHASE_TIME
    return false;
  } else if (
    keeper.IsUnchained !== undefined &&
    keeper.IsUnchained() &&
    keeper.components.health !== undefined &&
    keeper.components.health.IsDead()
  ) {
    return true;
  }
  const target = self.inst.components.combat.target as unknown as PrefabInstance | undefined;
  if (
    target !== undefined &&
    target.isValid() &&
    target.IsNear(self.inst, dstUnitsToWorld(CONFIG.attackRange) + target.getPhysicsRadius(0))
  ) {
    return true;
  }
  self.inst.components.combat.SetTarget(undefined);
  return false;
});

// Lua 89-97
const ShouldResetCombat = luaFunction('ShouldResetCombat', (self: DeerGemmedBrain): boolean => {
  if (GetKeeper(self.inst) !== undefined) {
    self._lostkeepertime = undefined;
    return true;
  } else if (self._lostkeepertime === undefined) {
    self._lostkeepertime = self.inst.getTime() + GetRandomMinMax(LOST_KEEPER_MIN_DELAY, LOST_KEEPER_MAX_DELAY);
  }
  return false;
});

// Lua 99-101
const ShouldUnshackle = luaFunction(
  'ShouldUnshackle',
  (self: DeerGemmedBrain): boolean => self._lostkeepertime !== undefined && self._lostkeepertime < self.inst.getTime(),
);

/** brains/deergemmedbrain.lua, with its distances in world units. */
export class DeerGemmedBrain extends Brain<Inst> {
  _farfromkeeper = false;
  _lostkeepertime?: number;

  protected override OnStart(): void {
    OnStart(this);
  }
}

/** Lua 103-140: DeerGemmedBrain:OnStart. */
const OnStart = luaFunction('DeerGemmedBrain:OnStart', (self: DeerGemmedBrain): void => {
  const { inst } = self;
  const slavepos = () => GetSlavePos(inst);
  const root = new PriorityNode(
    [
      WhileNode(
        () => ShouldPanic(self),
        'Panic',
        new PriorityNode(
          [new Leash(inst, slavepos, dstUnitsToWorld(15), dstUnitsToWorld(5), true), new Panic(inst)],
          CONFIG.period,
        ),
      ),
      WhileNode(
        () => ShouldAvoidElectricFence(inst),
        'Panic',
        new PriorityNode(
          [new Leash(inst, slavepos, dstUnitsToWorld(15), dstUnitsToWorld(5), true), new AvoidElectricFence(inst)],
          CONFIG.period,
        ),
      ),
      new AttackWall(inst),
      WhileNode(() => GetKeeper(inst) === undefined, 'NotEnslaved', new ChaseAndAttack(inst, MAX_CHASE_TIME)),
      WhileNode(() => ShouldChase(self), 'BreakFormation', new ChaseAndAttack(inst)),
      WhileNode(
        () => IsFarFromKeeper(self),
        'FarFromKeeper',
        new Leash(inst, slavepos, dstUnitsToWorld(1), dstUnitsToWorld(1), true),
      ),
      new NotDecorator(
        new ActionNode(() => {
          self._farfromkeeper = false;
        }),
      ),
      new Leash(inst, slavepos, dstUnitsToWorld(0.5), dstUnitsToWorld(0.5), false),
      new FaceEntity(
        inst,
        () => GetFaceTargetFn(inst),
        (_, target) => KeepFaceTargetFn(inst, target),
      ),
      WhileNode(
        () => ShouldResetCombat(self),
        'ResetCombat',
        new SequenceNode([new WaitNode(RESET_COMBAT_DELAY), new ActionNode(() => inst.SetEngaged!(inst, false))]),
      ),
      WhileNode(
        () => ShouldUnshackle(self),
        'Unshackle',
        new ActionNode(() => {
          inst.SetEngaged!(inst, false);
          inst.PushEvent('unshackle');
        }),
      ),
      new StandStill(inst),
    ],
    CONFIG.period,
  );

  self.bt = new BT(inst, root);
});
