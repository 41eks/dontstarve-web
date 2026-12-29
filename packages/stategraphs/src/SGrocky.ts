import type { SoundEventPath } from '../../prefab/src/sound';
import type { RockyInstance } from '../../prefab/src/rocky';
import { ROCKY_CONFIG as CONFIG } from '../../prefab/src/generated/rocky.schema';
import { RemovePhysicsColliders } from '../../prefab/src/standardcomponents';
import { isValidInst, type CombatInst } from '../../componets/src/combat';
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
 * stategraphs/SGrocky.lua for the rock lobster. Not ported: rocky_boss, whose parts IsBoss and IsShadow select
 * (SwitchToEightFaced, SnapTo45s, FlashTargets, ClearFlashTargets, TryFadeIn, IsRockyAlly, DoAOEAttack, the "enraged"
 * event and the states eat2, snip_attack and dash_attack); OnStalkerCorrupt and AddStalkerCorruptionStates;
 * OnCorpseChomped and the corpse prefab's states (no rockycorpse); AddParasiteReviveState and the parasite branches of
 * death (no shadowparasitemanager).
 */
export type RockyStateName =
  | 'init'
  | 'idle'
  | 'idle_tendril'
  | 'eat'
  | 'eat_pst'
  | 'taunt'
  | 'rocklick'
  | 'shield_start'
  | 'shield'
  | 'shield_end'
  | 'attack'
  | 'hit'
  | 'death'
  | 'stun_pre'
  | 'stun_idle'
  | 'stun_hit'
  | 'stun_pst'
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

// Lua 6-8
const IsBoss = luaFunction('IsBoss', (inst: Inst): boolean => inst.components.inventory === undefined);

// Lua 10-12
const IsShadow = luaFunction('IsShadow', (inst: Inst): boolean => inst.hasTag('shadowthrall'));

// Lua 14-23
const PlayLobSound = luaFunction('PlayLobSound', (inst: Inst, sound: SoundEventPath): void => {
  const { scaler } = inst.components;
  const size =
    (IsShadow(inst) && 0.95) ||
    (IsBoss(inst) && 0.9) ||
    // Remap(scale, ROCKY_MIN_SCALE, ROCKY_MAX_SCALE, 0, 0.85)
    ((scaler.scale - tuning.ROCKY_MIN_SCALE) / (tuning.ROCKY_MAX_SCALE - tuning.ROCKY_MIN_SCALE)) * 0.85;
  inst.SoundEmitter.PlaySoundWithParams(sound, { size });
});

// Lua 25-27
const PlayLobIdleSound = luaFunction('PlayLobIdleSound', (inst: Inst): void => {
  PlayLobSound(inst, 'dontstarve/creatures/rocklobster/idle');
});

// Lua 29-31
const PlayLobFoley = luaFunction('PlayLobFoley', (inst: Inst): void => {
  PlayLobSound(inst, 'dontstarve/creatures/rocklobster/foley');
});

// Lua 33-35. Not ported: the boss's footstep.
const PlayLobFootstep = luaFunction('PlayLobFootstep', (inst: Inst): void => {
  inst.SoundEmitter.PlaySound('dontstarve/creatures/rocklobster/footstep');
});

// Lua 37-42
const SwitchToNoFaced = luaFunction('SwitchToNoFaced', (inst: Inst): void => {
  if (inst.sg.mem.facings !== 0) {
    inst.sg.mem.facings = 0;
    inst.SetNoFaced();
  }
});

// Lua 51-59. Not ported (Lua 54): keepeightfaced, which only the boss's dash_attack sets.
const TryRestoreFourFaced = luaFunction('TryRestoreFourFaced', (inst: Inst): void => {
  if (inst.sg.mem.facings !== undefined && !(inst.sg.statemem.keepnofaced && inst.sg.mem.facings === 0)) {
    inst.sg.mem.facings = undefined;
    inst.SetFourFaced();
  }
});

// Lua 65-69
const TryInitStunned = luaFunction('TryInitStunned', (inst: Inst): void => {
  if (inst.sg.mem.stun_t0 === undefined) {
    inst.sg.mem.stun_t0 = GetTime();
  }
});

// Lua 71-75
const TryClearStunned = luaFunction('TryClearStunned', (inst: Inst): void => {
  if (!inst.sg.statemem.stunned) {
    inst.sg.mem.stun_t0 = undefined;
  }
});

/** GetTime() - inst.sg.mem.stun_t0. */
const StunnedFor = (inst: Inst): number => GetTime() - (inst.sg.mem.stun_t0 as number);

// Lua 104-116
const DoBoulderCD = luaFunction('DoBoulderCD', (inst: Inst): void => {
  const { timer, combat } = inst.components;
  if (timer.TimerExists('bouldercd')) {
    timer.SetTimeLeft('bouldercd', Math.max(10 + Math.random() * 10, timer.GetTimeLeft('bouldercd') ?? 0));
  } else {
    const bouldercd = tuning.ROCKY_SHIELD_COOLDOWN + tuning.ROCKY_SHIELD_COOLDOWN_VARIANCE * Math.random();
    timer.StartTimer('bouldercd', bouldercd);
  }
  if (combat.HasTarget()) {
    timer.PauseTimer('bouldercd');
  }
});

// Lua 157-165. Not ported: the boss's eat2.
const actionhandlers = [
  ActionHandler<Inst, Name>('TAKEITEM', 'rocklick'),
  ActionHandler<Inst, Name>('PICKUP', 'rocklick'),
  ActionHandler<Inst, Name>('EAT', 'eat'),
];

// Lua 167-214. Not ported (Lua 173-212): the boss's taunt, dash_attack and snip_attack.
const ChooseAttack = luaFunction('ChooseAttack', (inst: Inst, target: CombatInst | undefined): boolean => {
  target = target ?? inst.components.combat.target;
  if (target !== undefined && isValidInst(target)) {
    if (!IsBoss(inst)) {
      inst.sg.goToState('attack', target);
      return true;
    }
  }
  return false;
});

/** FrameEvent(frame, fn). */
const frame = (at: number, fn: (inst: Inst) => void) => TimeEvent<Inst, Name>(at * FRAMES, fn);
const lob = (at: number, sound: SoundEventPath) => frame(at, inst => PlayLobSound(inst, sound));
const play = (at: number, sound: SoundEventPath) => frame(at, inst => inst.SoundEmitter.PlaySound(sound));
const addTag = (at: number, tag: string) => frame(at, inst => inst.sg.addStateTag(tag));
/** The state idle leaves for once its clip is over (Lua 306, 312). */
const nextIdle = (inst: Inst): Name =>
  inst.IsTargetFightingBoss() && Math.random() < 0.75 ? 'taunt' : Math.random() < 0.1 ? 'idle_tendril' : 'idle';
const isDone = (inst: Inst) => inst.AnimState.AnimDone();
/** `if inst.AnimState:AnimDone() then keepnofaced = true; GoToState("idle") end`. */
const idleNoFacedWhenDone = (inst: Inst) => {
  if (isDone(inst)) {
    inst.sg.statemem.keepnofaced = true;
    inst.sg.goToState('idle');
  }
};
const idleWhenDone = (inst: Inst) => {
  if (isDone(inst)) {
    inst.sg.goToState('idle');
  }
};
/** The buffered action a state was entered with, dropped unless it has been performed. */
const clearOwnBufferedAction = (inst: Inst) => {
  if (inst.bufferedaction === inst.sg.statemem.bufferedaction) {
    inst.ClearBufferedAction();
  }
};
/** locomotor:Stop(), locomotor:Clear() and inst:ClearBufferedAction(). */
const stopAndClear = (inst: Inst) => {
  inst.components.locomotor.Stop();
  inst.components.locomotor.Clear();
  inst.ClearBufferedAction();
};
const toShieldEnd = (inst: Inst) => {
  inst.sg.statemem.keepnofaced = true;
  inst.sg.statemem.unshielding = true;
  inst.sg.goToState('shield_end');
};
const toShield = (inst: Inst) => {
  inst.sg.statemem.keepnofaced = true;
  inst.sg.statemem.shielding = true;
  inst.sg.goToState('shield');
};
const exitStunned = (inst: Inst) => {
  TryRestoreFourFaced(inst);
  TryClearStunned(inst);
};
/** Lua 850-857 and 885-890. */
const nextStunned = (inst: Inst) => {
  inst.sg.statemem.keepnofaced = true;
  inst.sg.statemem.stunned = true;
  inst.sg.goToState(StunnedFor(inst) < tuning.ROCKY_STAGGER_TIME - 1 ? 'stun_idle' : 'stun_pst');
};

const states: StateDefinition<Inst, Name>[] = [
  // Lua 267-317
  State<Inst, Name>({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: (inst, pushanim) => {
      inst.components.locomotor.StopMoving();

      if (typeof pushanim === 'string') {
        inst.sg.statemem.pushanim = true;
        inst.AnimState.PlayAnimation(pushanim);
      } else if (pushanim && !inst.AnimState.AnimDone()) {
        inst.sg.statemem.pushanim = true;
      } else {
        const anim = inst.sg.mem.facings === 0 ? clips.idle_loop_nofaced.name : clips.idle_loop.name;
        if (!inst.AnimState.IsCurrentAnimation(anim)) {
          inst.AnimState.PlayAnimation(anim, true);
        }
        inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
      }
    },
    timeline: [5, 30].map(at =>
      frame(at, inst => {
        if (!inst.sg.statemem.pushanim) {
          PlayLobFoley(inst);
        }
      }),
    ),
    events: [
      //NOTE: we may be have several anims still queued
      EventHandler('animqueueover', inst => {
        if (inst.sg.statemem.pushanim && isDone(inst)) {
          inst.sg.statemem.keepnofaced = true;
          inst.sg.goToState(nextIdle(inst));
        }
      }),
    ],
    ontimeout: inst => {
      inst.sg.goToState(nextIdle(inst));
    },
    onexit: TryRestoreFourFaced,
  }),
  // Lua 319-344
  State<Inst, Name>({
    name: 'idle_tendril',
    tags: ['idle', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(
        inst.sg.mem.facings === 0 ? clips.idle_tendrils_nofaced.name : clips.idle_tendrils.name,
      );
    },
    timeline: [frame(5, PlayLobIdleSound), frame(20, PlayLobIdleSound)],
    events: [EventHandler('animover', idleWhenDone)],
    onexit: TryRestoreFourFaced,
  }),
  // Lua 346-380
  State<Inst, Name>({
    name: 'eat',
    tags: ['idle', 'doing', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      SwitchToNoFaced(inst);
      inst.AnimState.PlayAnimation(clips.eat_rock_pre.name);
      inst.sg.statemem.bufferedaction = inst.bufferedaction;
    },
    timeline: [frame(0, PlayLobFoley)],
    events: [
      EventHandler('animover', inst => {
        if (isDone(inst)) {
          inst.sg.statemem.keepnofaced = true;
          inst.sg.statemem.eating = true;
          inst.sg.goToState('eat_pst');
        }
      }),
    ],
    onexit: inst => {
      TryRestoreFourFaced(inst);
      if (!inst.sg.statemem.eating) {
        clearOwnBufferedAction(inst);
      }
    },
  }),
  // Lua 382-423
  State<Inst, Name>({
    name: 'eat_pst',
    tags: ['idle', 'doing', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      SwitchToNoFaced(inst);
      inst.AnimState.PlayAnimation(clips.eat_rock_loop.name);
      inst.AnimState.PushAnimation(clips.eat_rock_pst.name, false);
      inst.sg.statemem.bufferedaction = inst.bufferedaction;
    },
    timeline: [
      frame(1, inst => {
        PlayLobIdleSound(inst);
        inst.PerformBufferedAction();
      }),
      frame(13, inst => {
        PlayLobFoley(inst);
        inst.sg.removeStateTag('doing');
      }),
    ],
    events: [EventHandler('animover', idleNoFacedWhenDone)],
    onexit: inst => {
      TryRestoreFourFaced(inst);
      clearOwnBufferedAction(inst);
    },
  }),
  // Lua 425-456. Not ported (Lua 435-438): the boss's mem.dotaunt and the shadow's battle cry.
  State<Inst, Name>({
    name: 'taunt',
    tags: ['busy', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      SwitchToNoFaced(inst);
      inst.AnimState.PlayAnimation(clips.taunt.name);
      PlayLobFoley(inst);
      PlayLobSound(inst, 'dontstarve/creatures/rocklobster/taunt');
    },
    timeline: [
      frame(10, PlayLobFoley),
      frame(30, PlayLobFoley),
      addTag(45, 'caninterrupt'),
      frame(58, inst => {
        inst.sg.statemem.keepnofaced = true;
        inst.sg.goToState('idle', true);
      }),
    ],
    onexit: TryRestoreFourFaced,
  }),
  // Lua 458-503
  State<Inst, Name>({
    name: 'rocklick',
    tags: ['busy', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      SwitchToNoFaced(inst);
      inst.AnimState.PlayAnimation(clips.rocklick_pre.name);
      // Lua omits the loop here; the queued rocklick_pst ends it.
      inst.AnimState.PushAnimation(clips.rocklick_loop.name, false);
      inst.AnimState.PushAnimation(clips.rocklick_pst.name, false);
      inst.sg.statemem.bufferedaction = inst.bufferedaction;
    },
    timeline: [
      frame(5, PlayLobFoley),
      lob(10, 'dontstarve/creatures/rocklobster/attack'),
      frame(20, PlayLobFoley),
      frame(25, inst => {
        inst.PerformBufferedAction();
      }),
      addTag(30, 'caninterrupt'),
      frame(35, PlayLobFoley),
    ],
    events: [EventHandler('animqueueover', idleNoFacedWhenDone)],
    onexit: inst => {
      TryRestoreFourFaced(inst);
      clearOwnBufferedAction(inst);
    },
  }),
  // Lua 505-560
  State<Inst, Name>({
    name: 'shield_start',
    tags: ['busy', 'hiding', 'ignoredamageforshield'],
    onenter: inst => {
      stopAndClear(inst);

      SwitchToNoFaced(inst);
      inst.AnimState.PlayAnimation(clips.hide.name);
      PlayLobFoley(inst);
      PlayLobSound(inst, 'dontstarve/creatures/rocklobster/hide');
    },
    timeline: [
      frame(14, inst => {
        if (inst.sg.statemem.exitshield) {
          toShieldEnd(inst);
          return;
        }
        inst.sg.addStateTag('shield');
        inst.SetBoulderState(inst, true);
      }),
    ],
    events: [
      EventHandler('exitshield', inst => {
        if (inst.sg.hasStateTag('shield')) {
          toShieldEnd(inst);
        } else {
          inst.sg.statemem.exitshield = true;
        }
      }),
      EventHandler('animover', inst => {
        if (isDone(inst)) {
          toShield(inst);
        }
      }),
    ],
    onexit: inst => {
      TryRestoreFourFaced(inst);
      if (!(inst.sg.statemem.shielding || inst.sg.statemem.unshielding)) {
        inst.SetBoulderState(inst, false);
      }
    },
  }),
  // Lua 562-618
  State<Inst, Name>({
    name: 'shield',
    tags: ['busy', 'hiding', 'shield'],
    onenter: inst => {
      stopAndClear(inst);

      SwitchToNoFaced(inst);
      inst.AnimState.PlayAnimation(clips.hide_loop.name); //it's just a static frame

      inst.SetBoulderState(inst, true);
      inst.components.health.StartRegen(tuning.ROCKY_REGEN_AMOUNT, tuning.ROCKY_REGEN_PERIOD);
      inst.sg.setTimeout(3);
    },
    timeline: [lob(20, 'dontstarve/creatures/rocklobster/sleep')],
    events: [
      EventHandler('worked', inst => {
        inst.AnimState.PlayAnimation(clips.hit_shield.name);
        inst.AnimState.PushAnimation(clips.hide_loop.name, false);
      }),
      EventHandler('exitshield', toShieldEnd),
      EventHandler('breakshield', inst => {
        inst.sg.statemem.keepnofaced = true;
        inst.sg.goToState('stun_pre');
      }),
    ],
    ontimeout: toShield,
    onexit: inst => {
      TryRestoreFourFaced(inst);
      if (!inst.sg.statemem.shielding) {
        inst.components.health.StopRegen();
      }
      if (!(inst.sg.statemem.shielding || inst.sg.statemem.unshielding)) {
        inst.SetBoulderState(inst, false);
        DoBoulderCD(inst);
      }
    },
  }),
  // Lua 620-664
  State<Inst, Name>({
    name: 'shield_end',
    tags: ['busy', 'hiding', 'shield_end', 'ignoredamageforshield', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      SwitchToNoFaced(inst);
      inst.AnimState.PlayAnimation(clips.unhide.name);
      PlayLobFoley(inst);

      inst.SetBoulderState(inst, true);
    },
    timeline: [
      frame(10, PlayLobFoley),
      frame(16, inst => {
        inst.SetBoulderState(inst, false);
        inst.sg.removeStateTag('ignoredamageforshield');
        inst.sg.statemem.setbouldercd = true;
        DoBoulderCD(inst);
      }),
      addTag(21, 'caninterrupt'),
    ],
    events: [EventHandler('animover', idleNoFacedWhenDone)],
    onexit: inst => {
      TryRestoreFourFaced(inst);
      inst.SetBoulderState(inst, false);
      if (!inst.sg.statemem.setbouldercd) {
        DoBoulderCD(inst);
      }
    },
  }),
  // Lua 666-707
  State<Inst, Name>({
    name: 'attack',
    tags: ['attack', 'busy'],
    onenter: (inst, target) => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.atk.name);
      inst.components.combat.StartAttack();
      inst.sg.statemem.target = target ?? inst.components.combat.target;
    },
    timeline: [
      frame(0, inst => {
        PlayLobFoley(inst);
        PlayLobSound(inst, 'dontstarve/creatures/rocklobster/attack');
      }),
      frame(5, PlayLobFoley),
      play(8, 'dontstarve/creatures/rocklobster/clawsnap_small'),
      play(12, 'dontstarve/creatures/rocklobster/clawsnap_small'),
      play(18, 'dontstarve/creatures/rocklobster/attack_whoosh'),
      play(20, 'dontstarve/creatures/rocklobster/clawsnap'),
      frame(25, inst => {
        PlayLobFoley(inst);
        inst.components.combat.DoAttack(inst.sg.statemem.target as CombatInst | undefined);
      }),
      frame(30, PlayLobFoley),
      addTag(38, 'caninterrupt'),
    ],
    events: [EventHandler('animover', idleWhenDone)],
  }),
  // Lua 709-745
  State<Inst, Name>({
    name: 'hit',
    tags: ['hit', 'busy'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.hit.name);
      CommonHandlers.UpdateHitRecoveryDelay(inst);
    },
    timeline: [
      frame(0, inst => {
        PlayLobSound(inst, 'dontstarve/creatures/rocklobster/hurt');
        PlayLobFoley(inst);
      }),
      frame(8, inst => {
        const doattack = inst.sg.statemem.doattack as CombatInst | undefined;
        if (doattack !== undefined && isValidInst(doattack) && ChooseAttack(inst, doattack)) {
          return;
        }
        inst.sg.goToState('idle', true);
      }),
    ],
    events: [
      EventHandler('doattack', (inst, data) => {
        inst.sg.statemem.doattack = (data as { target?: CombatInst } | undefined)?.target;
      }),
    ],
  }),
  // Lua 747-787. Not ported (Lua 757, 778-779): shadowthrall_parasite_hosted_death and the shadowparasitemanager.
  State<Inst, Name>({
    name: 'death',
    tags: ['busy'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      SwitchToNoFaced(inst);
      inst.AnimState.PlayAnimation(clips.death.name);

      RemovePhysicsColliders(inst);
      inst.DropDeathLoot();
    },
    timeline: [
      frame(0, inst => {
        PlayLobSound(inst, 'dontstarve/creatures/rocklobster/death');
        PlayLobSound(inst, 'dontstarve/creatures/rocklobster/explode');
      }),
    ],
    events: [
      EventHandler('animover', inst => {
        if (isDone(inst)) {
          inst.sg.statemem.keepnofaced = true;
          inst.sg.goToState('corpse');
        }
      }),
    ],
    onexit: TryRestoreFourFaced,
  }),
  // Lua 789-825
  State<Inst, Name>({
    name: 'stun_pre',
    tags: ['stunned', 'busy', 'ignoredamageforshield'],
    onenter: inst => {
      stopAndClear(inst);

      SwitchToNoFaced(inst);
      inst.AnimState.PlayAnimation(clips.stun_pre.name);

      TryInitStunned(inst);
    },
    // Not ported (Lua 800): the "stun_pre" sound, whose streams are only in the newer sound banks.
    events: [
      EventHandler('animover', inst => {
        if (isDone(inst)) {
          inst.sg.statemem.keepnofaced = true;
          inst.sg.statemem.stunned = true;
          inst.sg.goToState('stun_idle');
        }
      }),
    ],
    onexit: exitStunned,
  }),
  // Lua 827-862
  State<Inst, Name>({
    name: 'stun_idle',
    tags: ['stunned', 'busy', 'caninterrupt', 'ignoredamageforshield'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      SwitchToNoFaced(inst);
      if (!inst.AnimState.IsCurrentAnimation(clips.stun_loop.name)) {
        inst.AnimState.PlayAnimation(clips.stun_loop.name, true);
      }
      TryInitStunned(inst);
      inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
    },
    // Not ported (Lua 837): the "stun_idle" sound, as stun_pre's.
    ontimeout: nextStunned,
    onexit: exitStunned,
  }),
  // Lua 864-898
  State<Inst, Name>({
    name: 'stun_hit',
    tags: ['stunned', 'hit', 'busy', 'ignoredamageforshield'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      SwitchToNoFaced(inst);
      inst.AnimState.PlayAnimation(clips.stun_hit.name);
      TryInitStunned(inst);
    },
    timeline: [
      frame(0, inst => {
        PlayLobSound(inst, 'dontstarve/creatures/rocklobster/hurt');
        PlayLobFoley(inst);
      }),
      frame(6, inst => {
        if (StunnedFor(inst) < tuning.ROCKY_STAGGER_TIME) {
          inst.sg.addStateTag('caninterrupt');
        }
      }),
    ],
    events: [
      EventHandler('animover', inst => {
        if (isDone(inst)) {
          nextStunned(inst);
        }
      }),
    ],
    onexit: exitStunned,
  }),
  // Lua 900-940
  State<Inst, Name>({
    name: 'stun_pst',
    tags: ['stunned', 'busy', 'ignoredamageforshield', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      SwitchToNoFaced(inst);
      inst.AnimState.PlayAnimation(clips.stun_pst.name);
      TryInitStunned(inst);
      if (StunnedFor(inst) < tuning.ROCKY_STAGGER_TIME) {
        inst.sg.addStateTag('caninterrupt');
      }
    },
    timeline: [
      // Not ported (Lua 917): the "stun_pst" sound, as stun_pre's.
      frame(5, inst => {
        inst.sg.removeStateTag('stunned');
        inst.sg.removeStateTag('ignoredamageforshield');
        inst.sg.addStateTag('caninterrupt');
      }),
    ],
    events: [EventHandler('animover', idleNoFacedWhenDone)],
    onexit: exitStunned,
  }),
];

// Lua 1427-1447
CommonStates.AddWalkStates(states, {
  starttimeline: [frame(0, PlayLobFoley)],
  walktimeline: [
    frame(1, PlayLobFootstep),
    frame(8, PlayLobFootstep),
    frame(12, PlayLobFootstep),
    frame(15, PlayLobFoley),
    frame(26, PlayLobFootstep),
    frame(30, PlayLobFootstep),
  ],
  endtimeline: [frame(0, PlayLobFoley)],
});

// Lua 1449-1489
CommonStates.AddSleepExStates<Inst, Name, DefaultStateGraphSpec>(
  states,
  {
    starttimeline: [frame(0, PlayLobFoley), frame(9, inst => inst.sg.removeStateTag('caninterrupt'))],
    sleeptimeline: [lob(0, 'dontstarve/creatures/rocklobster/sleep'), frame(20, PlayLobFoley)],
    waketimeline: [
      frame(0, PlayLobFoley),
      CommonHandlers.OnNoSleepFrameEvent<Inst, Name, DefaultStateGraphSpec>(27, inst => {
        inst.sg.removeStateTag('nosleep');
        inst.sg.addStateTag('caninterrupt');
      }),
      frame(37, inst => inst.sg.removeStateTag('busy')),
    ],
  },
  {
    onsleep: inst => {
      inst.sg.addStateTag('caninterrupt');
      SwitchToNoFaced(inst);
    },
    onexitsleep: TryRestoreFourFaced,
    onsleeping: SwitchToNoFaced,
    onexitsleeping: TryRestoreFourFaced,
    onwake: inst => {
      inst.sg.addStateTag('canrotate');
      SwitchToNoFaced(inst);
    },
    onexitwake: TryRestoreFourFaced,
  },
);

// Lua 1491-1498
CommonStates.AddFrozenStates<Inst, Name, DefaultStateGraphSpec>(
  states,
  inst => {
    SwitchToNoFaced(inst);
    if (inst.sg.hasStateTag('thawing')) {
      inst.sg.addStateTag('canrotate');
    }
  },
  TryRestoreFourFaced,
);
// Not ported (Lua 1499-1505): CommonStates.AddParasiteReviveState.
CommonStates.AddCorpseStates(states, undefined, { corpseonenter: SwitchToNoFaced });
// Not ported (Lua 1507-1536): CommonStates.AddStalkerCorruptionStates.

CommonStates.AddInitState(states, 'idle');

export function RockyStateGraph(inst: RockyInstance): RockyGraph {
  const sg = new StateGraphInstance<Inst, Name>(inst, states, actionhandlers);
  // Lua 216-264
  for (const event of [
    CommonHandlers.OnFreeze<Inst, Name>(),
    CommonHandlers.OnDeath<Inst, Name>(),
    CommonHandlers.OnSleepEx<Inst, Name, DefaultStateGraphSpec>(),
    CommonHandlers.OnWakeEx<Inst, Name, DefaultStateGraphSpec>(),
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.listenForEvent('locomote', inst => {
    if (inst.components.locomotor.WantsToMoveForward()) {
      if (inst.sg.hasStateTag('idle')) {
        inst.sg.goToState('walk_start');
      }
    } else if (inst.sg.hasStateTag('moving')) {
      inst.sg.goToState('walk_stop');
    }
  });
  sg.listenForEvent('doattack', (inst, data) => {
    if (!(inst.components.health.IsDead() || inst.sg.hasStateTag('busy'))) {
      ChooseAttack(inst, (data as { target?: CombatInst } | undefined)?.target);
    }
  });
  sg.listenForEvent('attacked', inst => {
    if (
      !(
        inst.components.health.IsDead() ||
        (inst.sg.hasStateTag('busy') && !inst.sg.hasAnyStateTag('caninterrupt', 'frozen'))
      )
    ) {
      if (inst.sg.hasStateTag('stunned')) {
        inst.sg.statemem.keepnofaced = true;
        inst.sg.statemem.stunned = true;
        inst.sg.goToState('stun_hit');
      } else if (!CommonHandlers.HitRecoveryDelay(inst)) {
        inst.sg.goToState('hit');
      }
    }
  });
  sg.listenForEvent('entershield', inst => {
    if (!inst.components.health.IsDead()) {
      inst.sg.goToState('shield_start');
    }
  });
  sg.goToState('init');
  return sg;
}
