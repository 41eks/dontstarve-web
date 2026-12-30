import { dstUnitsToWorld, WORLD_SCALE } from '@dontstarve-web/animation/units';
import { Vector3 } from 'three';
import {
  ActionNode,
  BT,
  FailIfSuccessDecorator,
  NotDecorator,
  ParallelNode,
  ParallelNodeAny,
  PriorityNode,
  SequenceNode,
  WaitNode,
  WhileNode,
} from '../../behaviours/src/behaviourtree';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { FaceEntity } from '../../behaviours/src/faceentity';
import { Leash } from '../../behaviours/src/leash';
import { FindWalkableOffset } from '../../behaviours/src/simutil';
import { Wander } from '../../behaviours/src/wander';
import type { BrainEntity } from '../../behaviours/src/types';
import { luaFunction } from '../../componets/src/luaTrace';
import type { BeeQueenInstance as Inst } from '../../prefab/src/beequeen';
import { BEEQUEEN_CONFIG as CONFIG } from '../../prefab/src/generated/beequeen.schema';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { CommonHandlers } from '../../stategraphs/src/commonstates';
import { Brain } from './brain';
import { AllPlayers } from '../../prefab/src/AllPlayers';

const { tuning: TUNING } = CONFIG;
const FLEE_DELAY = 15;
const DODGE_DELAY = 5;
const MAX_DODGE_TIME = 3;
const ATTACK_RANGE = dstUnitsToWorld(TUNING.BEEQUEEN_ATTACK_RANGE);

// Lua 22-24
const GetHomePos = luaFunction('GetHomePos', (inst: Inst): Vector3 | undefined => {
  const spawnpoint = inst.components.knownlocations.GetLocation('spawnpoint');
  return spawnpoint && new Vector3(spawnpoint.x, spawnpoint.y, spawnpoint.z);
});

// Lua 26-28
const GetFaceTargetFn = luaFunction(
  'GetFaceTargetFn',
  (inst: Inst): BrainEntity | undefined => inst.components.combat.target as BrainEntity | undefined,
);

// Lua 30-32
const KeepFaceTargetFn = luaFunction('KeepFaceTargetFn', (inst: Inst, target: PrefabInstance): boolean =>
  inst.components.combat.TargetIs(target),
);

type Act = 'screech' | 'spawnguards' | 'focustarget';

// Lua 34-55
const TryScreech = luaFunction('TryScreech', (self: BeeQueenBrain): Act | undefined => {
  const { inst } = self;
  if (inst.components.combat.HasTarget()) {
    self._lastengaged = inst.getTime();
    if (!self._engaged && self._lastengaged - self._lastdisengaged > 2) {
      self._engaged = true;
      inst.sg.mem.wantstoalert = undefined;
      return 'screech';
    }
  } else {
    self._lastdisengaged = inst.getTime();
    if (self._engaged && self._lastdisengaged - self._lastengaged > 5) {
      self._engaged = false;
    }
  }
  if (inst.sg.mem.wantstoalert) {
    inst.sg.mem.wantstoalert = undefined;
    return inst.components.commander.IsAnySoldierNotAlert() ? 'screech' : undefined;
  }
  return undefined;
});

// Lua 57-62
const TrySpawnGuards = luaFunction('TrySpawnGuards', (inst: Inst): Act | undefined =>
  !inst.components.timer.TimerExists('spawnguards_cd') &&
  inst.components.commander.GetNumSoldiers() < (inst.components.combat.HasTarget() ? inst.spawnguards_threshold : 1)
    ? 'spawnguards'
    : undefined,
);

// Lua 64-71
const TryFocusTarget = luaFunction('TryFocusTarget', (inst: Inst): Act | undefined =>
  inst.focustarget_cd > 0 &&
  inst.components.combat.HasTarget() &&
  inst.components.commander.GetNumSoldiers() >= TUNING.BEEQUEEN_MIN_GUARDS_PER_SPAWN &&
  !inst.components.timer.TimerExists('focustarget_cd')
    ? 'focustarget'
    : undefined,
);

// Lua 73-80
const ShouldUseSpecialMove = luaFunction('ShouldUseSpecialMove', (self: BeeQueenBrain): boolean => {
  self._act = TryScreech(self) ?? TrySpawnGuards(self.inst) ?? TryFocusTarget(self.inst);
  if (self._act !== undefined) {
    self._shouldchase = false;
    return true;
  }
  return false;
});

// Lua 82-102
const ShouldChase = luaFunction('ShouldChase', (self: BeeQueenBrain): boolean => {
  const { inst } = self;
  const target = inst.components.combat.target as PrefabInstance | undefined;
  if (inst.focustarget_cd <= 0) {
    return !(
      inst.components.combat.InCooldown() &&
      target !== undefined &&
      target.isValid() &&
      target.IsNear(inst, ATTACK_RANGE + target.getPhysicsRadius(0))
    );
  } else if (target === undefined || !target.isValid()) {
    self._shouldchase = false;
    return false;
  }
  const distsq = inst.GetDistanceSqToInst(target);
  let range = dstUnitsToWorld(TUNING.BEEQUEEN_CHASE_TO_RANGE + (self._shouldchase ? 0 : 3));
  self._shouldchase = distsq >= range * range;
  if (self._shouldchase) {
    return true;
  } else if (inst.components.combat.InCooldown()) {
    return false;
  }
  range = ATTACK_RANGE + target.getPhysicsRadius(0) + dstUnitsToWorld(1);
  return distsq <= range * range;
});

// Lua 104-115
const CalcDodgeMult = luaFunction('CalcDodgeMult', (self: BeeQueenBrain): number => {
  let found = false;
  for (const k of self.inst.components.grouptargeter.GetTargets().keys()) {
    if (self.inst.IsNear(k, ATTACK_RANGE + k.getPhysicsRadius(0))) {
      if (found) {
        return 0.5;
      }
      found = true;
    }
  }
  return 1;
});

const DANGER_RANGE_SQ = dstUnitsToWorld(TUNING.BEEQUEEN_CHASE_TO_RANGE) ** 2;
const MAX_RANGE_SQ = dstUnitsToWorld(TUNING.BEEQUEEN_DEAGGRO_DIST) ** 2;

// Lua 117-207
const ShouldDodge = luaFunction('ShouldDodge', (self: BeeQueenBrain): boolean => {
  const { inst } = self;
  if (self._dodgedest !== undefined) {
    return true;
  }
  const t = inst.getTime();
  if (inst.sg.mem.wantstododge) {
    //Override dodge timer once
    inst.sg.mem.wantstododge = undefined;
  } else if (inst.components.combat.GetLastAttackedTime() + DODGE_DELAY < t) {
    //Reset dodge timer
    self._dodgetime = undefined;
    return false;
  } else if (self._dodgetime === undefined) {
    //Start dodge timer
    self._dodgetime = t;
    return false;
  } else if (self._dodgetime + DODGE_DELAY * CalcDodgeMult(self) >= t) {
    //Wait dodge timer
    return false;
  }
  //Find new dodge destination
  const homepos = GetHomePos(inst)!;
  const pos = inst.getPosition();
  let mindanger = Infinity;
  const bestdest = new Vector3();
  const tests = [2, 3, 4, 5, 6].map(i => ({ rsq: dstUnitsToWorld(i) ** 2, at: new Vector3() }));
  const dest = new Vector3();
  for (let i = 10; i <= 20; i += 5) {
    const r = dstUnitsToWorld(i + inst.random() * 5);
    let theta = 2 * Math.PI * inst.random();
    const dtheta = Math.PI * 0.25;
    for (let attempt = 1; attempt <= 8; attempt++) {
      const offset = FindWalkableOffset(inst.world, pos, theta, r, 1, undefined, true)?.offset;
      if (offset !== undefined) {
        dest.set(offset.x + pos.x, 0, offset.z + pos.z);
        if (homepos.distanceToSquared(dest) < MAX_RANGE_SQ) {
          const [nx, nz] = [offset.x / r, offset.z / r];
          for (const [j, test] of tests.entries()) {
            // Lua's j counts from 1: j - .5 units along the way.
            const along = (j + 0.5) * WORLD_SCALE;
            test.at.set(nx * along + pos.x, 0, nz * along + pos.z);
          }
          let danger = 0;
          for (const v of AllPlayers) {
            if (!v.hasTag('playerghost') && v.IsVisible()) {
              const at = v.getPosition();
              if (at.distanceToSquared(dest) < DANGER_RANGE_SQ) {
                danger = danger + 1;
              }
              for (const test of tests) {
                if (at.distanceToSquared(test.at) < test.rsq) {
                  danger = danger + 1;
                }
              }
            }
          }
          if (danger < mindanger) {
            mindanger = danger;
            bestdest.copy(dest);
            if (danger <= 0) {
              break;
            }
          }
        }
      }
      theta = theta + dtheta;
    }
    if (mindanger <= 0) {
      break;
    }
  }
  if (mindanger < Infinity) {
    self._dodgedest = bestdest;
    self._dodgetime = undefined;
    inst.components.locomotor.walkspeed = dstUnitsToWorld(TUNING.BEEQUEEN_DODGE_SPEED);
    inst.hit_recovery = TUNING.BEEQUEEN_DODGE_HIT_RECOVERY;
    CommonHandlers.UpdateHitRecoveryDelay(inst);
    return true;
  }
  //Reset dodge timer to retry in half the time
  self._dodgetime = t - DODGE_DELAY * 0.5;
  return false;
});

/** brains/beequeenbrain.lua. */
export class BeeQueenBrain extends Brain<Inst> {
  _act?: Act;
  _lastengaged = 0;
  _lastdisengaged = 0;
  _engaged = false;
  _shouldchase = false;
  _dodgedest?: Vector3;
  _dodgetime?: number;

  /** Lua 209-213. */
  protected override OnStop(): void {
    this._dodgedest = undefined;
    this.inst.components.locomotor.walkspeed = dstUnitsToWorld(TUNING.BEEQUEEN_SPEED);
    this.inst.hit_recovery = TUNING.BEEQUEEN_HIT_RECOVERY;
  }

  /** Lua 215-241. */
  protected override OnStart(): void {
    const { inst } = this;
    const root = new PriorityNode(
      [
        WhileNode(
          () => ShouldDodge(this),
          'Dodge',
          new SequenceNode([
            new ParallelNodeAny([
              new WaitNode(MAX_DODGE_TIME),
              new NotDecorator(
                new FailIfSuccessDecorator(
                  new Leash(inst, () => this._dodgedest, dstUnitsToWorld(2), dstUnitsToWorld(2)),
                ),
              ),
            ]),
            new ActionNode(() => this.OnStop()),
          ]),
        ),
        WhileNode(() => ShouldUseSpecialMove(this), 'SpecialMoves', new ActionNode(() => inst.PushEvent(this._act!))),
        WhileNode(() => ShouldChase(this), 'Chase', new ChaseAndAttack(inst)),
        new FaceEntity(
          inst,
          () => GetFaceTargetFn(inst),
          (_inst, target) => KeepFaceTargetFn(inst, target as unknown as PrefabInstance),
        ),
        new ParallelNode([
          new SequenceNode([new WaitNode(FLEE_DELAY), new ActionNode(() => inst.PushEvent('flee'))]),
          new Wander(inst, () => GetHomePos(inst), dstUnitsToWorld(5)),
        ]),
      ],
      0.5,
    );
    this.bt = new BT(inst, root);
  }

  /** Lua 243-247. */
  protected override OnInitializationComplete(): void {
    this.inst.components.knownlocations.RememberLocation('spawnpoint', this.inst.getPosition(), true);
  }
}
