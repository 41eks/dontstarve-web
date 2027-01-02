import { luaFunction } from '../../componets/src/luaTrace';
import type { MonkeyInstance as Inst } from '../../prefab/src/monkey';
import { MONKEY_CONFIG as CONFIG } from '../../prefab/src/generated/monkey.schema';
import { WORLD_SCALE } from '../../prefab/src/tile';
import { PlayFootstep } from '../../prefab/src/worldtiledefs';
import { CommonHandlers, CommonStates } from './commonstates';
import {
  ActionHandler,
  FRAMES,
  StateGraphInstance,
  TimeEvent,
  type StateDefinition,
  type DefaultStateGraphSpec,
} from './stategraph';

type Name =
  | 'init'
  | 'idle'
  | 'action'
  | 'eat'
  | 'throw'
  | 'taunt'
  | 'walk_start'
  | 'walk'
  | 'walk_stop'
  | 'sleep'
  | 'sleeping'
  | 'wake'
  | 'attack'
  | 'hit'
  | 'death'
  | 'frozen'
  | 'thaw'
  | 'electrocute'
  | 'electrocute_pst'
  | 'knockback'
  | 'knockbacklanded'
  | 'sink'
  | 'washed_ashore'
  | 'abyss_fall'
  | 'abyss_drop';
type Clip = keyof typeof CONFIG.clips;
export type MonkeyGraph = StateGraphInstance<Inst, Name>;
type State = StateDefinition<Inst, Name>;
const time = (frame: number, fn: (inst: Inst) => void) => TimeEvent<Inst, Name>(frame * FRAMES, fn);
const clips = CONFIG.clips;
const play = (
  inst: Inst,
  name: 'eat' | 'chest_pound' | 'taunt' | 'idle' | 'sleep' | 'throw' | 'attack' | 'hurt' | 'death',
) => inst.SoundEmitter.PlaySound(`dontstarve/creatures/monkey${inst.soundtype}/${name}`);
const go_to_idle = luaFunction('go_to_idle', (inst: Inst) => inst.sg.goToState('idle'));
const done = { name: 'animover', fn: go_to_idle };
// Lua 45,49: dispatch through the prefab sound emitter.
const play_eat = luaFunction('play_eat', (inst: Inst) => play(inst, 'eat'));
const play_chest_pound = luaFunction('play_chest_pound', (inst: Inst) => play(inst, 'chest_pound'));
const states: State[] = [
  {
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter(inst, data) {
      inst.components.locomotor.StopMoving();
      // Lua 60-65
      if (typeof data === 'string' && Object.hasOwn(clips, data)) {
        inst.AnimState.PlayAnimation(clips[data as Clip].name, false);
        inst.AnimState.PushAnimation(clips.idle_loop.name, true);
      } else {
        inst.AnimState.PlayAnimation(clips.idle_loop.name, true);
      }
      play(inst, 'idle');
    },
    events: [
      {
        name: 'animover',
        fn(inst) {
          const target = inst.components.combat.target;
          inst.sg.goToState(target?.hasTag('player') && Math.random() < 0.05 ? 'taunt' : 'idle');
        },
      },
    ],
  },
  {
    name: 'action',
    onenter(inst) {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.interact.name, false);
      inst.SoundEmitter.PlaySound('dontstarve/wilson/make_trap', 'make');
    },
    onexit(inst) {
      inst.SoundEmitter.KillSound('make');
    },
    timeline: [
      time(25, inst => {
        inst.PerformBufferedAction();
      }),
    ],
    events: [{ name: 'animover', fn: inst => inst.sg.goToState('idle') }],
  },
  {
    name: 'eat',
    onenter(inst) {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.eat.name, true);
    },
    onexit(inst) {
      inst.PerformBufferedAction();
    },
    timeline: [
      time(8, inst => {
        for (let i = 0; i <= 3; i++) {
          inst.DoTaskInTime(i * 8 * FRAMES, play_eat);
        }
      }),
    ],
    events: [done],
  },
  {
    name: 'taunt',
    tags: ['busy'],
    onenter(inst) {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.taunt.name, false);
    },
    timeline: [
      time(8, inst => {
        play(inst, 'taunt');
        for (let i = 0; i <= 11; i++) {
          inst.DoTaskInTime(i * 2 * FRAMES, play_chest_pound);
        }
      }),
    ],
    events: [done],
  },
  {
    name: 'throw',
    tags: ['attack', 'busy', 'canrotate', 'throwing'],
    onenter(inst) {
      // Lua 162-169 deliberately continues after the nested transition.
      if (!inst.HasAmmo(inst)) {
        inst.sg.goToState('idle');
      }
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.throw.name, false);
    },
    timeline: [
      time(14, inst => {
        inst.components.combat.DoAttack();
        play(inst, 'throw');
      }),
    ],
    events: [done],
  },
];
CommonStates.AddWalkStates(states, {
  walktimeline: [
    time(4, PlayFootstep),
    time(5, PlayFootstep),
    time(10, inst => {
      PlayFootstep(inst);
      if (Math.random() < 0.1) {
        play(inst, 'idle');
      }
    }),
    time(11, PlayFootstep),
  ],
});
CommonStates.AddSleepStates(states, { sleeptimeline: [time(1, inst => play(inst, 'sleep'))] });
CommonStates.AddCombatStates(
  states,
  {
    attacktimeline: [
      time(17, inst => {
        inst.components.combat.DoAttack();
        play(inst, 'attack');
      }),
    ],
    hittimeline: [time(1, inst => play(inst, 'hurt'))],
    deathtimeline: [time(1, inst => play(inst, 'death'))],
  },
  undefined,
  undefined,
  { has_corpse_handler: true },
);
CommonStates.AddFrozenStates(states);
CommonStates.AddElectrocuteStates(states);
// Lua 249-251
CommonStates.AddKnockbackStates(states);
CommonStates.AddSinkAndWashAshoreStates(states);
CommonStates.AddVoidFallStates(states);
CommonStates.AddInitState(states, 'idle');
export function MonkeyStateGraph(inst: Inst): MonkeyGraph {
  const sg = new StateGraphInstance<Inst, Name>(inst, states, [
    ...['GOHOME', 'PICKUP', 'STEAL', 'PICK', 'HARVEST'].map(action => ActionHandler<Inst, Name>(action, 'action')),
    ActionHandler('ATTACK', 'throw'),
    ActionHandler('EAT', 'eat'),
  ]);
  for (const event of [
    CommonHandlers.OnLocomote<Inst, Name, DefaultStateGraphSpec>(false, true),
    CommonHandlers.OnFreeze<Inst, Name, DefaultStateGraphSpec>(),
    CommonHandlers.OnElectrocute<Inst, Name, DefaultStateGraphSpec>(),
    CommonHandlers.OnKnockback<Inst, Name>(),
    CommonHandlers.OnAttacked<Inst, Name, DefaultStateGraphSpec>(),
    CommonHandlers.OnDeath<Inst, Name, DefaultStateGraphSpec>(),
    CommonHandlers.OnSleep<Inst, Name, DefaultStateGraphSpec>(),
    CommonHandlers.OnSink<Inst, Name>(),
    CommonHandlers.OnFallInVoid<Inst, Name>(),
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.listenForEvent('doattack', (inst, data) => {
    if (!inst.components.health.IsDead() && !inst.sg.hasStateTag('busy')) {
      const target = data?.target;
      inst.sg.goToState(
        !target || target.isValid?.() === false || target.isRemoved
          ? 'idle'
          : inst.getPosition().distanceToSquared(target.getPosition()) <= (CONFIG.range ** 2 + 1) * WORLD_SCALE ** 2
            ? 'attack'
            : 'throw',
      );
    }
  });
  sg.goToState('init');
  return sg;
}
