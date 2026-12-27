import type { DynamicShadow } from '../../prefab/src/dynamicShadow';
import { type StateGraphOwner, EventHandler, FRAMES, State, StateGraphInstance, TimeEvent } from './stategraph.ts';
import type { StateDefinition } from './stategraph.ts';
import type { InstanceAnimState } from '../../prefab/src/instanceAnimState';

export type BernieStateName = 'idle' | 'idle_nodir' | 'activate' | 'deactivate';
export type BernieBigStateName = 'idle' | 'idle_nodir' | 'activate' | 'deactivate';

/** What SGbernie.lua and SGberniebig.lua read from bernie_active.lua / bernie_big.lua. */
export interface BernieStateInst extends StateGraphOwner {
  readonly AnimState: InstanceAnimState;
  readonly DynamicShadow: DynamicShadow;
  /** AnimState:SetTime on the clip just played. */
  setAnimationTime(seconds: number): void;
  /** inst.components.health:SetInvincible */
  setInvincible(invincible: boolean): void;
  GoInactive(): void;
}

type Graph<Name extends string> = StateGraphInstance<BernieStateInst, Name>;

type ShadowSize = [width: number, height: number];
interface BernieBigSpec {
  mem: { shadowstart: ShadowSize; shadowend: ShadowSize };
  data: {};
  action: import('./bufferedaction').BufferedAction;
}
type BigGraph = StateGraphInstance<BernieStateInst, BernieBigStateName, BernieBigSpec>;
type BigInst = BigGraph['inst'];

/** Lua 8-10 */
function EaseShadow(inst: BigInst, k: number): void {
  const { shadowstart, shadowend } = inst.sg.statemem;
  inst.DynamicShadow.SetSize(
    shadowstart![0] + k * (shadowend![0] - shadowstart![0]),
    shadowstart![1] + k * (shadowend![1] - shadowstart![1]),
  );
}
/** Lua 12-15 */
function EaseOutShadow(inst: BigInst, k: number): void {
  k = 1 - k;
  EaseShadow(inst, 1 - k * k);
}
/** Lua 21-28 */
function EaseInOutShadow(inst: BigInst, k: number): void {
  if (k <= 0.5) {
    EaseShadow(inst, 2 * k * k);
  } else {
    k = 2 - 2 * k;
    EaseShadow(inst, 1 - 0.5 * k * k);
  }
}
/** The next ease: from the size the last one ended at to `size`. */
function NextShadow(inst: BigInst, size: ShadowSize): void {
  inst.sg.statemem.shadowstart = inst.sg.statemem.shadowend;
  inst.sg.statemem.shadowend = size;
}
/** inst.DynamicShadow:SetSize(unpack(inst.sg.statemem.shadowend)) */
const SetShadowEnd = (inst: BigInst): void => inst.DynamicShadow.SetSize(...inst.sg.statemem.shadowend!);
const time = (frame: number, fn: (inst: BigInst) => void) =>
  TimeEvent<BernieStateInst, BernieBigStateName, BernieBigSpec>(frame * FRAMES, fn);

/** idle_nodir's facing switch at .5 seconds: idle_loop continues from the time idle_loop_nodir reached. */
const switchToIdleLoop = (inst: BernieStateInst): void => {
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
 * stategraphs/SGberniebig.lua, initial state `activate`. The sounds, facing modes, locomotion,
 * combat, hit, death, hop and sink states are not ported.
 */
const bernieBigStates: StateDefinition<BernieStateInst, BernieBigStateName, BernieBigSpec>[] = [
  State<BernieStateInst, BernieBigStateName, BernieBigSpec>({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: inst => inst.AnimState.PlayAnimation('idle_loop', true),
  }),
  State<BernieStateInst, BernieBigStateName, BernieBigSpec>({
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
  State<BernieStateInst, BernieBigStateName, BernieBigSpec>({
    name: 'activate',
    tags: ['busy', 'canrotate'],
    onenter: inst => {
      inst.AnimState.PlayAnimation('activate');
      inst.sg.statemem.shadowstart = [1, 0.5];
      inst.sg.statemem.shadowend = [0.7 + 2.75 * 0.3, 0.5 * 0.7 + 1.3 * 0.3];
      inst.DynamicShadow.SetSize(...inst.sg.statemem.shadowstart);
    },
    timeline: [
      time(1, inst => EaseOutShadow(inst, 0.25)),
      time(2, inst => EaseOutShadow(inst, 0.5)),
      time(3, inst => EaseOutShadow(inst, 0.75)),
      time(4, SetShadowEnd),
      time(15, inst => {
        NextShadow(inst, [(1 + 2.75) * 0.5, (0.5 + 1.3) * 0.5]);
        EaseShadow(inst, 1 / 3);
      }),
      time(16, inst => EaseShadow(inst, 2 / 3)),
      time(17, SetShadowEnd),
      time(35, inst => {
        NextShadow(inst, [2.75, 1.3]);
        EaseOutShadow(inst, 0.2);
      }),
      time(36, inst => EaseOutShadow(inst, 0.4)),
      time(37, inst => EaseOutShadow(inst, 0.6)),
      time(38, inst => EaseOutShadow(inst, 0.8)),
      time(39, SetShadowEnd),
    ],
    events: [EventHandler('animover', inst => inst.sg.goToState('idle_nodir'))],
    onexit: inst => inst.DynamicShadow.SetSize(2.75, 1.3),
  }),
  State<BernieStateInst, BernieBigStateName, BernieBigSpec>({
    name: 'deactivate',
    tags: ['busy', 'deactivating', 'noattack'],
    onenter: inst => {
      inst.AnimState.PlayAnimation('deactivate');
      inst.AnimState.PushAnimation('deactivate_pst');
      inst.setInvincible(true);
    },
    timeline: [
      time(3, inst => {
        inst.sg.statemem.shadowstart = [2.75, 1.3];
        inst.sg.statemem.shadowend = [2.75 * 0.7 + 0.3, 1.3 * 0.7 + 0.5 * 0.3];
        EaseOutShadow(inst, 0.2);
      }),
      time(4, inst => EaseOutShadow(inst, 0.4)),
      time(5, inst => EaseOutShadow(inst, 0.6)),
      time(6, inst => EaseOutShadow(inst, 0.8)),
      time(7, SetShadowEnd),
      time(18, inst => {
        NextShadow(inst, [1, 0.5]);
        EaseInOutShadow(inst, 0.2);
      }),
      time(19, inst => EaseInOutShadow(inst, 0.4)),
      time(20, inst => EaseInOutShadow(inst, 0.6)),
      time(21, inst => EaseInOutShadow(inst, 0.8)),
      time(22, SetShadowEnd),
    ],
    events: [EventHandler('animqueueover', inst => inst.GoInactive())],
    onexit: inst => {
      // V2C: shouldn't happen
      inst.DynamicShadow.SetSize(2.75, 1.3);
      inst.setInvincible(false);
    },
  }),
];

/** SetStateGraph("SGbernie") / SetStateGraph("SGberniebig"): both start in `activate`. */
export function createBernieStateGraph(inst: BernieStateInst, big: false): Graph<BernieStateName>;
export function createBernieStateGraph(inst: BernieStateInst, big: true): BigGraph;
export function createBernieStateGraph(inst: BernieStateInst, big: boolean) {
  const sg: Graph<BernieStateName> | BigGraph = big
    ? new StateGraphInstance(inst, bernieBigStates, [])
    : new StateGraphInstance(inst, bernieStates, []);
  sg.goToState('activate');
  return sg;
}
