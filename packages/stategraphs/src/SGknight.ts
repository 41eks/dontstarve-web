import { isValidInst, type CombatInst } from '../../componets/src/combat';
import { luaFunction } from '../../componets/src/luaTrace';
import { sgTryClearBefriendable, sgTrySetBefriendable } from '../../prefab/src/clockwork_common';
import { KNIGHT_CONFIG as CONFIG } from '../../prefab/src/generated/knight.schema';
import type { KnightInstance as Inst } from '../../prefab/src/knight';
import { CommonHandlers, CommonStates, type CommonStatesInst, type FallMem } from './commonstates';
import { FRAMES, State, StateGraphInstance, TimeEvent, EventHandler, type StateDefinition } from './stategraph';

/**
 * stategraphs/SGknight.lua. Not ported: the joust (the dojoust handler, AreDifferentPlatforms, should_collide and
 * DoJoustAoe, Lua 29-35 and 49-142, and the joust_pre, joust_loop, joust_pst and joust_collide states, Lua 328-628),
 * which only knight_yoth's canjoust starts; the despawn and spawned handlers and states (Lua 36-46 and 815-853), which
 * only shadow chess and pigelitefighter brains and yoth_knightmanager push; ruinsrespawn (Lua 216-238), which only
 * knight_nightmare's ruinsrespawner enters; CommonHandlers.OnHop with AddHopStates (no common hop states).
 */
export type KnightStateName =
  | 'idle'
  | 'taunt'
  | 'hit'
  | 'attack'
  | 'stun_pre'
  | 'shock_to_stun'
  | 'stun_loop'
  | 'stun_hit'
  | 'stun_pst'
  | 'walk_start'
  | 'walk'
  | 'walk_stop'
  | 'sleep'
  | 'sleeping'
  | 'wake'
  | 'death'
  | 'frozen'
  | 'thaw'
  | 'electrocute'
  | 'electrocute_pst';
type Name = KnightStateName;

/** The graph's statemem and mem fields, and the data its states are entered with. */
interface KnightSpec {
  mem: {
    // sg.statemem
    doattack: boolean;
    keepbefriendable: boolean;
    // sg.statemem of commonstates.lua
    continuesleeping: boolean;
    exitingSleep: boolean;
    thawing: boolean;
    data: unknown;
    fx: unknown;
    not_interrupted: boolean;
    // sg.mem
    stunhits: number;
    // sg.mem of commonstates.lua
    sleeping: boolean;
    burn_on_electrocute: boolean;
    noelectrocute: boolean;
    nocorpse: boolean;
  } & Required<FallMem>;
  data: {
    idle: string | undefined;
  };
  action: import('./bufferedaction').BufferedAction;
}

export type KnightStateGraph = StateGraphInstance<Inst, Name, KnightSpec>;
type Callback = (inst: Inst) => void;
const { clips } = CONFIG;

/** FrameEvent(frame, fn), and the source's TimeEvent(frame * FRAMES, fn). */
const FrameEvent = (frame: number, fn: Callback) => TimeEvent<Inst, Name, KnightSpec>(frame * FRAMES, fn);
const Event = <E extends string>(name: E, fn: Parameters<typeof EventHandler<Inst, Name, E, KnightSpec>>[1]) =>
  EventHandler<Inst, Name, E, KnightSpec>(name, fn);

/** inst.SoundEmitter:PlaySound("dontstarve/creatures/knight"..inst.kind.."/<event>"). */
type KnightSound =
  | 'idle'
  | 'voice'
  | 'pawground'
  | 'hurt'
  | 'attack'
  | 'land'
  | 'bounce'
  | 'liedown'
  | 'sleep'
  | 'death';
const sound =
  (event: KnightSound): Callback =>
  inst =>
    inst.SoundEmitter.PlaySound(`dontstarve/creatures/knight${inst.kind}/${event}`);

/** EventHandler("animover", ...) calling `fn` once AnimDone. */
const animover = (fn: Callback) =>
  Event('animover', inst => {
    if (inst.AnimState.AnimDone()) {
      fn(inst);
    }
  });
const toIdle = animover(inst => inst.sg.goToState('idle'));

// Lua 4-9
const hit_recovery_skip_cooldown_fn = luaFunction(
  'hit_recovery_skip_cooldown_fn',
  (inst: CommonStatesInst): boolean =>
    // no skipping when we're dodging (hit_recovery increased)
    inst.hit_recovery === undefined && inst.components.combat!.InCooldown() && inst.sg.hasStateTag('idle'),
);

const isValidTarget = (target: CombatInst | undefined): target is CombatInst =>
  target !== undefined && isValidInst(target);

// Lua 24-28
const ondoattack = luaFunction('SGknight.doattack', (inst: Inst): void => {
  if (!(inst.components.health.IsDead() || inst.sg.hasStateTag('busy'))) {
    inst.sg.goToState('attack');
  }
});

/** The stun states' animover, which keeps the befriendable tag into the next one. */
const toStun = (state: 'stun_loop' | 'stun_pst') =>
  animover(inst => {
    inst.sg.statemem.keepbefriendable = true;
    inst.sg.goToState(state);
  });
/** stun_pre and shock_to_stun's frame that lets the stunned knight be interrupted, electrocuted and befriended. */
const stunned: Callback = inst => {
  inst.sg.removeStateTag('noelectrocute');
  inst.sg.addStateTag('caninterrupt');
  sgTrySetBefriendable(inst);
};
const countStun: Callback = inst => {
  inst.sg.mem.stunhits = inst.sg.mem.stunhits! + 1;
};

const states: StateDefinition<Inst, Name, KnightSpec>[] = [
  // Lua 146-173
  State<Inst, Name, KnightSpec, 'idle'>({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: (inst, playanim) => {
      inst.components.locomotor.StopMoving();
      if (playanim) {
        inst.AnimState.PlayAnimation(playanim);
        // PushAnimation's loop defaults to the engine's, which loops.
        inst.AnimState.PushAnimation(clips.idle_loop.name, true);
      } else {
        inst.AnimState.PlayAnimation(clips.idle_loop.name, true);
      }
    },
    timeline: [FrameEvent(21, sound('idle'))],
    events: [toIdle],
  }),

  // Lua 175-214
  State<Inst, Name, KnightSpec, 'taunt'>({
    name: 'taunt',
    tags: ['busy'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      const target = inst.components.combat.target;
      if (isValidTarget(target)) {
        inst.ForceFacePoint(target.getPosition());
      }
      inst.SetSixFaced(); // best model for facing target with an unfaced anim
      inst.AnimState.PlayAnimation(clips.taunt.name);
      sound('voice')(inst);
    },
    timeline: [
      FrameEvent(10, sound('pawground')),
      FrameEvent(28, sound('pawground')),
      FrameEvent(30, inst => inst.sg.addStateTag('caninterrupt')),
      FrameEvent(48, inst => inst.sg.removeStateTag('busy')),
    ],
    events: [toIdle],
    onexit: inst => {
      inst.SetFourFaced();
    },
  }),

  // Not ported (Lua 216-238): ruinsrespawn, which only knight_nightmare's ruinsrespawner enters.

  // Lua 240-295
  State<Inst, Name, KnightSpec, 'hit'>({
    name: 'hit',
    tags: ['hit', 'busy'],
    onenter: inst => {
      if (inst.sg.lasttags?.has('stunned')) {
        inst.sg.goToState('stun_hit');
        return;
      }
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.hit.name);
      CommonHandlers.UpdateHitRecoveryDelay(inst);
    },
    timeline: [
      FrameEvent(0, sound('hurt')),
      FrameEvent(11, inst => {
        if (inst.sg.statemem.doattack) {
          inst.sg.goToState('attack');
          return;
        }
        // Not ported (Lua 261-263): the buffered joust, which only knight_yoth's dojoust buffers.
        inst.sg.removeStateTag('busy');
      }),
    ],
    events: [
      Event('doattack', inst => {
        if (!inst.sg.hasStateTag('busy')) {
          inst.sg.goToState('attack');
        } else {
          inst.sg.statemem.doattack = true;
        }
        return true;
      }),
      // Not ported (Lua 279-288): the dojoust handler, which only knight_yoth's TryJoust pushes.
      toIdle,
    ],
  }),

  // Lua 297-326
  State<Inst, Name, KnightSpec, 'attack'>({
    name: 'attack',
    tags: ['attack', 'busy'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.atk.name);
      inst.components.combat.StartAttack();
    },
    timeline: [
      FrameEvent(14, inst => {
        sound('attack')(inst);
        inst.components.combat.DoAttack();
      }),
      FrameEvent(28, inst => inst.sg.removeStateTag('busy')),
    ],
    events: [toIdle],
  }),

  // Not ported (Lua 328-628): joust_pre, joust_loop, joust_pst and joust_collide, which only knight_yoth's dojoust enters.

  // Lua 630-661
  State<Inst, Name, KnightSpec, 'stun_pre'>({
    name: 'stun_pre',
    tags: ['stunned', 'busy', 'nosleep', 'noelectrocute'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.stun_pre.name);
      inst.sg.mem.stunhits = 0;
    },
    timeline: [FrameEvent(1, sound('land')), FrameEvent(6, stunned)],
    events: [toStun('stun_loop')],
    onexit: sgTryClearBefriendable,
  }),

  // Lua 663-694
  State<Inst, Name, KnightSpec, 'shock_to_stun'>({
    name: 'shock_to_stun',
    tags: ['stunned', 'busy', 'nosleep', 'noelectrocute'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.shock_to_stun.name);
      inst.sg.mem.stunhits = 0;
    },
    timeline: [FrameEvent(2, sound('land')), FrameEvent(7, stunned)],
    events: [toStun('stun_loop')],
    onexit: sgTryClearBefriendable,
  }),

  // Lua 696-728
  State<Inst, Name, KnightSpec, 'stun_loop'>({
    name: 'stun_loop',
    tags: ['stunned', 'busy', 'caninterrupt', 'nosleep'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.stun_loop.name);
      sgTrySetBefriendable(inst);
    },
    timeline: [FrameEvent(0, sound('liedown')), FrameEvent(12, countStun), FrameEvent(24, countStun)],
    events: [toStun('stun_pst')],
    onexit: sgTryClearBefriendable,
  }),

  // Lua 730-766
  State<Inst, Name, KnightSpec, 'stun_hit'>({
    name: 'stun_hit',
    tags: ['stunned', 'busy', 'hit', 'nosleep'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.stun_hit.name);
      sgTrySetBefriendable(inst);
      countStun(inst);
      CommonHandlers.UpdateHitRecoveryDelay(inst);
    },
    timeline: [
      FrameEvent(0, sound('hurt')),
      FrameEvent(6, inst => {
        if (inst.sg.mem.stunhits! >= 4) {
          inst.sg.statemem.keepbefriendable = true;
          inst.sg.goToState('stun_pst');
          return;
        }
        inst.sg.addStateTag('caninterrupt');
      }),
    ],
    events: [toStun('stun_loop')],
    onexit: sgTryClearBefriendable,
  }),

  // Lua 768-813
  State<Inst, Name, KnightSpec, 'stun_pst'>({
    name: 'stun_pst',
    tags: ['stunned', 'busy', 'nosleep'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.stun_pst.name);
      if (inst.sg.mem.stunhits! < 4) {
        inst.sg.addStateTag('caninterrupt');
      }
      sgTrySetBefriendable(inst);
    },
    timeline: [
      FrameEvent(10, inst => {
        inst.sg.removeStateTag('caninterrupt');
        sound('idle')(inst);
      }),
      FrameEvent(12, sound('land')),
      FrameEvent(14, inst => {
        inst.sg.removeStateTag('stunned');
        inst.sg.mem.stunhits = undefined;
        sgTryClearBefriendable(inst);
      }),
      FrameEvent(18, sound('land')),
      CommonHandlers.OnNoSleepFrameEvent<Inst, Name, KnightSpec>(25, inst => {
        inst.sg.removeStateTag('nosleep');
        inst.sg.addStateTag('caninterrupt');
      }),
      FrameEvent(30, inst => inst.sg.removeStateTag('busy')),
    ],
    events: [toIdle],
    onexit: sgTryClearBefriendable,
  }),

  // Not ported (Lua 815-853): despawn and spawned.
];

// Lua 856-876
CommonStates.AddWalkStates(
  states,
  {
    walktimeline: [
      FrameEvent(0, inst => inst.components.locomotor.StopMoving()),
      FrameEvent(7, inst => {
        sound('bounce')(inst);
        inst.components.locomotor.WalkForward();
      }),
      FrameEvent(19, inst => {
        sound('land')(inst);
        inst.components.locomotor.StopMoving();
      }),
    ],
  },
  undefined, // anims
  true, // softstop
  true, // delaystart
);

// Lua 878-903
CommonStates.AddSleepExStates(
  states,
  {
    starttimeline: [FrameEvent(8, inst => inst.sg.removeStateTag('caninterrupt')), FrameEvent(11, sound('liedown'))],
    sleeptimeline: [FrameEvent(18, sound('sleep'))],
    waketimeline: [
      CommonHandlers.OnNoSleepFrameEvent<Inst, Name, KnightSpec>(15, inst => {
        inst.sg.removeStateTag('nosleep');
        inst.sg.addStateTag('caninterrupt');
      }),
      FrameEvent(21, inst => inst.sg.removeStateTag('busy')),
    ],
  },
  { onsleep: inst => inst.sg.addStateTag('caninterrupt') },
);

// Lua 905-908
CommonStates.AddDeathState(states, [FrameEvent(0, sound('death'))]);

// Lua 910
CommonStates.AddFrozenStates(states);

// Lua 912-974
CommonStates.AddElectrocuteStates(
  states,
  {
    loop: [FrameEvent(0, sound('hurt'))],
    pst: [FrameEvent(1, sound('land'))],
  },
  {
    loop: inst => {
      if (inst.sg.lasttags?.has('stunned')) {
        inst.sg.addStateTag('stunned');
        inst.override_combat_fx_height = undefined;
        return clips.stun_shock_loop.name;
      }
      return undefined;
    },
    pst: inst => {
      if (inst.sg.lasttags?.has('stunned')) {
        inst.sg.addStateTag('stunned');
        return clips.stun_shock_pst.name;
      }
      return undefined;
    },
  },
  {
    loop_onenter: inst => {
      if (inst.sg.hasStateTag('stunned')) {
        sgTrySetBefriendable(inst);

        // V2C: can change this back since fx is already spawned at this point
        inst.override_combat_fx_height = CONFIG.combatFxHeight;
      }
    },
    loop_onexit: inst => {
      if (inst.sg.hasStateTag('stunned') && !inst.sg.statemem.not_interrupted) {
        sgTryClearBefriendable(inst);
      }
    },
    pst_onenter: inst => {
      if (inst.sg.hasStateTag('stunned')) {
        sgTrySetBefriendable(inst);
      } else {
        inst.sg.goToState('shock_to_stun');
      }
    },
    pst_onexit: inst => {
      if (inst.sg.hasStateTag('stunned')) {
        sgTryClearBefriendable(inst);
      }
    },
    onanimover: inst => {
      if (inst.AnimState.AnimDone()) {
        if (inst.sg.hasStateTag('stunned')) {
          inst.sg.statemem.keepbefriendable = true;
          inst.sg.goToState('stun_loop');
        } else {
          inst.sg.goToState('idle');
        }
      }
    },
  },
);

// Lua 977-978
CommonStates.AddSinkAndWashAshoreStates<Inst, Name, KnightSpec>(states);
CommonStates.AddVoidFallStates<Inst, Name, KnightSpec>(states);
// Not ported (Lua 979-1001): AddHopStates.

/** StateGraph("knight", states, events, "idle"), Lua 1002. */
export function KnightStateGraph(inst: Inst): KnightStateGraph {
  const sg = new StateGraphInstance<Inst, Name, KnightSpec>(inst, states, []);
  // Lua 11-47. Not ported (Lua 13): OnHop; nor the dojoust, despawn and spawned
  // handlers (Lua 29-46).
  for (const event of [
    CommonHandlers.OnLocomote<Inst, Name, KnightSpec>(false, true),
    CommonHandlers.OnSleepEx<Inst, Name, KnightSpec>(),
    CommonHandlers.OnWakeEx<Inst, Name, KnightSpec>(),
    CommonHandlers.OnFreeze<Inst, Name, KnightSpec>(),
    CommonHandlers.OnElectrocute<Inst, Name, KnightSpec>(),
    CommonHandlers.OnAttacked<Inst, Name, KnightSpec>(undefined, undefined, hit_recovery_skip_cooldown_fn),
    CommonHandlers.OnDeath<Inst, Name, KnightSpec>(),
    CommonHandlers.OnSink<Inst, Name, KnightSpec>(),
    CommonHandlers.OnFallInVoid<Inst, Name, KnightSpec>(),
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.listenForEvent('doattack', ondoattack);
  sg.goToState('idle');
  return sg;
}
