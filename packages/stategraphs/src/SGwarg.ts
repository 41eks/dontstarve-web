import type { CombatInst } from '../../componets/src/combat';
import { GetTime } from '../../componets/src/gameTimeScheduler';
import { luaFunction } from '../../componets/src/luaTrace';
import { WARG_CONFIG as CONFIG } from '../../prefab/src/generated/warg.schema';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import type { WargInstance as Inst } from '../../prefab/src/warg';
import { PlayFootstep } from '../../prefab/src/worldtiledefs';
import { CommonHandlers, CommonStates, oncorpsedeathanimover } from './commonstates';
import { EventHandler, FRAMES, State, StateGraphInstance, TimeEvent, type StateDefinition } from './stategraph';

/**
 * stategraphs/SGwarg.lua, for the warg. Not ported, as only the other prefabs of warg.lua reach them:
 * - the mutatedwarg's flamethrower (Lua 14-17, 37-136, 851-1126) and stagger (TryStagger, Lua 28-31; 1128-1275), whose
 *   mem.dostagger nothing sets for a warg, and the staggered electrocute clips (Lua 1346-1383);
 * - the gingerbreadwarg's attack_icing and gingerbread_intro (Lua 20-21, 656-729);
 * - the claywarg's becomestatue event (Lua 205-209), its statue states (Lua 731-848), their helpers (Lua 215-264) and
 *   its branches of death and the run timeline;
 * - AddLunarRiftMutationStates (Lua 1386-1416): no lunar rift mutation is ported;
 * - the GOHOME action handler (Lua 6): its state "action" is in no Lua of the graph.
 */
export type WargStateName =
  | 'idle'
  | 'hit'
  | 'spawn_shake'
  | 'death'
  | 'attack'
  | 'chomp_pre'
  | 'chomp_pre_from_loop'
  | 'chomp_pre_timeline_from_frame1'
  | 'chomp_loop'
  | 'chomp_pst'
  | 'howl'
  | 'corpse'
  | 'corpse_idle'
  | 'corpse_hit'
  | 'run_start'
  | 'run'
  | 'run_stop'
  | 'sleep'
  | 'sleeping'
  | 'wake'
  | 'frozen'
  | 'thaw'
  | 'electrocute'
  | 'electrocute_pst'
  | 'init';
type Name = WargStateName;

/** The graph's statemem and mem fields, and the data its states are entered with. */
interface WargSpec {
  mem: {
    // sg.statemem
    target: PrefabInstance | CombatInst;
    doattack: CombatInst;
    numlooped: number;
    count: number;
    // sg.statemem of commonstates.lua
    continuesleeping: boolean;
    exitingSleep: boolean;
    thawing: boolean;
    data: unknown;
    fx: unknown;
    not_interrupted: boolean;
    deathtimeelapsed: number;
    // sg.mem: a howl asked for while it was busy.
    dohowl: boolean;
    // sg.mem of commonstates.lua
    sleeping: boolean;
    burn_on_electrocute: boolean;
    noelectrocute: boolean;
    nocorpse: boolean;
    nolunarmutate: boolean;
  };
  data: {
    attack: CombatInst | undefined;
    chomp_pre: PrefabInstance | undefined;
    chomp_pre_from_loop: PrefabInstance | undefined;
    chomp_pre_timeline_from_frame1: PrefabInstance | undefined;
    chomp_loop: number | undefined;
    howl: { readonly count: number } | undefined;
  };
  action: import('./bufferedaction').BufferedAction;
}

export type WargStateGraph = StateGraphInstance<Inst, Name, WargSpec>;
type Callback = (inst: Inst) => void;
const { clips, tuning } = CONFIG;

/** FrameEvent(frame, fn), and the source's TimeEvent(frame * FRAMES, fn). */
const FrameEvent = (frame: number, fn: Callback) => TimeEvent<Inst, Name, WargSpec>(frame * FRAMES, fn);
const Event = <E extends string>(name: E, fn: Parameters<typeof EventHandler<Inst, Name, E, WargSpec>>[1]) =>
  EventHandler<Inst, Name, E, WargSpec>(name, fn);

/** EventHandler("animover", ...) acting once AnimDone. */
const animover = (fn: Callback) =>
  Event('animover', inst => {
    if (inst.AnimState.AnimDone()) {
      fn(inst);
    }
  });
const toIdle = animover(inst => inst.sg.goToState('idle'));
/** `target ~= nil and target:IsValid()` */
const isValidTarget = (target: PrefabInstance | undefined): target is PrefabInstance =>
  target !== undefined && target.isValid();
/** StartAttack and ForceFacePoint(target.Transform:GetWorldPosition()). */
const lunge = (inst: Inst, target: PrefabInstance): void => {
  inst.components.combat.StartAttack();
  inst.ForceFacePoint(target.getPosition());
};

// Lua 9-25. Not ported: the flamethrower (Lua 14-17) and attack_icing (Lua 19-20).
const ChooseAttack = luaFunction('ChooseAttack', (inst: Inst, target: CombatInst | undefined): boolean => {
  target = target ?? inst.components.combat.target;
  if (target !== undefined && !(target as unknown as PrefabInstance).isValid()) {
    target = undefined;
  }

  inst.sg.goToState('attack', target);
  return true;
});

// Lua 33-36
const TryHowl = luaFunction('TryHowl', (inst: Inst): boolean => {
  inst.sg.goToState('howl');
  return true;
});

// Lua 147-160. Not ported (Lua 153-154): the hit of a staggered one.
const onattacked = luaFunction('SGwarg.attacked', (inst: Inst, data: unknown): void => {
  //V2C: health check since corpse shares this SG
  if (inst.components.health && !inst.components.health.IsDead()) {
    if (CommonHandlers.TryElectrocuteOnAttacked(inst, data as never)) {
      return;
    } else if (!inst.sg.hasStateTag('busy') || inst.sg.hasAnyStateTag('caninterrupt', 'frozen')) {
      if (!CommonHandlers.HitRecoveryDelay(inst)) {
        inst.sg.goToState('hit');
      }
    }
  }
});

// Lua 161-165
const ondoattack = luaFunction('SGwarg.doattack', (inst: Inst, data: { readonly target?: CombatInst } | undefined) => {
  if (!(inst.sg.hasStateTag('busy') || inst.components.health.IsDead())) {
    ChooseAttack(inst, data?.target);
  }
});

// Lua 166-174
const ondohowl = luaFunction('SGwarg.dohowl', (inst: Inst): void => {
  if (!inst.components.health.IsDead()) {
    if (!inst.sg.hasStateTag('busy')) {
      TryHowl(inst);
    } else {
      inst.sg.mem.dohowl = true;
    }
  }
});

// Lua 175-192
const onheardwhistle = luaFunction('SGwarg.heardwhistle', (inst: Inst, data: { readonly musician?: CombatInst }) => {
  if (
    !(
      inst.sg.hasStateTag('statue') ||
      inst.hasTag('lunar_aligned') ||
      inst.components.health.IsDead() ||
      (inst.components.freezable !== undefined && inst.components.freezable.IsFrozen())
    )
  ) {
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

// Lua 194-202
const onchomp = luaFunction('SGwarg.chomp', (inst: Inst, data: { readonly target?: PrefabInstance } | undefined) => {
  if (data !== undefined && data.target !== undefined && !inst.components.health.IsDead()) {
    if (inst.sg.hasStateTag('chewing')) {
      inst.sg.goToState('chomp_pre_from_loop', data.target);
    } else if (!inst.sg.hasStateTag('busy')) {
      inst.sg.goToState('chomp_pre', data.target);
    }
  }
});

// Not ported in these states: TryStagger(inst), for the mem.dostagger of a mutatedwarg.
const states: StateDefinition<Inst, Name, WargSpec>[] = [
  // Lua 268-292. inst.noidlesound is the clay warg's.
  State<Inst, Name, WargSpec, 'idle'>({
    name: 'idle',
    tags: ['idle'],
    onenter: inst => {
      if (inst.sg.mem.dohowl && TryHowl(inst)) {
        return;
      }

      inst.components.locomotor.StopMoving();
      if (!inst.AnimState.IsCurrentAnimation(clips.idle_loop.name)) {
        inst.AnimState.PlayAnimation(clips.idle_loop.name, true);
      }
      inst.SoundEmitter.PlaySound(inst.sounds.idle);
      inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
    },
    ontimeout: inst => {
      inst.sg.goToState('idle');
    },
  }),

  // Lua 294-337
  State<Inst, Name, WargSpec, 'hit'>({
    name: 'hit',
    tags: ['hit', 'busy'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.hit.name);
      inst.SoundEmitter.PlaySound(inst.sounds.hit);
      CommonHandlers.UpdateHitRecoveryDelay(inst);
    },
    timeline: [
      FrameEvent(9, inst => {
        if (
          (inst.sg.mem.dohowl && TryHowl(inst)) ||
          (inst.sg.statemem.doattack !== undefined && ChooseAttack(inst, inst.sg.statemem.doattack))
        ) {
          return;
        }
        inst.sg.statemem.doattack = undefined;
        inst.sg.removeStateTag('busy');
      }),
    ],
    events: [
      Event('doattack', (inst, data) => {
        const target = (data as { readonly target?: CombatInst } | undefined)?.target;
        if (!inst.sg.hasStateTag('busy')) {
          ChooseAttack(inst, target);
        } else {
          inst.sg.statemem.doattack = target;
        }
        return true;
      }),
      toIdle,
    ],
  }),

  // Lua 339-366
  State<Inst, Name, WargSpec, 'spawn_shake'>({
    name: 'spawn_shake',
    tags: ['busy', 'invisible', 'noattack', 'temp_invincible', 'noelectrocute'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.spawn_shake.name);
      inst.SoundEmitter.PlaySound('dontstarve/common/deathpoof');
    },
    timeline: [
      FrameEvent(3, inst => {
        inst.sg.removeStateTag('invisible');
        inst.sg.removeStateTag('noattack');
        inst.sg.removeStateTag('temp_invincible');
      }),
    ],
    events: [animover(inst => inst.sg.goToState('howl'))],
  }),

  // Lua 368-417. burnable.nocharring (Lua 388-391, 406-410) is the mutatedwarg's.
  State<Inst, Name, WargSpec, 'death'>({
    name: 'death',
    tags: ['dead', 'busy', 'noattack'],
    onenter: inst => {
      inst.components.locomotor.Stop();
      inst.AnimState.PlayAnimation(clips.death.name);
      inst.DropDeathLoot();
      inst.SoundEmitter.PlaySound(inst.sounds.death);
    },
    // CommonHandlers.OnCorpseDeathAnimOver
    events: [Event('animover', inst => oncorpsedeathanimover(inst))],
  }),

  // Lua 419-460
  State<Inst, Name, WargSpec, 'attack'>({
    name: 'attack',
    tags: ['attack', 'busy'],
    onenter: (inst, target) => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.atk.name);
      inst.SoundEmitter.PlaySound(inst.sounds.attack);
      const at = target as unknown as PrefabInstance | undefined;
      if (isValidTarget(at)) {
        if (inst.components.combat.TargetIs(target)) {
          inst.components.combat.StartAttack();
        }
        inst.ForceFacePoint(at.getPosition());
        inst.sg.statemem.target = target;
      }
    },
    timeline: [
      FrameEvent(11, inst => {
        inst.components.combat.DoAttack();
      }),
      FrameEvent(20, inst => {
        inst.sg.addStateTag('caninterrupt');
      }),
      FrameEvent(31, inst => {
        inst.sg.removeStateTag('busy');
      }),
    ],
    events: [toIdle],
  }),

  // Lua 462-483
  State<Inst, Name, WargSpec, 'chomp_pre'>({
    name: 'chomp_pre',
    tags: ['busy'],
    onenter: (inst, target) => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.eat_pre.name);
      inst.SoundEmitter.PlaySound(inst.sounds.attack);
      if (isValidTarget(target)) {
        lunge(inst, target);
        inst.sg.statemem.target = target;
      }
    },
    timeline: [
      FrameEvent(1, inst => {
        inst.sg.goToState('chomp_pre_timeline_from_frame1', inst.sg.statemem.target as PrefabInstance | undefined);
      }),
    ],
  }),

  // Lua 485-501
  State<Inst, Name, WargSpec, 'chomp_pre_from_loop'>({
    name: 'chomp_pre_from_loop',
    onenter: (inst, target) => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.eat_pre.name);
      inst.SoundEmitter.PlaySound(inst.sounds.attack, undefined, 0.75);
      if (isValidTarget(target)) {
        lunge(inst, target);
      } else {
        target = undefined;
      }
      inst.AnimState.SetFrame(1);
      inst.sg.goToState('chomp_pre_timeline_from_frame1', target);
    },
  }),

  // Lua 503-537
  State<Inst, Name, WargSpec, 'chomp_pre_timeline_from_frame1'>({
    name: 'chomp_pre_timeline_from_frame1',
    tags: ['busy'],
    onenter: (inst, target) => {
      inst.sg.statemem.target = target;
    },
    timeline: [
      FrameEvent(12 - 1, inst => {
        const target = inst.sg.statemem.target as PrefabInstance | undefined;
        if (
          isValidTarget(target) &&
          inst.IsNear(target, inst.components.combat.GetHitRange() + target.getPhysicsRadius(0))
        ) {
          target.PushEvent('chomped', { eater: inst, amount: 2 });
        } else {
          inst.sg.statemem.target = undefined;
        }
        inst.ClearBufferedAction();
      }),
    ],
    events: [
      animover(inst => {
        inst.sg.goToState(inst.sg.statemem.target !== undefined ? 'chomp_loop' : 'chomp_pst');
      }),
    ],
  }),

  // Lua 539-562
  State<Inst, Name, WargSpec, 'chomp_loop'>({
    name: 'chomp_loop',
    tags: ['chewing', 'busy', 'caninterrupt'],
    onenter: (inst, numlooped) => {
      inst.sg.statemem.numlooped = numlooped ?? 1;
      inst.components.locomotor.StopMoving();
      if (!inst.AnimState.IsCurrentAnimation(clips.eat_loop.name)) {
        inst.AnimState.PlayAnimation(clips.eat_loop.name, true);
      }
      inst.SoundEmitter.PlaySound('rifts3/chewing/warg');
      inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
    },
    ontimeout: inst => {
      const numlooped = inst.sg.statemem.numlooped!;
      if (numlooped > 1 && inst.sg.mem.dohowl) {
        inst.sg.goToState('chomp_pst');
      } else if (numlooped < 4) {
        inst.sg.goToState('chomp_loop', numlooped + 1);
      } else {
        inst.sg.goToState('chomp_pst');
      }
    },
  }),

  // Lua 564-591
  State<Inst, Name, WargSpec, 'chomp_pst'>({
    name: 'chomp_pst',
    tags: ['busy', 'caninterrupt'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.eat_pst.name);
    },
    timeline: [
      FrameEvent(8, inst => {
        if (inst.sg.mem.dohowl && TryHowl(inst)) {
          return;
        }
        inst.sg.removeStateTag('busy');
      }),
    ],
    events: [toIdle],
  }),

  // Lua 593-653
  State<Inst, Name, WargSpec, 'howl'>({
    name: 'howl',
    tags: ['busy', 'howling'],
    onenter: (inst, data) => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.howl.name);
      inst.SoundEmitter.PlaySound(inst.sounds.howl);
      inst.sg.statemem.count = data?.count;
      inst.sg.mem.dohowl = undefined;
    },
    timeline: [
      FrameEvent(10, inst => {
        if (inst.sg.statemem.count === undefined) {
          const hounds = inst.SpawnHounds(inst);
          if (hounds !== undefined) {
            const t = GetTime();
            for (const v of hounds) {
              //for brain, so hounds called in mid-fight won't go for carcass right away
              const delay = 4 + Math.random() * 2;
              // The caves' worms have a combat too.
              v.components.combat.lastwasattackedtime = t - tuning.HOUND_FIND_CARCASS_DELAY + delay;
            }
          }
          inst.sg.mem.dohowl = undefined;
        }
      }),
      FrameEvent(36, inst => {
        const { count } = inst.sg.statemem;
        if (count === undefined || count <= 1) {
          inst.sg.addStateTag('caninterrupt');
        }
      }),
      FrameEvent(45, inst => {
        if (inst.sg.hasStateTag('caninterrupt')) {
          inst.sg.removeStateTag('busy');
        }
      }),
    ],
    events: [
      Event('heardwhistle', inst => {
        if (!inst.hasTag('lunar_aligned')) {
          inst.sg.statemem.count = 2;
          inst.sg.removeStateTag('caninterrupt');
          inst.sg.addStateTag('busy');
        }
      }),
      Event('animover', inst => {
        const { count } = inst.sg.statemem;
        if (count !== undefined && count > 1) {
          inst.sg.goToState('howl', { count: count - 1 });
        } else {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
];

// Lua 1284-1292. The wargcorpse of prefabs/corpses.lua, left for the lunar rift alone, is not ported.
CommonStates.AddCorpseStates<Inst, Name, WargSpec>(states, undefined, {
  corpseonerode: inst => {
    const { burnable } = inst.components;
    if (burnable && burnable.IsBurning()) {
      burnable.fastextinguish = true;
      burnable.KillFX();
    }
  },
});

// Lua 1293-1306
CommonStates.AddRunStates(states, {
  runtimeline: [
    FrameEvent(5, inst => {
      PlayFootstep(inst);
      inst.SoundEmitter.PlaySound(inst.sounds.idle);
    }),
  ],
});

// Lua 1308-1340
CommonStates.AddSleepExStates<Inst, Name, WargSpec>(
  states,
  {
    starttimeline: [
      FrameEvent(22, inst => {
        inst.sg.removeStateTag('caninterrupt');
      }),
    ],
    sleeptimeline: [FrameEvent(0, inst => inst.SoundEmitter.PlaySound(inst.sounds.sleep))],
    waketimeline: [
      CommonHandlers.OnNoSleepFrameEvent<Inst, Name, WargSpec>(
        18,
        luaFunction('function@1322', (inst: Inst): void => {
          inst.sg.removeStateTag('nosleep');
          inst.sg.addStateTag('caninterrupt');
        }),
      ),
      FrameEvent(24, inst => {
        inst.sg.removeStateTag('busy');
      }),
    ],
  },
  {
    onsleep: luaFunction('onsleep', (inst: Inst): void => {
      inst.sg.addStateTag('caninterrupt');
      inst.sg.mem.dohowl = undefined;
    }),
  },
);

// Lua 1342-1384, 1418. HideEyeFX and ShowEyeFX are the clay warg's eye flames.
CommonStates.AddFrozenStates(states);
CommonStates.AddElectrocuteStates(states);
CommonStates.AddInitState(states, 'idle');

/** StateGraph("warg", states, events, "init", actionhandlers): init enters idle at once. */
export function WargStateGraph(inst: Inst): WargStateGraph {
  const sg = new StateGraphInstance<Inst, Name, WargSpec>(inst, states, []);
  // Lua 138-212
  for (const event of [
    CommonHandlers.OnSleepEx<Inst, Name, WargSpec>(),
    CommonHandlers.OnWakeEx<Inst, Name, WargSpec>(),
    CommonHandlers.OnFreeze<Inst, Name, WargSpec>(),
    CommonHandlers.OnElectrocute<Inst, Name, WargSpec>(),
    CommonHandlers.OnDeath<Inst, Name, WargSpec>(),
    CommonHandlers.OnLocomote<Inst, Name, WargSpec>(true, false),
  ]) {
    sg.listenForEvent(event.name, event.fn as (inst: Inst, data: unknown) => void);
  }
  sg.listenForEvent('attacked', onattacked);
  sg.listenForEvent('doattack', (inst, data) => ondoattack(inst, data as { target?: CombatInst } | undefined));
  sg.listenForEvent('dohowl', ondohowl);
  sg.listenForEvent('heardwhistle', (inst, data) => onheardwhistle(inst, data as { musician?: CombatInst }));
  sg.listenForEvent('chomp', (inst, data) => onchomp(inst, data as { target?: PrefabInstance } | undefined));
  const corpsechomped = CommonHandlers.OnCorpseChomped<Inst, Name, WargSpec>();
  sg.listenForEvent('chomped', corpsechomped.fn as (inst: Inst, data: unknown) => void);
  sg.goToState('init');
  return sg;
}
