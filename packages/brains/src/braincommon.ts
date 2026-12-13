import { WhileNode, type BehaviourNode } from '../../behaviours/src/behaviourtree';
import { AvoidElectricFence } from '../../behaviours/src/avoidelectricfence';
import { Panic } from '../../behaviours/src/panic';
import type { BrainInst } from '../../behaviours/src/types';
import { luaFunction } from '../../componets/src/luaTrace';

/** brains/braincommon.lua: only the panic triggers shared by the ported brains. */
export const ShouldTriggerPanic = luaFunction('ShouldTriggerPanic', (inst: Pick<BrainInst, 'components'>): boolean => {
  const { health, hauntable } = inst.components;
  return !!(health && (health.takingfiredamage || (health.GetLunarBurnFlags?.() ?? 0) !== 0)) || !!hauntable?.panic;
});

export const PanicTrigger = luaFunction(
  'BrainCommon.PanicTrigger',
  (inst: Pick<BrainInst, 'components'>): BehaviourNode =>
    WhileNode(
      luaFunction('function@93', () => ShouldTriggerPanic(inst)),
      'PanicTrigger',
      new Panic(inst),
    ),
);

export const ShouldAvoidElectricFence = luaFunction(
  'ShouldAvoidElectricFence',
  (inst: BrainInst): boolean => inst.panic_electric_field !== undefined,
);

export const ElectricFencePanicTrigger = luaFunction(
  'BrainCommon.ElectricFencePanicTrigger',
  (inst: BrainInst): BehaviourNode =>
    WhileNode(
      luaFunction('function@105', () => ShouldAvoidElectricFence(inst)),
      'ElectricShock',
      new AvoidElectricFence(inst),
    ),
);

/** The shadow creature a hermitcrabtea_moon_tree_blossom_buff scares sets `_shadow_creature_panic_task`. */
export interface ShadowCreaturePanicInst extends Pick<BrainInst, 'components'> {
  readonly _shadow_creature_panic_task?: unknown;
}

export const ShouldTriggerPanicShadowCreature = luaFunction(
  'ShouldTriggerPanicShadowCreature',
  // Set by hermitcrabtea_moon_tree_blossom_buff. Expand this to a better system if we do more with panicking shadow creatures
  (inst: ShadowCreaturePanicInst): boolean => inst._shadow_creature_panic_task !== undefined,
);

export const PanicTriggerShadowCreature = luaFunction(
  'BrainCommon.PanicTriggerShadowCreature',
  (inst: ShadowCreaturePanicInst): BehaviourNode =>
    WhileNode(
      luaFunction('function@120', () => ShouldTriggerPanicShadowCreature(inst)),
      'PanicTriggerShadowCreature',
      new Panic(inst),
    ),
);
