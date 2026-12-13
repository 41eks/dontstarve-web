import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { luaFunction } from '../../componets/src/luaTrace';
import type { SoundEventPath } from '../../prefab/src/sound';
import { CommonHandlers, CommonStates, onstep, type CommonStatesInst } from './commonstates';
import {
  EventHandler,
  FRAMES,
  StateGraphInstance,
  TimeEvent,
  type StateDefinition,
  type TimelineEvent,
} from './stategraph';

/** stategraphs/SGMandrake.lua with commonstates.lua's AddWalkStates, AddFrozenStates and AddElectrocuteStates. */
export type MandrakeStateName =
  | 'idle'
  | 'death'
  | 'item'
  | 'ground'
  | 'picked'
  | 'plant'
  | 'hit'
  | 'walk_start'
  | 'walk'
  | 'walk_stop'
  | 'frozen'
  | 'thaw'
  | 'electrocute'
  | 'electrocute_pst';

/** The mandrake as its stategraph reads and drives it. */
export interface MandrakeStateInst extends CommonStatesInst {
  readonly sg: MandrakeStateGraph & CommonStatesInst['sg'];
  readonly components: CommonStatesInst['components'] & {
    health: { IsDead(): boolean };
    burnable: { IsBurning(): boolean; Extinguish(): void };
    locomotor: {
      StopMoving(): void;
      WalkForward(): void;
      WantsToMoveForward(): boolean;
      WantsToRun(): boolean;
    };
  };
  readonly AnimState: CommonStatesInst['AnimState'] & { GetCurrentAnimationLength(): number };
  readonly SoundEmitter: NonNullable<CommonStatesInst['SoundEmitter']>;
  readonly physics: CommonStatesInst['physics'] & { Stop(): void };
  hasTag(tag: string): boolean;
  /** Transform:SetNoFaced() and Transform:SetFourFaced(). */
  SetNoFaced(): void;
  SetFourFaced(): void;
  /** mandrake_active.lua's inst.ondeath and inst.oncooked. */
  ondeath(inst: MandrakeStateInst): void;
  oncooked(inst: MandrakeStateInst): void;
}

interface MandrakeSpec {
  mem: {
    thawing: boolean;
    /** sg.mem, kept across states: the fields commonstates.lua reads. */
    burn_on_electrocute: boolean;
    noelectrocute: boolean;
  };
  data: {};
  action: import('./bufferedaction').BufferedAction;
}
export type MandrakeStateGraph = StateGraphInstance<MandrakeStateInst, MandrakeStateName, MandrakeSpec>;
type State = StateDefinition<MandrakeStateInst, MandrakeStateName, MandrakeSpec>;
type Callback = (inst: MandrakeStateInst) => void;
const Event = (name: string, fn: (inst: MandrakeStateInst, data: unknown) => void) =>
  EventHandler<MandrakeStateInst, MandrakeStateName, string, MandrakeSpec>(name, (sg, data) => fn(sg.context, data));
const Time = (time: number, fn: Callback): TimelineEvent<MandrakeStateInst, MandrakeStateName, MandrakeSpec> =>
  TimeEvent(time, sg => fn(sg.context));
const play = (inst: MandrakeStateInst, sound: SoundEventPath) => inst.SoundEmitter.PlaySound(sound);

/** Lua 9-19: the attacked handler. */
const onattacked = luaFunction('function@9', (inst: MandrakeStateInst, data: unknown): void => {
  if (inst.components.health && !inst.components.health.IsDead()) {
    if (
      CommonHandlers.TryElectrocuteOnAttacked(
        inst,
        data as Parameters<typeof CommonHandlers.TryElectrocuteOnAttacked>[1],
      )
    ) {
      play(inst, 'dontstarve/creatures/mandrake/hit');
      return;
    } else if (!inst.sg.hasStateTag('electrocute')) {
      inst.sg.goToState('hit');
      play(inst, 'dontstarve/creatures/mandrake/hit');
    }
  }
});
/** Lua 20. */
const ondeath = luaFunction('function@20', (inst: MandrakeStateInst) => inst.sg.goToState('death'));

const idle_onenter = luaFunction('idle.onenter', (inst: MandrakeStateInst): void => {
  inst.physics.Stop();
  inst.AnimState.PlayAnimation('idle_loop');
});
const idle_walk3 = luaFunction('function@36', (inst: MandrakeStateInst) =>
  play(inst, 'dontstarve/creatures/mandrake/walk'),
);
const idle_walk16 = luaFunction('function@37', (inst: MandrakeStateInst) =>
  play(inst, 'dontstarve/creatures/mandrake/walk'),
);
const idle_onanimover = luaFunction('function@42', (inst: MandrakeStateInst) => inst.sg.goToState('idle'));

const death_onenter = luaFunction('death.onenter', (inst: MandrakeStateInst): void => {
  play(inst, 'dontstarve/creatures/mandrake/death');
  inst.SetNoFaced();
  inst.AnimState.PlayAnimation('death');
  inst.physics.Stop();
  if (inst.components.burnable.IsBurning()) {
    inst.components.burnable.Extinguish();
    inst.sg.setTimeout(21 * FRAMES);
  }
});
const death_ontimeout = luaFunction('death.ontimeout', (inst: MandrakeStateInst) => inst.oncooked(inst));
const death_onanimover = luaFunction('function@67', (inst: MandrakeStateInst) => inst.ondeath(inst));
const death_onexit = luaFunction('death.onexit', (inst: MandrakeStateInst): void => {
  // shouldn't reach here
  inst.SetFourFaced();
});

const item_onenter = luaFunction('item.onenter', (inst: MandrakeStateInst) => inst.AnimState.PlayAnimation('object'));
const ground_onenter = luaFunction('ground.onenter', (inst: MandrakeStateInst) =>
  inst.AnimState.PlayAnimation('ground', true),
);

const picked_onenter = luaFunction('picked.onenter', (inst: MandrakeStateInst): void => {
  play(inst, 'dontstarve/creatures/mandrake/pullout');
  inst.AnimState.PlayAnimation('picked');
});
const picked_pop = luaFunction('function@105', (inst: MandrakeStateInst) =>
  play(inst, 'dontstarve/creatures/mandrake/pop'),
);
const picked_onanimover = luaFunction('function@110', (inst: MandrakeStateInst): void => {
  inst.sg.goToState(inst.hasTag('item') ? 'death' : 'idle');
});

const plant_onenter = luaFunction('plant.onenter', (inst: MandrakeStateInst): void => {
  inst.physics.Stop();
  inst.AnimState.PlayAnimation('plant');
  play(inst, 'dontstarve/creatures/mandrake/plant');
  play(inst, 'dontstarve/creatures/mandrake/plant_dirt');
});
const plant_onanimover = luaFunction('function@129', (inst: MandrakeStateInst) => inst.sg.goToState('ground'));

const hit_onenter = luaFunction('hit.onenter', (inst: MandrakeStateInst): void => {
  play(inst, 'dontstarve/creatures/mandrake/hit');
  inst.AnimState.PlayAnimation('hit');
  inst.physics.Stop();
});
const hit_onanimover = luaFunction('function@145', (inst: MandrakeStateInst) => inst.sg.goToState('idle'));

const walk_footstep3 = luaFunction('function@154', (inst: MandrakeStateInst) =>
  play(inst, 'dontstarve/creatures/mandrake/footstep'),
);
const walk_footstep7 = luaFunction('function@155', (inst: MandrakeStateInst) =>
  play(inst, 'dontstarve/creatures/mandrake/footstep'),
);

const states: State[] = [
  {
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: sg => idle_onenter(sg.context),
    timeline: [Time(3 * FRAMES, idle_walk3), Time(16 * FRAMES, idle_walk16)],
    events: [Event('animover', idle_onanimover)],
  },
  {
    name: 'death',
    tags: ['busy'],
    onenter: sg => death_onenter(sg.context),
    ontimeout: sg => death_ontimeout(sg.context),
    events: [Event('animover', death_onanimover)],
    onexit: sg => death_onexit(sg.context),
  },
  {
    name: 'item',
    tags: ['busy', 'noelectrocute'],
    onenter: sg => item_onenter(sg.context),
  },
  {
    name: 'ground',
    tags: ['busy', 'noelectrocute'],
    onenter: sg => ground_onenter(sg.context),
  },
  {
    name: 'picked',
    tags: ['busy', 'noelectrocute'],
    onenter: sg => picked_onenter(sg.context),
    timeline: [Time(10 * FRAMES, picked_pop)],
    events: [Event('animover', picked_onanimover)],
  },
  {
    name: 'plant',
    tags: ['busy', 'noelectrocute'],
    onenter: sg => plant_onenter(sg.context),
    events: [Event('animover', plant_onanimover)],
  },
  {
    name: 'hit',
    tags: ['busy'],
    onenter: sg => hit_onenter(sg.context),
    events: [Event('animover', hit_onanimover)],
  },
];

CommonStates.AddWalkStates(states, {
  walktimeline: [Time(3 * FRAMES, walk_footstep3), Time(7 * FRAMES, walk_footstep7)],
});
CommonStates.AddFrozenStates(states);
CommonStates.AddElectrocuteStates(states);

/** StateGraph("mandrake", states, events, "idle"), entering idle as it is made. */
export function MandrakeStateGraph(inst: MandrakeStateInst, scheduler: GameTimeScheduler): MandrakeStateGraph {
  const sg = new StateGraphInstance(inst, states, [], scheduler);
  for (const event of [
    // CommonHandlers.OnStep(): the step event plays commonstates.lua onstep.
    Event('step', inst => onstep(inst)),
    CommonHandlers.OnLocomote<MandrakeStateInst, MandrakeStateName, MandrakeSpec>(false, true),
    CommonHandlers.OnFreeze<MandrakeStateInst, MandrakeStateName, MandrakeSpec>(),
    CommonHandlers.OnElectrocute<MandrakeStateInst, MandrakeStateName, MandrakeSpec>(),
    Event('attacked', onattacked),
    Event('death', ondeath),
  ]) {
    sg.listenForEvent(event.name, data => event.fn(sg, data));
  }
  sg.goToState('idle');
  return sg;
}
