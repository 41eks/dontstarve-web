import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { Vector3 } from 'three';
import { AvoidElectricFence } from '../../behaviours/src/avoidelectricfence';
import { ActionNode, BT, PriorityNode, WhileNode } from '../../behaviours/src/behaviourtree';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { Leash } from '../../behaviours/src/leash';
import { Panic } from '../../behaviours/src/panic';
import { RunAway, type RunAwayHunterParams } from '../../behaviours/src/runaway';
import { Wander } from '../../behaviours/src/wander';
import type { CombatInst } from '../../componets/src/combat';
import { luaFunction } from '../../componets/src/luaTrace';
import type { BeeGuardInstance as Inst } from '../../prefab/src/beeguard';
import type { BeeQueenInstance } from '../../prefab/src/beequeen';
import { BEEGUARD_CONFIG as CONFIG } from '../../prefab/src/generated/beeguard.schema';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { Brain } from './brain';
import * as BrainCommon from './braincommon';

const { tuning: TUNING } = CONFIG;

// Lua 14-16
const GetQueen = luaFunction('GetQueen', (inst: Inst): BeeQueenInstance | undefined => inst.GetQueen(inst));

// Lua 18-21
const GetQueenPos = luaFunction('GetQueenPos', (inst: Inst): Vector3 | undefined => GetQueen(inst)?.getPosition());

// Lua 23-25
const GetQueenOffset = luaFunction('GetQueenOffset', (inst: Inst) =>
  inst.components.knownlocations.GetLocation('queenoffset'),
);

// Lua 27-33
const GetGuardPos = luaFunction('GetGuardPos', (inst: Inst): Vector3 | undefined => {
  const pos = GetQueenPos(inst);
  if (pos !== undefined) {
    const offset = GetQueenOffset(inst);
    return offset !== undefined ? new Vector3(offset.x, offset.y, offset.z).add(pos) : pos;
  }
  return undefined;
});

// Lua 35-41
const ShouldPanic = luaFunction('ShouldPanic', (self: BeeGuardBrain): boolean => {
  if (BrainCommon.ShouldTriggerPanic(self.inst)) {
    self._shouldchase = false;
    return true;
  }
  return false;
});

// Lua 43-49
const ShouldAvoidElectricFence = luaFunction('ShouldAvoidElectricFence', (self: BeeGuardBrain): boolean => {
  if (BrainCommon.ShouldAvoidElectricFence(self.inst)) {
    self._shouldchase = false;
    return true;
  }
  return false;
});

// Lua 51-67
const ShouldChase = luaFunction('ShouldChase', (self: BeeGuardBrain): boolean => {
  const { inst } = self;
  const queen = GetQueen(inst);
  const target = inst.components.combat.target as PrefabInstance | undefined;
  if (
    queen === undefined ||
    GetQueenOffset(inst) === undefined ||
    inst._focustarget !== undefined ||
    (target !== undefined &&
      target.isValid() &&
      target.IsNear(queen, dstUnitsToWorld(TUNING.BEEGUARD_AGGRO_DIST + (self._shouldchase ? 3 : 0))))
  ) {
    self._shouldchase = true;
    return true;
  }
  self._shouldchase = false;
  inst.components.combat.SetTarget(undefined);
  return false;
});

// Lua 69-72
const ShouldDodge = luaFunction(
  'ShouldDodge',
  (inst: Inst): boolean => inst.components.combat.HasTarget() && inst.components.combat.InCooldown(),
);

// Lua 74-76
const ShouldHoldFormation = luaFunction(
  'ShouldHoldFormation',
  (inst: Inst): boolean => GetQueenOffset(inst) !== undefined && GetQueen(inst) !== undefined,
);

// Lua 78-88
const RUN_AWAY_PARAMS: RunAwayHunterParams = {
  tags: ['_combat', '_health'],
  notags: ['bee', 'playerghost', 'INLIMBO'],
  fn: guy => {
    const { health, combat } = (guy as unknown as CombatInst).components;
    return !health!.IsDead() && (guy.hasTag('player') || combat!.target?.hasTag('bee') === true);
  },
};

// Lua 90-91
const RUN_AWAY_DIST = dstUnitsToWorld(3);
const STOP_RUN_AWAY_DIST = dstUnitsToWorld(6);

/** brains/beeguardbrain.lua. */
export class BeeGuardBrain extends Brain<Inst> {
  _shouldchase = false;

  /** Lua 93-116. */
  protected override OnStart(): void {
    const { inst } = this;
    const root = new PriorityNode(
      [
        WhileNode(() => ShouldPanic(this), 'Panic', new Panic(inst)),
        WhileNode(() => ShouldAvoidElectricFence(this), 'AvoidElectricFence', new AvoidElectricFence(inst)),
        WhileNode(
          () => ShouldChase(this),
          'BreakFormation',
          new PriorityNode(
            [
              WhileNode(
                () => ShouldDodge(inst),
                'Dodge',
                new RunAway(inst, RUN_AWAY_PARAMS, RUN_AWAY_DIST, STOP_RUN_AWAY_DIST),
              ),
              new ChaseAndAttack(inst),
            ],
            0.5,
          ),
        ),
        WhileNode(
          () => ShouldHoldFormation(inst),
          'HoldFormation',
          new PriorityNode(
            [
              new Leash(inst, () => GetGuardPos(inst), dstUnitsToWorld(0.5), dstUnitsToWorld(0.5)),
              new ActionNode(() => inst.FaceAwayFromPoint(GetQueenPos(inst)!), 'BackToBack'),
            ],
            0.5,
          ),
        ),
        new Wander(inst, () => GetGuardPos(inst), dstUnitsToWorld(8)),
      ],
      0.5,
    );
    this.bt = new BT(inst, root);
  }
}
