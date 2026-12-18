import type { EventData } from '../../componets/src/entityEvents';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import type { LocoMotor } from '../../componets/src/locomotor';
import type { PhysicsState } from '../../componets/src/physicsState';
import { MOONSTORM_SPARK_CONFIG as CONFIG } from '../../prefab/src/generated/moonstorm_spark.schema';
import { MOONSTORM_SPARK_LIGHT } from '../../prefab/src/moonstorm_spark';
import type { InstanceAnimState } from '../../prefab/src/instanceAnimState';
import type { SoundEmitter } from '../../prefab/src/soundEmitter';
import { RemovePhysicsColliders } from '../../prefab/src/standardcomponents';
import {
  type StateGraphOwner,
  EventHandler,
  FRAMES,
  StateGraphInstance,
  State,
  TimeEvent,
  type StateDefinition,
} from './stategraph';

/**
 * SGspore.lua. Not ported: CommonStates.AddFrozenStates (the charged_particle bank has no frozen clips and the spark
 * adds no freezable component), DynamicShadow (no prefab ports it), and the moonstorm spark's sound paths (not in
 * sound.ts). The `land` state is declared but nothing in the graph enters it.
 */
type SporeStateName = 'takeoff' | 'idle' | 'moving' | 'land' | 'land_idle' | 'death';

/** The clips of the charged_particle bank. */
type SporeClip = keyof typeof CONFIG.clips;

export interface SporeStateInst extends StateGraphOwner {
  readonly components: { locomotor: LocoMotor };
  readonly AnimState: InstanceAnimState;
  readonly physics: PhysicsState;
  readonly light: { set(light: import('../../prefab/src/localLight').PrefabLocalLight | null): void };
  readonly SoundEmitter: SoundEmitter;
  /** death's inst:Remove(). */
  remove(): void;
}

function play(inst: SporeStateInst, clip: SporeClip, loop = false): void {
  const { name } = CONFIG.clips[clip];
  inst.AnimState.PlayAnimation(name, loop);
}

function push(inst: SporeStateInst, clip: SporeClip, loop: boolean): void {
  const { name } = CONFIG.clips[clip];
  inst.AnimState.PushAnimation(name, loop);
}

interface SporeSpec {
  mem: { wantstomove: boolean };
  data: { death: EventData<'death'> };
  action: import('./bufferedaction').BufferedAction;
}
type SG = StateGraphInstance<SporeStateInst, SporeStateName, SporeSpec>;
type State = StateDefinition<SporeStateInst, SporeStateName, SporeSpec>;
const Event = <E extends string>(name: E, fn: (inst: SG['inst'], data: EventData<E>) => void) =>
  EventHandler<SporeStateInst, SporeStateName, E, SporeSpec>(name, fn);

const states: State[] = [
  {
    name: 'takeoff',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      play(inst, 'cough_out');
    },
    timeline: [
      TimeEvent(14 * FRAMES, inst => {
        inst.light.set(MOONSTORM_SPARK_LIGHT);
        // Not ported: inst.DynamicShadow:Enable(true) (no DynamicShadow).
        // Not ported: inst.SoundEmitter:PlaySound("dontstarve/cave/mushtree_tall_spore_land") (not in sound.ts).
      }),
    ],
    events: [Event('animover', inst => inst.sg.goToState('idle'))],
  },
  {
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: inst => {
      inst.physics.Stop();
      if (!inst.AnimState.IsCurrentAnimation(CONFIG.clips.idle_flight_loop.name)) {
        play(inst, 'idle_flight_loop', true);
      }
      inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
    },
    ontimeout: inst => (inst.sg.statemem.wantstomove ? inst.sg.goToState('moving') : inst.sg.goToState('idle')),
  },
  {
    name: 'moving',
    tags: ['moving', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.WalkForward();
      play(inst, 'flight_cycle', true);
    },
  },
  {
    name: 'land',
    tags: ['busy', 'landing'],
    onenter: inst => {
      inst.physics.Stop();
      play(inst, 'land');
    },
    events: [Event('animover', inst => inst.sg.goToState('land_idle'))],
  },
  {
    name: 'land_idle',
    tags: ['busy', 'landed'],
    onenter: inst => push(inst, 'idle_flight_loop', true),
  },
  {
    name: 'death',
    tags: ['busy'],
    onenter: inst => {
      play(inst, 'land');
      inst.physics.Stop();
      RemovePhysicsColliders(inst);
    },
    timeline: [
      TimeEvent(45 * FRAMES, inst => {
        inst.light.set(null);
        // Not ported: inst.DynamicShadow:Enable(false).
      }),
    ],
    events: [Event('animover', inst => inst.remove())],
  },
];

/** StateGraph("spore", states, events, "takeoff"). */
export function SporeStateGraph(inst: SporeStateInst, scheduler: GameTimeScheduler): SG {
  const sg = new StateGraphInstance(inst, states, [], scheduler);
  // The graph's locomote handler: entering moving when the locomotor starts, back to idle when it stops.
  sg.listenForEvent('locomote', inst => {
    if (!inst.sg.hasStateTag('busy')) {
      const is_moving = inst.sg.hasStateTag('moving');
      const wants_to_move = inst.components.locomotor.WantsToMoveForward();
      if (is_moving !== wants_to_move) {
        if (wants_to_move) {
          inst.sg.statemem.wantstomove = true;
        } else {
          inst.sg.goToState('idle');
        }
      }
    }
  });
  sg.listenForEvent('death', inst => inst.sg.goToState('death'));
  sg.goToState('takeoff');
  return sg;
}
