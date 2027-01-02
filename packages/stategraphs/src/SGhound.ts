import { luaFunction } from '../../componets/src/luaTrace';
import type { CombatInst } from '../../componets/src/combat';
import { HOUND_CONFIG as CONFIG } from '../../prefab/src/generated/hound.schema';
import { HOUNDCORPSE_CONFIG } from '../../prefab/src/generated/houndcorpse.schema';
import { MOONHOUND_CONFIG } from '../../prefab/src/generated/moonhound.schema';
import type { HoundInstance as Inst } from '../../prefab/src/hound';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { SoundEventPath } from '../../prefab/src/sound';
import { RemovePhysicsColliders } from '../../prefab/src/standardcomponents';
import { PlayFootstep } from '../../prefab/src/worldtiledefs';
import { CommonHandlers, CommonStates, oncorpsedeathanimover, should_use_corpse_state_on_load } from './commonstates';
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
import { TheWorld } from '../../prefab/src/TheWorld';

/**
 * stategraphs/SGhound.lua, for the hound, firehound, icehound, moonhound, mutatedhound, warglet and houndcorpse. Not ported, as none of
 * them reaches it or what it needs is missing:
 * - the clay hound's becomestatue event (Lua 116-120), statue, reanimatestatue and transformstatue states (Lua
 *   830-955) and their helpers, and its branches in taunt, death and the run timeline;
 * - mutated_spawn (Lua 959-979), which no source enters, and surprise_spawn (Lua 983-1005), which only
 *   giftsurprise.lua does; their clips are in the houndcorpse's hound_basic_transformation.zip.
 */
export type HoundStateName =
  | 'idle'
  | 'attack'
  | 'eat'
  | 'eat_from_loop'
  | 'eat_timeline_from_frame6'
  | 'eat_chewing'
  | 'eat_pst'
  | 'chomp_pre'
  | 'chomp_pre_from_loop'
  | 'chomp_pre_timeline_from_frame6'
  | 'chomp_loop'
  | 'chomp_pst'
  | 'hit'
  | 'startle'
  | 'taunt'
  | 'howl'
  | 'death'
  | 'forcesleep'
  | 'workmoonbase'
  | 'reanimate'
  | 'sleep'
  | 'sleeping'
  | 'wake'
  | 'run_start'
  | 'run'
  | 'run_stop'
  | 'frozen'
  | 'thaw'
  | 'electrocute'
  | 'electrocute_pst'
  | 'corpse'
  | 'corpse_idle'
  | 'corpse_hit'
  | 'corpse_prerift_mutate'
  | 'corpse_prerift_mutate_pst'
  | 'hop_pre'
  | 'hop_pst'
  | 'hop_antic'
  | 'init';
type Name = HoundStateName;

/** What prefabs/gargoyles.lua enters `reanimate` with: the pose its statue held. */
export interface ReanimateData {
  readonly anim: string;
  readonly frame?: number;
  readonly time?: number;
  readonly dead?: boolean;
}

/** The graph's statemem and mem fields, and the data its states are entered with. */
interface HoundSpec {
  mem: {
    // sg.statemem
    target: PrefabInstance | CombatInst;
    chewing: boolean;
    numlooped: number;
    forcetaunt: boolean;
    norepeat: boolean;
    count: number;
    spawnhounds: boolean;
    moonbase: PrefabInstance;
    taunted: boolean;
    dead: boolean;
    // sg.statemem of commonstates.lua
    continuesleeping: boolean;
    exitingSleep: boolean;
    thawing: boolean;
    data: unknown;
    fx: unknown;
    not_interrupted: boolean;
    swimming: boolean;
    timeout: boolean;
    tryexit: boolean;
    embarked: boolean;
    deathtimeelapsed: number;
    mutantprefab: string;
    // sg.mem: read by the lunar mutation of a corpse.
    nolunarmutate: boolean;
    // sg.mem: a warglet that was busy when its brain asked for a howl.
    dohowl: boolean;
    // sg.mem of commonstates.lua
    sleeping: boolean;
    burn_on_electrocute: boolean;
    noelectrocute: boolean;
    nocorpse: boolean;
  };
  data: {
    idle: string | undefined;
    attack: CombatInst | undefined;
    eat_pst: boolean | undefined;
    chomp_pre: PrefabInstance | undefined;
    chomp_pre_from_loop: PrefabInstance | undefined;
    chomp_pre_timeline_from_frame6: PrefabInstance | undefined;
    chomp_loop: number | undefined;
    taunt: boolean | undefined;
    howl: { readonly count?: number; readonly howl?: boolean };
    hop_pst: boolean | undefined;
    death: boolean | undefined;
    corpse_prerift_mutate: string;
    workmoonbase: PrefabInstance;
    reanimate: ReanimateData;
  };
  action: import('./bufferedaction').BufferedAction;
}

export type HoundStateGraph = StateGraphInstance<Inst, Name, HoundSpec>;
type Callback = (inst: Inst) => void;
const { clips, oceanClips } = CONFIG;
const CHEWING = 'rifts3/chewing/hounds';

/** FrameEvent(frame, fn), and the source's TimeEvent(frame * FRAMES, fn). */
const FrameEvent = (frame: number, fn: Callback) => TimeEvent<Inst, Name, HoundSpec>(frame * FRAMES, fn);
const Event = <E extends string>(name: E, fn: Parameters<typeof EventHandler<Inst, Name, E, HoundSpec>>[1]) =>
  EventHandler<Inst, Name, E, HoundSpec>(name, fn);

/** inst.SoundEmitter:PlaySound(inst.sounds[event]). */
const sound =
  (event: Exclude<keyof Inst['sounds'], 'hit'>): Callback =>
  inst =>
    inst.SoundEmitter.PlaySound(inst.sounds[event]);

/** EventHandler("animover", ...) acting once AnimDone. */
const animover = (fn: Callback) =>
  Event('animover', inst => {
    if (inst.AnimState.AnimDone()) {
      fn(inst);
    }
  });
const toIdle = animover(inst => inst.sg.goToState('idle'));

/** The chewing states' onexit: the loop sound stops unless the next state goes on chewing. */
const stopChewing: Callback = inst => {
  if (!inst.sg.statemem.chewing) {
    inst.SoundEmitter.KillSound('loop');
  }
};
const chew: Callback = inst => {
  if (!inst.SoundEmitter.PlayingSound('loop')) {
    inst.SoundEmitter.PlaySound(CHEWING, 'loop');
  }
};
/** The bite's last frames, from which the hound can move again. */
const becomeIdle: Callback = inst => {
  inst.sg.removeStateTag('busy');
  inst.sg.addStateTag('idle');
  inst.sg.addStateTag('canrotate');
};
/** `target ~= nil and target:IsValid()` */
const isValidTarget = (target: PrefabInstance | undefined): target is PrefabInstance =>
  target !== undefined && target.isValid();
/** StartAttack and ForceFacePoint(target.Transform:GetWorldPosition()). */
const lunge = (inst: Inst, target: PrefabInstance): void => {
  inst.components.combat.StartAttack();
  inst.ForceFacePoint(target.getPosition());
};
const isFrozen = (inst: Inst) => inst.components.freezable !== undefined && inst.components.freezable.IsFrozen();
/** leader ~= nil and leader:HasTag("player") */
const hasPlayerLeader = (inst: Inst): boolean => {
  const leader = inst.components.follower && inst.components.follower.GetLeader();
  return leader !== undefined && leader.hasTag('player');
};
/** AnimState:Resume(), which both of a paused state's ends call. */
const Resume: Callback = inst => {
  if (!inst.inlimbo) {
    inst.AnimState.Resume();
  }
};
const REANIMATE_DELAY = MOONHOUND_CONFIG.tuning.GARGOYLE_REANIMATE_DELAY;

// Lua 9-14
const actionhandlers = [
  ActionHandler<Inst, Name, HoundSpec>(
    'EAT',
    luaFunction('function@10', inst => (inst.sg.hasStateTag('chewing') ? 'eat_from_loop' : 'eat')),
  ),
];

// Lua 15-19
const TryHowl = luaFunction('TryHowl', (inst: Inst): boolean => {
  //warglet howl spawns hounds like a warg does. Lua gives a hound without NumHoundsToSpawn no data, on which the state's
  //onenter would fail; only the warglet's brain sends dohowl.
  inst.sg.goToState('howl', inst.NumHoundsToSpawn !== undefined ? { howl: true } : {});
  return true;
});

// Lua 23-32
const onattacked = luaFunction('SGhound.attacked', (inst: Inst, data: unknown): void => {
  //V2C: health check since corpse shares this SG
  if (inst.components.health && !inst.components.health.IsDead()) {
    if (CommonHandlers.TryElectrocuteOnAttacked(inst, data as never)) {
      return;
    } else if (!inst.sg.hasAnyStateTag('attack', 'electrocute')) {
      inst.sg.goToState('hit');
    }
  }
});

// Lua 33-40. We should use CommonHandlers.OnDeath, but SGhound has a special case for death states param.
const ondeath = luaFunction('SGhound.death', (inst: Inst, data: { readonly cause?: string } | undefined): void => {
  const use_corpse_state = should_use_corpse_state_on_load(inst, data?.cause);
  if (use_corpse_state) {
    inst.sg.goToState('corpse', true);
  } else {
    inst.sg.goToState('death', inst.sg.statemem.dead);
  }
});

// Lua 41-47
const ondoattack = luaFunction('SGhound.doattack', (inst: Inst, data: { readonly target?: CombatInst }): void => {
  if (
    !inst.components.health.IsDead() &&
    ((inst.sg.hasStateTag('hit') && !inst.sg.hasStateTag('electrocute')) || !inst.sg.hasStateTag('busy'))
  ) {
    inst.sg.goToState('attack', data.target);
  }
});

// Lua 49-58. warglet needs this, since it uses wargbrain
const ondohowl = luaFunction('SGhound.dohowl', (inst: Inst): void => {
  if (!inst.components.health.IsDead()) {
    if (inst.sg.hasStateTag('hit') || !inst.sg.hasStateTag('busy')) {
      TryHowl(inst);
    } else {
      inst.sg.mem.dohowl = true;
    }
  }
});

// Lua 66-77
const onstartle = luaFunction('SGhound.startle', (inst: Inst): void => {
  if (!(inst.sg.hasAnyStateTag('startled', 'statue') || inst.components.health.IsDead() || isFrozen(inst))) {
    if (inst.components.sleeper !== undefined && inst.components.sleeper.IsAsleep()) {
      inst.components.sleeper.WakeUp();
    }
    inst.components.combat.SetTarget(undefined);
    inst.sg.goToState('startle');
  }
});

// Lua 79-95
const onheardwhistle = luaFunction('SGhound.heardwhistle', (inst: Inst, data: { readonly musician?: CombatInst }) => {
  if (!(inst.sg.hasStateTag('statue') || inst.components.health.IsDead() || isFrozen(inst))) {
    if (inst.components.sleeper !== undefined && inst.components.sleeper.IsAsleep()) {
      inst.components.sleeper.WakeUp();
      inst.components.combat.SetTarget(undefined);
    } else {
      if (inst.components.combat.TargetIs(data.musician)) {
        inst.components.combat.SetTarget(undefined);
      }
      if (!inst.sg.hasStateTag('howling')) {
        inst.sg.goToState('howl', { count: 2 });
      }
    }
  }
});

// Lua 97-105. The brain's SelectCarcass sends it for a "creaturecorpse".
const onchomp = luaFunction('SGhound.chomp', (inst: Inst, data: { readonly target?: PrefabInstance } | undefined) => {
  if (data !== undefined && data.target !== undefined && !inst.components.health.IsDead()) {
    if (inst.sg.hasStateTag('chewing')) {
      inst.sg.goToState('chomp_pre_from_loop', data.target);
    } else if (!inst.sg.hasStateTag('busy')) {
      inst.sg.goToState('chomp_pre', data.target);
    }
  }
});

// Lua 108-113. Moon hounds
const onworkmoonbase = luaFunction(
  'SGhound.workmoonbase',
  (inst: Inst, data: { readonly moonbase?: PrefabInstance } | undefined): void => {
    if (
      data !== undefined &&
      data.moonbase !== undefined &&
      !(inst.components.health.IsDead() || inst.sg.hasStateTag('busy'))
    ) {
      inst.sg.goToState('workmoonbase', data.moonbase);
    }
  },
);

// Lua 126-142
const SpawnHound = luaFunction('SpawnHound', (inst: Inst): void => {
  const { hounded } = TheWorld.components;
  if (hounded !== undefined) {
    let num = inst.NumHoundsToSpawn!(inst);
    if (inst.max_hound_spawns !== undefined) {
      num = Math.min(num, inst.max_hound_spawns);
      inst.max_hound_spawns = inst.max_hound_spawns - num;
    }
    const pt = inst.getPosition().clone();
    for (let i = 1; i <= num; i++) {
      const hound = hounded.SummonSpawn(pt);
      if (hound !== undefined && hound.components.follower !== undefined) {
        hound.components.follower.SetLeader(inst);
      }
    }
  }
});

const states: StateDefinition<Inst, Name, HoundSpec>[] = [
  // Lua 201-218
  State<Inst, Name, HoundSpec, 'idle'>({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: (inst, playanim) => {
      if (inst.sg.mem.dohowl && TryHowl(inst)) {
        return;
      }
      sound('pant')(inst);
      inst.physics.Stop();
      if (playanim) {
        inst.AnimState.PlayAnimation(playanim);
        inst.AnimState.PushAnimation(clips.idle.name, true);
      } else {
        inst.AnimState.PlayAnimation(clips.idle.name, true);
      }
      inst.sg.setTimeout(2 * inst.random() + 0.5);
    },
  }),

  // Lua 220-250
  State<Inst, Name, HoundSpec, 'attack'>({
    name: 'attack',
    tags: ['attack', 'busy'],
    onenter: (inst, target) => {
      inst.sg.statemem.target = target;
      inst.physics.Stop();
      inst.components.combat.StartAttack();
      inst.AnimState.PlayAnimation(clips.atk_pre.name);
      inst.AnimState.PushAnimation(clips.atk.name, false);
    },
    timeline: [
      FrameEvent(14, sound('attack')),
      FrameEvent(16, inst => inst.components.combat.DoAttack(inst.sg.statemem.target as CombatInst | undefined)),
    ],
    events: [
      Event('animqueueover', inst => {
        if (inst.random() < 0.333) {
          inst.components.combat.SetTarget(undefined);
          inst.sg.goToState('taunt');
        } else {
          inst.sg.goToState('idle', clips.atk_pst.name);
        }
      }),
    ],
  }),

  // Lua 252-274
  State<Inst, Name, HoundSpec, 'eat'>({
    name: 'eat',
    tags: ['busy'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.eat_pre.name);
      sound('attack')(inst);
      const target = inst.bufferedaction!.target as PrefabInstance | undefined;
      if (isValidTarget(target)) {
        lunge(inst, target);
      }
    },
    timeline: [FrameEvent(6, inst => inst.sg.goToState('eat_timeline_from_frame6'))],
  }),

  // Lua 276-293
  State<Inst, Name, HoundSpec, 'eat_from_loop'>({
    name: 'eat_from_loop',
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.components.combat.StartAttack();
      inst.AnimState.PlayAnimation(clips.eat_pre.name);
      inst.SoundEmitter.PlaySound(inst.sounds.attack, undefined, 0.5);
      const target = inst.bufferedaction!.target as PrefabInstance | undefined;
      if (isValidTarget(target)) {
        lunge(inst, target);
      }
      inst.AnimState.SetFrame(6);
      inst.sg.goToState('eat_timeline_from_frame6');
    },
  }),

  // Lua 295-325
  State<Inst, Name, HoundSpec, 'eat_timeline_from_frame6'>({
    name: 'eat_timeline_from_frame6',
    tags: ['busy'],
    timeline: [
      FrameEvent(14 - 6, sound('bite')),
      FrameEvent(16 - 6, inst => {
        if (inst.PerformBufferedAction()) {
          inst.sg.addStateTag('chewing');
          inst.SoundEmitter.PlaySound(CHEWING, 'loop');
        }
      }),
    ],
    events: [
      animover(inst => {
        inst.sg.statemem.chewing = true;
        inst.sg.goToState(inst.sg.hasStateTag('chewing') ? 'eat_chewing' : 'eat_pst');
      }),
    ],
    onexit: stopChewing,
  }),

  // Lua 327-362
  State<Inst, Name, HoundSpec, 'eat_chewing'>({
    name: 'eat_chewing',
    tags: ['chewing', 'busy'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.eat_loop.name);
      chew(inst);
    },
    timeline: [
      FrameEvent(7, inst => {
        inst.sg.addStateTag('caninterrupt');
        inst.sg.addStateTag('wantstoeat');
      }),
    ],
    events: [
      animover(inst => {
        inst.sg.statemem.chewing = true;
        inst.sg.goToState('eat_pst', true);
      }),
    ],
    onexit: stopChewing,
  }),

  // Lua 364-407
  State<Inst, Name, HoundSpec, 'eat_pst'>({
    name: 'eat_pst',
    tags: ['busy', 'caninterrupt'],
    onenter: (inst, chewing) => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.eat_pst.name);
      if (chewing) {
        inst.sg.addStateTag('chewing');
        inst.sg.addStateTag('wantstoeat');
      }
    },
    timeline: [
      FrameEvent(6, inst => {
        if (inst.sg.hasStateTag('chewing')) {
          //eat success
          inst.components.combat.SetTarget(undefined);
          inst.sg.goToState('taunt');
        } else {
          inst.sg.removeStateTag('chewing');
          becomeIdle(inst);
          inst.SoundEmitter.KillSound('loop');
        }
      }),
    ],
    events: [toIdle],
    onexit: inst => inst.SoundEmitter.KillSound('loop'),
  }),

  // Lua 409-430
  State<Inst, Name, HoundSpec, 'chomp_pre'>({
    name: 'chomp_pre',
    tags: ['busy'],
    onenter: (inst, target) => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.eat_pre.name);
      sound('attack')(inst);
      if (isValidTarget(target)) {
        lunge(inst, target);
        inst.sg.statemem.target = target;
      }
    },
    timeline: [
      FrameEvent(6, inst =>
        inst.sg.goToState('chomp_pre_timeline_from_frame6', inst.sg.statemem.target as PrefabInstance | undefined),
      ),
    ],
  }),

  // Lua 432-448
  State<Inst, Name, HoundSpec, 'chomp_pre_from_loop'>({
    name: 'chomp_pre_from_loop',
    onenter: (inst, target) => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.eat_pre.name);
      inst.SoundEmitter.PlaySound(inst.sounds.attack, undefined, 0.5);
      if (isValidTarget(target)) {
        lunge(inst, target);
      } else {
        target = undefined;
      }
      inst.AnimState.SetFrame(6);
      inst.sg.goToState('chomp_pre_timeline_from_frame6', target);
    },
  }),

  // Lua 450-490
  State<Inst, Name, HoundSpec, 'chomp_pre_timeline_from_frame6'>({
    name: 'chomp_pre_timeline_from_frame6',
    tags: ['busy'],
    onenter: (inst, target) => {
      inst.sg.statemem.target = target;
    },
    timeline: [
      FrameEvent(14 - 6, sound('bite')),
      FrameEvent(16 - 6, inst => {
        const target = inst.sg.statemem.target as PrefabInstance | undefined;
        if (
          isValidTarget(target) &&
          inst.IsNear(target, inst.components.combat.GetHitRange() + target.getPhysicsRadius(0))
        ) {
          target.PushEvent('chomped', { eater: inst, amount: inst.chomp_power ?? 1 });
          inst.SoundEmitter.PlaySound(CHEWING, 'loop');
        } else {
          inst.sg.statemem.target = undefined;
        }
        inst.ClearBufferedAction();
      }),
    ],
    events: [
      animover(inst => {
        inst.sg.statemem.chewing = true;
        inst.sg.goToState(inst.sg.statemem.target !== undefined ? 'chomp_loop' : 'chomp_pst');
      }),
    ],
    onexit: stopChewing,
  }),

  // Lua 492-527
  State<Inst, Name, HoundSpec, 'chomp_loop'>({
    name: 'chomp_loop',
    tags: ['chewing', 'busy', 'caninterrupt'],
    onenter: (inst, numlooped) => {
      inst.sg.statemem.numlooped = numlooped ?? 1;
      inst.components.locomotor.StopMoving();
      if (!inst.AnimState.IsCurrentAnimation(clips.eat_loop.name)) {
        inst.AnimState.PlayAnimation(clips.eat_loop.name, true);
      }
      chew(inst);
      inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
    },
    ontimeout: inst => {
      const numlooped = inst.sg.statemem.numlooped!;
      inst.sg.statemem.chewing = true;
      if (numlooped === 2 && inst.random() < 0.25) {
        inst.sg.goToState('chomp_pst');
        inst.sg.statemem.forcetaunt = true;
      } else if (numlooped < 4) {
        inst.sg.goToState('chomp_loop', numlooped + 1);
      } else {
        inst.sg.goToState('chomp_pst');
      }
    },
    onexit: stopChewing,
  }),

  // Lua 529-568
  State<Inst, Name, HoundSpec, 'chomp_pst'>({
    name: 'chomp_pst',
    tags: ['busy', 'caninterrupt'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.eat_pst.name);
      //NOTE: inst.sg.statemem.forcetaunt comes from "chomp_loop"
    },
    timeline: [
      FrameEvent(6, inst => inst.SoundEmitter.KillSound('loop')),
      FrameEvent(8, inst => {
        if (inst.sg.statemem.forcetaunt || inst.random() < 0.25) {
          inst.components.combat.SetTarget(undefined);
          inst.sg.goToState('taunt');
          return;
        }
        becomeIdle(inst);
      }),
    ],
    events: [toIdle],
    onexit: inst => inst.SoundEmitter.KillSound('loop'),
  }),

  // Lua 570-583
  State<Inst, Name, HoundSpec, 'hit'>({
    name: 'hit',
    tags: ['busy', 'hit'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.hit.name);
    },
    events: [Event('animover', inst => inst.sg.goToState('idle'))],
  }),

  // Lua 585-600
  State<Inst, Name, HoundSpec, 'startle'>({
    name: 'startle',
    tags: ['busy', 'startled'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.scared_pre.name);
      inst.AnimState.PushAnimation(clips.scared_loop.name, true);
      // fncommon's hurt sound, which the mutatedhound keeps under its own inst.sounds.
      inst.SoundEmitter.PlaySound(inst.components.combat.hurtsound as SoundEventPath);
      inst.sg.setTimeout(0.8 + 0.3 * inst.random());
    },
    ontimeout: inst => {
      inst.sg.goToState('idle', clips.scared_pst.name);
    },
  }),

  // Lua 602-633
  State<Inst, Name, HoundSpec, 'taunt'>({
    name: 'taunt',
    tags: ['busy'],
    onenter: (inst, norepeat) => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.taunt.name);
      inst.sg.statemem.norepeat = norepeat;
    },
    timeline: [FrameEvent(13, sound('bark')), FrameEvent(24, sound('bark'))],
    events: [
      Event('animover', inst => {
        if (!inst.sg.statemem.norepeat && inst.random() < 0.333) {
          inst.sg.goToState('taunt', hasPlayerLeader(inst));
        } else {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),

  // Lua 635-682
  State<Inst, Name, HoundSpec, 'howl'>({
    name: 'howl',
    tags: ['busy', 'howling'],
    onenter: (inst, data) => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.howl.name);
      if (data.howl === true) {
        inst.sg.statemem.spawnhounds = true;
      } else {
        inst.sg.statemem.count = data.count ?? 0;
      }
      inst.sg.mem.dohowl = undefined;
    },
    timeline: [
      FrameEvent(0, sound('howl')),
      FrameEvent(10, inst => {
        if (inst.sg.statemem.spawnhounds) {
          SpawnHound(inst);
        }
      }),
    ],
    events: [
      Event('heardwhistle', inst => {
        inst.sg.statemem.count = 2;
      }),
      Event('animover', inst => {
        if (inst.sg.statemem.spawnhounds) {
          inst.sg.goToState('idle');
          return;
        }
        const count = inst.sg.statemem.count!;
        if (count > 0) {
          inst.sg.goToState('howl', { count: count > 1 ? count - 1 : -1 });
        } else if (count === 0 && inst.random() < 0.333) {
          inst.sg.goToState('howl', { count: hasPlayerLeader(inst) ? -1 : 0 });
        } else {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),

  // Lua 684-737
  State<Inst, Name, HoundSpec, 'death'>({
    name: 'death',
    tags: ['busy'],
    onenter: (inst, reanimating) => {
      if (reanimating) {
        inst.AnimState.Pause();
      } else {
        // Not ported (Lua 691-692): inst.death_shatter, the hedgehound's.
        inst.AnimState.PlayAnimation(clips.death.name);
        if (inst.components.amphibiouscreature !== undefined && inst.components.amphibiouscreature.in_water) {
          inst.AnimState.PushAnimation(oceanClips.death_idle.name, true);
        }
      }
      inst.physics.Stop();
      RemovePhysicsColliders(inst);
      sound('death')(inst);
      inst.DropDeathLoot();
    },
    timeline: [TimeEvent<Inst, Name, HoundSpec>(REANIMATE_DELAY, Resume)],
    // CommonHandlers.OnCorpseDeathAnimOver
    events: [Event('animover', inst => oncorpsedeathanimover(inst))],
    onexit: Resume,
  }),

  // Lua 739-747. No Lua file enters it.
  State<Inst, Name, HoundSpec, 'forcesleep'>({
    name: 'forcesleep',
    tags: ['busy', 'sleeping'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.sleep_loop.name, true);
    },
  }),

  // Lua 750-787. Moon hound
  State<Inst, Name, HoundSpec, 'workmoonbase'>({
    name: 'workmoonbase',
    tags: ['busy', 'working'],
    onenter: (inst, moonbase) => {
      inst.sg.statemem.moonbase = moonbase;
      inst.components.locomotor.Stop();
      inst.ClearBufferedAction();
      inst.AnimState.PlayAnimation(clips.atk_pre.name);
      inst.AnimState.PushAnimation(clips.atk.name, false);
    },
    timeline: [
      FrameEvent(16, inst => {
        const { moonbase } = inst.sg.statemem;
        const workable = moonbase?.components.workable;
        if (moonbase !== undefined && workable !== undefined && workable.CanBeWorked()) {
          workable.WorkedBy(inst, 1);
          SpawnPrefab('mining_fx', moonbase.getPosition());
          inst.SoundEmitter.PlaySound('dontstarve/impacts/impact_stone_wall_sharp');
        }
      }),
    ],
    events: [
      Event('animqueueover', inst => {
        inst.components.combat.SetTarget(undefined);
        if (inst.random() < 0.333) {
          inst.sg.goToState('taunt');
        } else {
          inst.sg.goToState('idle', clips.atk_pst.name);
        }
      }),
    ],
  }),

  // Lua 789-827. prefabs/gargoyles.lua enters it as a gargoyle turns back into a moonhound.
  State<Inst, Name, HoundSpec, 'reanimate'>({
    name: 'reanimate',
    tags: ['busy'],
    onenter: (inst, data) => {
      inst.sg.statemem.taunted = data.anim === 'taunt';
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
    timeline: [TimeEvent<Inst, Name, HoundSpec>(REANIMATE_DELAY, Resume)],
    events: [Event('animover', inst => inst.sg.goToState(inst.sg.statemem.taunted ? 'idle' : 'taunt'))],
    onexit: Resume,
  }),
];

/** SpawnPrefab("splash_green").Transform:SetPosition(inst.Transform:GetWorldPosition()) */
const splash: Callback = inst => {
  SpawnPrefab('splash_green', inst.getPosition());
};
// Lua 1008-1036
CommonStates.AddAmphibiousCreatureHopStates(
  states as never,
  { swimming_clear_collision_frame: 9 * FRAMES },
  undefined,
  {
    hop_pre: [
      FrameEvent(0, inst => {
        if (inst.hasTag('swimming')) {
          splash(inst);
        }
      }),
    ],
    hop_pst: [
      FrameEvent(4, inst => {
        if (inst.hasTag('swimming')) {
          inst.components.locomotor.Stop();
          splash(inst);
        }
      }),
      FrameEvent(6, inst => {
        if (!inst.hasTag('swimming')) {
          inst.components.locomotor.StopMoving();
        }
      }),
    ],
  } as never,
);

// Lua 1038-1044
CommonStates.AddSleepStates(states, { sleeptimeline: [FrameEvent(30, sound('sleep'))] });

// Lua 1046-1074. Not ported: the "clay" footstep.
const step: Callback = inst => {
  if (inst.hasTag('swimming')) {
    inst.SoundEmitter.PlaySound('turnoftides/common/together/water/splash/jump_small', undefined, 0.25);
  } else {
    PlayFootstep(inst);
  }
};
CommonStates.AddRunStates(states, {
  runtimeline: [
    FrameEvent(0, inst => {
      sound('growl')(inst);
      step(inst);
    }),
    FrameEvent(4, step),
  ],
});

// Lua 160-170
const ShowEyeFX = luaFunction('ShowEyeFX', (inst: Inst): void => {
  if (inst._eyeflames !== undefined) {
    inst._eyeflames.set(true);
  }
});
const HideEyeFX = luaFunction('HideEyeFX', (inst: Inst): void => {
  if (inst._eyeflames !== undefined) {
    inst._eyeflames.set(false);
  }
});

CommonStates.AddFrozenStates(states, HideEyeFX, ShowEyeFX);
CommonStates.AddElectrocuteStates(states);
// Lua 1076-1086
CommonStates.AddCorpseStates(
  states,
  {
    corpse: inst => {
      const { amphibiouscreature } = inst.components;
      return amphibiouscreature !== undefined && amphibiouscreature.in_water
        ? [oceanClips.death_idle.name, true]
        : undefined;
    },
  },
  undefined,
  // StateGraph("hound").."corpse"
  HOUNDCORPSE_CONFIG.prefab,
);
// Lua 1088-1120
const SoundFrameEvent = (frame: number, path: SoundEventPath) =>
  FrameEvent(frame, inst => inst.SoundEmitter.PlaySound(path));
CommonStates.AddLunarPreRiftMutationStates(
  states,
  {
    mutate_timeline: [
      SoundFrameEvent(11, 'lunarhail_event/creatures/lunar_mutation/mutate_crack_thump'),
      SoundFrameEvent(21, 'turnoftides/creatures/together/mutated_hound/punch'),
      SoundFrameEvent(31, 'dontstarve/movement/body_fall'),
      SoundFrameEvent(40, 'turnoftides/creatures/together/mutated_hound/punch'),
      SoundFrameEvent(47, 'turnoftides/creatures/together/mutated_hound/punch'),
      SoundFrameEvent(54, 'turnoftides/creatures/together/mutated_hound/punch'),
      SoundFrameEvent(59, 'lunarhail_event/creatures/lunar_mutation/mutate_crack_thump'),
      SoundFrameEvent(73, 'lunarhail_event/creatures/lunar_mutation/mutate_crack_thump'),
    ],
    mutatepst_timeline: [FrameEvent(18, sound('howl'))],
  },
  {
    mutate: HOUNDCORPSE_CONFIG.clips.mutated_hound_reviving.name,
    mutate_pst: HOUNDCORPSE_CONFIG.clips.mutated_hound_spawn.name,
  },
  {
    mutate_onenter: inst => {
      inst.SoundEmitter.PlaySound('turnoftides/creatures/together/mutated_hound/mutate');
      inst.SoundEmitter.PlaySound('turnoftides/creatures/together/mutated_hound/punch');
    },
  },
  { mutated_spawn_timing: 104 * FRAMES, post_mutate_state: 'taunt' },
);
CommonStates.AddInitState(states, 'taunt');

/** StateGraph("hound", states, events, "init", actionhandlers): init enters taunt at once. */
export function HoundStateGraph(inst: Inst): HoundStateGraph {
  const sg = new StateGraphInstance<Inst, Name, HoundSpec>(inst, states, actionhandlers);
  // Lua 21-124
  sg.listenForEvent('attacked', onattacked);
  sg.listenForEvent('death', (inst, data) => ondeath(inst, data as { cause?: string } | undefined));
  sg.listenForEvent('doattack', (inst, data) => ondoattack(inst, data as { target?: CombatInst }));
  sg.listenForEvent('dohowl', ondohowl);
  for (const event of [
    CommonHandlers.OnSleep<Inst, Name, HoundSpec>(),
    CommonHandlers.OnHop<Inst, Name, HoundSpec>(),
    CommonHandlers.OnLocomote<Inst, Name, HoundSpec>(true, false),
    CommonHandlers.OnFreeze<Inst, Name, HoundSpec>(),
    CommonHandlers.OnElectrocute<Inst, Name, HoundSpec>(),
  ]) {
    sg.listenForEvent(event.name, event.fn as (inst: Inst, data: unknown) => void);
  }
  sg.listenForEvent('startle', onstartle);
  sg.listenForEvent('heardwhistle', (inst, data) => onheardwhistle(inst, data as { musician?: CombatInst }));
  sg.listenForEvent('chomp', (inst, data) => onchomp(inst, data as { target?: PrefabInstance } | undefined));
  sg.listenForEvent('workmoonbase', (inst, data) =>
    onworkmoonbase(inst, data as { moonbase?: PrefabInstance } | undefined),
  );
  // Lua 123
  const corpsechomped = CommonHandlers.OnCorpseChomped<Inst, Name, HoundSpec>();
  sg.listenForEvent('chomped', corpsechomped.fn as (inst: Inst, data: unknown) => void);
  sg.goToState('init');
  return sg;
}
