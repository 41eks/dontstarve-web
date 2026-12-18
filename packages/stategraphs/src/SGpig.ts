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
const time = (frame: number, fn: (inst: Inst) => void) => TimeEvent<Inst, Name>(frame * FRAMES, fn);
const clips = CONFIG.clips;
const go_to_idle = luaFunction('go_to_idle', (inst: Inst) => inst.sg.goToState('idle'));
const done = { name: 'animover', fn: go_to_idle };
// Lua 56-90, 175-199 and 287-299
export function PigStateGraph(inst: Inst, scheduler: GameTimeScheduler, were = false): PigmanGraph {
  const states: State[] = [];
  if (!were) {
    // Lua 122-136, 202-220, 266-285, 303-315
    states.push(
      {
        name: 'funnyidle',
        tags: ['idle'],
        onenter(inst) {
          inst.components.locomotor.StopMoving();
          inst.SoundEmitter.PlaySound('dontstarve/pig/oink');
          // Not ported (Lua 69-74,81-82): leader loyalty and roll call.
          inst.AnimState.PlayAnimation(
            inst.cycle?.value === 'night'
              ? clips.idle_scared.name
              : inst.components.combat.target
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
        onenter(inst) {
          inst.components.locomotor.StopMoving();
          inst.AnimState.PlayAnimation(clips.buff.name, false);
        },
        events: [done],
      },
      {
        name: 'refuse',
        tags: ['busy'],
        onenter(inst) {
          inst.components.locomotor.StopMoving();
          inst.AnimState.PlayAnimation(clips.pig_reject.name, false);
        },
        events: [
          {
            name: 'animover',
            fn: inst => {
              if (inst.AnimState.AnimDone()) {
                inst.sg.goToState('idle');
              }
            },
          },
        ],
      },
      {
        name: 'eat',
        tags: ['busy'],
        onenter(inst) {
          inst.components.locomotor.StopMoving();
          inst.AnimState.PlayAnimation(clips.eat.name, false);
        },
        timeline: [
          time(2, inst => inst.SoundEmitter.PlaySound('dontstarve/pig/eat')),
          time(11, inst => inst.SoundEmitter.PlaySound('dontstarve/beefalo/chew')),
          time(21, inst => inst.SoundEmitter.PlaySound('dontstarve/beefalo/chew')),
          time(10, inst => {
            inst.PerformBufferedAction();
          }),
        ],
        events: [done],
      },

      {
        name: 'abandon',
        tags: ['busy'],
        onenter(inst, leader) {
          inst.components.locomotor.StopMoving();
          inst.AnimState.PlayAnimation(clips.abandon.name, false);
          if (leader instanceof PrefabInstance && leader.isValid()) {
            inst.FacePoint(leader.position);
          }
        },
        events: [done],
      },
      {
        name: 'chop',
        tags: ['chopping'],
        onenter(inst) {
          inst.components.locomotor.StopMoving();
          inst.AnimState.PlayAnimation(clips.atk.name, false);
        },
        timeline: [
          time(13, inst => {
            inst.PerformBufferedAction();
          }),
        ],
        events: [done],
      },
      {
        name: 'dropitem',
        tags: ['busy'],
        onenter(inst) {
          inst.components.locomotor.StopMoving();
          inst.AnimState.PlayAnimation(clips.pig_pickup.name, false);
        },
        timeline: [
          time(10, inst => {
            inst.PerformBufferedAction();
          }),
        ],
        events: [done],
      },
      {
        name: 'win_yotb',
        tags: ['busy'],
        onenter(inst) {
          inst.components.locomotor.StopMoving();
          inst.AnimState.PlayAnimation(clips.win.name, false);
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
      onenter(inst) {
        inst.components.locomotor.StopMoving();
        inst.SoundEmitter.PlaySound('dontstarve/creatures/werepig/transformToWere');
        inst.AnimState.SetBuild(inst.build + '.zip');
        inst.AnimState.PlayAnimation(clips.transform_pig_were.name, false);
        inst.addTag('hostile');
      },
      events: [
        {
          name: 'animover',
          fn: inst => {
            inst.components.sleeper.WakeUp();
            inst.sg.goToState('howl');
          },
        },
      ],
      onexit: inst => inst.AnimState.SetBuild(CONFIG.wereArchive),
    });
    states.push({
      name: 'howl',
      timeline: [time(20, inst => inst.SoundEmitter.PlaySound('dontstarve/creatures/werepig/howl'))],
      tags: ['busy'],
      onenter(inst, pushanim) {
        inst.components.locomotor.StopMoving();
        if (pushanim) {
          if (typeof pushanim === 'string') {
            inst.AnimState.PlayAnimation(pushanim, false);
          }
          inst.AnimState.PushAnimation(clips.howl.name, false);
        } else {
          inst.AnimState.PlayAnimation(clips.howl.name, false);
        }
      },
      events: [done],
    });
    states.push({
      name: 'idle',
      tags: ['idle', 'canrotate'],
      onenter(inst, pushanim) {
        inst.components.locomotor.StopMoving();
        if (pushanim) {
          if (typeof pushanim === 'string') {
            inst.AnimState.PlayAnimation(pushanim, false);
          }
          inst.AnimState.PushAnimation(clips.were_idle_loop.name, true);
        } else {
          inst.AnimState.PlayAnimation(clips.were_idle_loop.name, true);
        }
      },
    });
  } else {
    // SGpig.lua 140-170
    const symbols = ['pig_arm', 'pig_ear', 'pig_head', 'pig_leg', 'pig_torso'];
    states.push({
      name: 'transformNormal',
      tags: ['transform', 'busy', 'sleeping', 'noelectrocute'],
      onenter(inst) {
        inst.components.locomotor.StopMoving();
        inst.SoundEmitter.PlaySound('dontstarve/creatures/werepig/transformToPig');
        inst.AnimState.SetBuild(CONFIG.wereArchive);
        inst.AnimState.PlayAnimation(clips.transform_were_pig.name, false);
        inst.removeTag('hostile');
        for (const sym of symbols) {
          inst.AnimState.OverrideSymbol(sym + '_trans', inst.build, sym);
        }
      },
      events: [
        {
          name: 'animover',
          fn: inst => {
            inst.components.sleeper.GoToSleep(15 + inst.random() * 4);
            inst.sg.goToState('sleeping');
          },
        },
      ],
      onexit(inst) {
        inst.AnimState.SetBuild(inst.build + '.zip');
        for (const sym of symbols) {
          inst.AnimState.ClearOverrideSymbol(sym + '_trans');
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
      onenter(inst) {
        inst.components.locomotor.WalkForward();
        inst.AnimState.PlayAnimation(clips.were_walk_loop.name, false);
      },
      timeline: [time(0, PlayFootstep), time(12, PlayFootstep)],
      events: [{ name: 'animover', fn: inst => inst.sg.goToState('walk') }],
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
      time(35, inst =>
        inst.SoundEmitter.PlaySound(were ? 'dontstarve/creatures/werepig/sleep' : 'dontstarve/pig/sleep'),
      ),
    ],
  });
  CommonStates.AddCombatStates(
    states,
    were
      ? {}
      : {
          hittimeline: [time(0, inst => inst.SoundEmitter.PlaySound('dontstarve/pig/oink'))],
          deathtimeline: [time(0, inst => inst.SoundEmitter.PlaySound('dontstarve/pig/grunt'))],
        },
  );
  const index = states.findIndex(state => state.name === 'attack');
  states[index] = {
    name: 'attack',
    tags: ['attack', 'busy'],
    onenter(inst) {
      if (!were) {
        inst.SoundEmitter.PlaySound('dontstarve/pig/attack');
        inst.SoundEmitter.PlaySound('dontstarve/wilson/attack_whoosh');
      }
      inst.components.combat.StartAttack();
      inst.components.locomotor.StopMoving();
      if (were) {
        inst.AnimState.PlayAnimation(clips.were_atk_pre.name, false);
        inst.AnimState.PushAnimation(clips.were_atk.name, false);
      } else {
        inst.AnimState.PlayAnimation(clips.atk.name, false);
      }
    },
    timeline: [
      ...(were ? [time(15, inst => inst.SoundEmitter.PlaySound('dontstarve/creatures/werepig/attack'))] : []),
      time(were ? 16 : 13, inst => {
        inst.components.combat.DoAttack();
        if (!were) {
          inst.sg.removeStateTag('attack');
          inst.sg.removeStateTag('busy');
        }
      }),
    ],
    events: were
      ? [
          {
            name: 'animqueueover',
            fn: inst =>
              inst.sg.goToState(
                !inst.components.combat.target && inst.random() < 0.3 ? 'howl' : 'idle',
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
    sg.listenForEvent(event.name, event.fn);
  }
  for (const [event, state] of [
    ['doattack', 'attack'],
    ['cheer', 'cheer'],
    ['win_yotb', 'win_yotb'],
  ] as const) {
    if (were && event !== 'doattack') {
      continue;
    }
    sg.listenForEvent(event, inst => {
      if (!inst.sg.hasStateTag('busy') && !inst.components.health.IsDead()) {
        inst.sg.goToState(state);
      }
    });
  }
  if (!were) {
    sg.listenForEvent('doaction', (inst, data) => {
      if (
        data &&
        typeof data === 'object' &&
        'action' in data &&
        data.action === 'CHOP' &&
        !inst.sg.hasStateTag('busy') &&
        !inst.components.health.IsDead()
      ) {
        inst.sg.goToState('chop');
      }
    });
  }
  sg.listenForEvent(were ? 'transformwere' : 'transformnormal', inst => {
    if (!inst.components.health.IsDead()) {
      inst.sg.goToState(were ? 'transformWere' : 'transformNormal');
    }
  });
  sg.goToState('init');
  return sg;
}
