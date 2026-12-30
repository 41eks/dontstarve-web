import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { luaFunction } from '../../componets/src/luaTrace';
import { PIGMAN_CONFIG as CONFIG } from '../../prefab/src/generated/pigman.schema';
import type { PigmanInstance as Inst } from '../../prefab/src/pigman';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { RemovePhysicsColliders } from '../../prefab/src/standardcomponents';
import { PlayFootstep } from '../../prefab/src/worldtiledefs';
import { CommonHandlers, CommonStates, oncorpsedeathanimover, onstep, type ElectrocuteEventData } from './commonstates';
import {
  ActionHandler,
  EventHandler,
  FRAMES,
  State,
  StateGraphInstance,
  TimeEvent,
  type StateDefinition,
  type StateGraphInst,
} from './stategraph';

/**
 * stategraphs/SGwerepig.lua, the graph SetWerePig gives a pig. Not ported, as what they need is missing:
 * - OnHop with AddHopStates (Lua 21, 336): there are no common hop states;
 * - OnSink and OnFallInVoid with AddSinkAndWashAshoreStates and AddVoidFallStates (Lua 22-23, 337-338): no drownable;
 * - OnIpecacPoop with AddIpecacPoopState (Lua 24, 339): only prefabs/ipecacsyrup.lua 102 pushes "ipecacpoop".
 */
export type WerepigStateName =
  | 'init'
  | 'death'
  | 'howl'
  | 'transformWere'
  | 'idle'
  | 'attack'
  | 'run_start'
  | 'run'
  | 'run_stop'
  | 'walk_start'
  | 'walk'
  | 'walk_stop'
  | 'hit'
  | 'eat'
  | 'sleep'
  | 'sleeping'
  | 'wake'
  | 'frozen'
  | 'thaw'
  | 'electrocute'
  | 'electrocute_pst'
  | 'knockback'
  | 'knockbacklanded'
  | 'corpse';
type Name = WerepigStateName;

/** The graph's statemem and mem fields, and the data its states are entered with. */
interface Spec {
  mem: {
    // sg.statemem
    speedmult: number;
    // sg.statemem of commonstates.lua
    continuesleeping: boolean;
    exitingSleep: boolean;
    thawing: boolean;
    data: unknown;
    fx: unknown;
    not_interrupted: boolean;
    speed: number;
    dspeed: number;
    landed: boolean;
    limitmask: number;
    needstoland: boolean;
    deathtimeelapsed: number;
    // sg.mem of commonstates.lua
    sleeping: boolean;
    burn_on_electrocute: boolean;
    noelectrocute: boolean;
    nocorpse: boolean;
  };
  data: {
    howl: string | boolean | undefined;
    idle: string | boolean | undefined;
  };
  action: import('./bufferedaction').BufferedAction;
}
export type WerepigGraph = StateGraphInstance<Inst, Name, Spec>;
type SGInst = StateGraphInst<Inst, Name, Spec>;

const { clips } = CONFIG;

/** FrameEvent(frame, fn), and the source's TimeEvent(frame * FRAMES, fn). */
const FrameEvent = (frame: number, fn: (inst: SGInst) => void) => TimeEvent<Inst, Name, Spec>(frame * FRAMES, fn);
const Event = <E extends string>(name: E, fn: Parameters<typeof EventHandler<Inst, Name, E, Spec>>[1]) =>
  EventHandler<Inst, Name, E, Spec>(name, fn);

/** inst.Physics:SetMotorVelOverride(speed * inst.sg.statemem.speedmult, 0, 0), in DST units a second. */
const SetLungeSpeed = (inst: SGInst, speed: number) =>
  inst.physics.SetMotorVelOverride(dstUnitsToWorld(speed * inst.sg.statemem.speedmult!), 0, 0);

// Lua 3-7. Not ported (Lua 6): ActionHandler(ACTIONS.PICKUP, "pickup"); the graph has no such state, and no brain of the
// werepig picks anything up.
const actionhandlers = [ActionHandler<Inst, Name, Spec>('EAT', 'eat')];

// Lua 25-29
const ontransformwere = luaFunction('SGwerepig.transformwere', (inst: SGInst): void => {
  if (!inst.components.health.IsDead()) {
    inst.sg.goToState('transformWere');
  }
});

// Lua 30-34
const ongiveuptarget = luaFunction('SGwerepig.giveuptarget', (inst: SGInst, data: { target?: unknown }): void => {
  if (
    data.target &&
    (!inst.sg.hasAnyStateTag('electrocute', 'knockback') || inst.sg.hasStateTag('caninterrupt')) &&
    !inst.components.health.IsDead()
  ) {
    inst.sg.goToState('howl');
  }
});

// Lua 35-43
const onnewcombattarget = luaFunction('SGwerepig.newcombattarget', (inst: SGInst, data: { target?: unknown }): void => {
  if (data.target !== undefined && !inst.sg.hasStateTag('busy') && !inst.components.health.IsDead()) {
    if (inst.random() < 0.3) {
      inst.sg.goToState('howl');
    } else {
      inst.SoundEmitter.PlaySound('dontstarve/creatures/werepig/idle');
    }
  }
});

const states: StateDefinition<Inst, Name, Spec>[] = [
  // Lua 48-63
  State<Inst, Name, Spec, 'death'>({
    name: 'death',
    tags: ['busy'],
    onenter: inst => {
      inst.SoundEmitter.PlaySound('dontstarve/creatures/werepig/grunt');
      inst.AnimState.PlayAnimation(clips.death.name);
      inst.components.locomotor.StopMoving();
      RemovePhysicsColliders(inst);
      inst.DropDeathLoot();
    },
    // CommonHandlers.OnCorpseDeathAnimOver
    events: [Event('animover', inst => oncorpsedeathanimover(inst))],
  }),

  // Lua 65-92
  State<Inst, Name, Spec, 'howl'>({
    name: 'howl',
    tags: ['busy'],
    onenter: (inst, pushanim) => {
      inst.physics.Stop();
      if (pushanim) {
        if (typeof pushanim === 'string') {
          inst.AnimState.PlayAnimation(pushanim);
        }
        inst.AnimState.PushAnimation(clips.howl.name, false);
      } else {
        inst.AnimState.PlayAnimation(clips.howl.name);
      }
    },
    timeline: [FrameEvent(20, inst => inst.SoundEmitter.PlaySound('dontstarve/creatures/werepig/howl'))],
    events: [Event('animover', inst => inst.sg.goToState('idle'))],
  }),

  // Lua 94-124
  State<Inst, Name, Spec, 'transformWere'>({
    name: 'transformWere',
    tags: ['transform', 'busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.SoundEmitter.PlaySound('dontstarve/creatures/werepig/transformToWere');
      inst.AnimState.SetBuild(`${inst.build}.zip`);
      inst.AnimState.PlayAnimation(clips.transform_pig_were.name);
      inst.addTag('hostile');
    },
    events: [
      Event('attacked', (inst, data) => {
        if (CommonHandlers.TryElectrocuteOnAttacked(inst, data as ElectrocuteEventData)) {
          return true;
        }
        inst.sg.goToState('hit');
        return true;
      }),
      Event('animover', inst => {
        inst.components.sleeper.WakeUp();
        inst.sg.goToState('howl');
      }),
    ],
    onexit: inst => inst.AnimState.SetBuild(CONFIG.wereArchive),
  }),

  // Lua 126-143
  State<Inst, Name, Spec, 'idle'>({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: (inst, pushanim) => {
      inst.physics.Stop();
      if (pushanim) {
        if (typeof pushanim === 'string') {
          inst.AnimState.PlayAnimation(pushanim);
        }
        inst.AnimState.PushAnimation(clips.were_idle_loop.name, true);
      } else {
        inst.AnimState.PlayAnimation(clips.were_idle_loop.name, true);
      }
    },
  }),

  // Lua 145-216
  State<Inst, Name, Spec, 'attack'>({
    name: 'attack',
    tags: ['attack', 'busy', 'jumping'],
    onenter: inst => {
      inst.components.locomotor.Stop();
      inst.components.locomotor.Clear();
      inst.ClearBufferedAction();
      inst.components.combat.StartAttack();
      inst.AnimState.PlayAnimation(clips.were_atk_pre.name); //15 frames
      inst.AnimState.PushAnimation(clips.were_atk.name); //7 frames
      inst.AnimState.PushAnimation(clips.were_atk_pst.name, false);

      const target = inst.components.combat.target as PrefabInstance | undefined;
      if (target !== undefined && target.components.locomotor === undefined) {
        // GetDistanceSqToInst in DST units: the Lua clamps the squared distance itself.
        const dist1 = inst.GetDistanceSqToInst(target) / dstUnitsToWorld(1) ** 2;
        if (dist1 > 0) {
          const dist = 1.883;
          inst.sg.statemem.speedmult = Math.min(dist1, dist) / dist;
        } else {
          inst.sg.statemem.speedmult = 0;
        }
      } else {
        inst.sg.statemem.speedmult = 1;
      }
      SetLungeSpeed(inst, 3);
    },
    timeline: [
      FrameEvent(3, PlayFootstep),
      FrameEvent(10, inst =>
        inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/bearger/swhoosh', undefined, 0.7),
      ),
      FrameEvent(15, inst => {
        inst.SoundEmitter.PlaySound('dontstarve/creatures/werepig/attack');
        SetLungeSpeed(inst, 8);
      }),
      FrameEvent(16, inst => {
        PlayFootstep(inst);
        inst.components.combat.DoAttack();
      }),
      FrameEvent(17, inst => SetLungeSpeed(inst, 4)),
      FrameEvent(18, inst => SetLungeSpeed(inst, 2)),
      FrameEvent(19, inst => SetLungeSpeed(inst, 1)),
      FrameEvent(20, inst => SetLungeSpeed(inst, 0.5)),
      FrameEvent(21, inst => {
        inst.physics.ClearMotorVelOverride();
        inst.physics.Stop();
        inst.sg.removeStateTag('jumping');
      }),
      FrameEvent(15 + 7 + 4, inst => {
        if (inst.components.combat.HasTarget() || inst.random() < 0.7) {
          inst.sg.addStateTag('caninterrupt');
        }
      }),
    ],
    events: [
      Event('animqueueover', inst => {
        if (inst.AnimState.AnimDone()) {
          inst.sg.goToState(inst.sg.hasStateTag('caninterrupt') ? 'idle' : 'howl');
        }
      }),
    ],
    onexit: inst => {
      if (inst.sg.hasStateTag('jumping')) {
        inst.physics.ClearMotorVelOverride();
        inst.physics.Stop();
      }
    },
  }),

  // Lua 218-231
  State<Inst, Name, Spec, 'run_start'>({
    name: 'run_start',
    tags: ['moving', 'running', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.RunForward();
      inst.AnimState.PlayAnimation(clips.were_run_pre.name);
    },
    events: [Event('animover', inst => inst.sg.goToState('run'))],
  }),

  // Lua 233-254
  State<Inst, Name, Spec, 'run'>({
    name: 'run',
    tags: ['moving', 'running', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.RunForward();
      if (!inst.AnimState.IsCurrentAnimation(clips.were_run_loop.name)) {
        inst.AnimState.PlayAnimation(clips.were_run_loop.name, true);
      }
      inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
    },
    timeline: [FrameEvent(0, PlayFootstep), FrameEvent(10, PlayFootstep)],
    ontimeout: inst => inst.sg.goToState('run'),
  }),

  // Lua 256-272
  State<Inst, Name, Spec, 'run_stop'>({
    name: 'run_stop',
    tags: ['canrotate'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.were_run_pst.name);
    },
    events: [Event('animover', inst => inst.sg.goToState('idle'))],
  }),

  // Lua 274-288
  State<Inst, Name, Spec, 'walk_start'>({
    name: 'walk_start',
    tags: ['moving', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.WalkForward();
      inst.AnimState.PlayAnimation(clips.were_walk_pre.name);
    },
    events: [Event('animover', inst => inst.sg.goToState('walk'))],
  }),

  // Lua 290-311
  State<Inst, Name, Spec, 'walk'>({
    name: 'walk',
    tags: ['moving', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.WalkForward();
      inst.AnimState.PlayAnimation(clips.were_walk_loop.name);
    },
    timeline: [FrameEvent(0, PlayFootstep), FrameEvent(12, PlayFootstep)],
    events: [Event('animover', inst => inst.sg.goToState('walk'))],
  }),

  // Lua 313-329
  State<Inst, Name, Spec, 'walk_stop'>({
    name: 'walk_stop',
    tags: ['canrotate'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.were_walk_pst.name);
    },
    events: [Event('animover', inst => inst.sg.goToState('idle'))],
  }),

  // Not ported (Lua 331-352): the "eat" state here, which AddSimpleActionState's of the same name replaces.

  // Lua 354-371
  State<Inst, Name, Spec, 'hit'>({
    name: 'hit',
    tags: ['busy'],
    onenter: inst => {
      inst.SoundEmitter.PlaySound('dontstarve/creatures/werepig/hurt');
      inst.AnimState.PlayAnimation(clips.hit.name);
      inst.physics.Stop();
      CommonHandlers.UpdateHitRecoveryDelay(inst);
    },
    events: [Event('animover', inst => inst.sg.goToState('idle'))],
  }),
];

CommonStates.AddSleepStates(states, {
  sleeptimeline: [FrameEvent(35, inst => inst.SoundEmitter.PlaySound('dontstarve/creatures/werepig/sleep'))],
});
CommonStates.AddFrozenStates(states);
CommonStates.AddElectrocuteStates(states);
CommonStates.AddKnockbackStates(states, undefined, { knockback: clips.smacked.name });
CommonStates.AddSimpleActionState(states, 'eat', clips.eat.name, 20 * FRAMES, ['busy']);
CommonStates.AddInitState(states, 'idle');
CommonStates.AddCorpseStates(states, undefined, undefined, 'pigcorpse');

/** StateGraph("werepig", states, events, "init", actionhandlers) */
export function WerepigStateGraph(inst: Inst): WerepigGraph {
  const sg = new StateGraphInstance<Inst, Name, Spec>(inst, states, actionhandlers);
  // Lua 9-44
  for (const event of [
    Event('step', inst => onstep(inst)), // CommonHandlers.OnStep
    CommonHandlers.OnLocomote<Inst, Name, Spec>(true, true),
    CommonHandlers.OnSleep<Inst, Name, Spec>(),
    CommonHandlers.OnFreeze<Inst, Name, Spec>(),
    CommonHandlers.OnElectrocute<Inst, Name, Spec>(),
    CommonHandlers.OnKnockback<Inst, Name, Spec>(),
    CommonHandlers.OnAttack<Inst, Name, Spec>(),
    CommonHandlers.OnAttacked<Inst, Name, Spec>(undefined, CONFIG.tuning.PIG_MAX_STUN_LOCKS),
    CommonHandlers.OnDeath<Inst, Name, Spec>(),
    Event('transformwere', ontransformwere),
    Event('giveuptarget', (inst, data) => ongiveuptarget(inst, data as { target?: unknown })),
    Event('newcombattarget', onnewcombattarget),
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.goToState('init');
  return sg;
}
