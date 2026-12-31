import type { Vector3 } from 'three';
import { FIRESUPPRESSOR_CONFIG as CONFIG } from '../../prefab/src/generated/firesuppressor.schema';
import type { InstanceAnimState } from '../../prefab/src/instanceAnimState';
import type { EntityTask } from '../../prefab/src/prefabInstance';
import type { SoundEmitter } from '../../prefab/src/soundEmitter';
import {
  EventHandler,
  FRAMES,
  State,
  StateGraphInstance,
  TimeEvent,
  type StateDefinition,
  type StateGraphOwner,
} from './stategraph';

type StateName =
  | 'turn_on'
  | 'turn_off'
  | 'idle_on'
  | 'idle_off'
  | 'light_on'
  | 'light_off'
  | 'idle_light_on'
  | 'turn_on_light'
  | 'spin_up'
  | 'shoot'
  | 'spin_down'
  | 'place'
  | 'hit';

/** What putoutfire carries, and the shooting states are entered with. */
interface FirePos {
  readonly firePos: Vector3;
}

/** The entity the graph drives. */
export interface FireSuppressorStateInst extends StateGraphOwner {
  readonly on?: boolean;
  readonly AnimState: InstanceAnimState;
  readonly SoundEmitter: SoundEmitter;
  readonly components: {
    readonly machine: { IsOn(): boolean };
    readonly firedetector: { DetectFire(): void };
  };
  LaunchProjectile(targetpos: Vector3): void;
  DoPeriodicTask(time: number, fn: () => void, initialdelay?: number): EntityTask;
}

interface Spec {
  readonly mem: { data: FirePos; firePos: Vector3; light: boolean; soundtask: EntityTask };
  readonly data: {
    turn_on: boolean;
    idle_on: boolean | undefined;
    spin_up: FirePos;
    shoot: FirePos;
    hit: boolean;
  };
  readonly action: never;
}
type Inst = FireSuppressorStateInst;
export type FireSuppressorStateGraph = StateGraphInstance<Inst, StateName, Spec>;
type GraphInst = FireSuppressorStateGraph['inst'];

/** The clips of the firefighter bank, from its anim.bin. */
const CLIPS = CONFIG.clips;
const state = <N extends StateName>(definition: StateDefinition<Inst, StateName, Spec, N>) =>
  State<Inst, StateName, Spec, N>(definition);
const event = EventHandler<Inst, StateName, 'animover', Spec>;
const at = TimeEvent<Inst, StateName, Spec>;

/** Lua 14-16 */
function PlayWarningSound(inst: GraphInst): void {
  inst.SoundEmitter.PlaySound('dontstarve_DLC001/common/firesupressor_warningbell');
}

/** Lua 18-27 */
function ToggleWarningSound(inst: GraphInst, on: boolean): void {
  if (on) {
    if (inst.sg.mem.soundtask === undefined) {
      inst.sg.mem.soundtask = inst.DoPeriodicTask(24 * FRAMES, () => PlayWarningSound(inst), 0);
    }
  } else if (inst.sg.mem.soundtask !== undefined) {
    inst.sg.mem.soundtask.Cancel();
    inst.sg.mem.soundtask = undefined;
  }
}

/** Lua 29-300: `local states`. */
const states: StateDefinition<Inst, StateName, Spec>[] = [
  // Lua 31-47
  state({
    name: 'turn_on',
    tags: ['idle'],
    onenter: (inst, isemergency) => {
      ToggleWarningSound(inst, isemergency);
      inst.SoundEmitter.PlaySound('dontstarve_DLC001/common/firesupressor_on');
      inst.AnimState.PlayAnimation(CLIPS.turn_on.name);
    },
    events: [event('animover', inst => inst.sg.goToState('idle_on'))],
  }),
  // Lua 49-65
  state({
    name: 'turn_off',
    tags: ['idle'],
    onenter: inst => {
      ToggleWarningSound(inst, false);
      inst.SoundEmitter.PlaySound('dontstarve_DLC001/common/firesupressor_off');
      inst.AnimState.PlayAnimation(CLIPS.turn_off.name);
    },
    events: [event('animover', inst => inst.sg.goToState('idle_off'))],
  }),
  // Lua 67-94
  state({
    name: 'idle_on',
    tags: ['idle'],
    onenter: (inst, forceisemergency) => {
      if (forceisemergency !== undefined) {
        ToggleWarningSound(inst, forceisemergency);
      }
      if (!inst.SoundEmitter.PlayingSound('firesuppressor_idle')) {
        inst.SoundEmitter.PlaySound('dontstarve_DLC001/common/firesupressor_idle', 'firesuppressor_idle');
      }
      inst.AnimState.PlayAnimation(CLIPS.idle_on_loop.name);
    },
    timeline: [at(16 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve_DLC001/common/firesupressor_chuff'))],
    events: [event('animover', inst => inst.sg.goToState('idle_on'))],
  }),
  // Lua 96-105
  state({
    name: 'idle_off',
    tags: ['idle'],
    onenter: inst => {
      ToggleWarningSound(inst, false);
      inst.SoundEmitter.KillSound('firesuppressor_idle');
      inst.AnimState.PlayAnimation(CLIPS.idle_off.name, true);
    },
  }),
  // Lua 107-122
  state({
    name: 'light_on',
    tags: ['idle', 'light'],
    onenter: inst => {
      ToggleWarningSound(inst, true);
      inst.AnimState.PlayAnimation(CLIPS.light_on.name);
    },
    events: [event('animover', inst => inst.sg.goToState('idle_light_on'))],
  }),
  // Lua 124-140
  state({
    name: 'light_off',
    tags: ['idle'],
    onenter: inst => {
      ToggleWarningSound(inst, false);
      inst.SoundEmitter.PlaySound('dontstarve_DLC001/common/firesupressor_off');
      inst.AnimState.PlayAnimation(CLIPS.light_off.name);
    },
    events: [event('animover', inst => inst.sg.goToState('idle_off'))],
  }),
  // Lua 142-160
  state({
    name: 'idle_light_on',
    tags: ['idle', 'light'],
    onenter: inst => {
      ToggleWarningSound(inst, true);
      if (!inst.SoundEmitter.PlayingSound('firesuppressor_idle')) {
        inst.SoundEmitter.PlaySound('dontstarve_DLC001/common/firesupressor_idle', 'firesuppressor_idle');
      }
      inst.AnimState.PlayAnimation(CLIPS.idle_light_loop.name, true);
    },
  }),
  // Lua 179-195. The Lua takes no argument: on or not, it is an emergency's.
  state({
    name: 'turn_on_light',
    tags: ['idle'],
    onenter: inst => {
      ToggleWarningSound(inst, true);
      inst.SoundEmitter.PlaySound('dontstarve_DLC001/common/firesupressor_on');
      inst.AnimState.PlayAnimation(CLIPS.turn_on_light.name);
    },
    events: [event('animover', inst => inst.sg.goToState('idle_on'))],
  }),
  // Lua 197-212
  state({
    name: 'spin_up',
    tags: ['busy'],
    onenter: (inst, data) => {
      inst.AnimState.PlayAnimation(CLIPS.launch_pre.name);
      inst.sg.statemem.data = data;
    },
    events: [event('animover', inst => inst.sg.goToState('shoot', inst.sg.statemem.data!))],
  }),
  // Lua 214-241
  state({
    name: 'shoot',
    tags: ['busy', 'shooting'],
    onenter: (inst, data) => {
      inst.AnimState.PlayAnimation(CLIPS.launch.name);
      inst.sg.statemem.firePos = data.firePos;
      inst.SoundEmitter.PlaySound('dontstarve_DLC001/common/firesupressor_spin');
    },
    timeline: [
      at(6 * FRAMES, inst => {
        inst.SoundEmitter.PlaySound('dontstarve_DLC001/common/firesupressor_shoot');
        inst.LaunchProjectile(inst.sg.statemem.firePos!);
      }),
      at(8 * FRAMES, inst => inst.components.firedetector.DetectFire()),
    ],
    events: [event('animover', inst => inst.sg.goToState('spin_down'))],
  }),
  // Lua 243-257
  state({
    name: 'spin_down',
    tags: ['busy'],
    onenter: inst => inst.AnimState.PlayAnimation(CLIPS.launch_pst.name),
    events: [event('animover', inst => inst.sg.goToState('idle_on'))],
  }),
  // Lua 259-273. Nothing enters it.
  state({
    name: 'place',
    tags: ['busy'],
    onenter: inst => inst.AnimState.PlayAnimation(CLIPS.place.name),
    events: [event('animover', inst => inst.sg.goToState('idle_on'))],
  }),
  // Lua 275-299
  state({
    name: 'hit',
    tags: ['busy'],
    onenter: (inst, light) => {
      if (inst.on) {
        inst.AnimState.PlayAnimation(CLIPS.hit_on.name);
      } else {
        inst.sg.statemem.light = light;
        inst.AnimState.PlayAnimation(light ? CLIPS.hit_light.name : CLIPS.hit_off.name);
      }
    },
    events: [
      event('animover', inst => {
        if (inst.on) {
          inst.sg.goToState('idle_on');
        } else {
          inst.sg.goToState(inst.sg.statemem.light ? 'idle_light_on' : 'idle_off');
        }
      }),
    ],
  }),
];

/** SGfiresuppressor.lua: the graph, from idle_off. */
export function FireSuppressorStateGraph(inst: Inst): FireSuppressorStateGraph {
  const sg: FireSuppressorStateGraph = new StateGraphInstance<Inst, StateName, Spec>(inst, states, []);
  // Lua 1-12: `local events`
  sg.listenForEvent('putoutfire', (inst, data) => {
    if (inst.components.machine.IsOn()) {
      if (inst.sg.hasStateTag('idle')) {
        inst.sg.goToState('spin_up', { firePos: data.firePos });
      } else if (inst.sg.hasStateTag('shooting')) {
        inst.sg.goToState('shoot', { firePos: data.firePos });
      }
    }
  });
  sg.goToState('idle_off');
  return sg;
}
