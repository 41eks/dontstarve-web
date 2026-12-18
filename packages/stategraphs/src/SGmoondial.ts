import type { ReadonlySignal, WorldMoonState } from '@dontstarve-web/signals';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import type { MOONDIAL_CONFIG } from '../../prefab/src/generated/moondial.schema';
import type { InstanceAnimState } from '../../prefab/src/instanceAnimState';
import type { SoundEmitter } from '../../prefab/src/soundEmitter';
import { type StateGraphOwner, EventHandler, FRAMES, State, StateGraphInstance, TimeEvent } from './stategraph';

type StateName = 'idle' | 'next' | 'hit' | 'placed';

export interface MoondialStateInst extends StateGraphOwner {
  readonly moon?: ReadonlySignal<WorldMoonState>;
  readonly AnimState: InstanceAnimState;
  readonly SoundEmitter: SoundEmitter;
}

/**
 * A clip of the moondial bank, as generated from its anim.bin: every name these helpers can build is checked against
 * the bank when this compiles.
 */
type MoondialClip = keyof (typeof MOONDIAL_CONFIG)['clips'];

function CalcPhaseAnimName(inst: MoondialStateInst, animation: 'idle' | 'hit' | 'place'): MoondialClip {
  return `${animation}_${inst.moon?.value.phase ?? 'new'}` as const;
}

function CalcTransitionAnimName(inst: MoondialStateInst): MoondialClip {
  const { phase, waxing } = inst.moon!.value;
  if (phase === 'full') {
    return 'wax_to_full';
  }
  if (phase === 'new') {
    return 'wane_to_new';
  }
  return `${waxing ? 'wax' : 'wane'}_to_${phase}` as const;
}

function play(inst: MoondialStateInst, name: MoondialClip, loop = false): void {
  inst.AnimState.PlayAnimation(name, loop);
}

const idleOnAnimationEnd = EventHandler<MoondialStateInst, StateName>('animover', inst => inst.sg.goToState('idle'));
const states = [
  State<MoondialStateInst, StateName>({
    name: 'idle',
    onenter: inst => {
      play(inst, CalcPhaseAnimName(inst, 'idle'), true);
      if (inst.moon?.value.phase === 'full') {
        inst.SoundEmitter.PlaySound('dontstarve/common/together/moondial/full_LP', 'loop');
      } else {
        inst.SoundEmitter.KillSound('loop');
      }
    },
    onexit: inst => inst.SoundEmitter.KillSound('loop'),
  }),
  State<MoondialStateInst, StateName>({
    name: 'next',
    onenter: inst => play(inst, CalcTransitionAnimName(inst)),
    timeline: [TimeEvent(4 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve/common/together/moondial/fill'))],
    events: [idleOnAnimationEnd],
  }),
  State<MoondialStateInst, StateName>({
    name: 'hit',
    onenter: inst => play(inst, CalcPhaseAnimName(inst, 'hit')),
    timeline: [
      TimeEvent(9 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve/common/together/moondial/water_movement')),
    ],
    events: [idleOnAnimationEnd],
  }),
  State<MoondialStateInst, StateName>({
    name: 'placed',
    onenter: inst => play(inst, CalcPhaseAnimName(inst, 'place')),
    timeline: [
      TimeEvent(5 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve/common/together/moondial/craft')),
      TimeEvent(7 * FRAMES, inst => {
        if ((inst.moon?.value.phase ?? 'new') !== 'new') {
          inst.SoundEmitter.PlaySound('dontstarve/common/together/moondial/water_movement');
        }
      }),
    ],
    events: [idleOnAnimationEnd],
  }),
];

export function MoondialStateGraph(inst: MoondialStateInst, scheduler: GameTimeScheduler) {
  const sg = new StateGraphInstance(inst, states, [], scheduler);
  sg.listenForEvent('worked', inst => inst.sg.goToState('hit'));
  sg.listenForEvent('onbuilt', inst => inst.sg.goToState('placed'));
  sg.goToState('idle');
  return sg;
}
