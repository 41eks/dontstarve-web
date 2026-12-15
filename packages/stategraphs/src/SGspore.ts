import type { AnimPlayback } from '../../componets/src/animPlayback';
import type { EventData } from '../../componets/src/entityEvents';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import type { LocoMotor } from '../../componets/src/locomotor';
import type { PhysicsState } from '../../componets/src/physicsState';
import { MOONSTORM_SPARK_CONFIG as CONFIG } from '../../prefab/src/generated/moonstorm_spark.schema';
import { MOONSTORM_SPARK_LIGHT } from '../../prefab/src/moonstorm_spark';
import type { InstanceAnimState } from '../../prefab/src/instanceAnimState';
import type { SoundEmitter } from '../../prefab/src/soundEmitter';
import { RemovePhysicsColliders } from '../../prefab/src/standardcomponents';
import { EventHandler, FRAMES, StateGraphInstance, State, TimeEvent, type StateDefinition } from './stategraph';

/**
 * SGspore.lua. Not ported: CommonStates.AddFrozenStates (the charged_particle bank has no frozen clips and the spark
 * adds no freezable component), DynamicShadow (no prefab ports it), and the moonstorm spark's sound paths (not in
 * sound.ts). The `land` state is declared but nothing in the graph enters it.
 */
type SporeStateName = 'takeoff' | 'idle' | 'moving' | 'land' | 'land_idle' | 'death';

/** The clips of the charged_particle bank. */
type SporeClip = keyof typeof CONFIG.clips;

export interface SporeStateInst {
  readonly components: { locomotor: LocoMotor };
  readonly AnimState: InstanceAnimState;
  readonly animstate: AnimPlayback;
  readonly physics: PhysicsState;
  readonly light: { set(light: import('../../prefab/src/localLight').PrefabLocalLight | null): void };
  readonly SoundEmitter: SoundEmitter;
  /** death's inst:Remove(). */
  remove(): void;
}

function play(inst: SporeStateInst, clip: SporeClip, loop = false): void {
  const { name } = CONFIG.clips[clip];
  inst.animstate.PlayAnimation(name, loop);
  inst.AnimState.PlayAnimation(name, loop);
}

function push(inst: SporeStateInst, clip: SporeClip, loop: boolean): void {
  const { name } = CONFIG.clips[clip];
  inst.animstate.PushAnimation(name, loop);
  inst.AnimState.PushAnimation(name, loop);
}

interface SporeSpec {
  mem: { wantstomove: boolean };
  data: { death: EventData<'death'> };
  action: import('./bufferedaction').BufferedAction;
}
type SG = StateGraphInstance<SporeStateInst, SporeStateName, SporeSpec>;
type State = StateDefinition<SporeStateInst, SporeStateName, SporeSpec>;
const Event = <E extends string>(name: E, fn: (sg: SG, data: EventData<E>) => void) =>
  EventHandler<SporeStateInst, SporeStateName, E, SporeSpec>(name, fn);

const states: State[] = [
  {
    name: 'takeoff',
    tags: ['busy'],
    onenter: sg => {
      sg.context.physics.Stop();
      play(sg.context, 'cough_out');
    },
    timeline: [
      TimeEvent(14 * FRAMES, sg => {
        sg.context.light.set(MOONSTORM_SPARK_LIGHT);
        // Not ported: inst.DynamicShadow:Enable(true) (no DynamicShadow).
        // Not ported: inst.SoundEmitter:PlaySound("dontstarve/cave/mushtree_tall_spore_land") (not in sound.ts).
      }),
    ],
    events: [Event('animover', sg => sg.goToState('idle'))],
  },
  {
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: sg => {
      const inst = sg.context;
      inst.physics.Stop();
      if (!inst.animstate.IsCurrentAnimation(CONFIG.clips.idle_flight_loop.name)) {
        play(inst, 'idle_flight_loop', true);
      }
      sg.setTimeout(inst.animstate.length);
    },
    ontimeout: sg => (sg.statemem.wantstomove ? sg.goToState('moving') : sg.goToState('idle')),
  },
  {
    name: 'moving',
    tags: ['moving', 'canrotate'],
    onenter: sg => {
      sg.context.components.locomotor.WalkForward();
      play(sg.context, 'flight_cycle', true);
    },
  },
  {
    name: 'land',
    tags: ['busy', 'landing'],
    onenter: sg => {
      sg.context.physics.Stop();
      play(sg.context, 'land');
    },
    events: [Event('animover', sg => sg.goToState('land_idle'))],
  },
  {
    name: 'land_idle',
    tags: ['busy', 'landed'],
    onenter: sg => push(sg.context, 'idle_flight_loop', true),
  },
  {
    name: 'death',
    tags: ['busy'],
    onenter: sg => {
      play(sg.context, 'land');
      sg.context.physics.Stop();
      RemovePhysicsColliders(sg.context);
    },
    timeline: [
      TimeEvent(45 * FRAMES, sg => {
        sg.context.light.set(null);
        // Not ported: inst.DynamicShadow:Enable(false).
      }),
    ],
    events: [Event('animover', sg => sg.context.remove())],
  },
];

/** StateGraph("spore", states, events, "takeoff"). */
export function SporeStateGraph(inst: SporeStateInst, scheduler: GameTimeScheduler): SG {
  const sg = new StateGraphInstance(inst, states, [], scheduler);
  // The graph's locomote handler: entering moving when the locomotor starts, back to idle when it stops.
  sg.listenForEvent('locomote', () => {
    if (!sg.hasStateTag('busy')) {
      const is_moving = sg.hasStateTag('moving');
      const wants_to_move = inst.components.locomotor.WantsToMoveForward();
      if (is_moving !== wants_to_move) {
        if (wants_to_move) {
          sg.statemem.wantstomove = true;
        } else {
          sg.goToState('idle');
        }
      }
    }
  });
  sg.listenForEvent('death', () => sg.goToState('death'));
  sg.goToState('takeoff');
  return sg;
}
