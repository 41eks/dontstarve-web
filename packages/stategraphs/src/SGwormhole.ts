import { type StateGraphOwner, EventHandler, FRAMES, State, StateGraphInstance, TimeEvent } from './stategraph.ts';
import type { StateDefinition } from './stategraph.ts';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import type { SoundEmitter } from '../../prefab/src/soundEmitter';
import type { InstanceAnimState } from '../../prefab/src/instanceAnimState';

export type WormholeStateName = 'idle' | 'open' | 'opening' | 'closing';
export type WormholeSound =
  | 'dontstarve/common/teleportworm/idle'
  | 'dontstarve/common/teleportworm/open'
  | 'dontstarve/common/teleportworm/close';

/** What SGwormhole.lua reads from and writes to its inst. */
export interface WormholeStateInst extends StateGraphOwner {
  readonly AnimState: InstanceAnimState;
  /** SetGroundLayering (LAYER_BACKGROUND, sort order 3) when true, SetBBLayering (LAYER_WORLD, 0) when false. */
  setGroundLayering(ground: boolean): void;
  readonly SoundEmitter: Pick<SoundEmitter, 'PlaySound' | 'KillSound'>;
}

type Graph = StateGraphInstance<WormholeStateInst, WormholeStateName>;
type Definition = StateDefinition<WormholeStateInst, WormholeStateName>;

const states: Definition[] = [
  State<WormholeStateInst, WormholeStateName>({
    name: 'idle',
    tags: ['idle'],
    onenter: inst => {
      inst.setGroundLayering(false);
      inst.AnimState.PlayAnimation('idle_loop', true);
    },
  }),
  State<WormholeStateInst, WormholeStateName>({
    name: 'open',
    tags: ['idle', 'open'],
    onenter: inst => {
      inst.setGroundLayering(true);
      inst.AnimState.PlayAnimation('open_loop', true);
      // since we can jump right to the open state, retrigger this sound.
      inst.SoundEmitter.PlaySound('dontstarve/common/teleportworm/idle', 'wormhole_open');
    },
    onexit: inst => inst.SoundEmitter.KillSound('wormhole_open'),
  }),
  State<WormholeStateInst, WormholeStateName>({
    name: 'opening',
    tags: ['busy', 'open'],
    onenter: inst => {
      inst.setGroundLayering(false);
      inst.AnimState.PlayAnimation('open_pre');
      inst.SoundEmitter.PlaySound('dontstarve/common/teleportworm/open');
    },
    timeline: [TimeEvent(10 * FRAMES, inst => inst.setGroundLayering(true))],
    events: [EventHandler('animover', inst => inst.sg.goToState('open'))],
  }),
  State<WormholeStateInst, WormholeStateName>({
    name: 'closing',
    tags: ['busy'],
    onenter: inst => {
      inst.setGroundLayering(true);
      inst.AnimState.PlayAnimation('open_pst');
      inst.SoundEmitter.PlaySound('dontstarve/common/teleportworm/close');
    },
    timeline: [TimeEvent(4 * FRAMES, inst => inst.setGroundLayering(false))],
    events: [EventHandler('animover', inst => inst.sg.goToState('idle'))],
  }),
];

/** stategraphs/SGwormhole.lua, initial state `idle`. */
export function WormholeStateGraph(inst: WormholeStateInst, scheduler: GameTimeScheduler): Graph {
  const sg = new StateGraphInstance(inst, states, [], scheduler);
  sg.goToState('idle');
  return sg;
}
