import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { Vector3 } from 'three';
import {
  BT,
  ConditionWaitNode,
  FailIfSuccessDecorator,
  ParallelNode,
  PriorityNode,
  SequenceNode,
  WaitNode,
  WhileNode,
} from '../../behaviours/src/behaviourtree';
import { ChaseAndAttack } from '../../behaviours/src/chaseandattack';
import { FaceEntity } from '../../behaviours/src/faceentity';
import { Leash } from '../../behaviours/src/leash';
import { DEGREES } from '../../behaviours/src/simutil';
import type { BrainEntity } from '../../behaviours/src/types';
import { Wander } from '../../behaviours/src/wander';
import type { CombatInst } from '../../componets/src/combat';
import type { KnownLocation } from '../../componets/src/knownlocations';
import { luaFunction } from '../../componets/src/luaTrace';
import { SHADOWTHRALL_HANDS_CONFIG as CONFIG } from '../../prefab/src/generated/shadowthrall_hands.schema';
import type { ShadowThrallHandsInstance as Inst } from '../../prefab/src/shadowthrall_hands';
import { Brain } from './brain';

/** brains/shadowthrall_hands_brain.lua. */

// Lua 5-6, in DST units.
const { WANDER_DIST, FORMATION_DIST } = CONFIG.brainConstants;

// Lua 12-14
export const GetHome = luaFunction('GetHome', (inst: Inst): KnownLocation | undefined =>
  inst.components.knownlocations.GetLocation('spawnpoint'),
);

// Lua 16-23
export const GetTarget = luaFunction('GetTarget', (inst: Inst): CombatInst | undefined => {
  const target = inst.components.combat.target;
  if (target !== undefined) {
    return target;
  }
  const horns = inst.components.entitytracker.GetEntity('horns');
  return horns !== undefined && horns.sg !== undefined ? horns.sg.statemem.devoured : undefined;
});

// Lua 25-31
export const IsTarget = luaFunction('IsTarget', (inst: Inst, target: CombatInst | undefined): boolean => {
  if (inst.components.combat.TargetIs(target)) {
    return true;
  }
  const horns = inst.components.entitytracker.GetEntity('horns');
  return horns !== undefined && horns.sg !== undefined && horns.sg.statemem.devoured === target && target !== undefined;
});

// Lua 33-36
export const GetTargetPos = luaFunction('GetTargetPos', (inst: Inst): Vector3 | undefined => {
  const target = GetTarget(inst);
  return target !== undefined ? target.getPosition().clone() : undefined;
});

// Lua 38-48
export const GetFormationPos = luaFunction('GetFormationPos', (inst: Inst): Vector3 | undefined => {
  if (inst.formation !== undefined) {
    const pos = GetTargetPos(inst);
    if (pos !== undefined) {
      const angle = inst.formation * DEGREES;
      pos.x = pos.x + Math.cos(angle) * dstUnitsToWorld(FORMATION_DIST);
      pos.z = pos.z - Math.sin(angle) * dstUnitsToWorld(FORMATION_DIST);
      return pos;
    }
  }
  return undefined;
});

// Lua 50-58
export const IsTheirTurnToAttack = luaFunction('IsTheirTurnToAttack', (inst: Inst, name: string): boolean => {
  const teammate = inst.components.entitytracker.GetEntity(name);
  return (
    teammate !== undefined &&
    teammate.sg !== undefined &&
    teammate.sg.mem.lastattack !== undefined &&
    teammate.sg.mem.lastattack < inst.sg.mem.lastattack! &&
    teammate.components.combat !== undefined &&
    inst.components.combat.TargetIs(teammate.components.combat.target ?? teammate.sg.statemem.devoured)
  );
});

// Lua 60-72
export const IsMyTurnToAttack = luaFunction('IsMyTurnToAttack', (inst: Inst): boolean => {
  if (inst.sg.hasStateTag('running')) {
    return true;
  } else if (inst.components.combat.InCooldown()) {
    return false;
  } else if (
    inst.sg.mem.lastattack !== undefined &&
    (IsTheirTurnToAttack(inst, 'horns') || IsTheirTurnToAttack(inst, 'wings'))
  ) {
    return false;
  }
  return true;
});

/** brains/shadowthrall_hands_brain.lua. */
export class ShadowThrallHandsBrain extends Brain<Inst> {
  /** Lua 74-100. */
  protected override OnStart(): void {
    const inst = this.inst;
    const range = CONFIG.combat.range;
    const root = new PriorityNode(
      [
        WhileNode(
          luaFunction('@76:12', () => !IsMyTurnToAttack(inst)),
          'WaitingTurn',
          new PriorityNode(
            [
              new FailIfSuccessDecorator(
                new Leash(inst, () => GetFormationPos(inst), dstUnitsToWorld(2), dstUnitsToWorld(0.5)),
              ),
              new FailIfSuccessDecorator(
                new Leash(inst, () => GetTargetPos(inst), dstUnitsToWorld(range + 2), dstUnitsToWorld(range - 2)),
              ),
              new FaceEntity(
                inst,
                () => GetTarget(inst) as BrainEntity | undefined,
                (_, target) => IsTarget(inst, target as unknown as CombatInst),
              ),
            ],
            0.5,
          ),
        ),
        new ParallelNode([
          new ChaseAndAttack(inst),
          new SequenceNode([
            new WaitNode(1),
            new ConditionWaitNode(() => {
              if (!inst.sg.hasStateTag('attack') && IsMyTurnToAttack(inst)) {
                inst.PushEvent('doattack', { target: inst.components.combat.target });
              }
              return false;
            }, 'ForceAttack'),
          ]),
        ]),
        new Wander(inst, () => GetHome(inst), dstUnitsToWorld(WANDER_DIST)),
      ],
      0.5,
    );

    this.bt = new BT(inst, root);
  }
}
