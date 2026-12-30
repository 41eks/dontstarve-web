import type { Vector3 } from 'three';
import { BufferedAction } from '../../stategraphs/src/bufferedaction';
import { performToolWork, type ComponentActionEntity } from '../../stategraphs/src/componentactions';
import type { WorkInst } from '../../componets/src/workable';
import { weighted_random_choice } from '../../prefab/src/util';
import type { BrainEntity, BrainInst, Vec3 } from './types';
import { SpawnPrefab } from '../../prefab/src/SpawnPrefab';

/**
 * actions.lua fn tables for the actions the brains push. EAT's soul and oceanfishable branches are not ported. GOHOME's
 * hideout branch (Lua 2953-2954) is not ported: no ported home has a hideout.
 */
const ACTION_FNS: Readonly<
  Record<string, (doer: BrainInst, target: BrainEntity | undefined, pos: Vec3 | undefined) => boolean | void>
> = {
  POLLINATE: (doer, target) => {
    if (doer.components.pollinator && target) {
      return doer.components.pollinator.Pollinate(target) as boolean | void;
    }
    return undefined;
  },
  EAT: (doer, target) => {
    if (target?.components.edible && doer.components.eater) {
      return doer.components.eater.Eat(target, doer);
    }
    return undefined;
  },
  // actions.lua Lua 2943-2963
  GOHOME: (doer, target, pos) => {
    if (doer.force_onwenthome_message) {
      doer.PushEvent('onwenthome');
    }
    if (target !== undefined) {
      const { spawner, childspawner } = target.components;
      if (spawner) {
        return spawner.GoHome(doer);
      } else if (childspawner) {
        return childspawner.GoHome(doer);
      }
      target.PushEvent?.('onwenthome', { doer });
      doer.remove();
      return true;
    } else if (pos !== undefined) {
      doer.remove();
      return true;
    }
    return undefined;
  },
  // actions.lua Lua 1547-1557. Not ported (Lua 1550-1553): the doer's talker line; no creature with a brain has a talker.
  INTERACT_WITH: (doer, target) => {
    if (target !== undefined && target.components.farmplanttendable !== undefined) {
      if (target.components.farmplanttendable.TendTo(doer)) {
        return true;
      }
    }
    return undefined;
  },
  // actions.lua Lua 1564-1572
  ATTACKPLANT: (doer, target) => {
    if (target !== undefined && target.components.farmplantstress !== undefined) {
      target.components.farmplantstress.SetStressed('happiness', true, doer);
      if (target.components.farmplanttendable) {
        target.components.farmplanttendable.SetTendable(true);
      }
      return true;
    }
    return undefined;
  },
  // actions.lua Lua 5502-5519
  PLANTWEED: (doer, targ) => {
    if (targ?.hasTag('soil')) {
      const new_weed = SpawnPrefab(
        weighted_random_choice(doer.world.weighted_seed_table!),
        targ.getPosition() as Vector3,
      )!;
      new_weed.SoundEmitter?.PlaySound('dontstarve/common/plant');
      new_weed.PushEvent('on_planted', { in_soil: true, doer });
      targ.remove!();
      return true;
    }
    return undefined;
  },
  // actions.lua Lua 2774-2795. Not ported (Lua 2780-2782): markable_proxy, of the YOTB stage.
  MARK: (doer, target) => {
    const [can] = target?.components.markable?.Mark(doer) ?? [false];
    if (can) {
      const contestant = doer as BrainInst & { yotb_post_to_mark?: BrainEntity };
      if (contestant.yotb_post_to_mark) {
        contestant.yotb_post_to_mark = undefined;
      }
      return true;
    }
    return false;
  },
  // actions.lua ACTIONS.WALKTO.fn: walking there was the action.
  WALKTO: () => true,
  // actions.lua Lua 2896-2906
  INVESTIGATE: doer => {
    const investigatePos =
      doer.components.knownlocations !== undefined
        ? doer.components.knownlocations.GetLocation('investigate')
        : undefined;
    if (investigatePos !== undefined) {
      doer.components.knownlocations!.RememberLocation('investigate', undefined);
      //try to get a nearby target
      if (doer.components.combat !== undefined) {
        doer.components.combat.TryRetarget();
      }
      return true;
    }
    return undefined;
  },
};

/** BufferedAction(doer, target, action, invobject, pos, recipe, distance, forced, rotation, arrivedist). */
export function CreateBufferedAction<Target extends BrainEntity>(
  doer: BrainInst,
  target: Target | undefined,
  action:
    | 'POLLINATE'
    | 'GOHOME'
    | 'EAT'
    | 'INVESTIGATE'
    | 'WALKTO'
    | 'INTERACT_WITH'
    | 'ATTACKPLANT'
    | 'PLANTWEED'
    | 'MARK',
  pos?: Vec3,
  distance?: number,
  /** bufferedaction.lua act.validfn. */
  validfn?: () => boolean,
): BufferedAction<string, Target> {
  return new BufferedAction(
    action,
    () => ACTION_FNS[action](doer, target, pos),
    () => doer.isValid() && (target === undefined || target.isValid()) && (validfn?.() ?? true),
    { target, pos, distance },
  );
}

/** The actions a follower works beside its leader with (actions.lua DoToolWork). */
export type AssistWorkAction = 'MINE' | 'CHOP' | 'DIG';

/**
 * BufferedAction(doer, target, ACTIONS.<work>) without an invobject: the doer works as its worker component says, or
 * for 1. ValidToolWork (Lua 1741-1747) is the action's validfn.
 */
export function CreateWorkAction(
  doer: BrainInst,
  target: BrainEntity,
  action: AssistWorkAction,
): BufferedAction<AssistWorkAction, BrainEntity> {
  return new BufferedAction(
    action,
    () => performToolWork(action, target as unknown as ComponentActionEntity, doer as unknown as WorkInst),
    () =>
      doer.isValid() &&
      target.isValid() &&
      target.components.workable?.CanBeWorked() === true &&
      target.components.workable.GetWorkAction() === action,
    { target },
  );
}
