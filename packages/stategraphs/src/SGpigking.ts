import { type StateGraphOwner, EventHandler, FRAMES, State, StateGraphInstance, TimeEvent } from './stategraph.ts';
import type { StateDefinition } from './stategraph.ts';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import type { SoundEmitter } from '../../prefab/src/soundEmitter';
import type { InstanceAnimState } from '../../prefab/src/instanceAnimState';

export type PigKingStateName = 'idle' | 'cointoss' | 'happy' | 'unimpressed' | 'sleep' | 'wake';

/**
 * The pig king as SGpigking.lua uses it. The minigame states (intro..intro4) are not ported:
 * they need pig_token, the elite pigs and the minigame component.
 */
export interface PigKingStateInst extends StateGraphOwner {
  happy: boolean;
  readonly components: { readonly trader: { Enable(): void; Disable(): void } };
  readonly AnimState: InstanceAnimState;
  readonly SoundEmitter: Pick<SoundEmitter, 'PlaySound'>;
  /** inst:DoTaskInTime, cancelled with the king. */
  DoTaskInTime(time: number, fn: () => void): { Cancel(): void };
}

interface PigKingSpec {
  mem: { sleeping: boolean; endhappytask: { Cancel(): void } };
  data: {};
  action: never;
}

// Lua 1-4
function OnEndHappy(inst: PigKingStateGraph['inst']): void {
  inst.sg.mem.endhappytask = undefined;
  inst.happy = false;
}

const goIdleOnAnimOver = EventHandler<PigKingStateInst, PigKingStateName, 'animover', PigKingSpec>('animover', inst =>
  inst.sg.goToState('idle'),
);

const states: StateDefinition<PigKingStateInst, PigKingStateName, PigKingSpec>[] = [
  State<PigKingStateInst, PigKingStateName, PigKingSpec>({
    name: 'idle',
    tags: ['idle'],
    onenter: inst => {
      if (inst.sg.mem.sleeping) {
        inst.sg.goToState('sleep');
      } else {
        inst.AnimState.PlayAnimation('idle', true);
      }
    },
  }),
  State<PigKingStateInst, PigKingStateName, PigKingSpec>({
    name: 'cointoss',
    onenter: inst => {
      inst.AnimState.PlayAnimation('cointoss');
      inst.happy = true;
      inst.sg.mem.endhappytask?.Cancel();
      inst.sg.mem.endhappytask = inst.DoTaskInTime(5, () => OnEndHappy(inst));
    },
    timeline: [TimeEvent(17 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve/pig/PigKingThrowGold'))],
    events: [EventHandler('animover', inst => inst.sg.goToState('happy'))],
  }),
  State<PigKingStateInst, PigKingStateName, PigKingSpec>({
    name: 'happy',
    onenter: inst => inst.AnimState.PlayAnimation('happy'),
    timeline: [TimeEvent(6 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve/pig/PigKingHappy'))],
    events: [goIdleOnAnimOver],
  }),
  State<PigKingStateInst, PigKingStateName, PigKingSpec>({
    name: 'unimpressed',
    onenter: inst => {
      inst.AnimState.PlayAnimation('unimpressed');
      inst.SoundEmitter.PlaySound('dontstarve/pig/PigKingReject');
      inst.happy = false;
      inst.sg.mem.endhappytask?.Cancel();
      inst.sg.mem.endhappytask = undefined;
    },
    events: [goIdleOnAnimOver],
  }),
  State<PigKingStateInst, PigKingStateName, PigKingSpec>({
    name: 'sleep',
    tags: ['sleeping'],
    onenter: inst => {
      inst.components.trader.Disable();
      inst.AnimState.PlayAnimation('sleep_pre');
      inst.AnimState.PushAnimation('sleep_loop', true);
    },
    onexit: inst => inst.components.trader.Enable(),
  }),
  State<PigKingStateInst, PigKingStateName, PigKingSpec>({
    name: 'wake',
    onenter: inst => inst.AnimState.PlayAnimation('sleep_pst'),
    events: [goIdleOnAnimOver],
  }),
];

/** stategraphs/SGpigking.lua, initial state `idle`. */
export class PigKingStateGraph extends StateGraphInstance<PigKingStateInst, PigKingStateName, PigKingSpec> {
  constructor(inst: PigKingStateInst, scheduler: GameTimeScheduler) {
    super(inst, states, [], scheduler);
    this.goToState('idle');
  }
}
