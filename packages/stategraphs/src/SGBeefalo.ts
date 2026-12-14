import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { luaFunction } from '../../componets/src/luaTrace';
import type { BeefaloInstance } from '../../prefab/src/beefalo';
import { BEEFALO_CONFIG as CONFIG } from '../../prefab/src/generated/beefalo.schema';
import { CommonHandlers, CommonStates } from './commonstates';
import {
  EventHandler,
  FRAMES,
  State as DefineState,
  StateGraphInstance,
  TimeEvent,
  type StateDefinition,
} from './stategraph';
import { PlayFootstep } from '../../prefab/src/worldtiledefs';

/** The states wired to the adult beefalo's current components and brain. */
export type BeefaloStateName =
  | 'init'
  | 'idle'
  | 'shake'
  | 'bellow'
  | 'graze'
  | 'graze_empty'
  | 'alert'
  | 'actual_alert'
  | 'hair_growth'
  | 'hair_growth_pop'
  | 'shaved'
  | 'run_start'
  | 'run'
  | 'run_stop'
  | 'walk_start'
  | 'walk'
  | 'walk_stop'
  | 'sleep'
  | 'sleeping'
  | 'wake';

interface BeefaloSpec {
  mem: { sleeping: boolean; continuesleeping: boolean; exitingSleep: boolean };
  data: { idle: boolean | undefined };
  action: import('./bufferedaction').BufferedAction;
}

export type BeefaloStateGraph = StateGraphInstance<BeefaloInstance, BeefaloStateName, BeefaloSpec>;
type State = StateDefinition<BeefaloInstance, BeefaloStateName, BeefaloSpec>;
type Callback = (inst: BeefaloInstance) => void;
const CLIPS = CONFIG.clips;
const Event = (name: string, fn: Callback) =>
  EventHandler<BeefaloInstance, BeefaloStateName, string, BeefaloSpec>(name, sg => fn(sg.context));
const Time = (frame: number, fn: Callback) =>
  TimeEvent<BeefaloInstance, BeefaloStateName, BeefaloSpec>(frame * FRAMES, sg => fn(sg.context));

const go_to_idle = luaFunction('go_to_idle', (inst: BeefaloInstance) => inst.sg.goToState('idle'));

const idle_onenter = luaFunction('idle.onenter', (inst: BeefaloInstance, pushanim?: boolean) => {
  inst.components.locomotor.StopMoving();
  if (inst.hairGrowthPending) {
    inst.sg.goToState('hair_growth');
  } else {
    if (pushanim) {
      inst.AnimState.PushAnimation(CLIPS.idle_loop.name, true);
    } else {
      inst.AnimState.PlayAnimation(CLIPS.idle_loop.name, true);
    }
    inst.sg.setTimeout(1 + inst.random());
  }
});

const idle_timeline_5 = luaFunction('function@147', (inst: BeefaloInstance) => {
  inst.didalertnoise = undefined;
});

const idle_ontimeout = luaFunction('idle.ontimeout', (inst: BeefaloInstance) => {
  // SGBeefalo.lua:151–172 needs saddle, Carrat, mood and hitch/contest state.
  const rand = inst.random();
  if ((inst.components.hunger?.GetPercent() ?? 0) > 0) {
    if (rand < 0.75) {
      inst.sg.goToState('graze');
    } else if (rand < 0.9) {
      inst.sg.goToState('shake');
    } else {
      inst.sg.goToState('bellow');
    }
  } else if (rand < 0.5) {
    inst.sg.goToState('graze_empty');
  } else if (rand < 0.75) {
    inst.sg.goToState('shake');
  } else {
    inst.sg.goToState('bellow');
  }
});

const shake_onenter = luaFunction('shake.onenter', (inst: BeefaloInstance) => {
  inst.components.locomotor.StopMoving();
  inst.AnimState.PlayAnimation(CLIPS.shake.name);
});

const bellow_onenter = luaFunction('bellow.onenter', (inst: BeefaloInstance) => {
  inst.components.locomotor.StopMoving();
  inst.AnimState.PlayAnimation(CLIPS.bellow.name);
  inst.SoundEmitter.PlaySound(inst.sounds.grunt);
});

const graze_onenter = luaFunction('graze.onenter', (inst: BeefaloInstance, _data?: unknown) => {
  inst.components.locomotor.StopMoving();
  inst.AnimState.PlayAnimation(CLIPS.graze_loop.name, true);
  inst.sg.setTimeout(1 + inst.random() * 5);
});

const graze_empty_onenter = luaFunction('graze_empty.onenter', (inst: BeefaloInstance, _data?: unknown) => {
  inst.components.locomotor.StopMoving();
  inst.AnimState.PlayAnimation(CLIPS.graze2_pre.name);
  inst.AnimState.PushAnimation(CLIPS.graze2_loop.name, false);
  inst.sg.setTimeout(1 + inst.random() * 5);
});

const graze_empty_ontimeout = luaFunction('graze_empty.ontimeout', (inst: BeefaloInstance) => {
  inst.AnimState.PlayAnimation(CLIPS.graze2_pst.name);
  inst.sg.goToState('idle', true);
});

const alert_onenter = luaFunction('alert.onenter', (inst: BeefaloInstance) => {
  // SGBeefalo.lua:565 calls ShouldBeg, which requires domestication.
  inst.sg.goToState('actual_alert');
});

const actual_alert_onenter = luaFunction('actual_alert.onenter', (inst: BeefaloInstance) => {
  inst.components.locomotor.StopMoving();
  if (!inst.didalertnoise) {
    inst.SoundEmitter.PlaySound(inst.sounds.curious);
    inst.didalertnoise = true;
  }
  if (!inst.AnimState.IsCurrentAnimation(CLIPS.alert_idle.name)) {
    inst.AnimState.PlayAnimation(CLIPS.alert_pre.name);
    inst.AnimState.PushAnimation(CLIPS.alert_idle.name, true);
  }
  inst.sg.setTimeout(2 + 2 * inst.random());
});

const actual_alert_ontimeout = luaFunction('actual_alert.ontimeout', (inst: BeefaloInstance) => {
  // SGBeefalo.lua:593–598 needs saddle and domestication before re-entering the alert.
  inst.sg.goToState('actual_alert');
});

const hair_growth_onenter = luaFunction('hair_growth.onenter', (inst: BeefaloInstance) => {
  inst.components.locomotor.StopMoving();
  inst.AnimState.PlayAnimation(CLIPS.hair_growth_pre.name);
  inst.SoundEmitter.PlaySound('dontstarve/beefalo/hairgrow_vocal');
});

const hair_growth_onanimover = luaFunction('function@816', (inst: BeefaloInstance) => {
  inst.sg.goToState('hair_growth_pop');
});

const hair_growth_pop_onenter = luaFunction('hair_growth_pop.onenter', (inst: BeefaloInstance) => {
  inst.components.locomotor.StopMoving();
  inst.AnimState.PlayAnimation(CLIPS.hair_growth.name);
  inst.SoundEmitter.PlaySound('dontstarve/beefalo/hairgrow_pop');
  // The beard owns its bits. Its prefab binding applies the build and has_beard together.
  inst.components.beard.SetBits(CONFIG.beard.bits);
  inst.hairGrowthPending = false;
});

const shaved_onenter = luaFunction('shaved.onenter', (inst: BeefaloInstance) => {
  // ApplyBuildOverrides follows the beard bits in the prefab's build declaration.
  inst.AnimState.PlayAnimation(CLIPS.shave.name);
});

const shaved_onanimover = luaFunction('function@857', (inst: BeefaloInstance) => {
  inst.sg.goToState(inst.components.sleeper.IsAsleep() ? 'sleeping' : 'wake');
});

const run_start_onenter = luaFunction('run_start.onenter', (inst: BeefaloInstance) => {
  inst.components.locomotor.RunForward();
  const hastarget = inst.components.combat?.HasTarget();
  inst.AnimState.PlayAnimation(hastarget ? CLIPS.run_pre.name : CLIPS.run2_pre.name);
});

const run_start_onanimover = luaFunction('function@898', (inst: BeefaloInstance) => inst.sg.goToState('run'));

const run_onenter = luaFunction('run.onenter', (inst: BeefaloInstance) => {
  inst.components.locomotor.RunForward();
  const hastarget = inst.components.combat?.HasTarget();
  inst.AnimState.PlayAnimation(hastarget ? CLIPS.run_loop.name : CLIPS.run2_loop.name, true);
  inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
});

const run_timeline_1 = luaFunction('function@916', (inst: BeefaloInstance) => {
  inst.didalertnoise = undefined;
});

const run_ontimeout = luaFunction('run.ontimeout', (inst: BeefaloInstance) => inst.sg.goToState('run'));

const run_stop_onenter = luaFunction('run_stop.onenter', (inst: BeefaloInstance) => {
  inst.components.locomotor.StopMoving();
  const hastarget = inst.components.combat?.HasTarget();
  inst.AnimState.PlayAnimation(hastarget ? CLIPS.run_pst.name : CLIPS.run2_pst.name);
});

const walk_timeline_1 = luaFunction('function@994', (inst: BeefaloInstance) => {
  inst.didalertnoise = undefined;
});
const walk_timeline_15 = luaFunction('function@995', (inst: BeefaloInstance) => {
  inst.SoundEmitter.PlaySound(inst.sounds.walk);
});
const walk_timeline_40 = luaFunction('function@996', (inst: BeefaloInstance) => {
  inst.SoundEmitter.PlaySound(inst.sounds.walk);
});
const sleeping_timeline_46 = luaFunction('function@1012', (inst: BeefaloInstance) => {
  inst.SoundEmitter.PlaySound(inst.sounds.sleep);
});

const states: State[] = [
  DefineState<BeefaloInstance, BeefaloStateName, BeefaloSpec, 'idle'>({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: (sg, pushanim) => idle_onenter(sg.context, pushanim),
    timeline: [Time(5, idle_timeline_5)],
    ontimeout: sg => idle_ontimeout(sg.context),
  }),
  {
    name: 'shake',
    tags: ['idle', 'canrotate'],
    onenter: sg => shake_onenter(sg.context),
    events: [Event('animover', go_to_idle)],
  },
  {
    name: 'bellow',
    tags: ['canrotate'],
    onenter: sg => bellow_onenter(sg.context),
    events: [Event('animover', go_to_idle)],
  },
  {
    name: 'graze',
    tags: ['canrotate'],
    onenter: (sg, data) => graze_onenter(sg.context, data),
    ontimeout: sg => go_to_idle(sg.context),
  },
  {
    name: 'graze_empty',
    tags: ['canrotate'],
    onenter: (sg, data) => graze_empty_onenter(sg.context, data),
    ontimeout: sg => graze_empty_ontimeout(sg.context),
  },
  {
    name: 'alert',
    tags: ['idle', 'canrotate', 'alert'],
    onenter: sg => alert_onenter(sg.context),
  },
  {
    name: 'actual_alert',
    tags: ['idle', 'canrotate', 'alert'],
    onenter: sg => actual_alert_onenter(sg.context),
    ontimeout: sg => actual_alert_ontimeout(sg.context),
  },
  {
    name: 'hair_growth',
    tags: ['busy'],
    onenter: sg => hair_growth_onenter(sg.context),
    events: [Event('animover', hair_growth_onanimover)],
  },
  {
    name: 'hair_growth_pop',
    tags: ['busy'],
    onenter: sg => hair_growth_pop_onenter(sg.context),
    events: [Event('animover', go_to_idle)],
  },
  {
    name: 'shaved',
    tags: ['busy', 'sleeping'],
    onenter: sg => shaved_onenter(sg.context),
    events: [Event('animover', shaved_onanimover)],
  },
  {
    name: 'run_start',
    tags: ['moving', 'running', 'canrotate'],
    onenter: sg => run_start_onenter(sg.context),
    events: [Event('animover', run_start_onanimover)],
  },
  {
    name: 'run',
    tags: ['moving', 'running', 'canrotate'],
    onenter: sg => run_onenter(sg.context),
    timeline: [Time(1, run_timeline_1), Time(5, luaFunction('PlayFootstep', PlayFootstep))],
    ontimeout: sg => run_ontimeout(sg.context),
  },
  {
    name: 'run_stop',
    tags: ['idle'],
    onenter: sg => run_stop_onenter(sg.context),
    events: [Event('animover', go_to_idle)],
  },
];

CommonStates.AddWalkStates(
  states,
  { walktimeline: [Time(1, walk_timeline_1), Time(15, walk_timeline_15), Time(40, walk_timeline_40)] },
  { startwalk: CLIPS.walk_pre.name, walk: CLIPS.walk_loop.name, stopwalk: CLIPS.walk_pst.name },
);
CommonStates.AddSleepExStates(
  states,
  { sleeptimeline: [Time(46, sleeping_timeline_46)] },
  { sleep: CLIPS.sleep_pre.name, sleeping: CLIPS.sleep_loop.name, wake: CLIPS.sleep_pst.name },
);
CommonStates.AddInitState(states, 'idle');

export function CreateBeefaloStateGraph(inst: BeefaloInstance, scheduler: GameTimeScheduler): BeefaloStateGraph {
  const sg = new StateGraphInstance(inst, states, [], scheduler);
  const events = [
    CommonHandlers.OnLocomote<BeefaloInstance, BeefaloStateName, BeefaloSpec>(true, true),
    CommonHandlers.OnSleepEx<BeefaloInstance, BeefaloStateName, BeefaloSpec>(),
    CommonHandlers.OnWakeEx<BeefaloInstance, BeefaloStateName, BeefaloSpec>(),
  ];
  for (const { name, fn } of events) {
    sg.listenForEvent(name, data => fn(sg, data));
  }
  return sg;
}
