import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { Vector3Like } from 'three';
import {
  ActionNode,
  BT,
  IfNode,
  PriorityNode,
  WhileNode,
  type BehaviourNode,
} from '../../behaviours/src/behaviourtree';
import { CreateBufferedAction } from '../../behaviours/src/bufferedaction';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { DoAction } from '../../behaviours/src/doaction';
import { FindFarmPlant } from '../../behaviours/src/findfarmplant';
import { MinPeriod } from '../../behaviours/src/minperiod';
import { RunAway } from '../../behaviours/src/runaway';
import type { BrainEntity } from '../../behaviours/src/types';
import { Wander } from '../../behaviours/src/wander';
import { luaFunction } from '../../componets/src/luaTrace';
import { LORDFRUITFLY_CONFIG } from '../../prefab/src/generated/lordfruitfly.schema';
import type { FruitFlyInstance, LordFruitFlyInstance } from '../../prefab/src/lordfruitfly';
import { Brain } from './brain';
import { ElectricFencePanicTrigger, PanicTrigger } from './braincommon';
import { FindEntity } from '../../behaviours/src/simutil';

type Inst = LordFruitFlyInstance | FruitFlyInstance;
const { brain: CONFIG } = LORDFRUITFLY_CONFIG;

// Lua 5-9
const MAX_WANDER_DIST = dstUnitsToWorld(CONFIG.wanderDistance);
const GO_HOME_DIST = dstUnitsToWorld(CONFIG.goHomeDistance);
const SEE_DIST = dstUnitsToWorld(CONFIG.seeDistance);
const RUN_AWAY_DIST = dstUnitsToWorld(CONFIG.runAwayDistance);
const STOP_RUN_AWAY_DIST = dstUnitsToWorld(CONFIG.stopRunAwayDistance);

// Lua 11-15. `and` binds before `or`: a plant or soil it is heading to is enough on its own.
const CanSpawnChild = luaFunction(
  'CanSpawnChild',
  (inst: LordFruitFlyInstance): boolean =>
    (inst.GetTimeAlive() > 5 && inst.NumFruitFliesToSpawn() > 0 && inst.components.combat.HasTarget()) ||
    inst.planttarget !== undefined ||
    inst.soiltarget !== undefined,
);

// Lua 17-24
const GetFollowPos = luaFunction('GetFollowPos', (inst: Inst): Vector3Like => {
  const leader = inst.components.follower?.GetLeader();
  if (leader !== undefined) {
    return leader.getPosition();
  } else if (inst.components.knownlocations !== undefined) {
    return inst.components.knownlocations.GetLocation('home') ?? inst.getPosition();
  }
  return inst.getPosition();
});

// Lua 26-32
const GetLeader = luaFunction('GetLeader', (inst: Inst): LordFruitFlyInstance | undefined => {
  if (inst.components.leader !== undefined) {
    return inst as LordFruitFlyInstance;
  } else if (inst.components.follower !== undefined) {
    return inst.components.follower.GetLeader() as LordFruitFlyInstance | undefined;
  }
  return undefined;
});

// Lua 34-42
const GoHomeAction = luaFunction('GoHomeAction', (inst: Inst) => {
  if (inst.components.combat.target !== undefined) {
    return undefined;
  }
  const homePos = GetFollowPos(inst);
  return CreateBufferedAction(inst, undefined, 'WALKTO', homePos, dstUnitsToWorld(0.2));
});

// Lua 44-47: GetDistanceSqToPoint is on the ground plane.
const ShouldGoHome = luaFunction('ShouldGoHome', (inst: Inst): boolean => {
  const homePos = GetFollowPos(inst);
  return inst.GetDistanceSqToPoint(homePos) > GO_HOME_DIST * GO_HOME_DIST;
});

// Lua 49-53
const IsNearFollowPos = luaFunction('IsNearFollowPos', (inst: Inst, soil: BrainEntity): boolean => {
  const followpos = GetFollowPos(inst);
  const soilpos = soil.getPosition();
  return (followpos.x - soilpos.x) ** 2 + (followpos.z - soilpos.z) ** 2 < SEE_DIST * SEE_DIST;
});

// Lua 54-55
const SOIL_MUSTTAGS = ['soil'];
const SOIL_CANTTAGS = ['NOCLICK'];

// Lua 56-58
const SowWeedsAction = luaFunction('SowWeedsAction', (inst: Inst) =>
  inst.soiltarget !== undefined
    ? CreateBufferedAction(inst, inst.soiltarget, 'PLANTWEED', undefined, dstUnitsToWorld(0.1))
    : undefined,
);

// Lua 60-66
const ShouldSowWeeds = luaFunction('ShouldSowWeeds', (inst: Inst): boolean => {
  inst.soiltarget = FindEntity(
    inst,
    SEE_DIST,
    soil => {
      const leader = GetLeader(inst);
      return IsNearFollowPos(inst, soil) && (leader === undefined || !leader.IsTargetedByOther(inst, soil));
    },
    SOIL_MUSTTAGS,
    SOIL_CANTTAGS,
  );
  return inst.soiltarget !== undefined;
});

// Lua 68-71
const ShouldTargetPlant = luaFunction('ShouldTargetPlant', (inst: Inst, plant: BrainEntity): boolean => {
  const leader = GetLeader(inst);
  return leader === undefined || !leader.IsTargetedByOther(inst, plant);
});

// Lua 73-75
const GetRunAwayTarget = luaFunction(
  'GetRunAwayTarget',
  (inst: Inst): BrainEntity | undefined => inst.components.combat.target as BrainEntity | undefined,
);

/** brains/fruitflybrain.lua: the lordfruitfly's and its fruitflies'. */
export class FruitFlyBrain extends Brain<Inst> {
  // Lua 81-118
  protected override OnStart(): void {
    const { inst } = this;
    // Lua 82-98
    const brain: BehaviourNode[] = [
      PanicTrigger(inst),
      ElectricFencePanicTrigger(inst),
      WhileNode(
        () => ShouldGoHome(inst),
        'ShouldGoHome',
        new DoAction(inst, () => GoHomeAction(inst), 'Go Home', true),
      ),
      new FindFarmPlant(
        inst,
        'ATTACKPLANT',
        false,
        () => GetFollowPos(inst),
        (_, plant) => ShouldTargetPlant(inst, plant),
      ),
      WhileNode(
        () => ShouldSowWeeds(inst),
        'Should Sow Weeds',
        new DoAction(inst, () => SowWeedsAction(inst), 'Sow Weeds', true),
      ),
      new Wander(inst, () => GetFollowPos(inst), MAX_WANDER_DIST),
    ];
    // Lua 99-115: table.insert(brain, 2, ...) puts the node after the first one, and so on.
    if (inst.hasTag('lordfruitfly')) {
      const lord = inst as LordFruitFlyInstance;
      const { combat } = inst.components;
      brain.splice(
        1,
        0,
        new MinPeriod(
          inst,
          CONFIG.summonPeriod,
          false,
          IfNode(
            () => CanSpawnChild(lord),
            'needs follower',
            new ActionNode(() => inst.sg.goToState('buzz'), 'Summon Mini Fruit Flies'),
          ),
        ),
        WhileNode(
          () => combat.target === undefined || !combat.InCooldown(),
          'AttackMomentarily',
          new ChaseAndAttack(inst),
        ),
        WhileNode(
          () => combat.target !== undefined && combat.InCooldown(),
          'Dodge',
          new RunAway(inst, { getfn: () => GetRunAwayTarget(inst) }, RUN_AWAY_DIST, STOP_RUN_AWAY_DIST),
        ),
      );
    } else {
      const minion = inst as FruitFlyInstance;
      brain.splice(
        1,
        0,
        WhileNode(() => minion.CanTargetAndAttack(), 'lacks leader', new ChaseAndAttack(inst)),
      );
    }
    // Lua 116-117
    this.bt = new BT(inst, new PriorityNode(brain, CONFIG.period));
  }
}
