import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { luaFunction } from '../../componets/src/luaTrace';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { GlommerInstance as Inst } from '../../prefab/src/glommer';
import { GLOMMER_CONFIG as CONFIG } from '../../prefab/src/generated/glommer.schema';
import { LandFlyingCreature, RaiseFlyingCreature } from '../../prefab/src/ocean_util';
import { CommonHandlers, CommonStates } from './commonstates';
import {
  ActionHandler,
  FRAMES,
  State,
  StateGraphInstance,
  TimeEvent,
  type StateDefinition,
  type DefaultStateGraphSpec,
} from './stategraph';
import { EventHandler } from './stategraph';

/**
 * stategraphs/SGglommer.lua's states. corpse_idle and corpse_hit (commonstates.lua 2565-2620) belong to the
 * glommercorpse prefab, which is not ported, and AddCorpseStates does not add them.
 */
export type GlommerStateName =
  | 'idle'
  | 'goo'
  | 'bored'
  | 'frozen'
  | 'thaw'
  | 'flyaway'
  | 'action'
  | 'hit'
  | 'attack'
  | 'death'
  | 'walk_start'
  | 'walk'
  | 'walk_stop'
  | 'sleep'
  | 'sleeping'
  | 'wake'
  | 'electrocute'
  | 'electrocute_pst'
  | 'knockback'
  | 'knockbacklanded'
  | 'init'
  | 'corpse';
type Name = GlommerStateName;

/** The goo state's statemem. */
type GooMemory = { fuel?: PrefabInstance };

export type GlommerGraph = StateGraphInstance<Inst, Name>;
type Callback = (inst: Inst) => void;
const { clips } = CONFIG;

const Frame = (frame: number, fn: Callback) => TimeEvent<Inst, Name>(frame * FRAMES, fn);
const Event = <E extends string>(name: E, fn: Callback) => EventHandler<Inst, Name, E>(name, fn);

/** Lua 22-25. */
export const StartFlap = luaFunction('StartFlap', (inst: Inst): void => {
  if (inst.FlapTask) {
    return;
  }
  inst.FlapTask = inst.DoPeriodicTask(4 * FRAMES, host =>
    host.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/glommer/flap'),
  );
});

/** Lua 27-32. */
export const StopFlap = luaFunction('StopFlap', (inst: Inst): void => {
  if (inst.FlapTask) {
    inst.FlapTask.Cancel();
    inst.FlapTask = undefined;
  }
});

const states: StateDefinition<Inst, Name>[] = [
  // Lua 36-68
  State<Inst, Name>({
    name: 'idle',
    tags: ['idle'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.idle_loop.name);
      StartFlap(inst);
      if (inst.random() > 0.75) {
        inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/glommer/idle_voice');
      }
    },
    timeline: [
      Frame(3, inst => {
        if (inst.random() > 0.75) {
          inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/glommer/idle_voice');
        }
      }),
    ],
    events: [
      Event('animover', inst => {
        if (inst.random() < 0.05) {
          inst.sg.goToState('bored');
        } else {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),

  // Lua 70-100
  State<Inst, Name>({
    name: 'goo',
    tags: ['busy'],
    onenter: (inst, data) => {
      inst.physics.Stop();
      const fuel = data as PrefabInstance | undefined;
      if (fuel) {
        fuel.Hide();
        (inst.sg.statemem as GooMemory).fuel = fuel;
      }
      inst.AnimState.PlayAnimation(clips.place.name);
      StartFlap(inst);
    },
    timeline: [
      Frame(10, inst => inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/glommer/vomit_voice')),
      Frame(12, inst => inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/glommer/vomit_liquid')),
      Frame(30, inst => {
        const { fuel } = inst.sg.statemem as GooMemory;
        if (fuel) {
          fuel.Show();
        }
      }),
    ],
    events: [Event('animover', inst => inst.sg.goToState('idle'))],
  }),

  // Lua 102-134
  State<Inst, Name>({
    name: 'bored',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.bored.name);
      StartFlap(inst);
    },
    timeline: [
      Frame(6, inst => inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/glommer/bounce_voice')),
      Frame(11, LandFlyingCreature),
      Frame(12, inst => inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/glommer/bounce_ground')),
      Frame(18, RaiseFlyingCreature),
      Frame(25, inst => inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/glommer/bounce_voice')),
      Frame(33, LandFlyingCreature),
      Frame(34, inst => inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/glommer/bounce_ground')),
      Frame(38, RaiseFlyingCreature),
      Frame(45, inst => inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/glommer/bounce_voice')),
      Frame(54, LandFlyingCreature),
      Frame(55, inst => inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/glommer/bounce_ground')),
      Frame(60, RaiseFlyingCreature),
    ],
    events: [Event('animover', inst => inst.sg.goToState('idle'))],
    onexit: RaiseFlyingCreature,
  }),

  // Lua 136-160
  State<Inst, Name>({
    name: 'frozen',
    tags: ['busy', 'frozen'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.frozen.name);
      inst.SoundEmitter.PlaySound('dontstarve/common/freezecreature');
      inst.AnimState.OverrideSymbol('swap_frozen', 'frozen', 'frozen');
      StopFlap(inst);
      LandFlyingCreature(inst);
    },
    onexit: inst => {
      inst.AnimState.ClearOverrideSymbol('swap_frozen');
      RaiseFlyingCreature(inst);
    },
    events: [Event('onthaw', inst => inst.sg.goToState('thaw'))],
  }),

  // Lua 162-193
  State<Inst, Name>({
    name: 'thaw',
    tags: ['busy', 'thawing'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.frozen_loop_pst.name, true);
      inst.SoundEmitter.PlaySound('dontstarve/common/freezethaw', 'thawing');
      inst.AnimState.OverrideSymbol('swap_frozen', 'frozen', 'frozen');
      StopFlap(inst);
      LandFlyingCreature(inst);
    },
    onexit: inst => {
      inst.SoundEmitter.KillSound('thawing');
      inst.AnimState.ClearOverrideSymbol('swap_frozen');
      RaiseFlyingCreature(inst);
    },
    events: [
      Event('unfreeze', inst => {
        if (inst.sg.hasState('hit')) {
          inst.sg.goToState('hit');
        } else {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),

  // Lua 195-213
  State<Inst, Name>({
    name: 'flyaway',
    tags: ['flight', 'busy', 'noelectrocute', 'noknockback'],
    onenter: inst => {
      inst.physics.Stop();
      inst.DynamicShadow.Enable(false);
      inst.AnimState.PlayAnimation(clips.walk_pre.name);
      StartFlap(inst);
    },
    timeline: [
      Frame(9, inst => {
        inst.AnimState.PushAnimation(clips.walk_loop.name, true);
        inst.physics.SetMotorVel(
          dstUnitsToWorld(-2 + inst.random() * 4),
          dstUnitsToWorld(5 + inst.random() * 3),
          dstUnitsToWorld(-2 + inst.random() * 4),
        );
      }),
      TimeEvent<Inst, Name>(CONFIG.flyawayRemoveSeconds, inst => inst.remove()),
    ],
  }),
];

// Lua 216. Glommer has no "idle" clip (CONFIG.clipsNotInBank): only GOHOME has a handler, to flyaway, so the
// state is never entered.
CommonStates.AddSimpleActionState<Inst, Name>(states, 'action', 'idle', FRAMES * 5, ['busy']);
// Lua 217-241. Glommer never attacks: its "atk" clip is not in the bank and nothing pushes doattack to it.
CommonStates.AddCombatStates<Inst, Name, DefaultStateGraphSpec>(
  states,
  {
    hittimeline: [
      Frame(0, inst => StartFlap(inst)),
      Frame(0, inst => inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/glommer/hurt_voice')),
    ],
    // Lua 228-229 put StopFlap before LandFlyingCreature at frame 10, but stategraph.lua:261 sorts the timeline
    // with the unstable table.sort, and the recorded death replay runs LandFlyingCreature first. The TS timeline
    // sorts stably, so it lists them in the order the source runs them.
    deathtimeline: [
      Frame(0, inst => StartFlap(inst)),
      Frame(0, inst => inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/glommer/die_voice')),
      Frame(10, LandFlyingCreature),
      Frame(10, inst => StopFlap(inst)),
      Frame(18, inst => inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/glommer/die_ground')),
    ],
  },
  undefined,
  {
    // Lua 235-237
    deathanimfn: luaFunction('deathanimfn', (_inst: Inst, data: unknown): string =>
      (data as { corpsing?: boolean } | undefined)?.corpsing ? clips.death2.name : clips.death.name,
    ),
  },
  { has_corpse_handler: true },
);
// Lua 242-247
CommonStates.AddWalkStates<Inst, Name, DefaultStateGraphSpec>(states, {
  starttimeline: [Frame(0, inst => StartFlap(inst))],
  walktimeline: [Frame(0, inst => StartFlap(inst))],
  endtimeline: [Frame(0, inst => StartFlap(inst))],
});
// Lua 248-262. Lua 257 passes the wake state's StartFlap as `endtimeline`, a key AddSleepStates does not read
// (commonstates.lua:1257 reads `waketimeline`): idle starts the flap again.
CommonStates.AddSleepStates<Inst, Name, DefaultStateGraphSpec>(
  states,
  {
    starttimeline: [Frame(0, inst => StartFlap(inst))],
    sleeptimeline: [
      Frame(0, inst => StopFlap(inst)),
      Frame(35, inst => StartFlap(inst)),
      Frame(35, inst => inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/glommer/sleep_voice')),
    ],
  },
  {
    onsleep: LandFlyingCreature,
    onwake: RaiseFlyingCreature,
  },
);
// Lua 260-261
CommonStates.AddElectrocuteStates<Inst, Name, DefaultStateGraphSpec>(states);
CommonStates.AddKnockbackStates<Inst, Name, DefaultStateGraphSpec>(states);
// Lua 265-266
CommonStates.AddInitState<Inst, Name, DefaultStateGraphSpec>(states, 'idle');
CommonStates.AddCorpseStates<Inst, Name, DefaultStateGraphSpec>(states);

/** StateGraph("glommer", states, events, "init", actionhandlers), Lua 268. */
export function GlommerStateGraph(inst: Inst): GlommerGraph {
  // Lua 3-6
  const sg = new StateGraphInstance<Inst, Name>(inst, states, [ActionHandler<Inst, Name>('GOHOME', 'flyaway')]);
  // Lua 8-20
  for (const event of [
    CommonHandlers.OnSleep<Inst, Name>(),
    CommonHandlers.OnFreeze<Inst, Name>(),
    CommonHandlers.OnElectrocute<Inst, Name>(),
    CommonHandlers.OnKnockback<Inst, Name>(),
    CommonHandlers.OnAttack<Inst, Name>(),
    CommonHandlers.OnAttacked<Inst, Name>(),
    CommonHandlers.OnDeath<Inst, Name>(),
    CommonHandlers.OnLocomote<Inst, Name, DefaultStateGraphSpec>(false, true),
    // Not ported (Lua 19): CommonHandlers.OnCorpseChomped(). Its handler only acts in the corpse prefab's
    // corpse_idle / corpse_hit states, which are not ported.
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.goToState('init');
  return sg;
}
