import {
  ActionNode,
  ConditionNode,
  IfThenDoWhileNode,
  LoopNode,
  ParallelNode,
  WaitNode,
  WhileNode,
  type BehaviourContext,
  type BehaviourNode,
} from '../../behaviours/src/behaviourtree';
import { AvoidElectricFence } from '../../behaviours/src/avoidelectricfence';
import { CreateWorkAction, type AssistWorkAction } from '../../behaviours/src/bufferedaction';
import { ChattyNode, type ChatterLines } from '../../behaviours/src/chattynode';
import { DoAction } from '../../behaviours/src/doaction';
import { Panic } from '../../behaviours/src/panic';
import { FindEntity } from '../../behaviours/src/simutil';
import type { BrainEntity, BrainInst } from '../../behaviours/src/types';
import type { BufferedAction } from '../../stategraphs/src/bufferedaction';
import { WORLD_SCALE } from '../../prefab/src/tile';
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
 * TryLuckRoll is the plain chance, the project has no luck stat. With `chatty` the inst talks as it panics.
 */
export const PanicWhenScared = luaFunction(
  'PanicWhenScared',
  (inst: PanicWhenScaredInst, loseloyaltychance?: number, chatty?: string | ChatterLines): BehaviourNode => {
    let scareendtime = 0;
    const stopListening = inst.ListenForEvent('epicscare', (_inst, data) => {
      scareendtime = Math.max(scareendtime, data.duration + inst.getTime() + inst.random());
    });

    let panicscarednode: BehaviourNode = new Panic(inst);

    if (chatty !== undefined) {
      panicscarednode = new ChattyNode(inst as unknown as BrainInst, chatty, panicscarednode);
    }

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

// Lua 196-444: a follower helps with the work it sees its leader do.

const MINE_TAGS = ['MINE_workable'];
const MINE_CANT_TAGS = ['carnivalgame_part', 'event_trigger', 'waxedplant'];
const CHOP_TAGS = ['CHOP_workable'];
const CHOP_CANT_TAGS = ['carnivalgame_part', 'event_trigger', 'waxedplant'];
const DIG_ONEOF_TAGS = ['farm_debris', 'tree'];
const DIG_CANT_TAGS = ['carnivalgame_part', 'event_trigger', 'waxedplant'];
/** tuning.lua 6686-6687. */
const FOLLOWER_HELP_LEADERDIST = 18;
const FOLLOWER_HELP_FINDDIST = 6;

type AssistLeader = BrainEntity & { readonly sg?: { hasAnyStateTag(...tags: readonly string[]): boolean } };

/** Lua 210-212. */
const GetLeader = (inst: BrainInst): AssistLeader | undefined =>
  (inst.components as { readonly follower?: { GetLeader(): AssistLeader | undefined } }).follower?.GetLeader();

/** Lua 216-218. `monster` is a poison birch's, which is not ported; no tree has it. */
const IsDeciduousTreeMonster = (guy: BrainEntity & { readonly monster?: unknown }): boolean =>
  // conventions-allow prefab-id-branch: braincommon.lua's own test of the tree's prefab.
  guy.monster !== undefined && guy.monster !== false && guy.prefab === 'deciduoustree';

/** Lua 220-222. */
const FindDeciduousTreeMonster = (inst: BrainInst, finddist: number): BrainEntity | undefined =>
  FindEntity(inst, finddist / 3, IsDeciduousTreeMonster, CHOP_TAGS);

/** Lua 226-228: we include trees, so make sure it's a diggable tree (i.e. stump). */
const IsDigValid = (guy: BrainEntity): boolean =>
  guy.components.workable !== undefined && guy.components.workable.GetWorkAction() === 'DIG';

type AssistTest = (inst: BrainInst, leaderdist: number, finddist: number) => boolean;

export interface AssistLeaderDefault {
  /** CHOP's and DIG's Starter name their second argument finddist, but get the leaderdist too (Lua 319, 359). */
  readonly Starter: AssistTest;
  readonly KeepGoing: AssistTest;
  readonly FindNew: (inst: BrainInst, leaderdist: number, finddist: number) => BufferedAction | undefined;
}

/** Lua 289-409. Not ported: TILL (Lua 392-408); it needs a merm_tool to till with and a merm_soil_marker. */
export const AssistLeaderDefaults: Readonly<Record<AssistWorkAction, AssistLeaderDefault>> = {
  MINE: {
    Starter: luaFunction('AssistLeaderDefaults.MINE.Starter', inst => {
      const leader = GetLeader(inst);
      return leader?.sg !== undefined && leader.sg.hasAnyStateTag('mining');
    }),
    KeepGoing: luaFunction('AssistLeaderDefaults.MINE.KeepGoing', (inst, leaderdist) => {
      const leader = GetLeader(inst);
      return leader !== undefined && inst.IsNear(leader, leaderdist);
    }),
    FindNew: luaFunction('AssistLeaderDefaults.MINE.FindNew', (inst, _leaderdist, finddist) => {
      let target = FindEntity(inst, finddist, undefined, MINE_TAGS, MINE_CANT_TAGS);
      if (target === undefined) {
        const leader = GetLeader(inst);
        if (leader) {
          target = FindEntity(leader, finddist, undefined, MINE_TAGS, MINE_CANT_TAGS);
        }
      }
      return target !== undefined ? CreateWorkAction(inst, target, 'MINE') : undefined;
    }),
  },
  CHOP: {
    Starter: luaFunction('AssistLeaderDefaults.CHOP.Starter', (inst, finddist) => {
      if (inst.tree_target !== undefined) {
        return true;
      }
      const leader = GetLeader(inst);
      return (
        (leader?.sg !== undefined && leader.sg.hasAnyStateTag('chopping', 'spinning')) ||
        FindDeciduousTreeMonster(inst, finddist) !== undefined
      );
    }),
    KeepGoing: luaFunction('AssistLeaderDefaults.CHOP.KeepGoing', (inst, leaderdist, finddist) => {
      if (inst.tree_target !== undefined) {
        return true;
      }
      const leader = GetLeader(inst);
      return (
        (leader !== undefined && inst.IsNear(leader, leaderdist)) ||
        FindDeciduousTreeMonster(inst, finddist) !== undefined
      );
    }),
    FindNew: luaFunction('AssistLeaderDefaults.CHOP.FindNew', (inst, _leaderdist, finddist) => {
      let target = FindEntity(inst, finddist, undefined, CHOP_TAGS, CHOP_CANT_TAGS);
      if (target === undefined) {
        const leader = GetLeader(inst);
        if (leader) {
          target = FindEntity(leader, finddist, undefined, CHOP_TAGS, CHOP_CANT_TAGS);
        }
      }
      if (target === undefined) {
        return undefined;
      }
      if (inst.tree_target !== undefined) {
        target = inst.tree_target;
        inst.tree_target = undefined;
      } else {
        target = FindDeciduousTreeMonster(inst, finddist) ?? target;
      }
      return CreateWorkAction(inst, target, 'CHOP');
    }),
  },
  DIG: {
    Starter: luaFunction('AssistLeaderDefaults.DIG.Starter', inst => {
      if (inst.stump_target !== undefined) {
        return true;
      }
      const leader = GetLeader(inst);
      return leader?.sg !== undefined && leader.sg.hasAnyStateTag('digging');
    }),
    KeepGoing: luaFunction('AssistLeaderDefaults.DIG.KeepGoing', (inst, leaderdist) => {
      if (inst.stump_target) {
        return true;
      }
      const leader = GetLeader(inst);
      return leader !== undefined && inst.IsNear(leader, leaderdist);
    }),
    FindNew: luaFunction('AssistLeaderDefaults.DIG.FindNew', (inst, _leaderdist, finddist) => {
      let target = FindEntity(inst, finddist, IsDigValid, undefined, DIG_CANT_TAGS, DIG_ONEOF_TAGS);
      if (target === undefined) {
        const leader = GetLeader(inst);
        if (leader) {
          target = FindEntity(leader, finddist, IsDigValid, undefined, DIG_CANT_TAGS, DIG_ONEOF_TAGS);
        }
      }
      if (target === undefined) {
        return undefined;
      }
      if (inst.stump_target !== undefined) {
        target = inst.stump_target;
        inst.stump_target = undefined;
      }
      return CreateWorkAction(inst, target, 'DIG');
    }),
  },
};

/** What NodeAssistLeaderDoAction takes; the distances are world units. */
export interface AssistLeaderParameters {
  readonly action: AssistWorkAction;
  readonly chatterstring?: string | ChatterLines;
  readonly starter?: AssistTest;
  readonly keepgoing?: AssistTest;
  readonly finder?: AssistLeaderDefault['FindNew'];
  readonly keepgoing_leaderdist?: number;
  readonly finder_finddist?: number;
  readonly shouldrun?: boolean;
}

/**
 * Lua 414-442. NOTES(JBK): This helps followers do a task once they see the leader is doing an act. Since actions are
 * very context sensitive, there are defaults above to help clarify context.
 */
export const NodeAssistLeaderDoAction = luaFunction(
  'NodeAssistLeaderDoAction',
  (self: { readonly inst: BrainInst }, parameters: AssistLeaderParameters): BehaviourNode => {
    const { action } = parameters;
    const defaults = AssistLeaderDefaults[action];

    const starter = parameters.starter ?? defaults.Starter;
    const keepgoing = parameters.keepgoing ?? defaults.KeepGoing;
    const finder = parameters.finder ?? defaults.FindNew;

    const keepgoing_leaderdist = parameters.keepgoing_leaderdist ?? FOLLOWER_HELP_LEADERDIST * WORLD_SCALE;
    const finder_finddist = parameters.finder_finddist ?? FOLLOWER_HELP_FINDDIST * WORLD_SCALE;

    const ifnode = luaFunction('ifnode', () => starter(self.inst, keepgoing_leaderdist, finder_finddist));
    const whilenode = luaFunction('whilenode', () => keepgoing(self.inst, keepgoing_leaderdist, finder_finddist));
    const findnode = luaFunction('findnode', () => finder(self.inst, keepgoing_leaderdist, finder_finddist));

    const chatty = parameters.chatterstring;
    const looper =
      chatty !== undefined
        ? new LoopNode([
            new ConditionNode(whilenode),
            new ChattyNode(
              self.inst,
              chatty,
              new DoAction(self.inst, findnode, 'DoAction_Chatty', parameters.shouldrun, 3),
            ),
          ])
        : new LoopNode([
            new ConditionNode(whilenode),
            new DoAction(self.inst, findnode, 'DoAction_NoChatty', parameters.shouldrun, 3),
          ]);

    return IfThenDoWhileNode(ifnode, whilenode, action, looper);
  },
);
