import { type StateGraphOwner, EventHandler, State, StateGraphInstance, TimeEvent } from './stategraph.ts';
import type { StateDefinition } from './stategraph.ts';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import type { InstanceAnimState } from '../../prefab/src/instanceAnimState';

export type BernieStateName = 'idle' | 'idle_nodir' | 'activate' | 'deactivate';
export type BernieBigStateName = 'idle' | 'idle_nodir' | 'activate' | 'deactivate';

/** What SGbernie.lua and SGberniebig.lua read from bernie_active.lua / bernie_big.lua. */
export interface BernieStateInst extends StateGraphOwner {
  readonly AnimState: InstanceAnimState;
  /** AnimState:SetTime on the clip just played. */
  setAnimationTime(seconds: number): void;
  /** inst.components.health:SetInvincible */
  setInvincible(invincible: boolean): void;
  GoInactive(): void;
}

type Graph<Name extends string> = StateGraphInstance<BernieStateInst, Name>;

/** idle_nodir's facing switch at .5 seconds: idle_loop continues from the time idle_loop_nodir reached. */
const switchToIdleLoop = <Name extends string>(inst: Graph<Name>['inst']) => {
  inst.AnimState.PlayAnimation('idle_loop', true);
  inst.setAnimationTime(0.5);
};

/**
 * stategraphs/SGbernie.lua, initial state `activate`. The sounds, Transform facing modes, locomotor states, taunt,
 * hit and death are not ported.
 */
const bernieStates: StateDefinition<BernieStateInst, BernieStateName>[] = [
  State<BernieStateInst, BernieStateName>({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: inst => {
      if (!inst.AnimState.IsCurrentAnimation('idle_loop')) {
        inst.AnimState.PlayAnimation('idle_loop', true);
      }
      inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
    },
    ontimeout: inst => inst.sg.goToState('idle'),
  }),
  State<BernieStateInst, BernieStateName>({
    name: 'idle_nodir',
    tags: ['idle', 'canrotate'],
    onenter: inst => {
      inst.AnimState.PlayAnimation('idle_loop_nodir');
      inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
    },
    timeline: [TimeEvent(0.5, switchToIdleLoop)],
    ontimeout: inst => inst.sg.goToState('idle'),
  }),
  State<BernieStateInst, BernieStateName>({
    name: 'activate',
    tags: ['busy', 'canrotate'],
    onenter: inst => inst.AnimState.PlayAnimation('activate'),
    events: [EventHandler('animover', inst => inst.sg.goToState('idle_nodir'))],
  }),
  State<BernieStateInst, BernieStateName>({
    name: 'deactivate',
    tags: ['busy', 'deactivating'],
    onenter: inst => inst.AnimState.PlayAnimation('deactivate'),
    events: [EventHandler('animover', inst => inst.GoInactive())],
  }),
];

/**
 * stategraphs/SGberniebig.lua, initial state `activate`. The DynamicShadow easing, sounds, facing modes, locomotion,
 * combat, hit, death, hop and sink states are not ported.
 */
const bernieBigStates: StateDefinition<BernieStateInst, BernieBigStateName>[] = [
  State<BernieStateInst, BernieBigStateName>({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: inst => inst.AnimState.PlayAnimation('idle_loop', true),
  }),
  State<BernieStateInst, BernieBigStateName>({
    name: 'idle_nodir',
    tags: ['idle', 'canrotate'],
    onenter: inst => {
      inst.AnimState.PlayAnimation('idle_loop_nodir');
      inst.sg.setTimeout(0.5);
    },
    ontimeout: switchToIdleLoop,
    // V2C: shouldn't happen
    events: [EventHandler('animqueueover', inst => inst.sg.goToState('idle'))],
  }),
  State<BernieStateInst, BernieBigStateName>({
    name: 'activate',
    tags: ['busy', 'canrotate'],
    onenter: inst => inst.AnimState.PlayAnimation('activate'),
    events: [EventHandler('animover', inst => inst.sg.goToState('idle_nodir'))],
  }),
  State<BernieStateInst, BernieBigStateName>({
    name: 'deactivate',
    tags: ['busy', 'deactivating', 'noattack'],
    onenter: inst => {
      inst.AnimState.PlayAnimation('deactivate');
      inst.AnimState.PushAnimation('deactivate_pst');
      inst.setInvincible(true);
    },
    events: [EventHandler('animqueueover', inst => inst.GoInactive())],
    onexit: inst => inst.setInvincible(false),
  }),
];

/** SetStateGraph("SGbernie") / SetStateGraph("SGberniebig"): both start in `activate`. */
export function createBernieStateGraph(
  inst: BernieStateInst,
  big: false,
  scheduler: GameTimeScheduler,
): Graph<BernieStateName>;
export function createBernieStateGraph(
  inst: BernieStateInst,
  big: true,
  scheduler: GameTimeScheduler,
): Graph<BernieBigStateName>;
export function createBernieStateGraph(inst: BernieStateInst, big: boolean, scheduler: GameTimeScheduler) {
  const sg = new StateGraphInstance(inst, big ? bernieBigStates : bernieStates, [], scheduler);
  sg.goToState('activate');
  return sg;
}
