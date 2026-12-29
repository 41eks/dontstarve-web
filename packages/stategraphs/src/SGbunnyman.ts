import type { BunnymanInstance as Inst } from '../../prefab/src/bunnyman';
import { BUNNYMAN_CONFIG as CONFIG } from '../../prefab/src/generated/bunnyman.schema';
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
import { hasSoundEvent } from '../../prefab/src/sound';
import { PrefabInstance } from '../../prefab/src/prefabInstance';

type Name =
  | 'init'
  | 'idle'
  | 'funnyidle'
  | 'death'
  | 'abandon'
  | 'attack'
  | 'eat'
  | 'hit'
  | 'cheer'
  | 'walk_start'
  | 'walk'
  | 'walk_stop'
  | 'run_start'
  | 'run'
  | 'run_stop'
  | 'sleep'
  | 'sleeping'
  | 'wake'
  | 'refuse'
  | 'pickup'
  | 'gohome'
  | 'frozen'
  | 'thaw'
  | 'electrocute'
  | 'electrocute_pst'
  | 'corpse';
export type BunnymanGraph = StateGraphInstance<Inst, Name>;
const clips = CONFIG.clips;
const time = (frame: number, fn: (inst: Inst) => void) => TimeEvent<Inst, Name>(frame * FRAMES, fn);
const done = { name: 'animover', fn: (inst: Inst) => inst.sg.goToState('idle') };
const sound = (inst: Inst, name: string) => {
  const path = `dontstarve/creatures/bunnyman/${name}`;
  if (hasSoundEvent(path)) {
    inst.SoundEmitter.PlaySound(path);
  }
};

export function BunnymanStateGraph(inst: Inst): BunnymanGraph {
  const states: StateDefinition<Inst, Name>[] = [
    // Lua 34-70
    {
      name: 'funnyidle',
      tags: ['busy'],
      onenter(inst) {
        inst.physics.Stop();
        const leader = inst.components.follower.GetLeader();
        // Not ported (Lua 45): leader:IsRollCalling().
        if (inst.components.health.GetPercent() < CONFIG.tuning.BUNNYMAN_PANIC_THRESH) {
          inst.AnimState.PlayAnimation(clips.idle_angry.name, false);
          sound(inst, 'angry_idle');
        } else if (leader !== undefined && inst.components.follower.GetLoyaltyPercent() < 0.05) {
          inst.AnimState.PlayAnimation(clips.hungry.name, false);
          // Not ported (Lua 51): Wilson hungry sound event missing.
        } else if (inst.components.combat.target) {
          inst.AnimState.PlayAnimation(clips.idle_angry.name, false);
          sound(inst, 'angry_idle');
        } else if (leader !== undefined && inst.components.follower.GetLoyaltyPercent() > 0.3) {
          inst.AnimState.PlayAnimation(clips.idle_happy.name, false);
          sound(inst, 'happy');
        } else {
          inst.AnimState.PlayAnimation(clips.idle_creepy.name, false);
          sound(inst, 'idle_med');
        }
      },
      events: [done],
    },
    // Lua 72-101
    {
      name: 'death',
      tags: ['busy'],
      onenter(inst, data) {
        sound(inst, 'death');
        inst.AnimState.PlayAnimation(clips.death.name, false);
        inst.physics.Stop();
        inst.causeofdeath = (data as { afflicter?: PrefabInstance } | undefined)?.afflicter;
        // Not ported (Lua 83-91): shadowparasitemanager hosted death.
        RemovePhysicsColliders(inst);
        inst.DropDeathLoot();
      },
      events: [
        {
          name: 'animover',
          fn: inst => {
            // Not ported (Lua 93-94): shadowparasitemanager:ReviveHosted.
            if (inst.AnimState.AnimDone()) {
              inst.sg.goToState('corpse');
            }
          },
        },
      ],
    },
    // Lua 103-117
    {
      name: 'abandon',
      tags: ['busy'],
      onenter(inst, leader) {
        inst.physics.Stop();
        inst.AnimState.PlayAnimation(clips.abandon.name, false);
        sound(inst, 'angry_idle');
        if (leader instanceof PrefabInstance && leader.isValid()) {
          inst.FacePoint(leader.getPosition());
        }
      },
      events: [done],
    },
    // Lua 120-148
    {
      name: 'attack',
      tags: ['attack', 'busy'],
      onenter(inst) {
        sound(inst, 'attack');
        inst.components.combat.StartAttack();
        inst.physics.Stop();
        inst.AnimState.PlayAnimation(clips.atk.name, false);
      },
      timeline: [
        time(13, inst => {
          sound(inst, 'bite');
          inst.components.combat.DoAttack();
          inst.sg.removeStateTag('attack');
          inst.sg.removeStateTag('busy');
        }),
      ],
      events: [done],
    },
    // Lua 150-175
    {
      name: 'eat',
      tags: ['busy'],
      onenter(inst) {
        inst.physics.Stop();
        inst.AnimState.PlayAnimation(clips.eat.name, false);
        sound(inst, 'eat');
      },
      timeline: [time(20, inst => inst.PerformBufferedAction())],
      events: [done],
    },
    // Lua 177-193
    {
      name: 'hit',
      tags: ['busy'],
      onenter(inst) {
        sound(inst, 'hurt');
        inst.AnimState.PlayAnimation(clips.hit.name, false);
        inst.physics.Stop();
        CommonHandlers.UpdateHitRecoveryDelay(inst);
      },
      events: [done],
    },
    // Lua 195-212
    {
      name: 'cheer',
      tags: ['busy'],
      onenter(inst) {
        inst.physics.Stop();
        CommonHandlers.UpdateHitRecoveryDelay(inst);
        inst.AnimState.PlayAnimation(clips.idle_happy.name, false);
        sound(inst, 'happy');
      },
      events: [done],
    },
  ];
  // Lua 215-239: softstop=true, no delaystart argument.
  CommonStates.AddWalkStates(
    states,
    {
      walktimeline: [
        time(0, inst => sound(inst, 'hop')),
        time(4, inst => inst.components.locomotor.WalkForward()),
        time(12, inst => {
          PlayFootstep(inst);
          inst.physics.Stop();
        }),
      ],
    },
    { startwalk: clips.walk_pre.name, walk: clips.walk_loop.name, stopwalk: clips.walk_pst.name },
    true,
  );
  CommonStates.AddRunStates(
    states,
    {
      runtimeline: [
        time(0, inst => sound(inst, 'hop')),
        time(4, inst => inst.components.locomotor.RunForward()),
        time(8, inst => {
          PlayFootstep(inst);
          inst.physics.Stop();
        }),
      ],
    },
    { startrun: clips.run_pre.name, run: clips.run_loop.name, stoprun: clips.run_pst.name },
    true,
  );
  CommonStates.AddSleepStates(states, { sleeptimeline: [time(35, inst => sound(inst, 'sleep'))] });
  // Lua 72-110. Not ported (Lua 79, 91-93): vampire, which becomes no ported bunnyman.
  CommonStates.AddIdle(states, 'funnyidle', clips.idle_loop.name, () => inst.random(), undefined, 'animqueueover');
  states.push({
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
  });
  CommonStates.AddFrozenStates(states);
  CommonStates.AddElectrocuteStates(states);
  CommonStates.AddSimpleActionState(states, 'pickup', clips.pig_pickup.name, 10 * FRAMES, ['busy']);
  CommonStates.AddSimpleActionState(states, 'gohome', clips.pig_pickup.name, 4 * FRAMES, ['busy']);
  // Not ported (Lua 254-257): AddHopStates, AddSinkAndWashAshoreStates, AddVoidFallStates, AddParasiteReviveState: common states unavailable.
  CommonStates.AddInitState(states, 'idle');
  CommonStates.AddCorpseStates(states);
  const sg = new StateGraphInstance<Inst, Name>(inst, states, [
    ActionHandler('GOHOME', 'gohome'),
    ActionHandler('EAT', 'eat'),
    ActionHandler('PICKUP', 'pickup'),
    ActionHandler('EQUIP', 'pickup'),
    ActionHandler('ADDFUEL', 'pickup'),
  ]);
  // Lua 13-31. CommonHandlers.OnStep, OnHop, OnSink, OnFallInVoid, OnCorpseChomped are not ported.
  for (const event of [
    CommonHandlers.OnLocomote<Inst, Name, DefaultStateGraphSpec>(true, true),
    CommonHandlers.OnSleep<Inst, Name>(),
    CommonHandlers.OnFreeze<Inst, Name>(),
    CommonHandlers.OnElectrocute<Inst, Name>(),
    CommonHandlers.OnAttacked<Inst, Name>(undefined, CONFIG.tuning.BUNNYMAN_MAX_STUN_LOCKS),
    CommonHandlers.OnDeath<Inst, Name>(),
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  for (const [event, state] of [
    ['doattack', 'attack'],
    ['cheer', 'cheer'],
  ] as const) {
    sg.listenForEvent(event, inst => {
      if (!(inst.sg.hasStateTag('busy') || inst.components.health.IsDead())) {
        inst.sg.goToState(state);
      }
    });
  }
  sg.goToState('init');
  return sg;
}
