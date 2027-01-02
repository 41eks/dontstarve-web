import type { DynamicShadow } from '../../prefab/src/dynamicShadow';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { Vector3 } from 'three';
import { isValidInst, type CombatInst } from '../../componets/src/combat';
import type { EventData } from '../../componets/src/entityEvents';
import type { FireDamageDoer } from '../../componets/src/health';
import { luaFunction } from '../../componets/src/luaTrace';
import { FRUITDRAGON_CONFIG } from '../../prefab/src/generated/fruitdragon.schema';
import type { SoundEventPath } from '../../prefab/src/sound';
import {
  CommonHandlers,
  CommonStates,
  type CommonStatesInst,
  type ElectrocuteEventData,
  type FallHost,
  type FallMem,
  type KnockbackHost,
  type KnockbackMem,
} from './commonstates';
import {
  type StateGraphOwner,
  EventHandler,
  FRAMES,
  StateGraphInstance,
  TimeEvent,
  type StateDefinition,
  type TimelineEvent,
} from './stategraph';
import { PlayFootstep, type FootstepInst } from '../../prefab/src/worldtiledefs';
import { TheSim } from '../../prefab/src/TheSim';

/**
 * stategraphs/SGfruitdragon.lua. Its CommonHandlers and CommonStates come from the shared commonstates.ts. Not ported:
 * the GOHOME action handler (Lua 8; the graph declares no `gohome` state and nothing pushes GOHOME to a
 * fruit dragon).
 */
export type FruitDragonStateName =
  | 'idle'
  | 'do_ripen'
  | 'do_unripen'
  | 'attack'
  | 'attack_fire'
  | 'challenge_attack_pre'
  | 'challenge_attack'
  | 'challenge_attack_pst'
  | 'challenge_win'
  | 'challenge_lose'
  | 'hit'
  | 'death'
  | 'walk_start'
  | 'walk'
  | 'walk_stop'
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
  | 'knockback'
  | 'knockbacklanded'
  | 'sink'
  | 'washed_ashore'
  | 'abyss_fall'
  | 'abyss_drop';

/** fruitdragon.lua fruit_dragon_sounds, keyed as the states play them. */
export type FruitDragonSounds = Readonly<
  Record<
    | 'idle'
    | 'death'
    | 'eat'
    | 'onhit'
    | 'sleep_loop'
    | 'stretch'
    | 'do_unripen'
    | 'attack'
    | 'attack_fire'
    | 'challenge_pre'
    | 'challenge'
    | 'challenge_pst'
    | 'challenge_win'
    | 'challenge_lose',
    SoundEventPath
  >
> & {
  /** commonstates.lua's hit and electrocute states play inst.sounds.hit, which this table leaves nil. */
  readonly hit?: undefined;
};

/** What attack_fire's ring reaches: things with health, and burnables. */
export interface FruitDragonFireTarget {
  isValid(): boolean;
  hasTag(tag: string): boolean;
  getPosition(): Vector3;
  getPhysicsRadius(fallback: number): number;
  readonly components: {
    readonly health?: {
      IsDead(): boolean;
      DoFireDamage(amount: number, doer?: FireDamageDoer, instant?: boolean): void;
    };
    readonly burnable?: { Ignite(immediate?: boolean, source?: object): void };
    readonly fueled?: unknown;
  };
}

/** The fruit dragon as its stategraph reads and drives it. */
export interface FruitDragonStateInst
  extends StateGraphOwner,
    CommonStatesInst,
    Omit<FallHost, 'sg' | 'components' | 'AnimState' | 'DynamicShadow' | 'physics' | 'getPosition'>,
    Omit<KnockbackHost, 'sg' | 'components' | 'AnimState' | 'SoundEmitter' | 'physics' | 'getPosition'>,
    FireDamageDoer,
    FootstepInst {
  readonly sg: FruitDragonStateGraph & CommonStatesInst['sg'];
  readonly DynamicShadow: DynamicShadow;
  readonly components: CommonStatesInst['components'] &
    FallHost['components'] &
    KnockbackHost['components'] & {
      health: { IsDead(): boolean };
      locomotor: {
        StopMoving(): void;
        WalkForward(): void;
        RunForward(): void;
        WantsToMoveForward(): boolean;
        WantsToRun(): boolean;
      };
      combat: NonNullable<CommonStatesInst['components']['combat']> & {
        DoAttack(
          target?: CombatInst,
          weapon?: undefined,
          projectile?: undefined,
          stimuli?: undefined,
          instancemult?: number,
        ): void;
        HasTarget(): boolean;
      };
      timer: {
        TimerExists(name: string): boolean;
        StopTimer(name: string): void;
        StartTimer(name: string, time: number): void;
      };
    };
  readonly AnimState: FallHost['AnimState'] &
    CommonStatesInst['AnimState'] & {
      GetCurrentAnimationLength(): number;
      PushAnimation(name: string, loop?: boolean): void;
    };
  readonly SoundEmitter: NonNullable<CommonStatesInst['SoundEmitter']>;
  readonly sounds: FruitDragonSounds;
  /** inst.Light:Enable. */
  readonly Light: { Enable(enable: boolean): void };
  readonly _is_ripe: boolean;
  readonly _ripen_pending?: boolean;
  readonly _unripen_pending?: boolean;
  MakeRipe(): void;
  MakeUnripe(): void;
  getPosition(): Vector3;
  IsNear(other: FruitDragonFireTarget, dist: number): boolean;
}

interface FruitDragonSpec {
  mem: {
    /** sg.statemem: the fields commonstates.lua and the graph's own states keep. */
    thawing: boolean;
    data: unknown;
    fx: unknown;
    not_interrupted: boolean;
    target: CombatInst | undefined;
    num_loops: number;
    /** sg.mem, kept across states: the fields commonstates.lua reads. */
    burn_on_electrocute: boolean;
    noelectrocute: boolean;
    nocorpse: boolean;
  } & Required<FallMem & KnockbackMem>;
  data: {};
  action: import('./bufferedaction').BufferedAction;
}
export type FruitDragonStateGraph = StateGraphInstance<FruitDragonStateInst, FruitDragonStateName, FruitDragonSpec>;
type State = StateDefinition<FruitDragonStateInst, FruitDragonStateName, FruitDragonSpec>;
type Callback = (inst: FruitDragonStateInst) => void;
type Timeline = TimelineEvent<FruitDragonStateInst, FruitDragonStateName, FruitDragonSpec>;
const Event = <E extends string>(name: E, fn: (inst: FruitDragonStateInst, data: EventData<E>) => void) =>
  EventHandler<FruitDragonStateInst, FruitDragonStateName, E, FruitDragonSpec>(name, fn);
const Time = (time: number, fn: Callback): Timeline => TimeEvent(time, fn);

const { tuning } = FRUITDRAGON_CONFIG;

/** Lua 3-4. */
const ATTACK_FIRE_CANT_TAGS = ['fruitdragon', 'INLIMBO'];
const ATTACK_FIRE_ONEOF_TAGS = ['_health', 'canlight'];
/**
 * TheSim:FindEntities' mustoneoftags over ATTACK_FIRE_ONEOF_TAGS. "_health" is the health replica's tag, which no TS
 * entity carries, so a health component stands for it.
 */
const hasOneOfFireTags = (ent: FruitDragonFireTarget) =>
  ATTACK_FIRE_ONEOF_TAGS.some(tag => (tag === '_health' ? ent.components.health !== undefined : ent.hasTag(tag)));

/** Lua 21-31. */
const ondoattack = luaFunction('function@21', (inst: FruitDragonStateInst, data: EventData<'doattack'>): void => {
  if (
    inst.components.health &&
    !inst.components.health.IsDead() &&
    (!inst.sg.hasStateTag('busy') || (inst.sg.hasStateTag('hit') && !inst.sg.hasStateTag('electrocute')))
  ) {
    if (isValidInst(data.target!) && data.target!.hasTag('fruitdragon')) {
      inst.sg.goToState('challenge_attack_pre');
    } else {
      inst.sg.goToState(
        inst._is_ripe && !inst.components.timer.TimerExists('fire_cd') ? 'attack_fire' : 'attack',
        data.target,
      );
    }
  }
});

/** Lua 33-41. */
const onattacked = luaFunction('function@33', (inst: FruitDragonStateInst, data: EventData<'attacked'>): void => {
  if (inst.components.health && !inst.components.health.IsDead()) {
    if (CommonHandlers.TryElectrocuteOnAttacked(inst, data as ElectrocuteEventData)) {
      return;
    } else if (!inst.sg.hasStateTag('busy') || inst.sg.hasAnyStateTag('caninterrupt', 'frozen')) {
      inst.sg.goToState('hit');
    }
  }
});

/** Lua 43-47. */
const onwake_up_to_challenge = luaFunction('function@43', (inst: FruitDragonStateInst): void => {
  if (!inst.sg.hasStateTag('electrocute')) {
    inst.sg.goToState('hit');
  }
});

/** Lua 50-54. */
const onlostfruitdragonchallenge = luaFunction('function@50', (inst: FruitDragonStateInst): void => {
  if (!inst.sg.hasStateTag('electrocute')) {
    inst.sg.goToState('challenge_lose');
  }
});

const go_to_idle = luaFunction('function@71', (inst: FruitDragonStateInst) => inst.sg.goToState('idle'));

/** Lua 63-67. */
const idle_onenter = luaFunction('idle.onenter', (inst: FruitDragonStateInst): void => {
  inst.components.locomotor.StopMoving();
  inst.SoundEmitter.PlaySound(inst.sounds.idle);
  inst.AnimState.PlayAnimation('idle_loop');
});

/** Lua 79-81. The commented-out do_ripen timeline (Lua 83-86) plays no sound. */
const do_ripen_onenter = luaFunction('do_ripen.onenter', (inst: FruitDragonStateInst) =>
  inst.AnimState.PlayAnimation('sleep_ripe_pst'),
);
/** Lua 93-97. */
const do_ripen_onexit = luaFunction('do_ripen.onexit', (inst: FruitDragonStateInst): void => {
  if (!inst._is_ripe) {
    inst.MakeRipe();
  }
});

/** Lua 104-109. */
const do_unripen_onenter = luaFunction('do_unripen.onenter', (inst: FruitDragonStateInst): void => {
  inst.AnimState.PlayAnimation('sleep_ripe_pre');
  if (inst._is_ripe) {
    inst.MakeUnripe();
  }
});
const do_unripen_sound = luaFunction('function@113', (inst: FruitDragonStateInst) =>
  inst.SoundEmitter.PlaySound(inst.sounds.do_unripen),
);

/** Lua 129-136. */
const attack_onenter = luaFunction(
  'attack.onenter',
  (inst: FruitDragonStateInst, target: CombatInst | undefined): void => {
    if (inst.components.locomotor !== undefined) {
      inst.components.locomotor.StopMoving();
    }
    inst.AnimState.PlayAnimation('attack');
    inst.components.combat.StartAttack();
    inst.sg.statemem.target = target;
  },
);
const attack_sound = luaFunction('function@140', (inst: FruitDragonStateInst) =>
  inst.SoundEmitter.PlaySound(inst.sounds.attack),
);
const attack_hit = luaFunction('function@141', (inst: FruitDragonStateInst) => {
  inst.components.combat.DoAttack(inst.sg.statemem.target);
});
const remove_busy = luaFunction('function@142', (inst: FruitDragonStateInst) => inst.sg.removeStateTag('busy'));

/** Lua 155-161. */
const attack_fire_onenter = luaFunction('attack_fire.onenter', (inst: FruitDragonStateInst): void => {
  if (inst.components.locomotor !== undefined) {
    inst.components.locomotor.StopMoving();
  }
  inst.AnimState.PlayAnimation('attack_fire');
  inst.components.combat.StartAttack();
});
const attack_fire_sound = luaFunction('function@165', (inst: FruitDragonStateInst) =>
  inst.SoundEmitter.PlaySound(inst.sounds.attack_fire),
);
/** Lua 166-169. */
const attack_fire_light_on = luaFunction('function@166', (inst: FruitDragonStateInst): void => {
  inst.Light.Enable(true);
  inst.DynamicShadow.Enable(false);
});
/** Lua 170-186. */
const attack_fire_ring = luaFunction('function@170', (inst: FruitDragonStateInst): void => {
  inst.components.timer.StopTimer('fire_cd');
  inst.components.timer.StartTimer('fire_cd', tuning.FIREATTACK_COOLDOWN);

  const { x, y, z } = inst.getPosition();
  const ents = TheSim.FindEntities(
    x,
    y,
    z,
    dstUnitsToWorld(tuning.FIREATTACK_HIT_RANGE + 6),
    undefined,
    ATTACK_FIRE_CANT_TAGS,
  ).filter(hasOneOfFireTags);
  for (const ent of ents) {
    if (inst.IsNear(ent, ent.getPhysicsRadius(0) + dstUnitsToWorld(tuning.FIREATTACK_HIT_RANGE))) {
      if (ent.components.health !== undefined && !ent.components.health.IsDead()) {
        ent.components.health.DoFireDamage(tuning.FIREATTACK_DAMAGE, inst, true);
      }
      if (ent.components.burnable && ent.components.fueled === undefined) {
        ent.components.burnable.Ignite(true, inst);
      }
    }
  }
});
/** Lua 188-192. */
const attack_fire_light_off = luaFunction('function@188', (inst: FruitDragonStateInst): void => {
  inst.Light.Enable(false);
  inst.DynamicShadow.Enable(true);
  inst.sg.removeStateTag('busy');
});
/** Lua 200-203. */
const attack_fire_onexit = luaFunction('attack_fire.onexit', (inst: FruitDragonStateInst): void => {
  inst.Light.Enable(false);
  inst.DynamicShadow.Enable(true);
});

/** Lua 210-214. */
const challenge_attack_pre_onenter = luaFunction('challenge_attack_pre.onenter', (inst: FruitDragonStateInst): void => {
  inst.AnimState.PlayAnimation('challenge_pre');
  inst.components.locomotor.StopMoving();
  inst.components.combat.StartAttack();
});
const challenge_attack_pre_sound = luaFunction('function@218', (inst: FruitDragonStateInst) =>
  inst.SoundEmitter.PlaySound(inst.sounds.challenge_pre),
);
/** Lua 225: 1 + math.random(3) loops, an integer from 2 to 4. */
const challenge_attack_pre_onanimover = luaFunction('function@225', (inst: FruitDragonStateInst) =>
  inst.sg.goToState('challenge_attack', 1 + (Math.floor(inst.random() * 3) + 1)),
);

/** Lua 233-237. */
const challenge_attack_onenter = luaFunction(
  'challenge_attack.onenter',
  (inst: FruitDragonStateInst, num_loops: number | undefined): void => {
    inst.sg.statemem.num_loops = (num_loops ?? 1) - 1;
    inst.AnimState.PlayAnimation('challenge_loop');
    inst.components.locomotor.StopMoving();
  },
);
/** Lua 241-246. */
const challenge_attack_hit = luaFunction('function@241', (inst: FruitDragonStateInst): void => {
  inst.SoundEmitter.PlaySound(inst.sounds.challenge);
  if (inst.sg.statemem.num_loops! <= 0) {
    inst.components.combat.DoAttack(undefined, undefined, undefined, undefined, 0);
  }
});
/** Lua 251-259. */
const challenge_attack_onanimover = luaFunction('function@251', (inst: FruitDragonStateInst): void => {
  if (!inst.components.combat.HasTarget()) {
    inst.sg.goToState('challenge_win');
  } else if (inst.sg.statemem.num_loops! <= 0) {
    inst.sg.goToState('challenge_attack_pst');
  } else {
    inst.sg.goToState('challenge_attack', inst.sg.statemem.num_loops!);
  }
});

/** Lua 267-270. */
const challenge_attack_pst_onenter = luaFunction('challenge_attack_pst.onenter', (inst: FruitDragonStateInst): void => {
  inst.AnimState.PlayAnimation('challenge_pst');
  inst.components.locomotor.StopMoving();
});
const challenge_attack_pst_sound = luaFunction('function@274', (inst: FruitDragonStateInst) =>
  inst.SoundEmitter.PlaySound(inst.sounds.challenge_pst),
);

/** Lua 287-290. */
const challenge_win_onenter = luaFunction('challenge_win.onenter', (inst: FruitDragonStateInst): void => {
  inst.AnimState.PlayAnimation('challenge_win');
  inst.components.locomotor.StopMoving();
});
const challenge_win_sound = luaFunction('function@294', (inst: FruitDragonStateInst) =>
  inst.SoundEmitter.PlaySound(inst.sounds.challenge_win),
);

/** Lua 309-312. */
const challenge_lose_onenter = luaFunction('challenge_lose.onenter', (inst: FruitDragonStateInst): void => {
  inst.AnimState.PlayAnimation('hit');
  inst.components.locomotor.StopMoving();
});
const challenge_lose_sound = luaFunction('function@316', (inst: FruitDragonStateInst) =>
  inst.SoundEmitter.PlaySound(inst.sounds.challenge_lose),
);

const hit_sound = luaFunction('function@330', (inst: FruitDragonStateInst) =>
  inst.SoundEmitter.PlaySound(inst.sounds.onhit),
);
const death_sound = luaFunction('function@335', (inst: FruitDragonStateInst) =>
  inst.SoundEmitter.PlaySound(inst.sounds.death),
);
const death_body_fall = luaFunction('function@336', (inst: FruitDragonStateInst) =>
  inst.SoundEmitter.PlaySound('dontstarve/creatures/together/grass_gekko/body_fall'),
);
const stretch_sound = luaFunction('function@374', (inst: FruitDragonStateInst) =>
  inst.SoundEmitter.PlaySound(inst.sounds.stretch),
);
const sleep_loop_sound = luaFunction('function@379', (inst: FruitDragonStateInst) =>
  inst.SoundEmitter.PlaySound(inst.sounds.sleep_loop),
);
const wake_stretch_sound = luaFunction('function@385', (inst: FruitDragonStateInst) =>
  inst.SoundEmitter.PlaySound(inst.sounds.stretch),
);

/** Lua 389-393. */
const onsleep = luaFunction('function@389', (inst: FruitDragonStateInst): void => {
  if (inst._unripen_pending) {
    inst.sg.goToState('do_unripen');
  }
});
/** Lua 395-399. */
const onwake = luaFunction('function@395', (inst: FruitDragonStateInst): void => {
  if (inst._ripen_pending) {
    inst.sg.goToState('do_ripen');
  }
});

/** Lua 57-327. */
const states: State[] = [
  {
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: idle_onenter,
    events: [Event('animover', go_to_idle)],
  },
  {
    name: 'do_ripen',
    tags: ['busy', 'waking'],
    onenter: do_ripen_onenter,
    events: [Event('animover', go_to_idle)],
    onexit: do_ripen_onexit,
  },
  {
    name: 'do_unripen',
    tags: ['busy', 'sleeping'],
    onenter: do_unripen_onenter,
    timeline: [Time(36 * FRAMES, do_unripen_sound)],
    events: [
      Event('animover', inst => inst.sg.goToState('sleeping')),
      Event('onwakeup', inst => inst.sg.goToState('wake')),
    ],
  },
  {
    name: 'attack',
    tags: ['attack', 'busy'],
    onenter: (inst, target) => attack_onenter(inst, target as CombatInst | undefined),
    timeline: [Time(0 * FRAMES, attack_sound), Time(22 * FRAMES, attack_hit), Time(28 * FRAMES, remove_busy)],
    events: [Event('animover', go_to_idle)],
  },
  {
    name: 'attack_fire',
    tags: ['attack', 'busy'],
    onenter: attack_fire_onenter,
    timeline: [
      Time(0 * FRAMES, attack_fire_sound),
      Time(16 * FRAMES, attack_fire_light_on),
      Time(20 * FRAMES, attack_fire_ring),
      Time(37 * FRAMES, attack_fire_light_off),
    ],
    events: [Event('animover', go_to_idle)],
    onexit: attack_fire_onexit,
  },
  {
    name: 'challenge_attack_pre',
    tags: ['busy', 'canrotate', 'caninterrupt'],
    onenter: challenge_attack_pre_onenter,
    timeline: [Time(5 * FRAMES, challenge_attack_pre_sound)],
    events: [Event('animover', challenge_attack_pre_onanimover)],
  },
  {
    name: 'challenge_attack',
    tags: ['busy', 'canrotate', 'caninterrupt'],
    onenter: (inst, num_loops) => challenge_attack_onenter(inst, num_loops as number | undefined),
    timeline: [Time(5 * FRAMES, challenge_attack_hit)],
    events: [Event('animover', challenge_attack_onanimover)],
  },
  {
    name: 'challenge_attack_pst',
    tags: ['busy', 'canrotate', 'caninterrupt'],
    onenter: challenge_attack_pst_onenter,
    timeline: [Time(5 * FRAMES, challenge_attack_pst_sound)],
    events: [Event('animover', go_to_idle)],
  },
  {
    name: 'challenge_win',
    tags: ['busy'],
    onenter: challenge_win_onenter,
    timeline: [Time(5 * FRAMES, challenge_win_sound)],
    events: [Event('animover', go_to_idle)],
  },
  {
    name: 'challenge_lose',
    tags: ['busy', 'canrotate'],
    onenter: challenge_lose_onenter,
    timeline: [Time(5 * FRAMES, challenge_lose_sound)],
    events: [Event('animover', go_to_idle)],
  },
];

// Lua 328-331.
CommonStates.AddHitState(states, [Time(3 * FRAMES, hit_sound)]);

// Lua 333-337.
CommonStates.AddDeathState(states, [Time(3 * FRAMES, death_sound), Time(9 * FRAMES, death_body_fall)]);

// Lua 339-355.
CommonStates.AddWalkStates(
  states,
  {
    starttimeline: [],
    walktimeline: [
      Time(0, luaFunction('PlayFootstep', PlayFootstep)),
      Time(4 * FRAMES, luaFunction('PlayFootstep', PlayFootstep)),
      Time(12 * FRAMES, luaFunction('PlayFootstep', PlayFootstep)),
    ],
    endtimeline: [Time(0, luaFunction('PlayFootstep', PlayFootstep))],
  },
  undefined,
  undefined,
  true,
);

// Lua 357-368.
CommonStates.AddRunStates(states, {
  runtimeline: [
    Time(6 * FRAMES, luaFunction('PlayFootstep', PlayFootstep)),
    Time(10 * FRAMES, luaFunction('PlayFootstep', PlayFootstep)),
  ],
  endtimeline: [Time(0, luaFunction('PlayFootstep', PlayFootstep))],
});

// Lua 370-400.
CommonStates.AddSleepStates(
  states,
  {
    starttimeline: [Time(15 * FRAMES, stretch_sound)],
    sleeptimeline: [Time(12 * FRAMES, sleep_loop_sound), Time(32 * FRAMES, sleep_loop_sound)],
    waketimeline: [Time(11 * FRAMES, wake_stretch_sound)],
  },
  { onsleep, onwake },
);

CommonStates.AddFrozenStates(states);
CommonStates.AddElectrocuteStates(states);
// Lua 405-407
CommonStates.AddKnockbackStates(states);
CommonStates.AddSinkAndWashAshoreStates(states);
CommonStates.AddVoidFallStates(states);

/** StateGraph("fruit_dragon", states, events, "idle", actionhandlers), Lua 407, entering idle as it is made. */
export function FruitDragonStateGraph(inst: FruitDragonStateInst): FruitDragonStateGraph {
  const sg = new StateGraphInstance(inst, states, []);
  // Lua 11-55.
  for (const event of [
    CommonHandlers.OnSleep<FruitDragonStateInst, FruitDragonStateName, FruitDragonSpec>(),
    CommonHandlers.OnFreeze<FruitDragonStateInst, FruitDragonStateName, FruitDragonSpec>(),
    CommonHandlers.OnElectrocute<FruitDragonStateInst, FruitDragonStateName, FruitDragonSpec>(),
    CommonHandlers.OnKnockback<FruitDragonStateInst, FruitDragonStateName, FruitDragonSpec>(),
    CommonHandlers.OnDeath<FruitDragonStateInst, FruitDragonStateName, FruitDragonSpec>(),
    CommonHandlers.OnLocomote<FruitDragonStateInst, FruitDragonStateName, FruitDragonSpec>(true, true),
    CommonHandlers.OnSink<FruitDragonStateInst, FruitDragonStateName, FruitDragonSpec>(),
    CommonHandlers.OnFallInVoid<FruitDragonStateInst, FruitDragonStateName, FruitDragonSpec>(),
    Event('doattack', ondoattack),
    Event('attacked', onattacked),
    Event('wake_up_to_challenge', onwake_up_to_challenge),
    Event('lostfruitdragonchallenge', onlostfruitdragonchallenge),
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.goToState('idle');
  return sg;
}
