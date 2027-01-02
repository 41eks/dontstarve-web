import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { isValidInst, type CombatInst } from '../../componets/src/combat';
import { GetTime } from '../../componets/src/gameTimeScheduler';
import { luaFunction } from '../../componets/src/luaTrace';
import { FindAOETargetsAtXZ, sgTryClearBefriendable, sgTrySetBefriendable } from '../../prefab/src/clockwork_common';
import { ROOK_CONFIG as CONFIG } from '../../prefab/src/generated/rook.schema';
import type { RookInstance as Inst } from '../../prefab/src/rook';
import { DiffAngle } from '../../prefab/src/simutil';
import { CommonHandlers, CommonStates, type FallMem } from './commonstates';
import { FRAMES, State, StateGraphInstance, TimeEvent, EventHandler, type StateDefinition } from './stategraph';

/**
 * stategraphs/SGrook.lua. Not ported: ruinsrespawn (Lua 435-458), which only rook_nightmare's ruinsrespawner enters;
 * CommonHandlers.OnHop with AddHopStates (no common hop states).
 */
export type RookStateName =
  | 'idle'
  | 'run_start'
  | 'run'
  | 'run_stop'
  | 'taunt'
  | 'runningattack'
  | 'hit'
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
type Name = RookStateName;

/** The graph's statemem and mem fields, and the data its states are entered with. */
interface RookSpec {
  mem: {
    // sg.statemem
    quickattack: boolean;
    hittarget: boolean;
    running: boolean;
    speed: number;
    nextstate: Name;
    doattack: CombatInst;
    keepbefriendable: boolean;
    // sg.statemem of commonstates.lua
    continuesleeping: boolean;
    exitingSleep: boolean;
    thawing: boolean;
    data: unknown;
    fx: unknown;
    not_interrupted: boolean;
    // sg.mem
    runcancels: number;
    lastrunhit: number;
    stunhits: number;
    // sg.mem of commonstates.lua
    sleeping: boolean;
    burn_on_electrocute: boolean;
    noelectrocute: boolean;
    nocorpse: boolean;
  } & Required<FallMem>;
  data: {
    idle: string | undefined;
    run: boolean | undefined;
    run_stop: Name | undefined;
  };
  action: import('./bufferedaction').BufferedAction;
}

export type RookStateGraph = StateGraphInstance<Inst, Name, RookSpec>;
type Callback = (inst: Inst) => void;
const { clips } = CONFIG;

/** FrameEvent(frame, fn), and the source's TimeEvent(frame * FRAMES, fn). */
const FrameEvent = (frame: number, fn: Callback) => TimeEvent<Inst, Name, RookSpec>(frame * FRAMES, fn);
const Event = <E extends string>(name: E, fn: Parameters<typeof EventHandler<Inst, Name, E, RookSpec>>[1]) =>
  EventHandler<Inst, Name, E, RookSpec>(name, fn);

/** inst.SoundEmitter:PlaySound(inst.soundpath .. event). */
type RookSound = 'idle' | 'pawground' | 'explo' | 'voice' | 'bounce' | 'land' | 'hurt' | 'liedown' | 'sleep';
const sound =
  (event: RookSound): Callback =>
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

// Lua 4-6
const CanQuickStartRun = luaFunction(
  'CanQuickStartRun',
  (inst: Inst): boolean => (inst.sg.mem.lastrunhit ?? 0) + inst.components.combat.min_attack_period < GetTime(),
);

// Lua 8
const MAX_RUN_CANCELS = 3;

const isValidTarget = (target: CombatInst | undefined): target is CombatInst =>
  target !== undefined && isValidInst(target);

// Lua 22-34
const ondoattack = luaFunction('SGrook.doattack', (inst: Inst, data: { target?: CombatInst } | undefined): void => {
  if (!(inst.components.health.IsDead() || inst.sg.hasStateTag('busy'))) {
    if (inst.sg.hasStateTag('running')) {
      inst.sg.goToState('runningattack');
    } else {
      const target = data?.target ?? inst.components.combat.target;
      if (isValidTarget(target)) {
        inst.ForceFacePoint(target.getPosition());
        inst.sg.goToState('run', true);
      }
    }
  }
});

// Lua 36-85
const onlocomote = luaFunction('SGrook.locomote', (inst: Inst, data: { dir?: number } | undefined): void => {
  if (inst.sg.hasAnyStateTag('runningattack', 'busy')) {
    return;
  }

  const is_moving = inst.sg.hasStateTag('moving');
  const is_running = inst.sg.hasAnyStateTag('running', 'runningattack');

  const should_move = inst.components.locomotor.WantsToMoveForward();
  const should_run = inst.components.locomotor.WantsToRun();

  if (!should_move) {
    if (is_moving) {
      // stopping
      if (is_running) {
        inst.sg.goToState('run_stop');
      } else {
        inst.sg.goToState('walk_stop');
      }
    }
  } else if (!is_moving) {
    // starting
    if (!should_run) {
      inst.sg.goToState('walk_start');
    } else if ((inst.sg.mem.runcancels ?? 0) >= MAX_RUN_CANCELS && CanQuickStartRun(inst)) {
      inst.sg.goToState('run');
    } else {
      inst.sg.goToState('run_start');
    }
  } else if (!is_running) {
    if (should_run) {
      // changing from walk to run
      inst.sg.goToState('run_start');
    }
  } else if (!should_run) {
    // changing from run to walk
    inst.sg.goToState('run_stop', 'walk_start');
  } else if (data?.dir !== undefined && DiffAngle(inst.rotation, data.dir) > 90) {
    if (!inst.hasTag('ChaseAndRam')) {
      // hard turn while running away
      inst.sg.goToState('run_stop');
    } else if (inst.components.combat.target !== undefined) {
      // range 10 -> 20
      const near = dstUnitsToWorld(10) ** 2,
        far = dstUnitsToWorld(20) ** 2;
      let dsq = inst.getPosition().distanceToSquared(inst.components.combat.target.getPosition());
      if (dsq > near) {
        dsq = (dsq - near) / (far - near);
        if (dsq >= 1 || inst.random() < dsq * dsq) {
          // hard turn back to chase target
          inst.sg.goToState('run_stop');
        }
      }
    }
  }
});

// Lua 88-90. CameraShake:Update reads a field nobody sets, so every shake type plays the full pattern.
const DoShake = luaFunction('DoShake', (inst: Inst): void => {
  inst.shakeCamera?.(inst.getPosition(), 0.3, 0.02, 0.05, dstUnitsToWorld(40));
});

// Lua 92-128
const DoRamAOE = luaFunction('DoRamAOE', (inst: Inst): [hitany: boolean, hittarget: boolean] => {
  const { combat } = inst.components;
  const { x, y, z } = inst.getPosition();
  const position = inst.getPosition().clone().set(x, y, z);
  const rot = inst.rotation;
  const range = combat.GetHitRange();
  let hitany = false;
  let hittarget = false;
  const t = GetTime();

  combat.ignorehitrange = true;
  FindAOETargetsAtXZ(inst, position, range + dstUnitsToWorld(3), guy => {
    if ((inst.recentlycharged.get(guy) ?? -Infinity) + 3 > t) {
      return;
    }
    const range1 = range + guy.getPhysicsRadius(0);
    const { x: x1, z: z1 } = guy.getPosition();
    const dx = x1 - x;
    const dz = z1 - z;
    if (
      (dx === 0 && dz === 0) ||
      (dx * dx + dz * dz < range1 * range1 && DiffAngle(rot, (Math.atan2(-dz, dx) * 180) / Math.PI) < 75) // hit in front only
    ) {
      if (!guy.hasTag('smashable')) {
        inst.recentlycharged.set(guy, t);
        hitany = true;
        hittarget = hittarget || combat.TargetIs(guy);
        combat.DoAttack(guy);
      } else if (guy.components.health) {
        guy.components.health.Kill();
      }
    }
  });
  combat.ignorehitrange = false;

  return [hitany, hittarget];
});

/** Lua 236-241 and 250-255: the charge's hits while it runs. */
const ramWhileRunning: Callback = inst => {
  const [hitany, hittarget] = DoRamAOE(inst);
  if (hitany) {
    inst.sg.statemem.hittarget = hittarget;
    inst.sg.mem.lastrunhit = GetTime(); // track hits since combat does not go on cooldown here
    sound('explo')(inst);
  }
};

/** Lua 526-530 and 560-564: the stunned rook can be interrupted, electrocuted and befriended. */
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

const states: StateDefinition<Inst, Name, RookSpec>[] = [
  // Lua 132-158
  State<Inst, Name, RookSpec, 'idle'>({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: (inst, playanim) => {
      inst.components.locomotor.StopMoving();
      if (playanim) {
        inst.AnimState.PlayAnimation(playanim);
        inst.AnimState.PushAnimation(clips.idle.name, true);
      } else {
        inst.AnimState.PlayAnimation(clips.idle.name, true);
      }
    },
    timeline: [FrameEvent(21, sound('idle'))],
    events: [toIdle],
  }),

  // Lua 160-200
  State<Inst, Name, RookSpec, 'run_start'>({
    name: 'run_start',
    tags: ['moving', 'running', 'busy', 'atk_pre', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      sound('pawground')(inst);
      inst.AnimState.PlayAnimation(clips.atk_pre.name);
      inst.AnimState.PushAnimation(clips.paw_loop.name, true);
      inst.sg.setTimeout(1);
      if ((inst.sg.mem.runcancels ?? 0) < MAX_RUN_CANCELS) {
        inst.sg.addStateTag('caninterrupt');
      }

      inst.components.locomotor.SetAllowPlatformHopping(false);
    },
    ontimeout: inst => {
      inst.sg.goToState('run');
    },
    timeline: [
      FrameEvent(1, effort),
      FrameEvent(12, sound('pawground')),
      FrameEvent(15, inst => inst.sg.removeStateTag('canrotate')),
      FrameEvent(20, effort),
      FrameEvent(30, sound('pawground')),
      FrameEvent(35, effort),
    ],
    onexit: inst => {
      inst.components.locomotor.SetAllowPlatformHopping(true);
    },
  }),

  // Lua 202-287
  State<Inst, Name, RookSpec, 'run'>({
    name: 'run',
    tags: ['moving', 'running'],
    onenter: (inst, quickattack) => {
      inst.components.locomotor.SetAllowPlatformHopping(false);
      inst.components.locomotor.pusheventwithdirection = true;
      inst.components.locomotor.RunForward();

      if (!inst.AnimState.IsCurrentAnimation(clips.atk.name)) {
        inst.AnimState.PlayAnimation(clips.atk.name, true);
      }
      inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());

      inst.sg.statemem.quickattack = quickattack;

      if (!inst.sg.InNewState()) {
        // looped
        inst.sg.mem.runcancels = undefined;
      } else {
        inst.SoundEmitter.PlaySound(`${inst.soundpath}charge_LP`, 'charge');
        inst.sg.addStateTag('busy');
        if ((inst.sg.mem.runcancels ?? 0) < MAX_RUN_CANCELS) {
          inst.sg.addStateTag('caninterrupt');
        }
        inst.recentlycharged.clear();
        inst.PushEvent('attackstart');
      }

      if (inst.sg.lasttags?.has('running')) {
        inst.sg.addStateTag('running_collides');
        ramWhileRunning(inst);
      }
    },
    onupdate: (inst, dt) => {
      if (inst.IsAsleep()) {
        inst.sg.goToState('idle');
      } else if (dt > 0 && inst.sg.hasStateTag('running_collides')) {
        ramWhileRunning(inst);
      }
    },
    timeline: [
      FrameEvent(5, inst => {
        effort(inst);
        inst.SpawnGroundFx(inst);
      }),
    ],
    ontimeout: inst => {
      if (inst.sg.statemem.quickattack) {
        inst.sg.goToState('runningattack');
        return;
      }
      inst.sg.statemem.running = true;
      inst.sg.goToState('run');
    },
    onexit: inst => {
      if (!inst.sg.statemem.running) {
        if (inst.sg.statemem.hittarget) {
          inst.components.combat.RestartCooldown();
        }
        inst.components.locomotor.SetAllowPlatformHopping(true);
        inst.components.locomotor.pusheventwithdirection = false;
        inst.SoundEmitter.KillSound('charge');
      }
    },
  }),

  // Lua 289-344
  State<Inst, Name, RookSpec, 'run_stop'>({
    name: 'run_stop',
    tags: ['busy', 'jumping', 'caninterrupt'],
    onenter: (inst, nextstate) => {
      inst.components.locomotor.SetAllowPlatformHopping(false);
      inst.sg.mem.runcancels = undefined;
      inst.AnimState.PlayAnimation(clips.atk_skid.name);
      effort(inst);
      inst.components.locomotor.Stop();
      const speed = inst.components.locomotor.GetRunSpeed();
      inst.sg.statemem.speed = speed;
      inst.physics.SetMotorVelOverride(speed * 0.8, 0, 0);
      inst.sg.statemem.nextstate = nextstate;
    },
    timeline: [
      FrameEvent(2, inst => inst.SpawnGroundFx(inst)),
      FrameEvent(2, inst => inst.physics.SetMotorVelOverride(inst.sg.statemem.speed! * 0.4, 0, 0)),
      FrameEvent(4, inst => inst.physics.SetMotorVelOverride(inst.sg.statemem.speed! * 0.2, 0, 0)),
      FrameEvent(6, inst => inst.physics.SetMotorVelOverride(inst.sg.statemem.speed! * 0.1, 0, 0)),
      FrameEvent(8, inst => {
        inst.physics.ClearMotorVelOverride();
        inst.physics.Stop();
        inst.sg.statemem.speed = undefined;
        inst.sg.removeStateTag('jumping');
        inst.components.locomotor.SetAllowPlatformHopping(true);
      }),
      FrameEvent(12, inst => {
        if (inst.sg.statemem.nextstate) {
          inst.sg.goToState(inst.sg.statemem.nextstate);
          return;
        }
        inst.sg.removeStateTag('busy');
        inst.sg.addStateTag('idle');
        inst.sg.addStateTag('canrotate');
      }),
    ],
    events: [toIdle],
    onexit: inst => {
      if (inst.sg.statemem.speed) {
        inst.components.locomotor.SetAllowPlatformHopping(true);
        inst.physics.ClearMotorVelOverride();
        inst.physics.Stop();
      }
    },
  }),

  // Lua 346-382
  State<Inst, Name, RookSpec, 'taunt'>({
    name: 'taunt',
    tags: ['busy'],
    onenter: inst => {
      if (inst.sg.lasttags?.has('running')) {
        inst.sg.goToState('run_stop', 'taunt');
        return;
      }
      inst.components.locomotor.StopMoving();
      const target = inst.components.combat.target;
      if (isValidTarget(target)) {
        inst.ForceFacePoint(target.getPosition());
      }
      inst.AnimState.PlayAnimation(clips.taunt.name);
      sound('voice')(inst);
    },
    timeline: [
      FrameEvent(10, sound('voice')),
      FrameEvent(15, effort),
      FrameEvent(27, sound('voice')),
      FrameEvent(32, inst => inst.sg.addStateTag('caninterrupt')),
    ],
    events: [toIdle],
  }),

  // Lua 384-433
  State<Inst, Name, RookSpec, 'runningattack'>({
    name: 'runningattack',
    tags: ['runningattack', 'busy'],
    onenter: inst => {
      const { combat, locomotor } = inst.components;
      inst.sg.mem.runcancels = undefined;
      locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.atk_collide.name);

      const forcefacing = combat.forcefacing;
      combat.forcefacing = false;
      combat.StartAttack();
      combat.forcefacing = forcefacing;

      let [hit] = DoRamAOE(inst);
      if (hit) {
        sound('explo')(inst);
      } else {
        const t = GetTime() - 6 * FRAMES;
        for (const v of inst.recentlycharged.values()) {
          if (v >= t) {
            hit = true;
            break;
          }
        }
        if (!hit) {
          inst.sg.goToState('run_stop');
          return;
        }
      }
      if (inst.sg.stateName === 'runningattack') {
        effort(inst);
      }
    },
    timeline: [FrameEvent(12, inst => inst.sg.addStateTag('caninterrupt'))],
    events: [toIdle],
  }),

  // Not ported (Lua 435-458): ruinsrespawn, which only rook_nightmare's ruinsrespawner enters.

  // Lua 460-510
  State<Inst, Name, RookSpec, 'hit'>({
    name: 'hit',
    tags: ['hit', 'busy'],
    onenter: inst => {
      if (inst.sg.lasttags?.has('stunned')) {
        inst.sg.goToState('stun_hit');
        return;
      }
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.hit.name);
      if (inst.sg.lasttags?.has('running')) {
        inst.sg.mem.runcancels = (inst.sg.mem.runcancels ?? 0) + 1;
      }
      CommonHandlers.UpdateHitRecoveryDelay(inst);
    },
    timeline: [
      FrameEvent(0, sound('hurt')),
      FrameEvent(7, inst => {
        const target = inst.sg.statemem.doattack;
        if (isValidTarget(target) && CanQuickStartRun(inst)) {
          inst.ForceFacePoint(target.getPosition());
          inst.sg.goToState('run', true);
          return;
        }
        inst.sg.removeStateTag('busy');
        inst.sg.addStateTag('canrotate');
      }),
    ],
    events: [
      Event('doattack', (inst, data) => {
        const target = data?.target ?? inst.components.combat.target;
        if (inst.sg.hasStateTag('busy')) {
          inst.sg.statemem.doattack = target;
        } else if (isValidTarget(target) && CanQuickStartRun(inst)) {
          inst.ForceFacePoint(target.getPosition());
          inst.sg.goToState('run', true);
        }
        return true;
      }),
      toIdle,
    ],
  }),

  // Lua 512-544
  State<Inst, Name, RookSpec, 'stun_pre'>({
    name: 'stun_pre',
    tags: ['stunned', 'busy', 'nosleep', 'noelectrocute'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.stun_pre.name);
      inst.sg.mem.stunhits = 0;
    },
    timeline: [FrameEvent(9, sound('land')), FrameEvent(10, DoShake), FrameEvent(12, stunned)],
    events: [toStun('stun_loop')],
    onexit: sgTryClearBefriendable,
  }),

  // Lua 546-578
  State<Inst, Name, RookSpec, 'shock_to_stun'>({
    name: 'shock_to_stun',
    tags: ['stunned', 'busy', 'nosleep', 'noelectrocute'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.shock_to_stun.name);
      inst.sg.mem.stunhits = 0;
    },
    timeline: [FrameEvent(2, sound('land')), FrameEvent(2, DoShake), FrameEvent(7, stunned)],
    events: [toStun('stun_loop')],
    onexit: sgTryClearBefriendable,
  }),

  // Lua 580-612
  State<Inst, Name, RookSpec, 'stun_loop'>({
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

  // Lua 614-650
  State<Inst, Name, RookSpec, 'stun_hit'>({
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
      FrameEvent(7, inst => {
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

  // Lua 652-698
  State<Inst, Name, RookSpec, 'stun_pst'>({
    name: 'stun_pst',
    tags: ['stunned', 'busy', 'nosleep'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.stun_pst.name);
      inst.AnimState.SetFrame(35);
      if (inst.sg.mem.stunhits! < 4) {
        inst.sg.addStateTag('caninterrupt');
      }
      sgTrySetBefriendable(inst);
    },
    timeline: [
      FrameEvent(3, inst => inst.sg.removeStateTag('caninterrupt')),
      FrameEvent(4, effort),
      FrameEvent(9, inst => {
        inst.sg.removeStateTag('stunned');
        inst.sg.mem.stunhits = undefined;
        sgTryClearBefriendable(inst);
      }),
      FrameEvent(24, effort),
      CommonHandlers.OnNoSleepFrameEvent<Inst, Name, RookSpec>(25, inst => {
        inst.sg.removeStateTag('nosleep');
        inst.sg.addStateTag('caninterrupt');
      }),
      FrameEvent(30, inst => inst.sg.removeStateTag('busy')),
    ],
    events: [toIdle],
    onexit: sgTryClearBefriendable,
  }),
];

// Lua 700-722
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
        effort(inst);
        sound('land')(inst);
        DoShake(inst);
        inst.components.locomotor.StopMoving();
      }),
    ],
  },
  undefined, // anims
  true, // softstop
  true, // delaystart
);

// Lua 724-751
CommonStates.AddSleepExStates(
  states,
  {
    starttimeline: [
      FrameEvent(11, inst => {
        sound('liedown')(inst);
        inst.sg.removeStateTag('caninterrupt');
      }),
    ],
    sleeptimeline: [FrameEvent(18, sound('sleep'))],
    waketimeline: [
      CommonHandlers.OnNoSleepFrameEvent<Inst, Name, RookSpec>(12, inst => {
        inst.sg.removeStateTag('nosleep');
        inst.sg.addStateTag('caninterrupt');
      }),
      FrameEvent(17, inst => inst.sg.removeStateTag('busy')),
    ],
  },
  { onsleep: inst => inst.sg.addStateTag('caninterrupt') },
);

// Lua 753-756
CommonStates.AddDeathState(states, [FrameEvent(0, sound('explo'))]);

// Lua 758
CommonStates.AddFrozenStates(states);

// Lua 760-823
CommonStates.AddElectrocuteStates(
  states,
  {
    loop: [FrameEvent(0, sound('hurt'))],
    pst: [FrameEvent(1, sound('land')), FrameEvent(1, DoShake)],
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

// Lua 825-826
CommonStates.AddSinkAndWashAshoreStates<Inst, Name, RookSpec>(states);
CommonStates.AddVoidFallStates<Inst, Name, RookSpec>(states);
// Not ported (Lua 827-858): AddHopStates.

/** StateGraph("rook", states, events, "idle"), Lua 860. */
export function RookStateGraph(inst: Inst): RookStateGraph {
  const sg = new StateGraphInstance<Inst, Name, RookSpec>(inst, states, []);
  // Lua 10-86. Not ported (Lua 12): OnHop.
  for (const event of [
    CommonHandlers.OnSleepEx<Inst, Name, RookSpec>(),
    CommonHandlers.OnWakeEx<Inst, Name, RookSpec>(),
    CommonHandlers.OnFreeze<Inst, Name, RookSpec>(),
    CommonHandlers.OnElectrocute<Inst, Name, RookSpec>(),
    CommonHandlers.OnAttacked<Inst, Name, RookSpec>(undefined, Infinity), // hit delay only for projectiles
    CommonHandlers.OnDeath<Inst, Name, RookSpec>(),
    CommonHandlers.OnSink<Inst, Name, RookSpec>(),
    CommonHandlers.OnFallInVoid<Inst, Name, RookSpec>(),
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.listenForEvent('doattack', ondoattack);
  sg.listenForEvent('locomote', (inst, data) => onlocomote(inst, data as { dir?: number } | undefined));
  sg.goToState('idle');
  return sg;
}
