import { TurnFx } from '../../prefab/src/world_fx';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { CombatInst } from '../../componets/src/combat';
import type { EventData } from '../../componets/src/entityEvents';
import { luaFunction } from '../../componets/src/luaTrace';
import { COLLISION } from '../../componets/src/physicsState';
import type { DragonflyInstance as Inst } from '../../prefab/src/dragonfly';
import { DRAGONFLY_CONFIG as CONFIG } from '../../prefab/src/generated/dragonfly.schema';
import { CommonHandlers, CommonStates, oncorpsedeathanimover } from './commonstates';
import {
  ActionHandler,
  EventHandler,
  FRAMES,
  State,
  StateGraphInstance,
  TimeEvent,
  type StateDefinition,
} from './stategraph';
import { SpawnPrefab } from '../../prefab/src/SpawnPrefab';

/** SpawnPrefab(prefab) at the dragonfly, turned as it is. */
function SpawnFireFx(inst: PrefabInstance, prefab: 'attackfire_fx' | 'tauntfire_fx'): void {
  const fx = SpawnPrefab(prefab, inst.getPosition());
  if (fx) {
    TurnFx(fx, inst.rotation);
  }
}

/**
 * stategraphs/SGdragonfly.lua. Not ported: CommonHandlers.OnCorpseChomped (Lua 120) and the corpse prefab's states of
 * AddCorpseStates, as no dragonflycorpse is made.
 */
export type DragonflyStateName =
  | 'init'
  | 'idle'
  | 'walk_start'
  | 'walk'
  | 'walk_stop'
  | 'hit'
  | 'knockdown'
  | 'knockdown_idle'
  | 'knockdown_hit'
  | 'knockdown_pst'
  | 'flyaway'
  | 'attack'
  | 'transform_fire'
  | 'transform_normal'
  | 'pound_pre'
  | 'pound'
  | 'pound_post'
  | 'lavae'
  | 'sleep'
  | 'sleeping'
  | 'wake'
  | 'death'
  | 'land'
  | 'frozen'
  | 'thaw'
  | 'electrocute'
  | 'electrocute_pst'
  | 'corpse';
type Name = DragonflyStateName;

/** The graph's statemem and mem fields, and the data its states are entered with. */
interface DragonflySpec {
  mem: {
    // sg.statemem
    walking: boolean;
    knockdown: boolean;
    doattack: boolean;
    target: CombatInst;
    // sg.statemem of commonstates.lua
    continuesleeping: boolean;
    exitingSleep: boolean;
    thawing: boolean;
    data: unknown;
    fx: unknown;
    not_interrupted: boolean;
    // sg.mem
    wantstospawn: boolean;
    flyover: boolean;
    flyoverphysics: boolean;
    // sg.mem of commonstates.lua
    sleeping: boolean;
    burn_on_electrocute: boolean;
    noelectrocute: boolean;
    nocorpse: boolean;
  };
  data: { idle: { softstop?: boolean } | undefined };
  action: import('./bufferedaction').BufferedAction;
}

export type DragonflyStateGraph = StateGraphInstance<Inst, Name, DragonflySpec>;
type Callback = (inst: Inst) => void;
const { clips, tuning: TUNING } = CONFIG;

/** FrameEvent(frame, fn), and the source's TimeEvent(frame * FRAMES, fn). */
const FrameEvent = (frame: number, fn: Callback) => TimeEvent<Inst, Name, DragonflySpec>(frame * FRAMES, fn);
const Event = <E extends string>(name: E, fn: Parameters<typeof EventHandler<Inst, Name, E, DragonflySpec>>[1]) =>
  EventHandler<Inst, Name, E, DragonflySpec>(name, fn);

/** inst.SoundEmitter:PlaySound("dontstarve_DLC001/creatures/dragonfly/" .. event). */
type DragonflySound =
  | 'angry'
  | 'blink'
  | 'buttstomp'
  | 'buttstomp_voice'
  | 'death'
  | 'land'
  | 'punchimpact'
  | 'sleep_pre'
  | 'swipe'
  | 'vomit'
  | 'wake';
const sound =
  (event: DragonflySound): Callback =>
  inst =>
    inst.SoundEmitter.PlaySound(`dontstarve_DLC001/creatures/dragonfly/${event}`);
/** PlaySound(".../fly", "flying"), fn's looping wings. */
const playFlying: Callback = inst => inst.SoundEmitter.PlaySound(...CONFIG.flyingSound);
/** Restores the wings an interrupted state silenced. */
const restoreFlying: Callback = inst => {
  if (!inst.SoundEmitter.PlayingSound('flying')) {
    playFlying(inst);
  }
};
/** The fall or the freeze puts the fire out. */
const endFire: Callback = inst => {
  if (inst.enraged) {
    inst.TransformNormal(inst);
    inst.SoundEmitter.KillSound('fireflying');
  }
};

/** EventHandler("animover", ...) once AnimDone. */
const animover = (fn: Callback) =>
  Event('animover', inst => {
    if (inst.AnimState.AnimDone()) {
      fn(inst);
    }
  });
const toIdle = animover(inst => inst.sg.goToState('idle'));
const toWalk = animover(inst => {
  inst.sg.statemem.walking = true;
  inst.sg.goToState('walk');
});
const toKnockdownIdle = animover(inst => {
  inst.sg.statemem.knockdown = true;
  inst.sg.goToState('knockdown_idle');
});

// Lua 3-24
const onattackedfn = luaFunction('SGdragonfly.onattackedfn', (inst: Inst, data: EventData<'attacked'>): void => {
  if (inst.components.health && !inst.components.health.IsDead()) {
    if (
      CommonHandlers.TryElectrocuteOnAttacked(inst, data as never, undefined, undefined, () => {
        if (inst.sg.hasStateTag('grounded')) {
          inst.sg.statemem.knockdown = true;
        }
      })
    ) {
      return;
    } else if (!inst.sg.hasStateTag('busy') || inst.sg.hasStateTag('caninterrupt')) {
      if (inst.sg.hasStateTag('grounded')) {
        inst.sg.statemem.knockdown = true;
        inst.sg.goToState('knockdown_hit');
      } else if (!CommonHandlers.HitRecoveryDelay(inst)) {
        inst.sg.goToState('hit');
      }
    }
  }
});

// Lua 26-29
const ChooseAttack = luaFunction('ChooseAttack', (inst: Inst): boolean => {
  inst.sg.goToState(inst.enraged && inst.can_ground_pound ? 'pound_pre' : 'attack');
  return true;
});

// Lua 31-35
const onattackfn = luaFunction('onattackfn', (inst: Inst): void => {
  if (!(inst.sg.hasAnyStateTag('busy', 'grounded') || inst.components.health.IsDead())) {
    ChooseAttack(inst);
  }
});

// Lua 37-41
const onstunnedfn = luaFunction('onstunnedfn', (inst: Inst): void => {
  if (!inst.components.health.IsDead()) {
    inst.sg.goToState('knockdown');
  }
});

// Lua 43-55
const onstunfinishedfn = luaFunction('onstunfinishedfn', (inst: Inst): void => {
  if (inst.sg.hasStateTag('grounded') && !inst.components.health.IsDead()) {
    if (inst.sg.hasStateTag('electrocute')) {
      inst.sg.addStateTag('_stun_finished');
    } else if (inst.sg.mem.sleeping) {
      inst.sg.statemem.continuesleeping = true;
      inst.sg.goToState('sleeping');
    } else {
      inst.sg.statemem.knockdown = true;
      inst.sg.goToState('knockdown_pst');
    }
  }
});

// Lua 57-59
const ShakeIfClose = luaFunction('ShakeIfClose', (inst: Inst): void => {
  inst.shakeCamera?.(inst.getPosition(), 0.7, 0.02, 0.8, dstUnitsToWorld(40));
});

// Lua 61-68
const onspawnlavae = luaFunction('onspawnlavae', (inst: Inst): void => {
  if (!inst.sg.mem.wantstospawn) {
    inst.sg.mem.wantstospawn = true;
    if (!(inst.sg.hasStateTag('busy') || inst.components.health.IsDead())) {
      inst.sg.goToState('lavae');
    }
  }
});

// Lua 70-74
const transform = luaFunction('transform', (inst: Inst, data: EventData<'transform'>): void => {
  if (
    !(
      inst.sg.hasAnyStateTag('frozen', 'grounded', 'sleeping', 'flight', 'electrocute') ||
      inst.components.health.IsDead()
    )
  ) {
    inst.sg.goToState(`transform_${data.transformstate}`);
  }
});

// Lua 76-83
const SwitchToFlyOverPhysics = luaFunction('SwitchToFlyOverPhysics', (inst: Inst): void => {
  if (!inst.sg.mem.flyoverphysics) {
    inst.sg.mem.flyoverphysics = true;
    CommonHandlers.UpdateHitRecoveryDelay(inst);
    inst.hit_recovery = TUNING.DRAGONFLY_FLYING_HIT_RECOVERY;
    inst.physics.ClearCollidesWith(COLLISION.CHARACTERS);
  }
});

// Lua 85-91
const SwitchToCombatPhysics = luaFunction('SwitchToCombatPhysics', (inst: Inst): void => {
  if (inst.sg.mem.flyoverphysics) {
    inst.sg.mem.flyoverphysics = false;
    inst.hit_recovery = TUNING.DRAGONFLY_HIT_RECOVERY;
    inst.physics.CollidesWith(COLLISION.CHARACTERS);
  }
});

/** The walk states' onexit, Lua 178-182 and 217-221. */
const walkOnexit: Callback = inst => {
  if (!(inst.sg.statemem.walking && inst.sg.mem.flyover)) {
    SwitchToCombatPhysics(inst);
  }
};
/** walk_start's and walk_stop's wing beat, one frame later while enraged. */
const walkBlinks = [
  FrameEvent(1, inst => {
    if (!inst.enraged) {
      sound('blink')(inst);
    }
  }),
  FrameEvent(2, inst => {
    if (inst.enraged) {
      sound('blink')(inst);
    }
  }),
];
/** knockdown_idle's and knockdown_hit's onexit, Lua 356-363 and 384-391. */
const groundedOnexit: Callback = inst => {
  if (!inst.sg.statemem.knockdown) {
    inst.components.damagetracker.Stop();
    if (!inst.sg.statemem.continuesleeping) {
      restoreFlying(inst);
    }
  }
};
const wakeSleeper: Callback = inst => {
  if (inst.components.sleeper !== undefined && inst.components.sleeper.IsAsleep()) {
    // Events reach the graph at once here, so onwakeex must see that this state is already being left.
    inst.sg.statemem.exitingSleep = true;
    inst.components.sleeper.WakeUp();
  }
};
const groundPound: Callback = inst => {
  inst.components.groundpounder.GroundPound();
  sound('buttstomp')(inst);
  sound('buttstomp_voice')(inst);
};

const states: StateDefinition<Inst, Name, DragonflySpec>[] = [
  // Lua 125-140
  State<Inst, Name, DragonflySpec, 'idle'>({
    name: 'idle',
    tags: ['idle'],
    onenter: inst => {
      if (inst.sg.mem.sleeping) {
        inst.sg.goToState('sleep');
      } else if (inst.sg.mem.wantstospawn) {
        inst.sg.goToState('lavae');
      } else {
        inst.physics.Stop();
        inst.AnimState.PlayAnimation(clips.idle.name, true);
      }
    },
  }),

  // Lua 142-183
  State<Inst, Name, DragonflySpec>({
    name: 'walk_start',
    tags: ['moving', 'canrotate'],
    onenter: inst => {
      if (inst.enraged) {
        inst.AnimState.PlayAnimation(clips.walk_angry_pre.name);
        sound('angry')(inst);
      } else {
        inst.AnimState.PlayAnimation(clips.walk_pre.name);
      }
      if (inst.sg.mem.flyover) {
        SwitchToFlyOverPhysics(inst);
      }
      inst.components.locomotor.WalkForward();
    },
    timeline: walkBlinks,
    events: [toWalk],
    onexit: walkOnexit,
  }),

  // Lua 185-222
  State<Inst, Name, DragonflySpec>({
    name: 'walk',
    tags: ['moving', 'canrotate'],
    onenter: inst => {
      if (inst.enraged) {
        inst.AnimState.PlayAnimation(clips.walk_angry.name);
        if (inst.random() < 0.5) {
          sound('angry')(inst);
        }
      } else {
        inst.AnimState.PlayAnimation(clips.walk.name);
      }
      if (inst.sg.mem.flyover) {
        SwitchToFlyOverPhysics(inst);
      }
      inst.components.locomotor.WalkForward();
    },
    events: [toWalk],
    onexit: walkOnexit,
  }),

  // Lua 224-248
  State<Inst, Name, DragonflySpec>({
    name: 'walk_stop',
    tags: ['canrotate'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(inst.enraged ? clips.walk_angry_pst.name : clips.walk_pst.name);
    },
    timeline: walkBlinks,
    events: [
      Event('animqueueover', inst => {
        if (inst.AnimState.AnimDone()) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),

  // Lua 250-293
  State<Inst, Name, DragonflySpec>({
    name: 'hit',
    tags: ['hit', 'busy'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.hit.name);
      sound('blink')(inst);
      CommonHandlers.UpdateHitRecoveryDelay(inst);
    },
    timeline: [
      FrameEvent(9, inst => {
        if (inst.sg.statemem.doattack) {
          if (!inst.components.health.IsDead() && ChooseAttack(inst)) {
            return;
          }
          inst.sg.statemem.doattack = undefined;
        }
        inst.sg.removeStateTag('busy');
      }),
      FrameEvent(17, inst => inst.sg.addStateTag('busy')),
    ],
    events: [
      Event('doattack', inst => {
        inst.sg.statemem.doattack = true;
      }),
      animover(inst => {
        if (inst.sg.statemem.doattack && ChooseAttack(inst)) {
          return;
        }
        inst.sg.goToState('idle');
      }),
    ],
  }),

  // Lua 295-341
  State<Inst, Name, DragonflySpec>({
    name: 'knockdown',
    tags: ['busy', 'nosleep', 'noelectrocute'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      //Start tracking progress towards breakoff loot
      inst.AnimState.PlayAnimation(clips.hit_large.name);
      inst.components.damagetracker.Start();
    },
    timeline: [FrameEvent(20, inst => inst.SoundEmitter.KillSound('flying')), FrameEvent(22, endFire)],
    events: [toKnockdownIdle],
    onexit: inst => {
      if (inst.sg.statemem.knockdown) {
        inst.SoundEmitter.KillSound('flying');
        endFire(inst);
      } else {
        inst.components.damagetracker.Stop();
        restoreFlying(inst);
      }
    },
  }),

  // Lua 343-364
  State<Inst, Name, DragonflySpec>({
    name: 'knockdown_idle',
    tags: ['grounded', 'nosleep'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.sleep_loop.name);
    },
    events: [toKnockdownIdle],
    onexit: groundedOnexit,
  }),

  // Lua 366-392
  State<Inst, Name, DragonflySpec>({
    name: 'knockdown_hit',
    tags: ['busy', 'grounded', 'nosleep'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.hit_ground.name);
    },
    events: [toKnockdownIdle],
    onexit: groundedOnexit,
  }),

  // Lua 394-424
  State<Inst, Name, DragonflySpec>({
    name: 'knockdown_pst',
    tags: ['busy', 'nosleep', 'noelectrocute'],
    onenter: inst => {
      inst.AnimState.PlayAnimation(clips.sleep_pst.name);
      inst.components.damagetracker.Stop();
      //Stop tracking progress towards breakoff loot
    },
    timeline: [
      FrameEvent(16, sound('blink')),
      FrameEvent(26, inst => {
        playFlying(inst);
        inst.sg.removeStateTag('electrocute');
      }),
    ],
    events: [CommonHandlers.OnNoSleepAnimOver<Inst, Name, DragonflySpec>('idle')],
    onexit: restoreFlying,
  }),

  // Lua 418-457
  State<Inst, Name, DragonflySpec>({
    name: 'flyaway',
    tags: ['flight', 'busy', 'nosleep', 'nofreeze', 'noelectrocute'],
    onenter: inst => {
      inst.components.locomotor.Stop();
      inst.DynamicShadow.Enable(false);
      inst.components.health.SetInvincible(true);

      inst.AnimState.PlayAnimation(clips.taunt_pre.name);
      inst.AnimState.PushAnimation(clips.taunt.name, false);
      inst.AnimState.PushAnimation(clips.taunt_pst.name, false); //59 frames

      inst.AnimState.PushAnimation(clips.walk_angry_pre.name, false); // 75 frames
      inst.AnimState.PushAnimation(clips.walk_angry.name, true);
    },
    timeline: [
      FrameEvent(75, inst => {
        const [x, y, z] = [0.5019684438612, 7.5216834009827, 2.7178563798944];
        inst.physics.SetMotorVel(dstUnitsToWorld(x), dstUnitsToWorld(y), dstUnitsToWorld(z));
      }),
      TimeEvent<Inst, Name, DragonflySpec>(6, inst => inst.DoDespawn(inst)),
    ],
    onexit: inst => {
      //You somehow left this state?! (not supposed to happen).
      //Cancel the action to avoid getting stuck.
      console.log('Dragonfly left the flyaway state! How could this happen?!');
      inst.components.health.SetInvincible(false);
      inst.ClearBufferedAction();
      inst.DynamicShadow.Enable(true);
    },
  }),

  // Lua 459-496
  State<Inst, Name, DragonflySpec>({
    name: 'attack',
    tags: ['attack', 'busy', 'canrotate'],
    onenter: inst => {
      inst.components.combat.StartAttack();
      inst.sg.statemem.target = inst.components.combat.target;
      inst.AnimState.PlayAnimation(clips.atk.name);
      if (inst.enraged) {
        SpawnFireFx(inst, 'attackfire_fx');
      }
    },
    timeline: [
      FrameEvent(7, sound('swipe')),
      FrameEvent(15, inst => {
        sound('punchimpact')(inst);
        const { target } = inst.sg.statemem;
        inst.components.combat.DoAttack(target);
        if (inst.enraged && target !== undefined) {
          const { health } = (target as Inst).components;
          if (health !== undefined && !health.IsDead() && (target as Inst).isValid()) {
            health.DoFireDamage(5, inst, true);
          }
        }
      }),
    ],
    events: [toIdle],
  }),

  // Lua 498-534
  State<Inst, Name, DragonflySpec>({
    name: 'transform_fire',
    tags: ['busy', 'noelectrocute'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.physics.Stop();

      if (inst.enraged) {
        inst.sg.goToState('idle');
      } else {
        inst.AnimState.PlayAnimation(clips.fire_on.name);
      }
    },
    events: [toIdle],
    timeline: [
      FrameEvent(2, sound('blink')),
      FrameEvent(7, inst => {
        inst.TransformFire(inst);
        inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/dragonfly/firedup', 'fireflying');
      }),
      FrameEvent(25, inst => inst.sg.removeStateTag('noelectrocute')),
    ],
  }),

  // Lua 536-572
  State<Inst, Name, DragonflySpec>({
    name: 'transform_normal',
    tags: ['busy', 'noelectrocute'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.physics.Stop();

      if (!inst.enraged) {
        inst.sg.goToState('idle');
      } else {
        inst.AnimState.PlayAnimation(clips.fire_off.name);
      }
    },
    events: [toIdle],
    timeline: [
      FrameEvent(2, sound('blink')),
      FrameEvent(17, inst => {
        inst.TransformNormal(inst);
        inst.SoundEmitter.KillSound('fireflying');
      }),
      FrameEvent(25, inst => inst.sg.removeStateTag('noelectrocute')),
    ],
  }),

  // Lua 574-599
  State<Inst, Name, DragonflySpec>({
    name: 'pound_pre',
    tags: ['busy'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.taunt_pre.name);
    },
    events: [animover(inst => inst.sg.goToState('pound'))],
    timeline: [FrameEvent(2, sound('blink'))],
  }),

  // Lua 601-644
  State<Inst, Name, DragonflySpec>({
    name: 'pound',
    tags: ['busy'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.taunt.name);
      SpawnFireFx(inst, 'tauntfire_fx');

      inst.can_ground_pound = false;
      inst.components.timer.StartTimer('groundpound_cd', TUNING.DRAGONFLY_POUND_CD);
    },
    events: [animover(inst => inst.sg.goToState('pound_post'))],
    timeline: [FrameEvent(2, groundPound), FrameEvent(9, groundPound), FrameEvent(20, groundPound)],
  }),

  // Lua 646-668
  State<Inst, Name, DragonflySpec>({
    name: 'pound_post',
    tags: ['busy'],
    onenter: inst => inst.AnimState.PlayAnimation(clips.taunt_pst.name),
    events: [toIdle],
    timeline: [FrameEvent(1, sound('blink'))],
  }),

  // Lua 670-717
  State<Inst, Name, DragonflySpec>({
    name: 'lavae',
    tags: ['busy'],
    onenter: inst => {
      inst.SetTwoFaced();
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.vomit.name);
      inst.vomitfx = inst.SpawnVomitFx(inst.getPosition(), inst.rotation);
      inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/dragonfly/vomitrumble', 'vomitrumble');
    },
    timeline: [
      FrameEvent(2, sound('blink')),
      FrameEvent(55, inst => {
        inst.SoundEmitter.KillSound('vomitrumble');
        sound('vomit')(inst);
      }),
      FrameEvent(59, inst => {
        inst.sg.mem.wantstospawn = undefined;
        if (inst.brain !== undefined) {
          inst.brain.OnSpawnLavae();
        }
      }),
    ],
    events: [toIdle],
    onexit: inst => {
      inst.SetSixFaced();
      if (inst.vomitfx) {
        inst.vomitfx.remove();
      }
      inst.vomitfx = undefined;
      inst.SoundEmitter.KillSound('vomitrumble');
    },
  }),

  // Lua 719-776
  State<Inst, Name, DragonflySpec>({
    name: 'sleep',
    tags: ['busy', 'sleeping', 'nowake', 'caninterrupt'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.land.name);
      inst.AnimState.PushAnimation(clips.land_idle.name, false);
      inst.AnimState.PushAnimation(clips.takeoff.name, false);
      inst.AnimState.PushAnimation(clips.sleep_pre.name, false);
    },
    timeline: [
      FrameEvent(14, inst => inst.SoundEmitter.KillSound('flying')),
      FrameEvent(16, inst => {
        sound('blink')(inst);
        sound('land')(inst);
        endFire(inst);
      }),
      FrameEvent(74, sound('blink')),
      FrameEvent(78, playFlying),
      FrameEvent(91, sound('blink')),
      FrameEvent(111, sound('sleep_pre')),
      FrameEvent(202, inst => {
        sound('blink')(inst);
        inst.SoundEmitter.KillSound('flying');
        inst.sg.removeStateTag('caninterrupt');
      }),
      FrameEvent(203, sound('land')),
    ],
    events: [
      Event('animqueueover', inst => {
        if (inst.AnimState.AnimDone()) {
          inst.sg.statemem.continuesleeping = true;
          inst.sg.goToState(inst.sg.mem.sleeping ? 'sleeping' : 'wake');
        }
      }),
    ],
    onexit: inst => {
      if (!inst.sg.statemem.continuesleeping) {
        //V2C: interrupted? bad! restore sound tho
        restoreFlying(inst);
        wakeSleeper(inst);
      }
    },
  }),

  // Lua 778-812
  State<Inst, Name, DragonflySpec>({
    name: 'sleeping',
    tags: ['busy', 'sleeping'],
    onenter: inst => {
      inst.AnimState.PlayAnimation(clips.sleep_loop.name);
      if (!inst.SoundEmitter.PlayingSound('sleep')) {
        inst.SoundEmitter.PlaySound('dontstarve_DLC001/creatures/dragonfly/sleep', 'sleep');
      }
    },
    events: [
      animover(inst => {
        inst.sg.statemem.continuesleeping = true;
        inst.sg.goToState('sleeping');
      }),
    ],
    onexit: inst => {
      if (!inst.sg.statemem.continuesleeping) {
        //V2C: interrupted? bad! restore sound tho
        inst.SoundEmitter.KillSound('sleep');
        playFlying(inst);
        wakeSleeper(inst);
      }
    },
  }),

  // Lua 814-852
  State<Inst, Name, DragonflySpec>({
    name: 'wake',
    tags: ['busy', 'waking', 'nosleep'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.sleep_pst.name);
      inst.SoundEmitter.KillSound('sleep');
      inst.SoundEmitter.KillSound('flying');
      sound('wake')(inst);
      if (inst.components.sleeper !== undefined && inst.components.sleeper.IsAsleep()) {
        inst.components.sleeper.WakeUp();
      }
    },
    timeline: [
      FrameEvent(16, sound('blink')),
      CommonHandlers.OnNoSleepTimeEvent<Inst, Name, DragonflySpec>(26 * FRAMES, inst => {
        playFlying(inst);
        inst.sg.removeStateTag('busy');
        inst.sg.removeStateTag('nosleep');
      }),
    ],
    events: [CommonHandlers.OnNoSleepAnimOver<Inst, Name, DragonflySpec>('idle')],
    //V2C: in case we got interrupted
    onexit: restoreFlying,
  }),

  // Lua 854-895
  State<Inst, Name, DragonflySpec>({
    name: 'death',
    tags: ['busy'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.light.set(null);
      inst.components.propagator.StopSpreading();
      inst.AnimState.PlayAnimation(clips.death.name);
      sound('death')(inst);
      inst.addTag('NOCLICK');
    },
    events: [Event('animover', inst => oncorpsedeathanimover(inst))],
    timeline: [
      FrameEvent(12, sound('blink')),
      FrameEvent(26, inst => {
        inst.SoundEmitter.KillSound('flying');
        inst.SoundEmitter.KillSound('fireflying');
      }),
      FrameEvent(28, sound('land')),
      FrameEvent(29, inst => {
        ShakeIfClose(inst);
        if (inst.persists) {
          inst.persists = false;
          inst.DropDeathLoot();
        }
      }),
      TimeEvent<Inst, Name, DragonflySpec>(5, inst => inst.erosion.start()),
    ],
    onexit: inst => {
      //Should NOT reach here!
      inst.removeTag('NOCLICK');
    },
  }),

  // Lua 897-927
  State<Inst, Name, DragonflySpec>({
    name: 'land',
    tags: ['flight', 'busy', 'noelectrocute'],
    onenter: inst => {
      inst.AnimState.PlayAnimation(clips.walk_angry.name, true);
      inst.physics.SetMotorVelOverride(0, dstUnitsToWorld(-11), 0);
    },
    onupdate: inst => {
      inst.physics.SetMotorVelOverride(0, dstUnitsToWorld(-15), 0);
      const { x, y, z } = inst.getPosition();
      if (y < dstUnitsToWorld(2) || inst.IsAsleep()) {
        inst.physics.ClearMotorVelOverride();
        inst.physics.Stop();
        inst.setPosition(x, 0, z);
        inst.physics.Teleport();
        inst.sg.goToState('idle', { softstop: true });
        ShakeIfClose(inst);
      }
    },
    onexit: inst => {
      const { x, y, z } = inst.getPosition();
      if (y > 0) {
        inst.setPosition(x, 0, z);
        inst.physics.Teleport();
      }
      inst.physics.ClearMotorVelOverride();
    },
  }),
];

// Lua 929-941
CommonStates.AddFrozenStates<Inst, Name, DragonflySpec>(
  states,
  inst => {
    //onoverridesymbols
    inst.SoundEmitter.KillSound('flying');
    endFire(inst);
  },
  playFlying, //onclearsymbols
);

/** Lua 966-973 and 1001-1008: a grounded shock that is left for something other than the knockdown. */
const shockedOnexit: Callback = inst => {
  inst.components.damagetracker.Stop();
  if (!inst.sg.statemem.continuesleeping) {
    restoreFlying(inst);
  }
};

// Lua 943-1010
CommonStates.AddElectrocuteStates<Inst, Name, DragonflySpec>(
  states,
  undefined, //timeline
  {
    //anims
    loop: inst => {
      if (inst.sg.lasttags?.has('grounded')) {
        inst.sg.addStateTag('grounded');
        inst.override_combat_fx_height = 'low';
        return clips.shock_ground_loop.name;
      }
      return undefined;
    },
    pst: inst => {
      if (inst.sg.lasttags?.has('grounded')) {
        inst.sg.addStateTag('grounded');
        return clips.shock_ground_pst.name;
      }
      return undefined;
    },
  },
  {
    //fns
    loop_onenter: inst => {
      if (inst.sg.hasStateTag('grounded')) {
        //V2C: can change this back since fx is already spawned at this point
        inst.override_combat_fx_height = undefined;
      }
    },
    loop_onexit: inst => {
      if (!inst.sg.statemem.not_interrupted && inst.sg.hasStateTag('grounded')) {
        shockedOnexit(inst);
      }
    },
    pst_onenter: inst => {
      if (inst.sg.hasStateTag('grounded') && inst.sg.lasttags?.has('_stun_finished')) {
        inst.sg.addStateTag('_stun_finished');
        inst.sg.addStateTag('nosleep');
      }
    },
    onanimover: inst => {
      if (inst.AnimState.AnimDone()) {
        if (inst.sg.hasStateTag('grounded')) {
          inst.sg.statemem.knockdown = true;
          if (inst.sg.hasStateTag('_stun_finished')) {
            if (inst.components.sleeper) {
              inst.components.sleeper.WakeUp();
            }
            inst.sg.goToState('knockdown_pst');
          } else {
            inst.sg.goToState('knockdown_idle');
          }
        } else {
          inst.sg.goToState('idle');
        }
      }
    },
    pst_onexit: inst => {
      if (!inst.sg.statemem.knockdown && inst.sg.hasStateTag('grounded')) {
        shockedOnexit(inst);
      }
    },
  },
);

// Lua 1012-1013
CommonStates.AddInitState<Inst, Name, DragonflySpec>(states, 'idle');
CommonStates.AddCorpseStates<Inst, Name, DragonflySpec>(states);

/** StateGraph("dragonfly", states, events, "init", actionhandlers), Lua 1015. */
export function DragonflyStateGraph(inst: Inst): DragonflyStateGraph {
  // Lua 93-96
  const sg = new StateGraphInstance<Inst, Name, DragonflySpec>(inst, states, [
    ActionHandler<Inst, Name, DragonflySpec>('GOHOME', 'flyaway'),
  ]);
  // Lua 98-121
  for (const event of [
    CommonHandlers.OnLocomote<Inst, Name, DragonflySpec>(false, true),
    CommonHandlers.OnFreeze<Inst, Name, DragonflySpec>(),
    CommonHandlers.OnElectrocute<Inst, Name, DragonflySpec>(),
    CommonHandlers.OnDeath<Inst, Name, DragonflySpec>(),
    CommonHandlers.OnSleepEx<Inst, Name, DragonflySpec>(),
    CommonHandlers.OnWakeEx<Inst, Name, DragonflySpec>(),
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.listenForEvent('doattack', onattackfn);
  sg.listenForEvent('attacked', onattackedfn);
  sg.listenForEvent('stunned', onstunnedfn);
  sg.listenForEvent('stun_finished', onstunfinishedfn);
  sg.listenForEvent('spawnlavae', onspawnlavae);
  //Because this comes from an event players can prevent it by having dragonfly
  //in sleep/ freeze/ knockdown states when this is triggered.
  sg.listenForEvent('transform', transform);
  sg.goToState('init');
  return sg;
}
