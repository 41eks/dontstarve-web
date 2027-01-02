import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { Vector3 } from 'three';
import { isValidInst, type CombatInst } from '../../componets/src/combat';
import { luaFunction } from '../../componets/src/luaTrace';
import type { BishopInstance as Inst } from '../../prefab/src/bishop';
import { sgTryClearBefriendable, sgTrySetBefriendable } from '../../prefab/src/clockwork_common';
import { BISHOP_CONFIG as CONFIG } from '../../prefab/src/generated/bishop.schema';
import { DiffAngle } from '../../prefab/src/simutil';
import { CommonHandlers, CommonStates, type FallMem } from './commonstates';
import { FRAMES, State, StateGraphInstance, TimeEvent, EventHandler, type StateDefinition } from './stategraph';

/**
 * stategraphs/SGbishop.lua. Not ported: ruinsrespawn (Lua 181-203), which only bishop_nightmare's ruinsrespawner enters;
 * CommonHandlers.OnHop with AddHopStates (no common hop states).
 */
export type BishopStateName =
  | 'idle'
  | 'taunt'
  | 'hit'
  | 'attack'
  | 'attack_shoot'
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
type Name = BishopStateName;

/** The graph's statemem and mem fields, and the data its states are entered with. */
interface BishopSpec {
  mem: {
    // sg.statemem
    keepsixfaced: boolean;
    doattack: CombatInst;
    target: CombatInst;
    tgtx: number;
    tgtz: number;
    tgtdir: number;
    trackingspeed: number;
    starttargeting: boolean;
    shoot: boolean;
    pos: Vector3;
    glowoff: boolean;
    keepbefriendable: boolean;
    // sg.statemem of commonstates.lua
    continuesleeping: boolean;
    exitingSleep: boolean;
    thawing: boolean;
    data: unknown;
    fx: unknown;
    not_interrupted: boolean;
    // sg.mem
    sixfaced: boolean;
    stunhits: number;
    // sg.mem of commonstates.lua
    sleeping: boolean;
    burn_on_electrocute: boolean;
    noelectrocute: boolean;
    nocorpse: boolean;
  } & Required<FallMem>;
  data: {
    idle: string | undefined;
    attack: CombatInst | undefined;
    attack_shoot: Vector3 | undefined;
  };
  action: import('./bufferedaction').BufferedAction;
}

export type BishopStateGraph = StateGraphInstance<Inst, Name, BishopSpec>;
type Callback = (inst: Inst) => void;
const { clips } = CONFIG;

/** FrameEvent(frame, fn), and the source's TimeEvent(frame * FRAMES, fn). */
const FrameEvent = (frame: number, fn: Callback) => TimeEvent<Inst, Name, BishopSpec>(frame * FRAMES, fn);
const Event = <E extends string>(name: E, fn: Parameters<typeof EventHandler<Inst, Name, E, BishopSpec>>[1]) =>
  EventHandler<Inst, Name, E, BishopSpec>(name, fn);

/** inst.SoundEmitter:PlaySound(inst.soundpath .. event). */
type BishopSound = 'idle' | 'voice' | 'hurt' | 'charge' | 'shoot' | 'land' | 'liedown' | 'death' | 'bounce' | 'sleep';
const sound =
  (event: BishopSound): Callback =>
  inst =>
    inst.SoundEmitter.PlaySound(`${inst.soundpath}${event}`);
/** inst.SoundEmitter:PlaySound(inst.effortsound). */
const effort: Callback = inst => inst.SoundEmitter.PlaySound(inst.effortsound);

/** EventHandler("animover", ...) going to `state` once AnimDone. */
const animover = (fn: Callback) =>
  Event('animover', inst => {
    if (inst.AnimState.AnimDone()) {
      fn(inst);
    }
  });
const toIdle = animover(inst => inst.sg.goToState('idle'));

/** idle's and taunt's animover: the next idle keeps the facings. */
const toIdleKeepingFacings = animover(inst => {
  inst.sg.statemem.keepsixfaced = true;
  inst.sg.goToState('idle');
});

const isValidTarget = (target: CombatInst | undefined): target is CombatInst =>
  target !== undefined && isValidInst(target);

// Lua 17-21
const ondoattack = luaFunction('SGbishop.doattack', (inst: Inst, data: { target?: CombatInst } | undefined): void => {
  if (!(inst.components.health.IsDead() || inst.sg.hasStateTag('busy'))) {
    inst.sg.goToState('attack', data?.target);
  }
});

// Lua 24-27
const MIN_TGT_RANGE = dstUnitsToWorld(3);
const MIN_TGT_RANGE_SQ = MIN_TGT_RANGE * MIN_TGT_RANGE;
const MAX_TGT_RANGE = dstUnitsToWorld(12);
const MAX_TGT_RANGE_SQ = MAX_TGT_RANGE * MAX_TGT_RANGE;
/** Lua 309-310: how far ahead an attack without a target aims. */
const NO_TARGET_RANGE = dstUnitsToWorld(6);

const DEGREES = Math.PI / 180;
const RADIANS = 180 / Math.PI;

type TargetingXZDir = [x1: number, z1: number, dir: number];

// Lua 29-54
const GetTargetingXZDir = luaFunction('GetTargetingXZDir', (inst: Inst, target: CombatInst): TargetingXZDir => {
  const { x, z } = inst.getPosition();
  let { x: x1, z: z1 } = target.getPosition();
  const dx = x1 - x;
  const dz = z1 - z;
  let dir: number;
  if (dx === 0 && dz === 0) {
    dir = inst.rotation;
    const theta = dir * DEGREES;
    x1 = x + MIN_TGT_RANGE * Math.cos(theta);
    z1 = z - MIN_TGT_RANGE * Math.sin(theta);
  } else {
    const dsq = dx * dx + dz * dz;
    if (dsq > MAX_TGT_RANGE_SQ) {
      const l = MAX_TGT_RANGE / Math.sqrt(dsq);
      x1 = x + dx * l;
      z1 = z + dz * l;
    } else if (dsq < MIN_TGT_RANGE_SQ) {
      const l = MIN_TGT_RANGE / Math.sqrt(dsq);
      x1 = x + dx * l;
      z1 = z + dz * l;
    }
    dir = Math.atan2(-dz, dx) * RADIANS;
  }
  return [x1, z1, dir];
});

// Lua 56-83
const LerpTargetingXZDir = luaFunction(
  'LerpTargetingXZDir',
  (
    inst: Inst,
    xa: number,
    za: number,
    dira: number,
    xb: number,
    zb: number,
    _dirb: number,
    k: number,
  ): TargetingXZDir => {
    const { x, z } = inst.getPosition();
    let x1 = xa * (1 - k) + xb * k;
    let z1 = za * (1 - k) + zb * k;
    const dx = x1 - x;
    const dz = z1 - z;
    let dir1: number;
    if (dx === 0 && dz === 0) {
      [x1, z1, dir1] = [xa, za, dira];
    } else {
      dir1 = Math.atan2(-dz, dx) * RADIANS;
      if (DiffAngle(dira, dir1) >= 90) {
        [x1, z1, dir1] = [xa, za, dira];
      } else {
        const dsq = dx * dx + dz * dz;
        if (dsq > MAX_TGT_RANGE_SQ) {
          const l = MAX_TGT_RANGE / Math.sqrt(dsq);
          x1 = x + dx * l;
          z1 = z + dz * l;
        } else if (dsq < MIN_TGT_RANGE_SQ) {
          const l = MIN_TGT_RANGE / Math.sqrt(dsq);
          x1 = x + dx * l;
          z1 = z + dz * l;
        }
      }
    }
    return [x1, z1, dir1];
  },
);

// Lua 85-94
const SetHeadGlow = luaFunction('SetHeadGlow', (inst: Inst, glow: boolean): void => {
  for (const [symbol, light] of Object.entries(CONFIG.headGlow)) {
    inst.AnimState.SetSymbolLightOverride(symbol, glow ? light : 0);
  }
});
/** FrameEvent(frame, ...) of attack_shoot's fading bulb. */
const bulbFrame = (frame: number, light: number) =>
  FrameEvent(frame, inst => inst.AnimState.SetSymbolLightOverride('bulb', light));

/** Lua 461-465 and 494-498: the stunned bishop can be interrupted, electrocuted and befriended. */
const stunned: Callback = inst => {
  inst.sg.removeStateTag('noelectrocute');
  inst.sg.addStateTag('caninterrupt');
  sgTrySetBefriendable(inst);
};
/** The stun states' animover, which keeps the befriendable tag into the next one. */
const toStun = (state: 'stun_loop' | 'stun_pst') =>
  animover(inst => {
    inst.sg.statemem.keepbefriendable = true;
    inst.sg.goToState(state);
  });
const countStun: Callback = inst => {
  inst.sg.mem.stunhits = (inst.sg.mem.stunhits ?? 0) + 1;
};

const states: StateDefinition<Inst, Name, BishopSpec>[] = [
  // Lua 98-136
  State<Inst, Name, BishopSpec, 'idle'>({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: (inst, playanim) => {
      inst.components.locomotor.StopMoving();
      if (playanim) {
        if (inst.sg.mem.sixfaced) {
          inst.sg.mem.sixfaced = false;
          inst.SetFourFaced();
        }
        inst.AnimState.PlayAnimation(playanim);
        inst.AnimState.PushAnimation(clips.idle_loop.name, true);
      } else {
        inst.AnimState.PlayAnimation(clips.idle_loop.name, true);
      }
    },
    timeline: [FrameEvent(1, sound('idle'))],
    events: [toIdleKeepingFacings],
    onexit: inst => {
      if (inst.sg.mem.sixfaced && !inst.sg.statemem.keepsixfaced) {
        inst.sg.mem.sixfaced = false;
        inst.SetFourFaced();
      }
    },
  }),

  // Lua 138-179
  State<Inst, Name, BishopSpec, 'taunt'>({
    name: 'taunt',
    tags: ['busy', 'caninterrupt', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      const target = inst.components.combat.target;
      if (isValidTarget(target)) {
        inst.ForceFacePoint(target.getPosition());
      }
      if (!inst.sg.mem.sixfaced) {
        inst.sg.mem.sixfaced = true;
        inst.SetSixFaced(); // best model for facing target with an unfaced anim
      }
      inst.AnimState.PlayAnimation(clips.taunt.name);
    },
    timeline: [FrameEvent(19, sound('voice')), FrameEvent(39, inst => inst.sg.removeStateTag('busy'))],
    events: [toIdleKeepingFacings],
    onexit: inst => {
      if (!inst.sg.statemem.keepsixfaced) {
        inst.sg.mem.sixfaced = false;
        inst.SetFourFaced();
      }
    },
  }),

  // Not ported (Lua 181-203): ruinsrespawn, which only bishop_nightmare's ruinsrespawner enters.

  // Lua 205-249
  State<Inst, Name, BishopSpec, 'hit'>({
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
      FrameEvent(8, inst => {
        const target = inst.sg.statemem.doattack;
        if (isValidTarget(target)) {
          inst.sg.goToState('attack', target);
          return;
        }
        inst.sg.removeStateTag('busy');
      }),
    ],
    events: [
      Event('doattack', (inst, data) => {
        const target = data?.target ?? inst.components.combat.target;
        if (inst.sg.hasStateTag('busy')) {
          inst.sg.statemem.doattack = target;
        } else if (isValidTarget(target)) {
          inst.sg.goToState('attack', target);
        }
        return true;
      }),
      toIdle,
    ],
  }),

  // Lua 286-382
  State<Inst, Name, BishopSpec, 'attack'>({
    name: 'attack',
    tags: ['attack', 'busy'],
    onenter: (inst, target) => {
      const { statemem } = inst.sg;
      inst.components.locomotor.StopMoving();

      if (inst.targetingfx) {
        inst.targetingfx.KillFx(inst.targetingfx);
        inst.targetingfx = undefined;
      }

      const { x, z } = inst.getPosition();
      target = target ?? inst.components.combat.target;
      if (isValidTarget(target)) {
        statemem.target = target;
        [statemem.tgtx, statemem.tgtz, statemem.tgtdir] = GetTargetingXZDir(inst, target);
        inst.setRotation(statemem.tgtdir);
        statemem.trackingspeed = 0.5;
      } else {
        statemem.tgtdir = inst.rotation;
        const theta = statemem.tgtdir * DEGREES;
        statemem.tgtx = x + NO_TARGET_RANGE * Math.cos(theta);
        statemem.tgtz = z - NO_TARGET_RANGE * Math.sin(theta);
      }

      inst.AnimState.PlayAnimation(clips.atk2_pre.name);
      inst.AnimState.PushAnimation(clips.atk2_loop.name, true);
      inst.components.combat.StartAttack();

      inst.sg.setTimeout(1);
    },
    onupdate: (inst, dt) => {
      const { statemem } = inst.sg;
      if (inst.IsAsleep()) {
        inst.sg.goToState('idle');
        return;
      } else if (dt > 0) {
        const { target } = statemem;
        if (target) {
          if (isValidTarget(target)) {
            const [x1, z1, dir1] = GetTargetingXZDir(inst, target);
            [statemem.tgtx, statemem.tgtz, statemem.tgtdir] = LerpTargetingXZDir(
              inst,
              statemem.tgtx!,
              statemem.tgtz!,
              statemem.tgtdir!,
              x1,
              z1,
              dir1,
              statemem.trackingspeed!,
            );
            inst.setRotation(statemem.tgtdir);
            if (statemem.trackingspeed! > 0.02) {
              statemem.trackingspeed = statemem.trackingspeed! - 0.02;
            } else {
              statemem.target = undefined;
              statemem.trackingspeed = undefined;
            }
          } else {
            statemem.target = undefined;
            statemem.trackingspeed = undefined;
          }
        }
      }

      const point = new Vector3(statemem.tgtx, 0, statemem.tgtz);
      if (statemem.starttargeting) {
        statemem.starttargeting = undefined;
        inst.targetingfx = inst.SpawnTargetingFx(point);
      }
      const { targetingfx } = inst;
      if (targetingfx) {
        targetingfx.setPosition(point.x, 0, point.z);
        targetingfx.setRotation(statemem.tgtdir!);
        targetingfx.SetDistFromBishop(targetingfx, Math.sqrt(inst.GetDistanceSqToPoint(point)));
      }
    },
    ontimeout: inst => {
      if (inst.targetingfx) {
        inst.targetingfx.KillFx(inst.targetingfx);
        inst.targetingfx = undefined;
      }
      inst.sg.statemem.shoot = true;
      inst.sg.goToState('attack_shoot', new Vector3(inst.sg.statemem.tgtx, 0, inst.sg.statemem.tgtz));
    },
    timeline: [
      FrameEvent(0, sound('charge')),
      FrameEvent(2, inst => SetHeadGlow(inst, true)),
      FrameEvent(6, inst => {
        inst.sg.statemem.starttargeting = true;
      }),
    ],
    onexit: inst => {
      if (inst.targetingfx) {
        inst.targetingfx.remove();
        inst.targetingfx = undefined;
      }
      if (!inst.sg.statemem.shoot) {
        SetHeadGlow(inst, false);
      }
    },
  }),

  // Lua 384-446
  State<Inst, Name, BishopSpec, 'attack_shoot'>({
    name: 'attack_shoot',
    tags: ['attack', 'busy'],
    onenter: (inst, pos) => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.atk2_pst.name);
      inst.AnimState.SetSymbolBloom('fx_glow');

      inst.sg.statemem.pos = pos;
    },
    timeline: [
      FrameEvent(0, sound('shoot')),
      FrameEvent(1, inst => {
        const { pos } = inst.sg.statemem;
        if (pos) {
          const fx = inst.SpawnChargeFx(pos);
          fx.SetupCaster(fx, inst);
          inst.StartShotFx(inst, pos);
        }
      }),
      FrameEvent(6, inst => {
        SetHeadGlow(inst, false);
        inst.AnimState.SetSymbolLightOverride('bulb', 0.32);
        inst.sg.statemem.glowoff = true;
        inst.showshot = false;
      }),
      bulbFrame(7, 0.31),
      bulbFrame(8, 0.3),
      bulbFrame(9, 0.28),
      bulbFrame(10, 0.24),
      bulbFrame(11, 0.16),
      FrameEvent(12, inst => {
        inst.sg.addStateTag('caninterrupt');
        inst.AnimState.SetSymbolLightOverride('bulb', 0);
      }),
      FrameEvent(14, inst => inst.sg.removeStateTag('busy')),
    ],
    events: [toIdle],
    onexit: inst => {
      if (!inst.sg.statemem.glowoff) {
        SetHeadGlow(inst, false);
      } else if (!inst.sg.hasStateTag('caninterrupt')) {
        inst.AnimState.SetSymbolLightOverride('bulb', 0);
      }
      inst.AnimState.ClearSymbolBloom('fx_glow');
      inst.showshot = false;
    },
  }),

  // Lua 448-479
  State<Inst, Name, BishopSpec, 'stun_pre'>({
    name: 'stun_pre',
    tags: ['stunned', 'busy', 'nosleep', 'noelectrocute'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.stun_pre.name);
      inst.sg.mem.stunhits = 0;
    },
    timeline: [FrameEvent(0, sound('land')), FrameEvent(6, stunned)],
    events: [toStun('stun_loop')],
    onexit: sgTryClearBefriendable,
  }),

  // Lua 481-512
  State<Inst, Name, BishopSpec, 'shock_to_stun'>({
    name: 'shock_to_stun',
    tags: ['stunned', 'busy', 'nosleep', 'noelectrocute'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.shock_to_stun.name);
      inst.sg.mem.stunhits = 0;
    },
    timeline: [FrameEvent(1, sound('land')), FrameEvent(7, stunned)],
    events: [toStun('stun_loop')],
    onexit: sgTryClearBefriendable,
  }),

  // Lua 514-546
  State<Inst, Name, BishopSpec, 'stun_loop'>({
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

  // Lua 548-584
  State<Inst, Name, BishopSpec, 'stun_hit'>({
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

  // Lua 586-631
  State<Inst, Name, BishopSpec, 'stun_pst'>({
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
      FrameEvent(6, sound('land')),
      FrameEvent(7, inst => inst.sg.removeStateTag('caninterrupt')),
      FrameEvent(14, inst => {
        inst.sg.removeStateTag('stunned');
        inst.sg.mem.stunhits = undefined;
        sgTryClearBefriendable(inst);
        effort(inst);
      }),
      FrameEvent(21, sound('land')),
      CommonHandlers.OnNoSleepFrameEvent<Inst, Name, BishopSpec>(25, inst => {
        inst.sg.removeStateTag('nosleep');
        inst.sg.addStateTag('caninterrupt');
      }),
      FrameEvent(30, inst => inst.sg.removeStateTag('busy')),
    ],
    events: [toIdle],
    onexit: sgTryClearBefriendable,
  }),
];

// Lua 634-655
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
        effort(inst);
        inst.components.locomotor.StopMoving();
      }),
    ],
  },
  undefined, // anims
  true, // softstop
  true, // delaystart
);

// Lua 657-682
CommonStates.AddSleepExStates(
  states,
  {
    starttimeline: [FrameEvent(11, sound('liedown')), FrameEvent(23, inst => inst.sg.removeStateTag('caninterrupt'))],
    sleeptimeline: [FrameEvent(18, sound('sleep'))],
    waketimeline: [
      CommonHandlers.OnNoSleepFrameEvent<Inst, Name, BishopSpec>(14, inst => {
        inst.sg.removeStateTag('nosleep');
        inst.sg.addStateTag('caninterrupt');
      }),
      FrameEvent(20, inst => inst.sg.removeStateTag('busy')),
    ],
  },
  { onsleep: inst => inst.sg.addStateTag('caninterrupt') },
);

// Lua 684-687
CommonStates.AddDeathState(states, [FrameEvent(0, sound('death'))]);

// Lua 689
CommonStates.AddFrozenStates(states);

// Lua 691-753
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
        inst.override_combat_fx_height = 'low';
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
        inst.override_combat_fx_height = undefined;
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

// Lua 755-756
CommonStates.AddSinkAndWashAshoreStates<Inst, Name, BishopSpec>(states);
CommonStates.AddVoidFallStates<Inst, Name, BishopSpec>(states);
// Not ported (Lua 757-781): AddHopStates.

/** StateGraph("bishop", states, events, "idle"), Lua 783. */
export function BishopStateGraph(inst: Inst): BishopStateGraph {
  const sg = new StateGraphInstance<Inst, Name, BishopSpec>(inst, states, []);
  // Lua 4-22. Not ported (Lua 6): OnHop.
  for (const event of [
    CommonHandlers.OnLocomote<Inst, Name, BishopSpec>(false, true),
    CommonHandlers.OnSleepEx<Inst, Name, BishopSpec>(),
    CommonHandlers.OnWakeEx<Inst, Name, BishopSpec>(),
    CommonHandlers.OnFreeze<Inst, Name, BishopSpec>(),
    CommonHandlers.OnElectrocute<Inst, Name, BishopSpec>(),
    CommonHandlers.OnAttacked<Inst, Name, BishopSpec>(undefined, Infinity), // hit delay only for projectiles
    CommonHandlers.OnDeath<Inst, Name, BishopSpec>(),
    CommonHandlers.OnSink<Inst, Name, BishopSpec>(),
    CommonHandlers.OnFallInVoid<Inst, Name, BishopSpec>(),
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.listenForEvent('doattack', ondoattack);
  sg.goToState('idle');
  return sg;
}
