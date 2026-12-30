import {
  ActionNode,
  LoopNode,
  ParallelNode,
  WaitNode,
  WhileNode,
  type BehaviourContext,
  type BehaviourNode,
} from '../../behaviours/src/behaviourtree';
import { AvoidElectricFence } from '../../behaviours/src/avoidelectricfence';
import { Panic } from '../../behaviours/src/panic';
import type { BrainInst } from '../../behaviours/src/types';
import type { EventListening } from '../../componets/src/entityEvents';
import { luaFunction } from '../../componets/src/luaTrace';
import { HasDebuff } from '../../prefab/src/debuffs';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';

/** brains/braincommon.lua: only the panic triggers shared by the ported brains. */
export const ShouldTriggerPanic = luaFunction('ShouldTriggerPanic', (inst: Pick<BrainInst, 'components'>): boolean => {
  const { health, hauntable } = inst.components;
  return !!(health && (health.takingfiredamage || (health.GetLunarBurnFlags?.() ?? 0) !== 0)) || !!hauntable?.panic;
});

export const PanicTrigger = luaFunction(
  'BrainCommon.PanicTrigger',
  (inst: Pick<BrainInst, 'components'>): BehaviourNode =>
    WhileNode(
      luaFunction('function@94', () => ShouldTriggerPanic(inst)),
      'PanicTrigger',
      new Panic(inst),
    ),
);

/** The entity PanicWhenScared listens on: epicscare starts the scare, the follower may lose its leader. */
export interface PanicWhenScaredInst extends Pick<BrainInst, 'components'>, BehaviourContext, EventListening {
  readonly components: BrainInst['components'] & {
    readonly combat?: { SetTarget(target: undefined): void };
    readonly follower?: { GetLeader(): unknown; GetLoyaltyPercent(): number; SetLeader(leader: undefined): void };
  };
}

/**
 * BrainCommon.PanicWhenScared: panic while an epicscare lasts, dropping the combat target as the scare starts and
 * ends. With a loseloyaltychance a parallel loop checks every 3 seconds whether a loyal follower leaves its leader;
 * TryLuckRoll is the plain chance, the project has no luck stat. Not ported: the chatty wrapper, which no ported
 * brain passes.
 */
export const PanicWhenScared = luaFunction(
  'PanicWhenScared',
  (inst: PanicWhenScaredInst, loseloyaltychance?: number): BehaviourNode => {
    let scareendtime = 0;
    const stopListening = inst.ListenForEvent('epicscare', (_inst, data) => {
      scareendtime = Math.max(scareendtime, data.duration + inst.getTime() + inst.random());
    });

    let panicscarednode: BehaviourNode = new Panic(inst);

    if (loseloyaltychance !== undefined && loseloyaltychance > 0) {
      panicscarednode = new ParallelNode([
        panicscarednode,
        new LoopNode([
          new WaitNode(3),
          new ActionNode(() => {
            const follower = inst.components.follower;
            const leader = follower?.GetLeader();
            if (
              follower !== undefined &&
              leader !== undefined &&
              follower.GetLoyaltyPercent() > 0 &&
              inst.random() <= loseloyaltychance
            ) {
              follower.SetLeader(undefined);
            }
          }),
        ]),
      ]);
    }

    let scared = false;
    const node = WhileNode(
      () => {
        if (inst.getTime() < scareendtime !== scared) {
          inst.components.combat?.SetTarget(undefined);
          scared = !scared;
        }
        return scared;
      },
      'PanicScared',
      panicscarednode,
    );

    const _OnStop = node.OnStop;
    node.OnStop = () => {
      stopListening();
      _OnStop?.();
    };

    return node;
  },
);

const IsUnderIpecacsyrupEffect = luaFunction('IsUnderIpecacsyrupEffect', (inst: PrefabInstance): boolean =>
  HasDebuff(inst, 'ipecacsyrup_buff'),
);

/** Lua 185-192: panic while an ipecacsyrup_buff lasts. */
export const IpecacsyrupPanicTrigger = luaFunction(
  'BrainCommon.IpecacsyrupPanicTrigger',
  (inst: PrefabInstance & Pick<BrainInst, 'components'>): BehaviourNode =>
    WhileNode(
      luaFunction('function@192', () => IsUnderIpecacsyrupEffect(inst)),
      'IpecacsyrupPanicTrigger',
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
      luaFunction('function@106', () => ShouldAvoidElectricFence(inst)),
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
      luaFunction('function@121', () => ShouldTriggerPanicShadowCreature(inst)),
      'PanicTriggerShadowCreature',
      new Panic(inst),
    ),
);
