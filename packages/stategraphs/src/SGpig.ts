import { PrefabInstance } from '../../prefab/src/prefabInstance';
import { luaFunction } from '../../componets/src/luaTrace';
import type { PigmanInstance } from '../../prefab/src/pigman';
import { PIGMAN_CONFIG as CONFIG } from '../../prefab/src/generated/pigman.schema';
import { PlayFootstep } from '../../prefab/src/worldtiledefs';
import { CommonHandlers, CommonStates } from './commonstates';
import {
  ActionHandler,
  FRAMES,
  StateGraphInstance,
  TimeEvent,
  type DefaultStateGraphSpec,
  type StateDefinition,
  type StateGraphInst,
} from './stategraph';

type Name =
  | 'transformNormal'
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
  | 'electrocute_pst'
  | 'knockback'
  | 'knockbacklanded';
type Inst = PigmanInstance & { readonly sg: PigmanGraph };
export type PigmanGraph = StateGraphInstance<Inst, Name>;
type State = StateDefinition<Inst, Name>;
const time = (frame: number, fn: (inst: Inst) => void) => TimeEvent<Inst, Name>(frame * FRAMES, fn);
const clips = CONFIG.clips;
const go_to_idle = luaFunction('go_to_idle', (inst: StateGraphInst<Inst, Name>) => inst.sg.goToState('idle'));
const done = { name: 'animover', fn: go_to_idle };

// Lua 56-90, 175-199 and 287-299
export function PigStateGraph(inst: PigmanInstance): PigmanGraph {
  const states: State[] = [];
  // Lua 122-136, 202-220, 266-285, 303-315
  states.push(
    {
      name: 'funnyidle',
      tags: ['idle'],
      onenter(inst) {
        inst.components.locomotor.StopMoving();
        inst.SoundEmitter.PlaySound('dontstarve/pig/oink');

        const leader = inst.components.follower.GetLeader();
        // Not ported (Lua 146, and `is_roll_called` of Lua 147 and 156): the leader has no roll call.
        //   local is_roll_called = leader ~= nil and leader.components.leader ~= nil and leader.components.leader:IsRollCalling() or nil
        if (leader !== undefined && inst.components.follower.GetLoyaltyPercent() < 0.05) {
          inst.AnimState.PlayAnimation(clips.hungry.name);
          inst.SoundEmitter.PlaySound('dontstarve/wilson/hungry');
        } else if (inst.hasTag('guard')) {
          inst.AnimState.PlayAnimation(clips.idle_angry.name);
        } else if (inst.cycle?.value === 'night') {
          inst.AnimState.PlayAnimation(clips.idle_scared.name);
        } else if (inst.components.combat.HasTarget()) {
          inst.AnimState.PlayAnimation(clips.idle_angry.name);
        } else if (leader !== undefined && inst.components.follower.GetLoyaltyPercent() > 0.3) {
          inst.AnimState.PlayAnimation(clips.idle_happy.name);
        } else {
          inst.AnimState.PlayAnimation(clips.idle_creepy.name);
        }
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
  // SGpig.lua 140-170
  const symbols = ['pig_arm', 'pig_ear', 'pig_head', 'pig_leg', 'pig_torso'];
  states.push({
    name: 'transformNormal',
    tags: ['transform', 'busy', 'sleeping', 'noelectrocute', 'noknockback'],
    onenter(inst) {
      inst.physics.Stop();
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
  // Lua 97-135. Not ported (Lua 104, 116-118): franken, which becomes no ported pig.
  CommonStates.AddIdle<Inst, Name>(
    states,
    'funnyidle',
    clips.idle_loop.name,
    () => inst.random(),
    undefined,
    'animqueueover',
  );
  CommonStates.AddSimpleActionState<Inst, Name>(states, 'pickup', clips.pig_pickup.name, 10 * FRAMES, ['busy']);
  CommonStates.AddSimpleActionState<Inst, Name>(states, 'gohome', clips.pig_pickup.name, 4 * FRAMES, ['busy']);
  CommonStates.AddWalkStates(states, {
    walktimeline: [time(0, PlayFootstep), time(12, PlayFootstep)],
  });
  CommonStates.AddRunStates(states, { runtimeline: [time(0, PlayFootstep), time(10, PlayFootstep)] });
  CommonStates.AddSleepStates(states, {
    sleeptimeline: [time(35, inst => inst.SoundEmitter.PlaySound('dontstarve/pig/sleep'))],
  });
  CommonStates.AddCombatStates(states, {
    hittimeline: [time(0, inst => inst.SoundEmitter.PlaySound('dontstarve/pig/oink'))],
    deathtimeline: [time(0, inst => inst.SoundEmitter.PlaySound('dontstarve/pig/grunt'))],
  });
  const index = states.findIndex(state => state.name === 'attack');
  states[index] = {
    name: 'attack',
    tags: ['attack', 'busy'],
    onenter(inst) {
      inst.SoundEmitter.PlaySound('dontstarve/pig/attack');
      inst.SoundEmitter.PlaySound('dontstarve/wilson/attack_whoosh');
      inst.components.combat.StartAttack();
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.atk.name, false);
    },
    timeline: [
      time(13, inst => {
        inst.components.combat.DoAttack();
        inst.sg.removeStateTag('attack');
        inst.sg.removeStateTag('busy');
      }),
    ],
    events: [done],
  };
  CommonStates.AddFrozenStates(states);
  CommonStates.AddElectrocuteStates(states);
  // Lua 651-661
  CommonStates.AddKnockbackStates(
    states,
    { knockback: [time(3, inst => inst.SoundEmitter.PlaySound('dontstarve/pig/scream'))] },
    { knockback: clips.smacked.name },
  );
  CommonStates.AddInitState(states, 'idle');
  const sg = new StateGraphInstance<Inst, Name>(inst as Inst, states, [
    ...['PICKUP', 'EQUIP', 'ADDFUEL', 'TAKEITEM', 'UNPIN'].map(action => ActionHandler<Inst, Name>(action, 'pickup')),
    ActionHandler('EAT', 'eat'),
    ActionHandler<Inst, Name>('GOHOME', 'gohome'),
    ActionHandler<Inst, Name>('CHOP', 'chop'),
    ActionHandler<Inst, Name>('DROP', 'dropitem'),
    ActionHandler<Inst, Name>('MARK', 'dropitem'),
  ]);
  for (const event of [
    CommonHandlers.OnLocomote<Inst, Name, DefaultStateGraphSpec>(true, true),
    CommonHandlers.OnFreeze<Inst, Name, DefaultStateGraphSpec>(),
    CommonHandlers.OnElectrocute<Inst, Name, DefaultStateGraphSpec>(),
    CommonHandlers.OnKnockback<Inst, Name, DefaultStateGraphSpec>(),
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
    sg.listenForEvent(event, inst => {
      if (!inst.sg.hasStateTag('busy') && !inst.components.health.IsDead()) {
        inst.sg.goToState(state);
      }
    });
  }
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
  sg.listenForEvent('transformnormal', inst => {
    if (!inst.components.health.IsDead()) {
      inst.sg.goToState('transformNormal');
    }
  });
  sg.goToState('init');
  return sg;
}
