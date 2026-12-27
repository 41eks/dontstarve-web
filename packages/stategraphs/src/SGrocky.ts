import type { SoundEventPath } from '../../prefab/src/sound';
import type { RockyInstance } from '../../prefab/src/rocky';
import { ROCKY_CONFIG as CONFIG } from '../../prefab/src/generated/rocky.schema';
import { RemovePhysicsColliders } from '../../prefab/src/standardcomponents';
import { luaFunction } from '../../componets/src/luaTrace';
import { GetTime } from '../../signals/src/gameTimeScheduler';
import { CommonHandlers, CommonStates } from './commonstates';
import {
  ActionHandler,
  EventHandler,
  FRAMES,
  State,
  StateGraphInstance,
  TimeEvent,
  type DefaultStateGraphSpec,
  type StateDefinition,
} from './stategraph';

/**
 * stategraphs/SGrocky.lua. Not ported: CommonHandlers.OnCorpseChomped (Lua 34) and the corpse prefab's states (no
 * rockycorpse), AddParasiteReviveState (Lua 358) and the parasite branches of death (no shadowparasitemanager).
 */
export type RockyStateName =
  | 'init'
  | 'idle'
  | 'idle_tendril'
  | 'eat'
  | 'taunt'
  | 'rocklick'
  | 'shield_start'
  | 'shield'
  | 'shield_end'
  | 'attack'
  | 'hit'
  | 'death'
  | 'walk_start'
  | 'walk'
  | 'walk_stop'
  | 'sleep'
  | 'sleeping'
  | 'wake'
  | 'frozen'
  | 'thaw'
  | 'corpse';
type Name = RockyStateName;
type Inst = RockyInstance;
export type RockyGraph = StateGraphInstance<Inst, Name>;

const { clips, tuning } = CONFIG;

// Lua 3-5
const GetScalePercent = luaFunction(
  'GetScalePercent',
  (inst: Inst): number =>
    (inst.components.scaler.scale - tuning.ROCKY_MIN_SCALE) / (tuning.ROCKY_MAX_SCALE - tuning.ROCKY_MIN_SCALE),
);

// Lua 7-9
const PlayLobSound = luaFunction('PlayLobSound', (inst: Inst, sound: SoundEventPath): void => {
  inst.SoundEmitter.PlaySoundWithParams(sound, { size: GetScalePercent(inst) });
});

const time = (frame: number, fn: (inst: Inst) => void) => TimeEvent<Inst, Name>(frame * FRAMES, fn);
const lob = (frame: number, sound: SoundEventPath) => time(frame, inst => PlayLobSound(inst, sound));
const foley = (frame: number) => lob(frame, 'dontstarve/creatures/rocklobster/foley');
const play = (frame: number, sound: SoundEventPath) => time(frame, inst => inst.SoundEmitter.PlaySound(sound));
const toIdle = (inst: Inst) => inst.sg.goToState('idle');
const idleWhenDone = (inst: Inst) => {
  if (inst.AnimState.AnimDone()) {
    inst.sg.goToState('idle');
  }
};

// Lua 12-17
const actionhandlers = [
  ActionHandler<Inst, Name>('TAKEITEM', 'rocklick'),
  ActionHandler<Inst, Name>('PICKUP', 'rocklick'),
  ActionHandler<Inst, Name>('EAT', 'eat'),
];

const states: StateDefinition<Inst, Name>[] = [
  // Lua 40-67
  State<Inst, Name>({
    name: 'idle_tendril',
    tags: ['idle', 'canrotate'],
    onenter: (inst, playanim) => {
      inst.physics.Stop();
      if (playanim) {
        inst.AnimState.PlayAnimation(playanim as string);
        // Lua omits the loop of the pushes here and in rocklick; both are left before they could repeat.
        inst.AnimState.PushAnimation(clips.idle_tendrils.name, false);
      } else {
        inst.AnimState.PlayAnimation(clips.idle_tendrils.name);
      }
    },
    timeline: [lob(5, 'dontstarve/creatures/rocklobster/idle'), lob(20, 'dontstarve/creatures/rocklobster/idle')],
    events: [EventHandler('animover', toIdle)],
  }),
  // Lua 69-94
  State<Inst, Name>({
    name: 'eat',
    tags: ['idle'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.idle_tendrils.name);
      PlayLobSound(inst, 'dontstarve/creatures/rocklobster/foley');
    },
    timeline: [
      foley(0),
      time(8, inst => {
        inst.PerformBufferedAction();
        PlayLobSound(inst, 'dontstarve/creatures/rocklobster/idle');
      }),
      foley(20),
    ],
    events: [EventHandler('animover', toIdle)],
  }),
  // Lua 98-119
  State<Inst, Name>({
    name: 'taunt',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.taunt.name);
      PlayLobSound(inst, 'dontstarve/creatures/rocklobster/foley');
      PlayLobSound(inst, 'dontstarve/creatures/rocklobster/taunt');
    },
    timeline: [foley(10), foley(30)],
    events: [EventHandler('animover', toIdle)],
  }),
  // Lua 121-145
  State<Inst, Name>({
    name: 'rocklick',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.rocklick_pre.name);
      inst.AnimState.PushAnimation(clips.rocklick_loop.name, false);
      inst.AnimState.PushAnimation(clips.rocklick_pst.name, false);
    },
    timeline: [
      foley(5),
      lob(10, 'dontstarve/creatures/rocklobster/attack'),
      foley(20),
      time(25, inst => {
        inst.PerformBufferedAction();
      }),
      foley(35),
    ],
    events: [EventHandler('animqueueover', toIdle)],
  }),
  // Lua 149-164
  State<Inst, Name>({
    name: 'shield_start',
    tags: ['busy', 'hiding'],
    onenter: inst => {
      inst.AnimState.PlayAnimation(clips.hide.name);
      PlayLobSound(inst, 'dontstarve/creatures/rocklobster/foley');
      PlayLobSound(inst, 'dontstarve/creatures/rocklobster/hide');
      inst.physics.Stop();
    },
    events: [EventHandler('animover', inst => inst.sg.goToState('shield'))],
  }),
  // Lua 166-195
  State<Inst, Name>({
    name: 'shield',
    tags: ['busy', 'hiding'],
    onenter: inst => {
      //If taking fire damage, spawn fire effect.
      inst.components.health.SetAbsorptionAmount(tuning.ROCKY_ABSORB);
      inst.AnimState.PlayAnimation(clips.hide_loop.name);
      inst.components.health.StartRegen(tuning.ROCKY_REGEN_AMOUNT, tuning.ROCKY_REGEN_PERIOD);
      inst.sg.setTimeout(3);
    },
    onexit: inst => {
      inst.components.health.SetAbsorptionAmount(0);
      inst.components.health.StopRegen();
    },
    ontimeout: inst => {
      inst.sg.goToState('shield');
    },
    timeline: [lob(20, 'dontstarve/creatures/rocklobster/sleep')],
  }),
  // Lua 197-215
  State<Inst, Name>({
    name: 'shield_end',
    tags: ['busy', 'hiding', 'shield_end'],
    onenter: inst => {
      inst.AnimState.PlayAnimation(clips.unhide.name);
      PlayLobSound(inst, 'dontstarve/creatures/rocklobster/foley');
    },
    timeline: [foley(10)],
    events: [EventHandler('animqueueover', toIdle)],
  }),
  // Lua 217-256
  State<Inst, Name>({
    name: 'attack',
    tags: ['attack', 'busy'],
    onenter: (inst, target) => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.atk.name);
      inst.components.combat.StartAttack();

      //V2C: Cached to force the target to be the same one later in the timeline
      //     e.g. combat:DoAttack(inst.sg.statemem.target)
      inst.sg.statemem.target = target;
    },
    timeline: [
      foley(0),
      lob(0, 'dontstarve/creatures/rocklobster/attack'),
      foley(5),
      play(8, 'dontstarve/creatures/rocklobster/clawsnap_small'),
      play(12, 'dontstarve/creatures/rocklobster/clawsnap_small'),
      play(13, 'dontstarve/creatures/rocklobster/attack_whoosh'),
      play(20, 'dontstarve/creatures/rocklobster/clawsnap'),
      time(20, inst => inst.components.combat.DoAttack()),
      foley(25),
      foley(30),
    ],
    events: [EventHandler('animover', idleWhenDone)],
  }),
  // Lua 258-292
  State<Inst, Name>({
    name: 'hit',
    tags: ['hit', 'busy'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();

      // Not ported (Lua 261-264): the hide_hit clip of an entity tagged "hiding". Only its states carry that tag, and the
      // bank has no such clip.
      //     local hitanim = "hit"
      //     if inst:HasTag("hiding") then
      //         hitanim = "hide_hit"
      //     end
      inst.AnimState.PlayAnimation(clips.hit.name);

      inst._last_hitreact_time = GetTime();
    },
    timeline: [lob(0, 'dontstarve/creatures/rocklobster/hurt'), foley(0)],
    events: [EventHandler('animover', idleWhenDone)],
  }),
  // Lua 294-326
  State<Inst, Name>({
    name: 'death',
    tags: ['busy'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.death.name);

      // Not ported (Lua 299, 305-306): shadowthrall_parasite_hosted_death and the shadowparasitemanager.
      RemovePhysicsColliders(inst);
      inst.DropDeathLoot();
    },
    events: [
      EventHandler('animover', inst => {
        if (inst.AnimState.AnimDone()) {
          inst.sg.goToState('corpse');
        }
      }),
    ],
    timeline: [
      time(0, inst => {
        PlayLobSound(inst, 'dontstarve/creatures/rocklobster/death');
        PlayLobSound(inst, 'dontstarve/creatures/rocklobster/explode');
      }),
    ],
  }),
];

// Lua 328-339
CommonStates.AddWalkStates(states, {
  starttimeline: [foley(0)],
  walktimeline: [
    play(1, 'dontstarve/creatures/rocklobster/footstep'),
    play(8, 'dontstarve/creatures/rocklobster/footstep'),
    play(12, 'dontstarve/creatures/rocklobster/footstep'),
    foley(15),
    play(26, 'dontstarve/creatures/rocklobster/footstep'),
    play(30, 'dontstarve/creatures/rocklobster/footstep'),
  ],
  endtimeline: [foley(0)],
});

// Lua 341-353
CommonStates.AddSleepStates(states, {
  starttimeline: [foley(0)],
  sleeptimeline: [lob(0, 'dontstarve/creatures/rocklobster/sleep'), foley(20)],
  // Not ported (Lua 350-352): `endtimeline`, a key AddSleepStates does not read (it reads `waketimeline`).
  //     endtimeline ={
  //         TimeEvent(0*FRAMES, function(inst) PlayLobSound(inst, "dontstarve/creatures/rocklobster/foley") end),
  //         },
});

// Lua 355-360
CommonStates.AddFrozenStates(states);
CommonStates.AddIdle(states, 'idle_tendril', clips.idle_loop.name, () => Math.random(), [foley(5), foley(30)]);
// Not ported (Lua 361): CommonStates.AddParasiteReviveState(states).
CommonStates.AddCorpseStates(states);

CommonStates.AddInitState(states, 'idle');

export function RockyStateGraph(inst: RockyInstance): RockyGraph {
  const sg = new StateGraphInstance<Inst, Name>(inst, states, actionhandlers);
  // Lua 20-35. The graph keeps one handler an event: "gotosleep" is Lua 28's, which replaces OnSleep's.
  for (const event of [
    CommonHandlers.OnLocomote<Inst, Name, DefaultStateGraphSpec>(false, true),
    CommonHandlers.OnFreeze<Inst, Name>(),
    CommonHandlers.OnAttack<Inst, Name>(),
    CommonHandlers.OnAttacked<Inst, Name>(),
    CommonHandlers.OnDeath<Inst, Name>(),
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.listenForEvent('gotosleep', inst => inst.sg.goToState('sleep'));
  sg.listenForEvent('entershield', inst => inst.sg.goToState('shield_start'));
  sg.listenForEvent('exitshield', inst => inst.sg.goToState('shield_end'));
  sg.goToState('init');
  return sg;
}
