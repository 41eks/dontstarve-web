import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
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
  | 'run_stop';
export type CarratGraph = StateGraphInstance<Inst, Name>;
const clips = CONFIG.clips;
const time = (frame: number, fn: (inst: Inst) => void) => TimeEvent<Inst, Name>(frame * FRAMES, sg => fn(sg.context));
const sound = (frame: number, key: keyof Inst['sounds']) =>
  time(frame, inst => inst.SoundEmitter.PlaySound(inst.sounds[key]));
const idle = { name: 'animover', fn: (sg: CarratGraph) => sg.goToState('idle') };
const physicsOn = ({ context: inst }: CarratGraph) => inst.physics.SetActive(true);
const sixFaced = (sg: CarratGraph) => {
  physicsOn(sg);
  sg.context.sprite.setFacingRotation(sg.context.rotation, CONFIG.facings);
};
// Lua 13-21
const beefalotest = luaFunction('beefalotest', (inst: Inst) => {
  if (inst.beefalo_carrat) {
    if (inst.TheSim.FindEntities(inst.getPosition(), dstUnitsToWorld(20), ['beefalo'], ['baby']).length) {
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
const alertAfterQueue = { name: 'animqueueover', fn: (sg: CarratGraph) => sg.goToState('alert') };
const alertAfterAnimation = {
  name: 'animover',
  fn: (sg: CarratGraph) => {
    if (sg.context.AnimState.AnimDone()) {
      sg.goToState('alert');
    }
  },
};
function stopSteps(sg: CarratGraph) {
  const task = sg.statemem.step_sound_task as import('../../prefab/src/prefabInstance').EntityTask | undefined;
  task?.Cancel();
  sg.statemem.step_sound_task = undefined;
}
function startStunLoop(sg: CarratGraph) {
  sg.goToState('race_startstunned_loop', sg.statemem.stun_loops);
}

// Lua 92-117
const states: StateDefinition<Inst, Name>[] = [
  {
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter(sg, playanim) {
      const inst = sg.context;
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
      sg.setTimeout(1 + inst.random());
    },
    ontimeout(sg) {
      const inst = sg.context;
      if (Number(sg.mem.emerge_time ?? 0) + CONFIG.tuning.EMERGED_TIME_LIMIT < inst.GetTime() && !beefalotest(inst)) {
        sg.goToState('submerge');
      } else if (inst.random() > 0.55) {
        sg.goToState('idle2');
      } else {
        sg.goToState('idle');
      }
    },
  },
  // Lua 120-140
  {
    name: 'idle2',
    tags: ['idle', 'canrotate'],
    onenter: sg => sg.context.AnimState.PlayAnimation(clips.idle2.name, false),
    timeline: [sound(10, 'idle')],
    events: [idle],
  },
  // Lua 142-187
  {
    name: 'submerge',
    tags: ['busy', 'noattack', 'noelectrocute'],
    onenter(sg) {
      const inst = sg.context;
      const point = inst.getPosition();
      if (!inst.world.isAboveGroundAtPoint(point.x, point.y, point.z) && !inst.GetCurrentPlatform()) {
        sg.goToState('idle');
        return;
      }
      inst.components.locomotor?.StopMoving();
      inst.physics.Stop();
      inst.physics.SetActive(false);
      inst.sprite.setFacing(0);
      inst.AnimState.PlayAnimation(clips.submerge.name, false);
    },
    timeline: [
      sound(5, 'submerge'),
      time(30, inst => {
        inst.shadowEnabled = false;
      }),
    ],
    events: [{ name: 'animover', fn: sg => sg.goToState('submerged') }],
    onexit: sixFaced,
  },
  // Lua 189-210. The shadow racer's Remove branch is not reachable for carrat.
  {
    name: 'submerged',
    tags: ['busy', 'noattack', 'noelectrocute'],
    onenter({ context: inst }) {
      inst.physics.SetActive(false);
      inst.sprite.setFacing(0);
      inst.AnimState.PlayAnimation(clips.planted.name, false);
      inst.GoToSubmerged(inst);
    },
    onexit: sixFaced,
  },
  // Lua 212-245
  {
    name: 'emerge_fast',
    tags: ['busy', 'noattack', 'noelectrocute'],
    onenter(sg) {
      const inst = sg.context;
      inst.physics.SetActive(false);
      inst.AnimState.PlayAnimation(clips.emerge_fast.name, false);
      sg.mem.emerge_time = inst.GetTime();
    },
    events: [
      {
        name: 'animover',
        fn(sg) {
          if (sg.context.AnimState.AnimDone()) {
            sg.goToState('idle');
          }
        },
      },
    ],
    timeline: [
      sound(0, 'emerge'),
      time(5, inst => {
        inst.shadowEnabled = true;
      }),
    ],
    onexit: physicsOn,
  },
  // Lua 247-283
  {
    name: 'eat',
    tags: ['busy'],
    onenter({ context: inst }) {
      inst.physics.SetActive(false);
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.eat_pre.name, false);
      inst.AnimState.PushAnimation(clips.eat_loop.name, false);
      inst.AnimState.PushAnimation(clips.eat_pst.name, false);
    },
    events: [
      {
        name: 'animqueueover',
        fn(sg) {
          if (beefalotest(sg.context)) {
            sg.goToState('idle');
          } else if (sg.context.AnimState.AnimDone()) {
            sg.goToState('submerge');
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
    onenter({ context: inst }) {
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
    onenter(sg, dont_play_sound) {
      const inst = sg.context;
      inst.physics.Stop();
      if (!dont_play_sound) {
        inst.SoundEmitter.PlaySound(inst.sounds.stunned);
      }
      inst.AnimState.PlayAnimation(clips.stunned_loop.name, true);
      sg.setTimeout(6 + inst.random() * 4 - 2);
      inst.components.inventoryitem.canbepickedup = true;
    },
    onexit({ context: inst }) {
      inst.components.inventoryitem.canbepickedup = false;
    },
    ontimeout: sg => sg.goToState('idle', clips.stunned_pst.name),
  },
  // Lua 345-360
  {
    name: 'trapped',
    tags: ['busy', 'trapped', 'noelectrocute'],
    onenter(sg) {
      const inst = sg.context;
      inst.physics.Stop();
      inst.ClearBufferedAction();
      inst.AnimState.PlayAnimation(clips.stunned_loop.name, true);
      sg.setTimeout(1);
    },
    ontimeout: sg => sg.goToState('idle'),
  },
  // Lua 362-386
  {
    name: 'dug_up',
    tags: ['busy', 'stunned'],
    onenter({ context: inst }) {
      inst.SoundEmitter.PlaySound(inst.sounds.stunned);
      inst.AnimState.PlayAnimation(clips.stunned_pre.name, false);
    },
    events: [
      {
        name: 'animover',
        fn(sg) {
          if (sg.context.AnimState.AnimDone()) {
            sg.goToState('stunned', true);
          }
        },
      },
    ],
    timeline: [
      time(5, inst => {
        inst.shadowEnabled = true;
      }),
    ],
  },
  // Lua 388-410
  {
    name: 'death',
    tags: ['busy'],
    onenter({ context: inst }) {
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
    onenter(sg) {
      const inst = sg.context;
      if (GoToPostRaceState(inst)) {
        return;
      }
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.idle1.name, true);
      sg.statemem.best_stats = inst.components.yotc_racestats?.GetBestStats() ?? [1, 2, 3, 4];
      sg.setTimeout(inst.random() * 2 + 3);
    },
    ontimeout(sg) {
      const stats = sg.statemem.best_stats as number[];
      const stat = stats[Math.max(0, Math.ceil(sg.context.random() * stats.length) - 1)];
      sg.goToState(
        (['alert_speed', 'alert_direction', 'alert_reaction', 'alert_stamina'] as const)[stat - 1] ?? 'alert',
      );
    },
  },
  // Lua 444-481
  {
    name: 'endofrace_rewardlarge',
    tags: alertTags,
    onenter({ context: inst }) {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.give_big_pre.name, false);
      inst.AnimState.PushAnimation(clips.give_big_loop.name, true);
    },
    timeline: [sound(1, 'reaction'), sound(10, 'submerge')],
  },
  {
    name: 'endofrace_rewardsmall',
    tags: alertTags,
    onenter({ context: inst }) {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.give_small_pre.name, false);
      inst.AnimState.PushAnimation(clips.give_small_loop.name, true);
    },
    timeline: [sound(10, 'reaction'), time(21, inst => inst.SoundEmitter.PlaySound(inst.sounds.emerge, 'lift'))],
    onexit: sg => sg.context.SoundEmitter.KillSound('lift'),
  },
  // Lua 482-542
  {
    name: 'endofrace_firstplace',
    tags: alertTags,
    onenter({ context: inst }) {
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
    onenter({ context: inst }) {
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
    onexit: sg => sg.context.SoundEmitter.KillSound('cry'),
  },
  // Lua 543-663
  {
    name: 'alert_speed',
    tags: alertTags,
    onenter(sg) {
      const inst = sg.context;
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.speed.name, false);
      sg.statemem.step_sound_task = inst.DoPeriodicTask(4 * FRAMES, () =>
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
    onenter({ context: inst }) {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.direction.name, false);
    },
    timeline: [sound(5, 'reaction'), sound(52, 'emerge'), sound(100, 'reaction')],
    events: [alertAfterAnimation],
  },
  {
    name: 'alert_reaction',
    tags: alertTags,
    onenter({ context: inst }) {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.reaction.name, false);
    },
    timeline: [sound(40, 'eat'), sound(89, 'eat'), sound(100, 'eat')],
    events: [alertAfterAnimation],
  },
  {
    name: 'alert_stamina',
    tags: alertTags,
    onenter({ context: inst }) {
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
    onenter({ context: inst }) {
      inst.components.locomotor.StopMoving();
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.exhausted_pre.name, false);
    },
    timeline: [sound(15, 'submerge')],
    events: [{ name: 'animover', fn: sg => sg.goToState('exhausted_loop') }],
  },
  {
    name: 'exhausted_loop',
    tags: ['exhausted'],
    onenter({ context: inst }) {
      inst.components.locomotor.StopMoving();
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.exhausted_loop.name, false);
    },
    events: [
      {
        name: 'animover',
        fn(sg) {
          if (sg.context.components.yotc_racecompetitor?.IsExhausted()) {
            sg.goToState('exhausted_loop');
          } else {
            // Lua 706-709
            const { yotc_racestats: stats, sleeper } = sg.context.components;
            if (
              stats &&
              sleeper &&
              stats.GetStaminaModifier() === 0 &&
              sg.context.random() < CONFIG.race.YOTC_RACER_STAMINA_SLEEP_CHANCE
            ) {
              sg.context.PushEvent('carrat_error_sleeping');
              sleeper.GoToSleep(
                CONFIG.race.YOTC_RACER_STAMINA_SLEEP_TIME +
                  sg.context.random() * CONFIG.race.YOTC_RACER_STAMINA_SLEEP_TIME_VAR,
              );
            }
            sg.goToState('exhausted_pst');
          }
        },
      },
    ],
  },
  {
    name: 'exhausted_pst',
    tags: ['exhausted'],
    onenter({ context: inst }) {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.exhausted_pst.name, false);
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
  // Lua 739-825
  {
    name: 'race_start_startle',
    tags: ['busy'],
    onenter({ context: inst }) {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.hit.name, false);
    },
    events: [idle],
  },
  {
    name: 'race_start_stunned',
    tags: ['busy', 'stunned'],
    onenter(sg, stun_loops) {
      sg.context.physics.Stop();
      sg.context.AnimState.PlayAnimation(clips.hit_stun_trans.name, false);
      sg.statemem.stun_loops = stun_loops ?? 1;
    },
    timeline: [TimeEvent(9 * FRAMES, startStunLoop)],
    events: [
      {
        name: 'animover',
        fn: sg => {
          if (sg.context.AnimState.AnimDone()) {
            startStunLoop(sg);
          }
        },
      },
    ],
  },
  {
    name: 'race_startstunned_loop',
    tags: ['busy', 'stunned'],
    onenter(sg, stun_loops) {
      sg.context.physics.Stop();
      sg.context.AnimState.PlayAnimation(clips.stunned_loop.name, false);
      sg.statemem.stun_loops = stun_loops;
    },
    events: [
      {
        name: 'animover',
        fn(sg) {
          if (sg.context.AnimState.AnimDone()) {
            const remaining = Number(sg.statemem.stun_loops) - 1;
            if (remaining > 0) {
              sg.goToState('race_startstunned_loop', remaining);
            } else {
              sg.goToState('race_startstunned_pst');
            }
          }
        },
      },
    ],
  },
  {
    name: 'race_startstunned_pst',
    tags: ['busy', 'stunned'],
    onenter({ context: inst }) {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.stunned_pst.name, false);
      inst.AnimState.PushAnimation(clips.idle2.name, false);
      inst.AnimState.PushAnimation(clips.idle2.name, false);
    },
    events: [
      {
        name: 'animqueueover',
        fn: sg => {
          if (sg.context.AnimState.AnimDone()) {
            sg.goToState('idle');
          }
        },
      },
    ],
  },
  // Lua 826-842
  {
    name: 'gohome',
    tags: ['busy'],
    onenter(sg) {
      const inst = sg.context;
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.idle1.name, true);
      const target = inst.bufferedaction?.target;
      if (target && 'hasTag' in target && typeof target.hasTag === 'function' && !target.hasTag('HasCarrat')) {
        inst.PerformBufferedAction();
      } else {
        inst.ClearBufferedAction();
        sg.goToState('idle');
      }
    },
  },
  // Lua 843-875
  {
    name: 'fall',
    tags: ['busy', 'stunned'],
    onenter({ context: inst }) {
      inst.physics.SetDamping(0);
      inst.physics.SetMotorVel(0, dstUnitsToWorld(inst.random() * 10 - 20), 0);
      inst.AnimState.PlayAnimation(clips.stunned_loop.name, true);
    },
    onupdate(sg) {
      const inst = sg.context;
      const pt = inst.getPosition();
      if (pt.y < dstUnitsToWorld(2)) {
        inst.physics.SetMotorVel(0, 0, 0);
      }
      if (pt.y <= dstUnitsToWorld(0.1)) {
        inst.physics.Stop();
        inst.physics.SetDamping(5);
        inst.setPosition(pt.x, 0, pt.z);
        inst.physics.Teleport();
        inst.shadowEnabled = true;
        sg.goToState('stunned');
      }
    },
    onexit({ context: inst }) {
      const pt = inst.getPosition();
      inst.setPosition(pt.x, 0, pt.z);
    },
  },
];
// Lua 878-938
CommonStates.AddSleepExStates(states, { sleeptimeline: [sound(11, 'sleep')] });
CommonStates.AddFrozenStates(states);
CommonStates.AddElectrocuteStates(states);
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
// Not ported (Lua 937-938): drownable and void rescue services.
export function CarratStateGraph(inst: Inst, scheduler: GameTimeScheduler): CarratGraph {
  const sg = new StateGraphInstance<Inst, Name>(
    inst,
    states,
    [
      ActionHandler('EAT', 'eat'),
      ActionHandler('GOHOME', 'gohome'),
      ActionHandler('PICKUP', 'pickup'),
      ActionHandler('DROP', 'pickup'),
    ],
    scheduler,
  );
  for (const event of [
    CommonHandlers.OnSleepEx<Inst, Name, DefaultStateGraphSpec>(),
    CommonHandlers.OnWakeEx<Inst, Name, DefaultStateGraphSpec>(),
    CommonHandlers.OnFreeze<Inst, Name>(),
    CommonHandlers.OnElectrocute<Inst, Name>(),
    CommonHandlers.OnAttacked<Inst, Name>(),
    CommonHandlers.OnDeath<Inst, Name>(),
  ]) {
    sg.listenForEvent(event.name, data => event.fn(sg, data));
  }
  // Lua 34-63. A late locomote event may arrive after RemoveComponent("locomotor").
  sg.listenForEvent('locomote', () => {
    const loco = inst.components.locomotor;
    if (loco) {
      const moving = sg.hasStateTag('moving'),
        running = sg.hasStateTag('running'),
        should_move = loco.WantsToMoveForward(),
        should_run = loco.WantsToRun();
      if (moving && !should_move) {
        sg.goToState(running ? 'run_stop' : 'walk_stop');
      } else if ((sg.hasStateTag('idle') && should_move) || (moving && should_move && running !== should_run)) {
        sg.goToState(should_run ? 'run_start' : 'walk_start');
      }
    }
  });
  sg.listenForEvent('trapped', () => sg.goToState('trapped'));
  sg.listenForEvent('yotc_racer_exhausted', () => {
    if (
      !inst.components.health?.IsDead() &&
      !sg.hasStateTag('sleeping') &&
      !sg.hasStateTag('busy') &&
      !sg.hasStateTag('exhausted')
    ) {
      sg.goToState('exhausted');
    }
  });
  sg.listenForEvent('stunbomb', () => sg.goToState('stunned'));
  sg.goToState('emerge_fast');
  return sg;
}
