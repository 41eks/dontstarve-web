import { GetTime } from '../../signals/src/gameTimeScheduler';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { luaFunction } from '../../componets/src/luaTrace';
import type { CarratInstance as Inst } from '../../prefab/src/carrat';
import { CARRAT_CONFIG as CONFIG } from '../../prefab/src/generated/carrat.schema';
import { PlayFootstep } from '../../prefab/src/worldtiledefs';
import { RemovePhysicsColliders } from '../../prefab/src/standardcomponents';
import { CommonHandlers, CommonStates } from './commonstates';
import {
  ActionHandler,
  FRAMES,
  StateGraphInstance,
  TimeEvent,
  type StateDefinition,
  type DefaultStateGraphSpec,
} from './stategraph';
import { TheSim } from '../../prefab/src/TheSim';

type Name =
  | 'alert'
  | 'endofrace_rewardlarge'
  | 'endofrace_rewardsmall'
  | 'endofrace_firstplace'
  | 'endofrace_notfirstplace'
  | 'alert_speed'
  | 'alert_direction'
  | 'alert_reaction'
  | 'alert_stamina'
  | 'exhausted'
  | 'exhausted_loop'
  | 'exhausted_pst'
  | 'race_start_startle'
  | 'race_start_stunned'
  | 'race_startstunned_loop'
  | 'race_startstunned_pst'
  | 'idle'
  | 'idle2'
  | 'submerge'
  | 'submerged'
  | 'emerge_fast'
  | 'eat'
  | 'pickup'
  | 'stunned'
  | 'trapped'
  | 'dug_up'
  | 'death'
  | 'gohome'
  | 'fall'
  | 'sleep'
  | 'sleeping'
  | 'wake'
  | 'frozen'
  | 'thaw'
  | 'electrocute'
  | 'electrocute_pst'
  | 'hit'
  | 'walk_start'
  | 'walk'
  | 'walk_stop'
  | 'run_start'
  | 'run'
  | 'run_stop'
  | 'knockback'
  | 'knockbacklanded'
  | 'sink'
  | 'washed_ashore'
  | 'abyss_fall'
  | 'abyss_drop';
export type CarratGraph = StateGraphInstance<Inst, Name>;
const clips = CONFIG.clips;
const time = (frame: number, fn: (inst: Inst) => void) => TimeEvent<Inst, Name>(frame * FRAMES, fn);
const sound = (frame: number, key: keyof Inst['sounds']) =>
  time(frame, inst => inst.SoundEmitter.PlaySound(inst.sounds[key]));
const idle = { name: 'animover', fn: (inst: CarratGraph['inst']) => inst.sg.goToState('idle') };
const physicsOn = (inst: CarratGraph['inst']) => inst.physics.SetActive(true);
const sixFaced = (inst: CarratGraph['inst']) => {
  physicsOn(inst);
  inst.SetSixFaced();
};
// Lua 13-21
const beefalotest = luaFunction('beefalotest', (inst: Inst) => {
  if (inst.beefalo_carrat) {
    const { x, y, z } = inst.getPosition();
    if (TheSim.FindEntities(x, y, z, dstUnitsToWorld(20), ['beefalo'], ['baby']).length) {
      return true;
    }
  }
  return undefined;
});

// Lua 69-89
const GoToPostRaceState = luaFunction('GoToPostRaceState', (inst: Inst) => {
  const racer = inst.components.yotc_racecompetitor;
  if (racer && (racer.racestate === 'postrace' || racer.racestate === 'raceover')) {
    if (racer.race_prize) {
      inst.sg.goToState(racer.race_prize.length > 1 ? 'endofrace_rewardlarge' : 'endofrace_rewardsmall');
    } else {
      inst.sg.goToState(racer.finished_first ? 'endofrace_firstplace' : 'endofrace_notfirstplace');
    }
    return true;
  }
  return false;
});
const alertTags = ['idle', 'canrotate', 'alert'];
const alertAfterQueue = { name: 'animqueueover', fn: (inst: CarratGraph['inst']) => inst.sg.goToState('alert') };
const alertAfterAnimation = {
  name: 'animover',
  fn: (inst: CarratGraph['inst']) => {
    if (inst.AnimState.AnimDone()) {
      inst.sg.goToState('alert');
    }
  },
};
function stopSteps(inst: CarratGraph['inst']) {
  const task = inst.sg.statemem.step_sound_task as import('../../prefab/src/prefabInstance').EntityTask | undefined;
  task?.Cancel();
  inst.sg.statemem.step_sound_task = undefined;
}
function startStunLoop(inst: CarratGraph['inst']) {
  inst.sg.goToState('race_startstunned_loop', inst.sg.statemem.stun_loops);
}

// Lua 92-117
const states: StateDefinition<Inst, Name>[] = [
  {
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter(inst, playanim) {
      inst.physics.Stop();
      if (GoToPostRaceState(inst)) {
        return;
      }
      if (playanim === clips.stunned_pst.name) {
        inst.AnimState.PlayAnimation(playanim, false);
        inst.AnimState.PushAnimation(clips.idle1.name, true);
      } else if (!inst.AnimState.IsCurrentAnimation(clips.idle1.name)) {
        inst.AnimState.PlayAnimation(clips.idle1.name, true);
      }
      inst.sg.setTimeout(1 + inst.random());
    },
    ontimeout(inst) {
      if (Number(inst.sg.mem.emerge_time ?? 0) + CONFIG.tuning.EMERGED_TIME_LIMIT < GetTime() && !beefalotest(inst)) {
        inst.sg.goToState('submerge');
      } else if (inst.random() > 0.55) {
        inst.sg.goToState('idle2');
      } else {
        inst.sg.goToState('idle');
      }
    },
  },
  // Lua 120-140
  {
    name: 'idle2',
    tags: ['idle', 'canrotate'],
    onenter: inst => inst.AnimState.PlayAnimation(clips.idle2.name, false),
    timeline: [sound(10, 'idle')],
    events: [idle],
  },
  // Lua 142-187
  {
    name: 'submerge',
    tags: ['busy', 'noattack', 'noelectrocute', 'noknockback'],
    onenter(inst) {
      if (!inst.IsOnValidGround() && !inst.GetCurrentPlatform()) {
        inst.sg.goToState('idle');
        return;
      }
      inst.components.locomotor?.StopMoving();
      inst.physics.Stop();
      inst.physics.SetActive(false);
      inst.SetNoFaced();
      inst.AnimState.PlayAnimation(clips.submerge.name, false);
    },
    timeline: [
      sound(5, 'submerge'),
      time(30, inst => {
        inst.DynamicShadow.Enable(false);
      }),
    ],
    events: [{ name: 'animover', fn: inst => inst.sg.goToState('submerged') }],
    onexit: sixFaced,
  },
  // Lua 189-210. The shadow racer's Remove branch is not reachable for carrat.
  {
    name: 'submerged',
    tags: ['busy', 'noattack', 'noelectrocute', 'noknockback'],
    onenter(inst) {
      inst.physics.SetActive(false);
      inst.SetNoFaced();
      inst.AnimState.PlayAnimation(clips.planted.name, false);
      inst.GoToSubmerged(inst);
    },
    onexit: sixFaced,
  },
  // Lua 212-245
  {
    name: 'emerge_fast',
    tags: ['busy', 'noattack', 'noelectrocute', 'noknockback'],
    onenter(inst) {
      inst.physics.SetActive(false);
      inst.AnimState.PlayAnimation(clips.emerge_fast.name, false);
      inst.sg.mem.emerge_time = GetTime();
    },
    events: [
      {
        name: 'animover',
        fn(inst) {
          if (inst.AnimState.AnimDone()) {
            inst.sg.goToState('idle');
          }
        },
      },
    ],
    timeline: [
      sound(0, 'emerge'),
      time(5, inst => {
        inst.DynamicShadow.Enable(true);
      }),
    ],
    onexit: physicsOn,
  },
  // Lua 247-283
  {
    name: 'eat',
    tags: ['busy'],
    onenter(inst) {
      inst.physics.SetActive(false);
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.eat_pre.name, false);
      inst.AnimState.PushAnimation(clips.eat_loop.name, false);
      inst.AnimState.PushAnimation(clips.eat_pst.name, false);
    },
    events: [
      {
        name: 'animqueueover',
        fn(inst) {
          if (beefalotest(inst)) {
            inst.sg.goToState('idle');
          } else if (inst.AnimState.AnimDone()) {
            inst.sg.goToState('submerge');
          }
        },
      },
    ],
    timeline: [sound(3, 'eat'), time(25, inst => inst.PerformBufferedAction())],
    onexit: physicsOn,
  },
  // Lua 285-315
  {
    name: 'pickup',
    tags: ['busy'],
    onenter(inst) {
      inst.physics.SetActive(false);
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.eat_pre.name, false);
    },
    events: [idle],
    timeline: [sound(3, 'eat'), time(9, inst => inst.PerformBufferedAction())],
    onexit: physicsOn,
  },
  // Lua 317-343
  {
    name: 'stunned',
    tags: ['busy', 'stunned'],
    onenter(inst, dont_play_sound) {
      inst.physics.Stop();
      if (!dont_play_sound) {
        inst.SoundEmitter.PlaySound(inst.sounds.stunned);
      }
      inst.AnimState.PlayAnimation(clips.stunned_loop.name, true);
      inst.sg.setTimeout(6 + inst.random() * 4 - 2);
      inst.components.inventoryitem.canbepickedup = true;
    },
    onexit(inst) {
      inst.components.inventoryitem.canbepickedup = false;
    },
    ontimeout: inst => inst.sg.goToState('idle', clips.stunned_pst.name),
  },
  // Lua 345-360
  {
    name: 'trapped',
    tags: ['busy', 'trapped', 'noelectrocute', 'noknockback'],
    onenter(inst) {
      inst.physics.Stop();
      inst.ClearBufferedAction();
      inst.AnimState.PlayAnimation(clips.stunned_loop.name, true);
      inst.sg.setTimeout(1);
    },
    ontimeout: inst => inst.sg.goToState('idle'),
  },
  // Lua 362-386
  {
    name: 'dug_up',
    tags: ['busy', 'stunned'],
    onenter(inst) {
      inst.SoundEmitter.PlaySound(inst.sounds.stunned);
      inst.AnimState.PlayAnimation(clips.stunned_pre.name, false);
    },
    events: [
      {
        name: 'animover',
        fn(inst) {
          if (inst.AnimState.AnimDone()) {
            inst.sg.goToState('stunned', true);
          }
        },
      },
    ],
    timeline: [
      time(5, inst => {
        inst.DynamicShadow.Enable(true);
      }),
    ],
  },
  // Lua 388-410
  {
    name: 'death',
    tags: ['busy'],
    onenter(inst) {
      if (inst._is_burrowed) {
        inst.remove();
      } else {
        inst.components.locomotor?.StopMoving();
        inst.AnimState.PlayAnimation(clips.death.name, false);
        RemovePhysicsColliders(inst);
        inst.components.lootdropper.DropLoot(inst.getPosition());
      }
    },
    timeline: [sound(0, 'death')],
  },
  // Lua 411-443
  {
    name: 'alert',
    tags: alertTags,
    onenter(inst) {
      if (GoToPostRaceState(inst)) {
        return;
      }
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.idle1.name, true);
      inst.sg.statemem.best_stats = inst.components.yotc_racestats?.GetBestStats() ?? [1, 2, 3, 4];
      inst.sg.setTimeout(inst.random() * 2 + 3);
    },
    ontimeout(inst) {
      const stats = inst.sg.statemem.best_stats as number[];
      const stat = stats[Math.max(0, Math.ceil(inst.random() * stats.length) - 1)];
      inst.sg.goToState(
        (['alert_speed', 'alert_direction', 'alert_reaction', 'alert_stamina'] as const)[stat - 1] ?? 'alert',
      );
    },
  },
  // Lua 444-481
  {
    name: 'endofrace_rewardlarge',
    tags: alertTags,
    onenter(inst) {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.give_big_pre.name, false);
      inst.AnimState.PushAnimation(clips.give_big_loop.name, true);
    },
    timeline: [sound(1, 'reaction'), sound(10, 'submerge')],
  },
  {
    name: 'endofrace_rewardsmall',
    tags: alertTags,
    onenter(inst) {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.give_small_pre.name, false);
      inst.AnimState.PushAnimation(clips.give_small_loop.name, true);
    },
    timeline: [sound(10, 'reaction'), time(21, inst => inst.SoundEmitter.PlaySound(inst.sounds.emerge, 'lift'))],
    onexit: inst => inst.SoundEmitter.KillSound('lift'),
  },
  // Lua 482-542
  {
    name: 'endofrace_firstplace',
    tags: alertTags,
    onenter(inst) {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.victory_pre.name, false);
      inst.AnimState.PushAnimation(clips.victory_loop.name, false);
      inst.AnimState.PushAnimation(clips.victory_post.name, false);
    },
    timeline: [sound(9, 'reaction'), sound(14, 'reaction'), sound(24, 'emerge')],
    events: [alertAfterQueue],
  },
  {
    name: 'endofrace_notfirstplace',
    tags: alertTags,
    onenter(inst) {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.lose_small_pre.name, false);
      inst.AnimState.PushAnimation(clips.lose_small_loop.name, false);
      inst.AnimState.PushAnimation(clips.small_big_trans.name, false);
      for (let i = 0; i < 3; i++) {
        inst.AnimState.PushAnimation(clips.lose_big_loop.name, false);
      }
      inst.AnimState.PushAnimation(clips.lose_big_post.name, false);
    },
    timeline: [
      sound(25, 'emerge'),
      sound(39, 'reaction'),
      sound(45, 'reaction'),
      time(50, inst => inst.SoundEmitter.PlaySound(inst.sounds.stunned, 'cry')),
    ],
    events: [alertAfterQueue],
    onexit: inst => inst.SoundEmitter.KillSound('cry'),
  },
  // Lua 543-663
  {
    name: 'alert_speed',
    tags: alertTags,
    onenter(inst) {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.speed.name, false);
      inst.sg.statemem.step_sound_task = inst.DoPeriodicTask(4 * FRAMES, () =>
        inst.SoundEmitter.PlaySound(inst.sounds.step),
      );
    },
    timeline: [sound(2, 'reaction'), sound(35, 'emerge'), TimeEvent(70 * FRAMES, stopSteps)],
    onexit: stopSteps,
    events: [alertAfterAnimation],
  },
  {
    name: 'alert_direction',
    tags: alertTags,
    onenter(inst) {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.direction.name, false);
    },
    timeline: [sound(5, 'reaction'), sound(52, 'emerge'), sound(100, 'reaction')],
    events: [alertAfterAnimation],
  },
  {
    name: 'alert_reaction',
    tags: alertTags,
    onenter(inst) {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.reaction.name, false);
    },
    timeline: [sound(40, 'eat'), sound(89, 'eat'), sound(100, 'eat')],
    events: [alertAfterAnimation],
  },
  {
    name: 'alert_stamina',
    tags: alertTags,
    onenter(inst) {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.stamina.name, false);
    },
    timeline: [sound(6, 'reaction'), sound(22, 'step'), sound(30, 'emerge'), sound(56, 'step'), sound(75, 'reaction')],
    events: [alertAfterAnimation],
  },
  // Lua 664-738
  {
    name: 'exhausted',
    tags: ['exhausted'],
    onenter(inst) {
      inst.components.locomotor.StopMoving();
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.exhausted_pre.name, false);
    },
    timeline: [sound(15, 'submerge')],
    events: [{ name: 'animover', fn: inst => inst.sg.goToState('exhausted_loop') }],
  },
  {
    name: 'exhausted_loop',
    tags: ['exhausted'],
    onenter(inst) {
      inst.components.locomotor.StopMoving();
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.exhausted_loop.name, false);
    },
    events: [
      {
        name: 'animover',
        fn(inst) {
          if (inst.components.yotc_racecompetitor?.IsExhausted()) {
            inst.sg.goToState('exhausted_loop');
          } else {
            // Lua 706-709
            const { yotc_racestats: stats, sleeper } = inst.components;
            if (
              stats &&
              sleeper &&
              stats.GetStaminaModifier() === 0 &&
              inst.random() < CONFIG.race.YOTC_RACER_STAMINA_SLEEP_CHANCE
            ) {
              inst.PushEvent('carrat_error_sleeping');
              sleeper.GoToSleep(
                CONFIG.race.YOTC_RACER_STAMINA_SLEEP_TIME +
                  inst.random() * CONFIG.race.YOTC_RACER_STAMINA_SLEEP_TIME_VAR,
              );
            }
            inst.sg.goToState('exhausted_pst');
          }
        },
      },
    ],
  },
  {
    name: 'exhausted_pst',
    tags: ['exhausted'],
    onenter(inst) {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.exhausted_pst.name, false);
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
  // Lua 739-825
  {
    name: 'race_start_startle',
    tags: ['busy'],
    onenter(inst) {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.hit.name, false);
    },
    events: [idle],
  },
  {
    name: 'race_start_stunned',
    tags: ['busy', 'stunned'],
    onenter(inst, stun_loops) {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.hit_stun_trans.name, false);
      inst.sg.statemem.stun_loops = stun_loops ?? 1;
    },
    timeline: [TimeEvent(9 * FRAMES, startStunLoop)],
    events: [
      {
        name: 'animover',
        fn: inst => {
          if (inst.AnimState.AnimDone()) {
            startStunLoop(inst);
          }
        },
      },
    ],
  },
  {
    name: 'race_startstunned_loop',
    tags: ['busy', 'stunned'],
    onenter(inst, stun_loops) {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.stunned_loop.name, false);
      inst.sg.statemem.stun_loops = stun_loops;
    },
    events: [
      {
        name: 'animover',
        fn(inst) {
          if (inst.AnimState.AnimDone()) {
            const remaining = Number(inst.sg.statemem.stun_loops) - 1;
            if (remaining > 0) {
              inst.sg.goToState('race_startstunned_loop', remaining);
            } else {
              inst.sg.goToState('race_startstunned_pst');
            }
          }
        },
      },
    ],
  },
  {
    name: 'race_startstunned_pst',
    tags: ['busy', 'stunned'],
    onenter(inst) {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.stunned_pst.name, false);
      inst.AnimState.PushAnimation(clips.idle2.name, false);
      inst.AnimState.PushAnimation(clips.idle2.name, false);
    },
    events: [
      {
        name: 'animqueueover',
        fn: inst => {
          if (inst.AnimState.AnimDone()) {
            inst.sg.goToState('idle');
          }
        },
      },
    ],
  },
  // Lua 826-842
  {
    name: 'gohome',
    tags: ['busy'],
    onenter(inst) {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.idle1.name, true);
      const target = inst.bufferedaction?.target;
      if (target && 'hasTag' in target && typeof target.hasTag === 'function' && !target.hasTag('HasCarrat')) {
        inst.PerformBufferedAction();
      } else {
        inst.ClearBufferedAction();
        inst.sg.goToState('idle');
      }
    },
  },
  // Lua 843-875
  {
    name: 'fall',
    tags: ['busy', 'stunned'],
    onenter(inst) {
      inst.physics.SetDamping(0);
      inst.physics.SetMotorVel(0, dstUnitsToWorld(inst.random() * 10 - 20), 0);
      inst.AnimState.PlayAnimation(clips.stunned_loop.name, true);
    },
    onupdate(inst) {
      const pt = inst.getPosition();
      if (pt.y < dstUnitsToWorld(2)) {
        inst.physics.SetMotorVel(0, 0, 0);
      }
      if (pt.y <= dstUnitsToWorld(0.1)) {
        inst.physics.Stop();
        inst.physics.SetDamping(5);
        inst.setPosition(pt.x, 0, pt.z);
        inst.physics.Teleport();
        inst.DynamicShadow.Enable(true);
        inst.sg.goToState('stunned');
      }
    },
    onexit(inst) {
      const pt = inst.getPosition();
      inst.setPosition(pt.x, 0, pt.z);
    },
  },
];
// Lua 878-938
CommonStates.AddSleepExStates(states, { sleeptimeline: [sound(11, 'sleep')] });
CommonStates.AddFrozenStates(states);
CommonStates.AddElectrocuteStates(states);
CommonStates.AddKnockbackStates(states);
CommonStates.AddHitState(states);
const step = (frame: number) => time(frame, PlayFootstep);
CommonStates.AddWalkStates(states, {
  starttimeline: [step(3)],
  walktimeline: [1, 3, 5, 7].map(step),
  endtimeline: [step(0)],
});
CommonStates.AddRunStates(states, {
  starttimeline: [
    time(0, inst => {
      if (!inst.components.inventoryitem.owner) {
        inst.SoundEmitter.PlaySound(inst.sounds.stunned);
      }
    }),
  ],
  runtimeline: [step(0)],
  endtimeline: [step(0)],
});
// Lua 939-940
CommonStates.AddSinkAndWashAshoreStates(states);
CommonStates.AddVoidFallStates(states);
export function CarratStateGraph(inst: Inst): CarratGraph {
  const sg = new StateGraphInstance<Inst, Name>(inst, states, [
    ActionHandler('EAT', 'eat'),
    ActionHandler('GOHOME', 'gohome'),
    ActionHandler('PICKUP', 'pickup'),
    ActionHandler('DROP', 'pickup'),
  ]);
  for (const event of [
    CommonHandlers.OnSleepEx<Inst, Name, DefaultStateGraphSpec>(),
    CommonHandlers.OnWakeEx<Inst, Name, DefaultStateGraphSpec>(),
    CommonHandlers.OnFreeze<Inst, Name>(),
    CommonHandlers.OnElectrocute<Inst, Name>(),
    CommonHandlers.OnKnockback<Inst, Name>(),
    CommonHandlers.OnAttacked<Inst, Name>(),
    CommonHandlers.OnDeath<Inst, Name>(),
    CommonHandlers.OnSink<Inst, Name>(),
    CommonHandlers.OnFallInVoid<Inst, Name>(),
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  // Lua 34-63. A late locomote event may arrive after RemoveComponent("locomotor").
  sg.listenForEvent('locomote', inst => {
    const loco = inst.components.locomotor;
    if (loco) {
      const moving = inst.sg.hasStateTag('moving'),
        running = inst.sg.hasStateTag('running'),
        should_move = loco.WantsToMoveForward(),
        should_run = loco.WantsToRun();
      if (moving && !should_move) {
        inst.sg.goToState(running ? 'run_stop' : 'walk_stop');
      } else if ((inst.sg.hasStateTag('idle') && should_move) || (moving && should_move && running !== should_run)) {
        inst.sg.goToState(should_run ? 'run_start' : 'walk_start');
      }
    }
  });
  sg.listenForEvent('trapped', inst => inst.sg.goToState('trapped'));
  sg.listenForEvent('yotc_racer_exhausted', inst => {
    if (
      !inst.components.health?.IsDead() &&
      !inst.sg.hasStateTag('sleeping') &&
      !inst.sg.hasStateTag('busy') &&
      !inst.sg.hasStateTag('exhausted')
    ) {
      inst.sg.goToState('exhausted');
    }
  });
  sg.listenForEvent('stunbomb', inst => inst.sg.goToState('stunned'));
  sg.goToState('emerge_fast');
  return sg;
}
