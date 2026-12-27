import type { OceanTrawlerInst } from '../../componets/src/oceantrawler';
import { OCEAN_TRAWLER_CONFIG as CONFIG } from '../../prefab/src/generated/ocean_trawler.schema';
import { EventHandler, State, StateGraphInstance, type StateDefinition } from './stategraph';

type Inst = OceanTrawlerInst;
export type OceanTrawlerStateName =
  | 'idle'
  | 'place'
  | 'hit'
  | 'lower'
  | 'raise'
  | 'catch'
  | 'catch_pst'
  | 'overload'
  | 'overload_pst1'
  | 'overload_pst2';
type Name = OceanTrawlerStateName;

export interface OceanTrawlerSpec {
  readonly mem: { lowered: boolean };
  /** The data its states are entered with; catch reads none of it. */
  readonly data: { catch: { empty?: boolean }; catch_pst: { empty?: boolean } | undefined };
  readonly action: never;
}
export type OceanTrawlerStateGraph = StateGraphInstance<Inst, Name, OceanTrawlerSpec>;

const { clips } = CONFIG;
type Clip = keyof typeof clips;

/** The clip for a full, an empty and any other container, as the onenter functions pick it. */
function fill(inst: Inst, full: Clip, empty: Clip, medium: Clip): string | undefined {
  const container = inst.components.container;
  if (container === undefined) {
    return undefined;
  }
  return clips[container.IsFull() ? full : container.IsEmpty() ? empty : medium].name;
}

/** The `animover` handler all but idle have. */
const animover = (next: Name) => [
  EventHandler<Inst, Name, 'animover', OceanTrawlerSpec>('animover', inst => {
    inst.sg.goToState(next);
  }),
];
const state = State<Inst, Name, OceanTrawlerSpec>;

/** Lua 5-242: `local states`. Lua 1-3: `local events` is empty. */
const states: StateDefinition<Inst, Name, OceanTrawlerSpec>[] = [
  // Lua 7-25
  state({
    name: 'idle',
    tags: ['idle'],
    onenter: inst => {
      // Lua 12-23
      const clip = inst.sg.mem.lowered ? fill(inst, 'idle_full', 'idle_2', 'idle_medium') : undefined;
      inst.AnimState.PlayAnimation(clip ?? clips.idle.name, true);
    },
  }),
  // Lua 27-42
  state({
    name: 'place',
    tags: ['busy'],
    onenter: inst => {
      // Lua 32-33
      inst.AnimState.PlayAnimation(clips.place.name);
      inst.SoundEmitter!.PlaySound('monkeyisland/trawlingpole/place');
    },
    events: animover('idle'),
  }),
  // Lua 44-73
  state({
    name: 'hit',
    tags: ['busy'],
    onenter: inst => {
      // Lua 49-64
      const clip = inst.sg.mem.lowered ? fill(inst, 'hit_lower_full', 'hit_lower', 'hit_lower_medium') : undefined;
      inst.AnimState.PlayAnimation(clip ?? clips.hit.name);
      inst.SoundEmitter!.PlaySound('monkeyisland/trawlingpole/hit');
    },
    events: animover('idle'),
  }),
  // Lua 75-101
  state({
    name: 'lower',
    tags: ['busy'],
    onenter: inst => {
      // Lua 79
      inst.sg.mem.lowered = true;
      // Lua 80-89
      const clip = fill(inst, 'lower_full', 'lower', 'lower_medium');
      if (clip) {
        inst.AnimState.PlayAnimation(clip);
      }
      // Lua 91
      inst.SoundEmitter!.PlaySound('monkeyisland/trawlingpole/lower');
    },
    events: animover('idle'),
  }),
  // Lua 103-129
  state({
    name: 'raise',
    tags: ['busy'],
    onenter: inst => {
      // Lua 107
      inst.sg.mem.lowered = false;
      // Lua 108-117
      const clip = fill(inst, 'raise_full', 'raise', 'raise_medium');
      if (clip) {
        inst.AnimState.PlayAnimation(clip);
      }
      // Lua 119
      inst.SoundEmitter!.PlaySound('monkeyisland/trawlingpole/raise');
    },
    events: animover('idle'),
  }),
  // Lua 131-156
  state({
    name: 'catch',
    tags: ['busy'],
    onenter: inst => {
      // Lua 135-144
      const clip = fill(inst, 'catch_full', 'catch', 'catch_medium');
      if (clip) {
        inst.AnimState.PlayAnimation(clip);
      }
      // Lua 146
      inst.SoundEmitter!.PlaySound('monkeyisland/trawlingpole/shake');
    },
    events: animover('idle'),
  }),
  // Lua 158-181. No source enters it.
  state({
    name: 'catch_pst',
    tags: ['busy'],
    onenter: (inst, params) => {
      const data = params as OceanTrawlerSpec['data']['catch_pst'];
      if (data !== undefined) {
        if (data.empty) {
          inst.AnimState.PlayAnimation(clips.empty_medium.name);
        } else if (inst.components.container?.IsFull()) {
          inst.AnimState.PlayAnimation(clips.medium_full.name);
        } else {
          inst.sg.goToState('idle');
        }
      }
    },
    events: animover('idle'),
  }),
  // Lua 183-198
  state({
    name: 'overload',
    tags: ['busy'],
    onenter: inst => {
      inst.AnimState.PlayAnimation(clips.overload.name);
      inst.SoundEmitter!.PlaySound('monkeyisland/trawlingpole/overload');
    },
    events: animover('overload_pst1'),
  }),
  // Lua 200-214
  state({
    name: 'overload_pst1',
    tags: ['busy'],
    onenter: inst => {
      inst.AnimState.PlayAnimation(clips.full_medium.name);
    },
    events: animover('overload_pst2'),
  }),
  // Lua 216-230
  state({
    name: 'overload_pst2',
    tags: ['busy'],
    onenter: inst => {
      inst.AnimState.PlayAnimation(clips.medium_empty.name);
    },
    events: animover('idle'),
  }),
];

/** StateGraph("ocean_trawler", states, events, "idle"). */
export function OceanTrawlerStateGraph(inst: Inst): OceanTrawlerStateGraph {
  const sg = new StateGraphInstance<Inst, Name, OceanTrawlerSpec>(inst, states, []);
  sg.goToState('idle');
  return sg;
}
