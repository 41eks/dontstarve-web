import { luaFunction } from '../../componets/src/luaTrace';
import type { BeeInstance } from '../../prefab/src/bee';
import { BEE_CONFIG as CONFIG } from '../../prefab/src/generated/bee.schema';
import { LandFlyingCreature, RaiseFlyingCreature } from '../../prefab/src/ocean_util';
import { RemovePhysicsColliders } from '../../prefab/src/standardcomponents';
import { GetRandomWithVariance } from '../../prefab/src/util';
import { CommonHandlers, CommonStates, oncorpsedeathanimover } from './commonstates';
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
 * stategraphs/SGbee.lua. Not ported: CommonHandlers.OnCorpseChomped (Lua 40) and the corpse states' beecorpse, which
 * TryEntityToCorpse makes only with a corpsepersistmanager or a lunar rift mutation, neither ported.
 */
export type BeeStateName =
  | 'death'
  | 'action'
  | 'premoving'
  | 'moving'
  | 'idle'
  | 'catchbreath'
  | 'land'
  | 'land_idle'
  | 'pollinate'
  | 'takeoff'
  | 'taunt'
  | 'attack'
  | 'hit'
  | 'sleep'
  | 'sleeping'
  | 'wake'
  | 'frozen'
  | 'thaw'
  | 'electrocute'
  | 'electrocute_pst'
  | 'knockback'
  | 'knockbacklanded'
  | 'init'
  | 'corpse';
type Name = BeeStateName;

type Inst = BeeInstance & { readonly sg: BeeGraph };
export type BeeGraph = StateGraphInstance<Inst, Name>;
const { clips, timeouts, timelineFrames } = CONFIG;

const FrameEvent = (frame: number, fn: (inst: Inst) => void) => TimeEvent<Inst, Name>(frame * FRAMES, fn);
const toIdle = EventHandler<Inst, Name, 'animover'>('animover', inst => inst.sg.goToState('idle'));

// Lua 3-9
const actionhandlers = [
  ActionHandler<Inst, Name>('GOHOME', 'action'),
  ActionHandler<Inst, Name>('POLLINATE', inst => (inst.sg.hasStateTag('landed') ? 'pollinate' : 'land')),
];

// Lua 13-21
const onattacked = luaFunction('SGbee.attacked', (inst: Inst, data: unknown) => {
  if (inst.components.health && !inst.components.health.IsDead()) {
    if (CommonHandlers.TryElectrocuteOnAttacked(inst, data as never)) {
      return;
    } else if (!inst.sg.hasAnyStateTag('electrocute', 'knockback') || inst.sg.hasStateTag('caninterrupt')) {
      inst.sg.goToState('hit');
    }
  }
});

// Lua 22-26
const ondoattack = luaFunction('SGbee.doattack', (inst: Inst) => {
  if (!(inst.sg.hasStateTag('busy') || inst.components.health.IsDead())) {
    inst.sg.goToState('attack');
  }
});

// Lua 31-36
const onlocomote = luaFunction('SGbee.locomote', (inst: Inst) => {
  if (
    !(inst.sg.hasStateTag('busy') || inst.sg.hasStateTag('attack')) &&
    inst.sg.hasStateTag('moving') !== inst.components.locomotor.WantsToMoveForward()
  ) {
    inst.sg.goToState(inst.sg.hasStateTag('moving') ? 'idle' : 'premoving');
  }
});

// Lua 43-45
const StartBuzz = luaFunction('StartBuzz', (inst: Inst) => {
  inst.EnableBuzz(inst, true);
});

// Lua 47-49
const StopBuzz = luaFunction('StopBuzz', (inst: Inst) => {
  inst.EnableBuzz(inst, false);
});

const states: StateDefinition<Inst, Name>[] = [
  // Lua 53-75
  State<Inst, Name>({
    name: 'death',
    tags: ['busy'],
    onenter: inst => {
      StopBuzz(inst);
      inst.SoundEmitter.PlaySound(inst.sounds.death);
      inst.AnimState.PlayAnimation(clips.death.name);
      inst.physics.Stop();
      RemovePhysicsColliders(inst);
      inst.DropDeathLoot();
    },
    events: [EventHandler<Inst, Name, 'animover'>('animover', oncorpsedeathanimover)],
    timeline: [FrameEvent(timelineFrames.death[0], LandFlyingCreature)],
  }),

  // Lua 77-92
  State<Inst, Name>({
    name: 'action',
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.idle.name, true);
      inst.PerformBufferedAction();
    },
    events: [toIdle],
  }),

  // Lua 94-109
  State<Inst, Name>({
    name: 'premoving',
    tags: ['moving', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.WalkForward();
      inst.AnimState.PlayAnimation(clips.walk_pre.name);
    },
    events: [EventHandler<Inst, Name, 'animover'>('animover', inst => inst.sg.goToState('moving'))],
  }),

  // Lua 111-133
  State<Inst, Name>({
    name: 'moving',
    tags: ['moving', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.WalkForward();
      if (!inst.AnimState.IsCurrentAnimation(clips.walk_loop.name)) {
        inst.AnimState.PushAnimation(clips.walk_loop.name, true);
      }
      inst.sg.setTimeout(timeouts.moving.base + Math.random() * timeouts.moving.random);
    },
    ontimeout: inst => {
      inst.sg.goToState(
        inst.components.combat !== undefined &&
          !inst.components.combat.HasTarget() &&
          !inst.GetBufferedAction() &&
          inst.hasTag('worker')
          ? 'catchbreath'
          : 'moving',
      );
    },
  }),

  // Lua 135-149
  State<Inst, Name>({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: (inst, start_anim) => {
      inst.physics.Stop();
      const animname =
        (inst.components.combat !== undefined && inst.components.combat.HasTarget()) || inst.hasTag('killer')
          ? clips.idle_angry.name
          : clips.idle.name;
      if (start_anim) {
        inst.AnimState.PlayAnimation(start_anim as string);
        inst.AnimState.PushAnimation(animname, true);
      } else if (!inst.AnimState.IsCurrentAnimation(animname)) {
        inst.AnimState.PlayAnimation(animname, true);
      }
    },
  }),

  // Lua 151-190
  State<Inst, Name>({
    name: 'catchbreath',
    tags: ['busy', 'landed'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.land.name);
      inst.AnimState.PushAnimation(clips.land_idle.name, true);
      inst.sg.setTimeout(GetRandomWithVariance(timeouts.catchbreath.base, timeouts.catchbreath.variance));
    },
    timeline: [
      FrameEvent(timelineFrames.catchbreath[0], inst => {
        LandFlyingCreature(inst);
        StopBuzz(inst);
        inst.SoundEmitter.PlaySound('dontstarve/bee/bee_tired_LP', 'tired');
      }),
    ],
    ontimeout: inst => {
      const pollinator = inst.components.pollinator;
      if (
        !(inst.components.homeseeker !== undefined && inst.components.homeseeker.HasHome()) &&
        pollinator !== undefined &&
        pollinator.HasCollectedEnough() &&
        pollinator.CheckFlowerDensity()
      ) {
        pollinator.CreateFlower();
      }
      inst.sg.statemem.takingoff = true;
      inst.sg.goToState('takeoff');
    },
    onexit: inst => {
      inst.SoundEmitter.KillSound('tired');
      RaiseFlyingCreature(inst);
      if (!inst.sg.statemem.takingoff) {
        //interrupted, restore sound
        StartBuzz(inst);
      }
    },
  }),

  // Lua 192-211
  State<Inst, Name>({
    name: 'land',
    tags: ['busy', 'landing'],
    onenter: inst => {
      inst.physics.Stop();
      LandFlyingCreature(inst);
      inst.AnimState.PlayAnimation(clips.land.name);
    },
    events: [
      EventHandler<Inst, Name, 'animover'>('animover', inst => {
        StopBuzz(inst);
        inst.sg.goToState(
          inst.bufferedaction !== undefined && inst.bufferedaction.action === 'POLLINATE' ? 'pollinate' : 'land_idle',
        );
      }),
    ],
    onexit: RaiseFlyingCreature,
  }),

  // Lua 213-222
  State<Inst, Name>({
    name: 'land_idle',
    tags: ['busy', 'landed'],
    onenter: inst => {
      inst.AnimState.PushAnimation(clips.land_idle.name, true);
    },
    onexit: StartBuzz,
  }),

  // Lua 224-246
  State<Inst, Name>({
    name: 'pollinate',
    tags: ['busy', 'landed'],
    onenter: inst => {
      inst.AnimState.PushAnimation(clips.land_idle.name, true);
      LandFlyingCreature(inst);
      inst.sg.setTimeout(GetRandomWithVariance(timeouts.pollinate.base, timeouts.pollinate.variance));
    },
    ontimeout: inst => {
      inst.PerformBufferedAction();
      inst.sg.statemem.takingoff = true;
      inst.sg.goToState('takeoff');
    },
    onexit: inst => {
      RaiseFlyingCreature(inst);
      if (!inst.sg.statemem.takingoff) {
        StartBuzz(inst);
      }
    },
  }),

  // Lua 248-266
  State<Inst, Name>({
    name: 'takeoff',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.take_off.name);
      inst.SoundEmitter.PlaySound(inst.sounds.takeoff);
    },
    events: [toIdle],
    onexit: StartBuzz,
  }),

  // Lua 268-284
  State<Inst, Name>({
    name: 'taunt',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.idle.name);
      inst.SoundEmitter.PlaySound(inst.sounds.takeoff);
    },
    events: [toIdle],
  }),

  // Lua 286-312
  State<Inst, Name>({
    name: 'attack',
    tags: ['attack'],
    onenter: inst => {
      inst.physics.Stop();
      inst.components.combat.StartAttack();
      inst.AnimState.PlayAnimation(clips.atk.name);
    },
    timeline: [
      FrameEvent(timelineFrames.attack[0], inst => inst.SoundEmitter.PlaySound(inst.sounds.attack)),
      FrameEvent(timelineFrames.attack[1], inst => inst.components.combat.DoAttack()),
    ],
    events: [toIdle],
  }),

  // Lua 314-330
  State<Inst, Name>({
    name: 'hit',
    tags: ['busy'],
    onenter: inst => {
      inst.SoundEmitter.PlaySound(inst.sounds.hit);
      inst.AnimState.PlayAnimation(clips.hit.name);
      inst.physics.Stop();
    },
    events: [toIdle],
  }),
];

// Lua 333-338
const CleanupIfSleepInterrupted = luaFunction('CleanupIfSleepInterrupted', (inst: Inst) => {
  if (!inst.sg.statemem.continuesleeping) {
    StartBuzz(inst);
  }
  RaiseFlyingCreature(inst);
});

// Lua 339-362
CommonStates.AddSleepExStates<Inst, Name, DefaultStateGraphSpec>(
  states,
  {
    starttimeline: [FrameEvent(10, LandFlyingCreature), FrameEvent(23, StopBuzz)],
    waketimeline: [
      FrameEvent(1, StartBuzz),
      FrameEvent(20, RaiseFlyingCreature),
      CommonHandlers.OnNoSleepFrameEvent<Inst, Name, DefaultStateGraphSpec>(24, inst => {
        inst.sg.removeStateTag('busy');
        inst.sg.removeStateTag('nosleep');
      }),
    ],
  },
  {
    onexitsleep: CleanupIfSleepInterrupted,
    onsleeping: LandFlyingCreature,
    onexitsleeping: CleanupIfSleepInterrupted,
    onwake: LandFlyingCreature,
    onexitwake: StartBuzz,
  },
);

// Lua 364-372
CommonStates.AddFrozenStates(
  states,
  inst => {
    LandFlyingCreature(inst);
    StopBuzz(inst);
  },
  inst => {
    RaiseFlyingCreature(inst);
    StartBuzz(inst);
  },
);

// Lua 374-375
CommonStates.AddElectrocuteStates(states);
CommonStates.AddKnockbackStates(states);

// Lua 376-377
CommonStates.AddInitState(states, 'idle');
CommonStates.AddCorpseStates(states);

/** StateGraph("bee", states, events, "init", actionhandlers), Lua 379. */
export function BeeStateGraph(inst: BeeInstance): BeeGraph {
  const sg = new StateGraphInstance<Inst, Name>(inst as Inst, states, actionhandlers);
  // Lua 11-41
  sg.listenForEvent('attacked', onattacked);
  sg.listenForEvent('doattack', ondoattack);
  for (const event of [
    CommonHandlers.OnSleepEx<Inst, Name, DefaultStateGraphSpec>(),
    CommonHandlers.OnWakeEx<Inst, Name, DefaultStateGraphSpec>(),
    CommonHandlers.OnFreeze<Inst, Name>(),
    CommonHandlers.OnElectrocute<Inst, Name>(),
    CommonHandlers.OnKnockback<Inst, Name>(),
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.listenForEvent('locomote', onlocomote);
  const death = CommonHandlers.OnDeath<Inst, Name>();
  sg.listenForEvent(death.name, death.fn);
  sg.goToState('init');
  return sg;
}
