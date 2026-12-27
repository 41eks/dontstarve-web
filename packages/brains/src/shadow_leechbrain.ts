import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { Vector3 } from 'three';
import { ActionNode, BT, PriorityNode, WhileNode } from '../../behaviours/src/behaviourtree';
import { FaceEntity } from '../../behaviours/src/faceentity';
import { Leash } from '../../behaviours/src/leash';
import type { BrainEntity } from '../../behaviours/src/types';
import { Wander } from '../../behaviours/src/wander';
import { luaFunction } from '../../componets/src/luaTrace';
import { SHADOW_LEECH_CONFIG as CONFIG } from '../../prefab/src/generated/shadow_leech.schema';
import type { ShadowLeechDaywalker, ShadowLeechInstance as Inst } from '../../prefab/src/shadow_leech';
import { Brain } from './brain';

declare module '../../componets/src/entityEvents' {
  interface EntityEventData {
    /** shadow_leechbrain.lua Jump, at the leech: the daywalker it jumps at. */
    jump: ShadowLeechDaywalker;
    /** shadow_leechbrain.lua Jump, at the daywalker: the leech that jumps at it. */
    incoming_jump: Inst;
  }
}

/** brains/shadow_leechbrain.lua. */

// Lua 5, in DST units.
const JUMP_DIST = CONFIG.brain.jumpDistance;

// Lua 11-13
export const GetTarget = luaFunction('GetTarget', (inst: Inst): ShadowLeechDaywalker | undefined =>
  inst.components.entitytracker.GetEntity('daywalker'),
);

// Lua 15-18
export const GetTargetPos = luaFunction('GetTargetPos', (inst: Inst): Vector3 | undefined => {
  const target = GetTarget(inst);
  return target !== undefined ? target.getPosition() : undefined;
});

// Lua 20-22
export const KeepTarget = luaFunction('KeepTarget', (_inst: Inst, target: BrainEntity): boolean => target.isValid());

// Lua 24-27
export const ShouldJump = luaFunction('ShouldJump', (inst: Inst): boolean => {
  const target = GetTarget(inst);
  return inst.IsNear(target, dstUnitsToWorld(JUMP_DIST));
});

/** Lua 7-9: brains/shadow_leechbrain.lua `Shadow_LeechBrain`. */
export class Shadow_LeechBrain extends Brain<Inst> {
  // Lua 29-49
  protected override OnStart(): void {
    const { inst } = this;
    const { leash } = CONFIG.brain;
    const root = new PriorityNode(
      [
        WhileNode(
          () => !inst.sg.hasStateTag('jumping'),
          '<jump guard>',
          new PriorityNode(
            [
              WhileNode(
                () => ShouldJump(inst),
                'Jump',
                new ActionNode(() => {
                  const target = GetTarget(inst);
                  if (target !== undefined) {
                    inst.PushEvent('jump', target);
                    target.PushEvent('incoming_jump', inst);
                  }
                }),
              ),
              new Leash(
                inst,
                () => GetTargetPos(inst),
                dstUnitsToWorld(leash.maxDist),
                dstUnitsToWorld(leash.returnDist),
                leash.running,
              ),
              new FaceEntity(
                inst,
                () => GetTarget(inst),
                (_, target) => KeepTarget(inst, target),
              ),
              new Wander(inst),
            ],
            CONFIG.brain.jumpPeriod,
          ),
        ),
      ],
      CONFIG.brain.period,
    );
    this.bt = new BT(inst, root);
  }
}
