import { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { luaFunction } from '../../componets/src/luaTrace';
import type { PigmanInstance as Inst } from '../../prefab/src/pigman';
import { PIGMAN_CONFIG as CONFIG } from '../../prefab/src/generated/pigman.schema';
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
  | 'transformNormal'
  | 'transformWere'
  | 'howl'
  | 'init'
  | 'idle'
  | 'pickup'
  | 'gohome'
  | 'funnyidle'
  | 'chop'
  | 'dropitem'
  | 'abandon'
  | 'win_yotb'
  | 'cheer'
  | 'refuse'
  | 'run'
  | 'run_start'
  | 'run_stop'
  | 'eat'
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
  | 'electrocute_pst';
export type PigmanGraph = StateGraphInstance<Inst, Name>;
type State = StateDefinition<Inst, Name>;
const time = (frame: number, fn: (inst: Inst) => void) => TimeEvent<Inst, Name>(frame * FRAMES, sg => fn(sg.context));
const clips = CONFIG.clips;
const go_to_idle = luaFunction('go_to_idle', (inst: Inst) => inst.sg.goToState('idle'));
const done = { name: 'animover', fn: (sg: PigmanGraph) => go_to_idle(sg.context) };
// Lua 56-90, 175-199 and 287-299
export function PigStateGraph(inst: Inst, scheduler: GameTimeScheduler, were = false): PigmanGraph {
  const states: State[] = [];
  if (!were) {
    // Lua 122-136, 202-220, 266-285, 303-315
    states.push(
      {
        name: 'funnyidle',
        tags: ['idle'],
        onenter({ context: i }) {
          i.components.locomotor.StopMoving();
          i.SoundEmitter.PlaySound('dontstarve/pig/oink');
          // Not ported (Lua 69-74,81-82): leader loyalty and roll call.
          i.AnimState.PlayAnimation(
            i.cycle?.value === 'night'
              ? clips.idle_scared.name
              : i.components.combat.target
                ? clips.idle_angry.name
                : clips.idle_creepy.name,
            false,
          );
        },
        events: [done],
      },
      {
        name: 'cheer',
        tags: ['busy'],
        onenter({ context: i }) {
          i.components.locomotor.StopMoving();
          i.AnimState.PlayAnimation(clips.buff.name, false);
        },
        events: [done],
      },
      {
        name: 'refuse',
        tags: ['busy'],
        onenter({ context: i }) {
          i.components.locomotor.StopMoving();
          i.AnimState.PlayAnimation(clips.pig_reject.name, false);
        },
        events: [
          {
            name: 'animover',
            fn: sg => {
              if (sg.context.AnimState.AnimDone()) {
                sg.goToState('idle');
              }
            },
          },
        ],
      },
      {
        name: 'eat',
        tags: ['busy'],
        onenter({ context: i }) {
          i.components.locomotor.StopMoving();
          i.AnimState.PlayAnimation(clips.eat.name, false);
        },
        timeline: [
          time(2, i => i.SoundEmitter.PlaySound('dontstarve/pig/eat')),
          time(11, i => i.SoundEmitter.PlaySound('dontstarve/beefalo/chew')),
          time(21, i => i.SoundEmitter.PlaySound('dontstarve/beefalo/chew')),
          time(10, i => {
            i.PerformBufferedAction();
          }),
        ],
        events: [done],
      },

      {
        name: 'abandon',
        tags: ['busy'],
        onenter({ context: i }, leader) {
          i.components.locomotor.StopMoving();
          i.AnimState.PlayAnimation(clips.abandon.name, false);
          if (leader instanceof PrefabInstance && leader.isValid()) {
            i.FacePoint(leader.position);
          }
        },
        events: [done],
      },
      {
        name: 'chop',
        tags: ['chopping'],
        onenter({ context: i }) {
          i.components.locomotor.StopMoving();
          i.AnimState.PlayAnimation(clips.atk.name, false);
        },
        timeline: [
          time(13, i => {
            i.PerformBufferedAction();
          }),
        ],
        events: [done],
      },
      {
        name: 'dropitem',
        tags: ['busy'],
        onenter({ context: i }) {
          i.components.locomotor.StopMoving();
          i.AnimState.PlayAnimation(clips.pig_pickup.name, false);
        },
        timeline: [
          time(10, i => {
            i.PerformBufferedAction();
          }),
        ],
        events: [done],
      },
      {
        name: 'win_yotb',
        tags: ['busy'],
        onenter({ context: i }) {
          i.components.locomotor.StopMoving();
          i.AnimState.PlayAnimation(clips.win.name, false);
        },
        events: [done],
      },
    );
  } else {
    // SGwerepig Lua 335 overrides the earlier eat state.
    CommonStates.AddSimpleActionState<Inst, Name>(states, 'eat', clips.eat.name, 20 * FRAMES, ['busy']);
  }

  if (were) {
    states.push({
      name: 'transformWere',
      tags: ['transform', 'busy'],
      onenter({ context: i }) {
        i.components.locomotor.StopMoving();
        i.SoundEmitter.PlaySound('dontstarve/creatures/werepig/transformToWere');
        i.AnimState.SetBuild(i.build + '.zip');
        i.AnimState.PlayAnimation(clips.transform_pig_were.name, false);
        i.addTag('hostile');
      },
      events: [
        {
          name: 'animover',
          fn: sg => {
            sg.context.components.sleeper.WakeUp();
            sg.goToState('howl');
          },
        },
      ],
      onexit: ({ context: i }) => i.AnimState.SetBuild(CONFIG.wereArchive),
    });
    states.push({
      name: 'howl',
      timeline: [time(20, i => i.SoundEmitter.PlaySound('dontstarve/creatures/werepig/howl'))],
      tags: ['busy'],
      onenter({ context: i }, pushanim) {
        i.components.locomotor.StopMoving();
        if (pushanim) {
          if (typeof pushanim === 'string') {
            i.AnimState.PlayAnimation(pushanim, false);
          }
          i.AnimState.PushAnimation(clips.howl.name, false);
        } else {
          i.AnimState.PlayAnimation(clips.howl.name, false);
        }
      },
      events: [done],
    });
    states.push({
      name: 'idle',
      tags: ['idle', 'canrotate'],
      onenter({ context: i }, pushanim) {
        i.components.locomotor.StopMoving();
        if (pushanim) {
          if (typeof pushanim === 'string') {
            i.AnimState.PlayAnimation(pushanim, false);
          }
          i.AnimState.PushAnimation(clips.were_idle_loop.name, true);
        } else {
          i.AnimState.PlayAnimation(clips.were_idle_loop.name, true);
        }
      },
    });
  } else {
    // SGpig.lua 140-170
    const symbols = ['pig_arm', 'pig_ear', 'pig_head', 'pig_leg', 'pig_torso'];
    states.push({
      name: 'transformNormal',
      tags: ['transform', 'busy', 'sleeping', 'noelectrocute'],
      onenter({ context: i }) {
        i.components.locomotor.StopMoving();
        i.SoundEmitter.PlaySound('dontstarve/creatures/werepig/transformToPig');
        i.AnimState.SetBuild(CONFIG.wereArchive);
        i.AnimState.PlayAnimation(clips.transform_were_pig.name, false);
        i.removeTag('hostile');
        for (const sym of symbols) {
          i.AnimState.OverrideSymbol(sym + '_trans', i.build, sym);
        }
      },
      events: [
        {
          name: 'animover',
          fn: sg => {
            sg.context.components.sleeper.GoToSleep(15 + sg.context.random() * 4);
            sg.goToState('sleeping');
          },
        },
      ],
      onexit({ context: i }) {
        i.AnimState.SetBuild(i.build + '.zip');
        for (const sym of symbols) {
          i.AnimState.ClearOverrideSymbol(sym + '_trans');
        }
      },
    });
    CommonStates.AddIdle<Inst, Name>(states, 'funnyidle', clips.idle_loop.name, () => inst.random());
  }
  CommonStates.AddSimpleActionState<Inst, Name>(states, 'pickup', clips.pig_pickup.name, 10 * FRAMES, ['busy']);
  CommonStates.AddSimpleActionState<Inst, Name>(states, 'gohome', clips.pig_pickup.name, 4 * FRAMES, ['busy']);
  CommonStates.AddWalkStates(
    states,
    { walktimeline: [time(0, PlayFootstep), time(12, PlayFootstep)] },
    were
      ? { startwalk: clips.were_walk_pre.name, walk: clips.were_walk_loop.name, stopwalk: clips.were_walk_pst.name }
      : undefined,
  );
  if (were) {
    states[states.findIndex(state => state.name === 'walk')] = {
      name: 'walk',
      tags: ['moving', 'canrotate'],
      onenter({ context: i }) {
        i.components.locomotor.WalkForward();
        i.AnimState.PlayAnimation(clips.were_walk_loop.name, false);
      },
      timeline: [time(0, PlayFootstep), time(12, PlayFootstep)],
      events: [{ name: 'animover', fn: sg => sg.goToState('walk') }],
    };
  }
  CommonStates.AddRunStates(
    states,
    { runtimeline: [time(0, PlayFootstep), time(10, PlayFootstep)] },
    were
      ? { startrun: clips.were_run_pre.name, run: clips.were_run_loop.name, stoprun: clips.were_run_pst.name }
      : undefined,
  );
  CommonStates.AddSleepStates(states, {
    sleeptimeline: [
      time(35, i => i.SoundEmitter.PlaySound(were ? 'dontstarve/creatures/werepig/sleep' : 'dontstarve/pig/sleep')),
    ],
  });
  CommonStates.AddCombatStates(
    states,
    were
      ? {}
      : {
          hittimeline: [time(0, i => i.SoundEmitter.PlaySound('dontstarve/pig/oink'))],
          deathtimeline: [time(0, i => i.SoundEmitter.PlaySound('dontstarve/pig/grunt'))],
        },
  );
  const index = states.findIndex(state => state.name === 'attack');
  states[index] = {
    name: 'attack',
    tags: ['attack', 'busy'],
    onenter({ context: i }) {
      if (!were) {
        i.SoundEmitter.PlaySound('dontstarve/pig/attack');
        i.SoundEmitter.PlaySound('dontstarve/wilson/attack_whoosh');
      }
      i.components.combat.StartAttack();
      i.components.locomotor.StopMoving();
      if (were) {
        i.AnimState.PlayAnimation(clips.were_atk_pre.name, false);
        i.AnimState.PushAnimation(clips.were_atk.name, false);
      } else {
        i.AnimState.PlayAnimation(clips.atk.name, false);
      }
    },
    timeline: [
      ...(were ? [time(15, i => i.SoundEmitter.PlaySound('dontstarve/creatures/werepig/attack'))] : []),
      time(were ? 16 : 13, i => {
        i.components.combat.DoAttack();
        if (!were) {
          i.sg.removeStateTag('attack');
          i.sg.removeStateTag('busy');
        }
      }),
    ],
    events: were
      ? [
          {
            name: 'animqueueover',
            fn: sg =>
              sg.goToState(
                !sg.context.components.combat.target && sg.context.random() < 0.3 ? 'howl' : 'idle',
                clips.were_atk_pst.name,
              ),
          },
        ]
      : [done],
  };
  CommonStates.AddFrozenStates(states);
  CommonStates.AddElectrocuteStates(states);
  CommonStates.AddInitState(states, 'idle');
  const sg = new StateGraphInstance<Inst, Name>(
    inst,
    states,
    [
      ...(were ? ['PICKUP'] : ['PICKUP', 'EQUIP', 'ADDFUEL', 'TAKEITEM', 'UNPIN']).map(action =>
        ActionHandler<Inst, Name>(action, 'pickup'),
      ),
      ActionHandler('EAT', 'eat'),
      ...(were
        ? []
        : [
            ActionHandler<Inst, Name>('GOHOME', 'gohome'),
            ActionHandler<Inst, Name>('CHOP', 'chop'),
            ActionHandler<Inst, Name>('DROP', 'dropitem'),
            ActionHandler<Inst, Name>('MARK', 'dropitem'),
          ]),
    ],
    scheduler,
  );
  for (const event of [
    CommonHandlers.OnLocomote<Inst, Name, DefaultStateGraphSpec>(true, true),
    CommonHandlers.OnFreeze<Inst, Name, DefaultStateGraphSpec>(),
    CommonHandlers.OnElectrocute<Inst, Name, DefaultStateGraphSpec>(),
    CommonHandlers.OnAttacked<Inst, Name, DefaultStateGraphSpec>(),
    CommonHandlers.OnDeath<Inst, Name, DefaultStateGraphSpec>(),
    CommonHandlers.OnSleep<Inst, Name, DefaultStateGraphSpec>(),
  ]) {
    sg.listenForEvent(event.name, data => event.fn(sg, data));
  }
  for (const [event, state] of [
    ['doattack', 'attack'],
    ['cheer', 'cheer'],
    ['win_yotb', 'win_yotb'],
  ] as const) {
    if (were && event !== 'doattack') {
      continue;
    }
    sg.listenForEvent(event, () => {
      if (!sg.hasStateTag('busy') && !inst.components.health.IsDead()) {
        sg.goToState(state);
      }
    });
  }
  if (!were) {
    sg.listenForEvent('doaction', data => {
      if (
        data &&
        typeof data === 'object' &&
        'action' in data &&
        data.action === 'CHOP' &&
        !sg.hasStateTag('busy') &&
        !inst.components.health.IsDead()
      ) {
        sg.goToState('chop');
      }
    });
  }
  sg.listenForEvent(were ? 'transformwere' : 'transformnormal', () => {
    if (!inst.components.health.IsDead()) {
      sg.goToState(were ? 'transformWere' : 'transformNormal');
    }
  });
  sg.goToState('init');
  return sg;
}
