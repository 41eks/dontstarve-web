import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { luaFunction } from '../../componets/src/luaTrace';
import { MOONPIG_CONFIG as CONFIG } from '../../prefab/src/generated/moonpig.schema';
import type { PigmanInstance as Inst } from '../../prefab/src/pigman';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { SpawnPrefab } from '../../prefab/src/SpawnPrefab';
import { RemovePhysicsColliders } from '../../prefab/src/standardcomponents';
import { PlayFootstep } from '../../prefab/src/worldtiledefs';
import { CommonHandlers, CommonStates, onstep } from './commonstates';
import {
  EventHandler,
  FRAMES,
  State,
  StateGraphInstance,
  TimeEvent,
  type StateDefinition,
  type StateGraphInst,
} from './stategraph';

/**
 * stategraphs/SGmoonpig.lua. Not ported: OnIpecacPoop with AddIpecacPoopState (Lua 13, 340), as only
 * prefabs/ipecacsyrup.lua 102 pushes "ipecacpoop".
 */
export type MoonpigStateName =
  | 'death'
  | 'howl'
  | 'idle'
  | 'attack'
  | 'run_start'
  | 'run'
  | 'run_stop'
  | 'hit'
  | 'workmoonbase'
  | 'reanimate'
  | 'sleep'
  | 'sleeping'
  | 'wake'
  | 'frozen'
  | 'thaw'
  | 'electrocute'
  | 'electrocute_pst'
  | 'knockback'
  | 'knockbacklanded';
type Name = MoonpigStateName;

/** What prefabs/gargoyles.lua enters `reanimate` with: the pose its statue held. */
interface ReanimateData {
  readonly anim: string;
  readonly frame?: number;
  readonly time?: number;
  readonly dead?: boolean;
}

/** The graph's statemem and mem fields, and the data its states are entered with. */
interface Spec {
  mem: {
    // sg.statemem
    speedmult: number;
    moonbase: PrefabInstance;
    howled: boolean;
    dead: boolean;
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
    // sg.mem of commonstates.lua
    sleeping: boolean;
    burn_on_electrocute: boolean;
    noelectrocute: boolean;
    nocorpse: boolean;
  };
  data: {
    idle: string | boolean | undefined;
    death: boolean | undefined;
    workmoonbase: PrefabInstance;
    reanimate: ReanimateData;
  };
  action: import('./bufferedaction').BufferedAction;
}
export type MoonpigGraph = StateGraphInstance<Inst, Name, Spec>;
type SGInst = StateGraphInst<Inst, Name, Spec>;

const { clips } = CONFIG;

/** FrameEvent(frame, fn), and the source's TimeEvent(frame * FRAMES, fn). */
const FrameEvent = (frame: number, fn: (inst: SGInst) => void) => TimeEvent<Inst, Name, Spec>(frame * FRAMES, fn);
const Event = <E extends string>(name: E, fn: Parameters<typeof EventHandler<Inst, Name, E, Spec>>[1]) =>
  EventHandler<Inst, Name, E, Spec>(name, fn);

/** inst.Physics:SetMotorVelOverride(speed * inst.sg.statemem.speedmult, 0, 0), in DST units a second. */
const SetLungeSpeed = (inst: SGInst, speed: number) =>
  inst.physics.SetMotorVelOverride(dstUnitsToWorld(speed * inst.sg.statemem.speedmult!), 0, 0);

/** AnimState:Resume(), which both of a paused state's ends call. */
const Resume = (inst: SGInst): void => {
  if (!inst.inlimbo) {
    inst.AnimState.Resume();
  }
};

// Lua 15-19
const ongiveuptarget = luaFunction('SGmoonpig.giveuptarget', (inst: SGInst, data: { target?: unknown }): void => {
  if (data.target && (!inst.sg.hasAnyStateTag('electrocute', 'knockback') || inst.sg.hasStateTag('caninterrupt'))) {
    inst.sg.goToState('howl');
  }
});

// Lua 20-28
const onnewcombattarget = luaFunction('SGmoonpig.newcombattarget', (inst: SGInst, data: { target?: unknown }): void => {
  if (data.target && !inst.sg.hasStateTag('busy')) {
    if (inst.random() < 0.3) {
      inst.sg.goToState('howl');
    } else {
      inst.SoundEmitter.PlaySound('dontstarve/creatures/werepig/idle');
    }
  }
});

const states: StateDefinition<Inst, Name, Spec>[] = [
  // Lua 38-68
  State<Inst, Name, Spec, 'death'>({
    name: 'death',
    tags: ['busy'],
    onenter: (inst, reanimating) => {
      inst.SoundEmitter.PlaySound('dontstarve/creatures/werepig/grunt');
      if (reanimating) {
        inst.AnimState.Pause();
      } else {
        inst.AnimState.PlayAnimation(clips.death.name);
      }
      inst.components.locomotor.StopMoving();
      RemovePhysicsColliders(inst);
      inst.components.lootdropper.DropLoot(inst.getPosition());
    },
    timeline: [TimeEvent<Inst, Name, Spec>(CONFIG.tuning.GARGOYLE_REANIMATE_DELAY, Resume)],
    onexit: Resume,
  }),

  // Lua 70-88
  State<Inst, Name, Spec, 'howl'>({
    name: 'howl',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.howl.name);
    },
    timeline: [FrameEvent(20, inst => inst.SoundEmitter.PlaySound('dontstarve/creatures/werepig/howl'))],
    events: [Event('animover', inst => inst.sg.goToState('idle'))],
  }),

  // Lua 90-105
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

  // Lua 107-178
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

  // Lua 180-193
  State<Inst, Name, Spec, 'run_start'>({
    name: 'run_start',
    tags: ['moving', 'running', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.RunForward();
      inst.AnimState.PlayAnimation(clips.were_run_pre.name);
    },
    events: [Event('animover', inst => inst.sg.goToState('run'))],
  }),

  // Lua 195-216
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

  // Lua 218-232
  State<Inst, Name, Spec, 'run_stop'>({
    name: 'run_stop',
    tags: ['canrotate'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.were_run_pst.name);
    },
    events: [Event('animover', inst => inst.sg.goToState('idle'))],
  }),

  // Lua 234-248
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

  // Lua 250-286
  State<Inst, Name, Spec, 'workmoonbase'>({
    name: 'workmoonbase',
    tags: ['busy', 'working'],
    onenter: (inst, moonbase) => {
      inst.sg.statemem.moonbase = moonbase;
      inst.components.locomotor.Stop();
      inst.ClearBufferedAction();
      inst.AnimState.PlayAnimation(clips.were_atk_pre.name);
      inst.AnimState.PushAnimation(clips.were_atk.name, false);
    },
    timeline: [
      FrameEvent(15, inst => inst.SoundEmitter.PlaySound('dontstarve/creatures/werepig/attack')),
      FrameEvent(16, inst => {
        const { moonbase } = inst.sg.statemem;
        if (
          moonbase !== undefined &&
          moonbase.components.workable !== undefined &&
          moonbase.components.workable.CanBeWorked()
        ) {
          moonbase.components.workable.WorkedBy(inst, 1);
          SpawnPrefab('mining_fx', moonbase.getPosition());
          inst.SoundEmitter.PlaySound('dontstarve/impacts/impact_stone_wall_dull');
        }
      }),
    ],
    events: [
      Event('animqueueover', inst => {
        inst.components.combat.SetTarget(undefined);
        inst.sg.goToState(inst.random() < 0.3 ? 'howl' : 'idle');
      }),
    ],
  }),

  // Lua 288-326. prefabs/gargoyles.lua enters it as a gargoyle turns back into a moonpig; gargoyles are not ported.
  State<Inst, Name, Spec, 'reanimate'>({
    name: 'reanimate',
    tags: ['busy', 'noelectrocute', 'noknockback'],
    onenter: (inst, data) => {
      inst.sg.statemem.howled = data.anim === 'howl';
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(data.anim);
      inst.AnimState.Pause();
      if (data.frame !== undefined) {
        inst.AnimState.SetFrame(data.frame);
      } else if (data.time !== undefined) {
        inst.AnimState.SetTime(data.time);
      }
      inst.sg.statemem.dead = data.dead;
    },
    timeline: [TimeEvent<Inst, Name, Spec>(CONFIG.tuning.GARGOYLE_REANIMATE_DELAY, Resume)],
    events: [Event('animover', inst => inst.sg.goToState(inst.sg.statemem.howled ? 'idle' : 'howl'))],
    onexit: Resume,
  }),
];

CommonStates.AddSleepStates(states, {
  sleeptimeline: [FrameEvent(35, inst => inst.SoundEmitter.PlaySound('dontstarve/creatures/werepig/sleep'))],
});
CommonStates.AddFrozenStates(states);
CommonStates.AddElectrocuteStates(states);
CommonStates.AddKnockbackStates(states, undefined, { knockback: clips.smacked.name });

/** StateGraph("moonpig", states, events, "idle") */
export function MoonpigStateGraph(inst: Inst): MoonpigGraph {
  const sg = new StateGraphInstance<Inst, Name, Spec>(inst, states, []);
  // Lua 3-34
  for (const event of [
    Event('step', inst => onstep(inst)), // CommonHandlers.OnStep
    CommonHandlers.OnLocomote<Inst, Name, Spec>(true, false),
    CommonHandlers.OnSleep<Inst, Name, Spec>(),
    CommonHandlers.OnFreeze<Inst, Name, Spec>(),
    CommonHandlers.OnElectrocute<Inst, Name, Spec>(),
    CommonHandlers.OnKnockback<Inst, Name, Spec>(),
    CommonHandlers.OnAttack<Inst, Name, Spec>(),
    CommonHandlers.OnAttacked<Inst, Name, Spec>(),
    Event('death', inst => inst.sg.goToState('death', inst.sg.statemem.dead)),
    Event('giveuptarget', (inst, data) => ongiveuptarget(inst, data as { target?: unknown })),
    Event('newcombattarget', onnewcombattarget),
    Event('workmoonbase', (inst, data) => {
      if (
        data !== undefined &&
        data.moonbase !== undefined &&
        !(inst.components.health.IsDead() || inst.sg.hasStateTag('busy'))
      ) {
        inst.sg.goToState('workmoonbase', data.moonbase);
      }
    }),
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.goToState('idle');
  return sg;
}
