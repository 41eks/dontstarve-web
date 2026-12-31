import { luaFunction } from '../../componets/src/luaTrace';
import type { BeefaloInstance } from '../../prefab/src/beefalo';
import { BEEFALO_CONFIG as CONFIG } from '../../prefab/src/generated/beefalo.schema';
import type { CombatInst } from '../../componets/src/combat';
import { RemovePhysicsColliders } from '../../prefab/src/standardcomponents';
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
  | 'wake'
  | 'matingcall'
  | 'tailswish'
  | 'attack'
  | 'hit'
  | 'death'
  | 'electrocute'
  | 'electrocute_pst'
  | 'frozen'
  | 'thaw';

interface BeefaloSpec {
  mem: {
    // sg.statemem
    target: CombatInst;
    // sg.statemem and sg.mem of commonstates.lua
    sleeping: boolean;
    continuesleeping: boolean;
    exitingSleep: boolean;
    thawing: boolean;
    data: unknown;
    fx: unknown;
    not_interrupted: boolean;
    burn_on_electrocute: boolean;
    noelectrocute: boolean;
  };
  data: { idle: boolean | undefined; attack: CombatInst | undefined };
  action: import('./bufferedaction').BufferedAction;
}

export type BeefaloStateGraph = StateGraphInstance<BeefaloInstance, BeefaloStateName, BeefaloSpec>;
type State = StateDefinition<BeefaloInstance, BeefaloStateName, BeefaloSpec>;
type Callback = (inst: BeefaloInstance) => void;
const CLIPS = CONFIG.clips;
const Event = (name: string, fn: Callback) =>
  EventHandler<BeefaloInstance, BeefaloStateName, string, BeefaloSpec>(name, fn);
const Time = (frame: number, fn: Callback) =>
  TimeEvent<BeefaloInstance, BeefaloStateName, BeefaloSpec>(frame * FRAMES, fn);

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
  // Not ported (Lua 152-155, 164-171): the saddle, the YOTC carrat and hitched.
  // Lua 156-161. babybeefalo, whose "baby" tag this leaves out, is not ported.
  if (!inst.hasTag('baby') && inst.GetIsInMood()) {
    if (inst.random() < 0.5) {
      inst.sg.goToState('matingcall');
    } else {
      inst.sg.goToState('tailswish');
    }
    return;
  }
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

// Lua 53-57
const ondoattack = luaFunction('SGBeefalo.doattack', (inst: BeefaloInstance, data: { target?: CombatInst }): void => {
  if (!(inst.components.health.IsDead() || inst.sg.hasStateTag('electrocute'))) {
    inst.sg.goToState('attack', data.target);
  }
});

// Lua 58-62. Not ported: a ridden beefalo stays up, and the "file_load" death of a shadowbell's corpse.
const ondeath = luaFunction('SGBeefalo.death', (inst: BeefaloInstance): void => {
  inst.sg.goToState('death');
});

// Lua 63-75
const onattacked = luaFunction('SGBeefalo.attacked', (inst: BeefaloInstance, data: unknown): void => {
  if (inst.components.health && !inst.components.health.IsDead()) {
    if (CommonHandlers.TryElectrocuteOnAttacked(inst, data as never)) {
      return;
    } else if (
      !(inst.sg.hasAnyStateTag('attack', 'electrocute') || CommonHandlers.HitRecoveryDelay(inst, undefined, Infinity)) //hit delay only for projectiles
    ) {
      inst.sg.goToState('hit');
    }
  }
});

const matingcall_onenter = luaFunction('matingcall.onenter', (inst: BeefaloInstance) => {
  inst.components.locomotor.StopMoving();
  inst.AnimState.PlayAnimation(CLIPS.mating_taunt1.name);
  inst.SoundEmitter.PlaySound(inst.sounds.yell);
});

const tailswish_onenter = luaFunction('tailswish.onenter', (inst: BeefaloInstance) => {
  inst.components.locomotor.StopMoving();
  inst.AnimState.PlayAnimation(CLIPS.mating_taunt2.name);
});
const tailswish_timeline = luaFunction('tailswish.timeline', (inst: BeefaloInstance) => {
  inst.SoundEmitter.PlaySound(inst.sounds.swish);
});

const attack_onenter = luaFunction('attack.onenter', (inst: BeefaloInstance, target?: CombatInst) => {
  inst.sg.statemem.target = target;
  inst.SoundEmitter.PlaySound(inst.sounds.angry);
  inst.components.combat.StartAttack();
  inst.components.locomotor.StopMoving();
  inst.AnimState.PlayAnimation(CLIPS.atk_pre.name);
  inst.AnimState.PushAnimation(CLIPS.atk.name, false);
});
const attack_timeline_15 = luaFunction('function@619', (inst: BeefaloInstance) => {
  inst.components.combat.DoAttack(inst.sg.statemem.target);
});

// Lua 632-656. Not ported: the corpse a shadowbell keeps (Lua 636-637, 642-649).
const death_onenter = luaFunction('death.onenter', (inst: BeefaloInstance) => {
  inst.AnimState.PlayAnimation(CLIPS.death.name);
  inst.physics.Stop();
  inst.SoundEmitter.PlaySound(inst.sounds.yell);
  RemovePhysicsColliders(inst);
  inst.DropDeathLoot();
  // We handle our own erode, rather than the health component ~gjans
  inst.erosion.start(2);
});

const states: State[] = [
  DefineState<BeefaloInstance, BeefaloStateName, BeefaloSpec, 'idle'>({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: (inst, pushanim) => idle_onenter(inst, pushanim),
    timeline: [Time(5, idle_timeline_5)],
    ontimeout: idle_ontimeout,
  }),
  {
    name: 'shake',
    tags: ['idle', 'canrotate'],
    onenter: shake_onenter,
    events: [Event('animover', go_to_idle)],
  },
  {
    name: 'bellow',
    tags: ['canrotate'],
    onenter: bellow_onenter,
    events: [Event('animover', go_to_idle)],
  },
  {
    name: 'graze',
    tags: ['canrotate'],
    onenter: (inst, data) => graze_onenter(inst, data),
    ontimeout: go_to_idle,
  },
  {
    name: 'graze_empty',
    tags: ['canrotate'],
    onenter: (inst, data) => graze_empty_onenter(inst, data),
    ontimeout: graze_empty_ontimeout,
  },
  {
    name: 'alert',
    tags: ['idle', 'canrotate', 'alert'],
    onenter: alert_onenter,
  },
  {
    name: 'actual_alert',
    tags: ['idle', 'canrotate', 'alert'],
    onenter: actual_alert_onenter,
    ontimeout: actual_alert_ontimeout,
  },
  {
    name: 'hair_growth',
    tags: ['busy'],
    onenter: hair_growth_onenter,
    events: [Event('animover', hair_growth_onanimover)],
  },
  {
    name: 'hair_growth_pop',
    tags: ['busy'],
    onenter: hair_growth_pop_onenter,
    events: [Event('animover', go_to_idle)],
  },
  {
    name: 'shaved',
    tags: ['busy', 'sleeping'],
    onenter: shaved_onenter,
    events: [Event('animover', shaved_onanimover)],
  },
  {
    name: 'run_start',
    tags: ['moving', 'running', 'canrotate'],
    onenter: run_start_onenter,
    events: [Event('animover', run_start_onanimover)],
  },
  {
    name: 'run',
    tags: ['moving', 'running', 'canrotate'],
    onenter: run_onenter,
    timeline: [Time(1, run_timeline_1), Time(5, luaFunction('PlayFootstep', PlayFootstep))],
    ontimeout: run_ontimeout,
  },
  {
    name: 'run_stop',
    tags: ['idle'],
    onenter: run_stop_onenter,
    events: [Event('animover', go_to_idle)],
  },
  // Lua 386-398
  {
    name: 'matingcall',
    tags: [],
    onenter: matingcall_onenter,
    events: [Event('animover', go_to_idle)],
  },
  // Lua 400-418
  {
    name: 'tailswish',
    tags: [],
    onenter: tailswish_onenter,
    timeline: [Time(22, tailswish_timeline), Time(32, tailswish_timeline)],
    events: [Event('animover', go_to_idle)],
  },
  // Lua 604-626
  DefineState<BeefaloInstance, BeefaloStateName, BeefaloSpec, 'attack'>({
    name: 'attack',
    tags: ['attack', 'busy'],
    onenter: (inst, target) => attack_onenter(inst, target),
    timeline: [Time(15, attack_timeline_15)],
    events: [Event('animqueueover', go_to_idle)],
  }),
  // Lua 628-657
  {
    name: 'death',
    tags: ['busy', 'nointerrupt'],
    onenter: death_onenter,
  },
];

CommonStates.AddWalkStates(
  states,
  { walktimeline: [Time(1, walk_timeline_1), Time(15, walk_timeline_15), Time(40, walk_timeline_40)] },
  { startwalk: CLIPS.walk_pre.name, walk: CLIPS.walk_loop.name, stopwalk: CLIPS.walk_pst.name },
);
// Lua 1015-1017. Not ported (Lua 1018-1021): AddSinkAndWashAshoreStates, AddVoidFallStates and AddIpecacPoopState.
CommonStates.AddSimpleState(states as never, 'hit', CLIPS.hit.name, undefined, undefined, undefined, {
  onenter: inst => CommonHandlers.UpdateHitRecoveryDelay(inst as never),
});
CommonStates.AddElectrocuteStates<BeefaloInstance, BeefaloStateName, BeefaloSpec>(states);
CommonStates.AddFrozenStates<BeefaloInstance, BeefaloStateName, BeefaloSpec>(states);
CommonStates.AddSleepExStates(states, { sleeptimeline: [Time(46, sleeping_timeline_46)] });
CommonStates.AddInitState(states, 'idle');

export function CreateBeefaloStateGraph(inst: BeefaloInstance): BeefaloStateGraph {
  const sg = new StateGraphInstance(inst, states, []);
  const events = [
    CommonHandlers.OnLocomote<BeefaloInstance, BeefaloStateName, BeefaloSpec>(true, true),
    CommonHandlers.OnSleepEx<BeefaloInstance, BeefaloStateName, BeefaloSpec>(),
    CommonHandlers.OnWakeEx<BeefaloInstance, BeefaloStateName, BeefaloSpec>(),
    CommonHandlers.OnFreeze<BeefaloInstance, BeefaloStateName, BeefaloSpec>(),
    CommonHandlers.OnElectrocute<BeefaloInstance, BeefaloStateName, BeefaloSpec>(),
    EventHandler<BeefaloInstance, BeefaloStateName, 'doattack', BeefaloSpec>('doattack', ondoattack as never),
    EventHandler<BeefaloInstance, BeefaloStateName, 'death', BeefaloSpec>('death', ondeath),
    EventHandler<BeefaloInstance, BeefaloStateName, 'attacked', BeefaloSpec>('attacked', onattacked),
  ];
  for (const { name, fn } of events) {
    sg.listenForEvent(name, fn);
  }
  return sg;
}
