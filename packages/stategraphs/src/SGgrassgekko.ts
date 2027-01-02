import type { Vector3 } from 'three';
import { luaFunction } from '../../componets/src/luaTrace';
import type { SoundEventPath } from '../../prefab/src/sound';
import { WORLD_SCALE } from '../../prefab/src/tile';
import {
  CommonHandlers,
  CommonStates,
  type CommonStatesInst,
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

/**
 * stategraphs/SGgrassgekko.lua. Its CommonHandlers and CommonStates come from the shared commonstates.ts. Not ported:
 * OnCorpseChomped and AddCorpseStates (no corpsepersistmanager or grassgekkocorpse) and the GOHOME action's `gohome`
 * state (the graph declares none, so the handler would fail, and nothing pushes GOHOME to a gekko).
 */
export type GrassGekkoStateName =
  | 'init'
  | 'idle'
  | 'walk_start'
  | 'walk'
  | 'walk_stop'
  | 'run_start'
  | 'scare'
  | 'run'
  | 'run_stop'
  | 'regrow_tail'
  | 'emerge'
  | 'hit'
  | 'attack'
  | 'death'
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

/** A player as emerge reads it: where it stands. */
export interface GrassGekkoPlayer {
  isValid(): boolean;
  getPosition(): { readonly x: number; readonly y: number; readonly z: number };
}

/** The gekko as its stategraph reads and drives it. */
export interface GrassGekkoStateInst
  extends StateGraphOwner,
    CommonStatesInst,
    Omit<FallHost, 'sg' | 'components' | 'AnimState' | 'DynamicShadow' | 'physics' | 'getPosition'>,
    Omit<KnockbackHost, 'sg' | 'components' | 'AnimState' | 'SoundEmitter' | 'physics' | 'getPosition'>,
    FootstepInst {
  readonly sg: GrassGekkoStateGraph & CommonStatesInst['sg'];
  readonly components: CommonStatesInst['components'] &
    FallHost['components'] &
    KnockbackHost['components'] & {
      locomotor: {
        StopMoving(): void;
        WalkForward(): void;
        RunForward(): void;
        WantsToMoveForward(): boolean;
        WantsToRun(): boolean;
      };
      lootdropper: { SpawnLootPrefab(prefab: string): unknown };
      timer: { StartTimer(name: string, time: number): void };
    };
  readonly AnimState: FallHost['AnimState'] &
    CommonStatesInst['AnimState'] & { Hide(layer: string): void; Show(layer: string): void };
  readonly SoundEmitter: NonNullable<CommonStatesInst['SoundEmitter']>;
  hasTail: boolean;
  tailGrowthPending?: boolean;
  /** EntityScript:GetNearestPlayer. */
  GetNearestPlayer(): GrassGekkoPlayer | undefined;
  IsNear(other: GrassGekkoPlayer | undefined, dist: number): boolean;
  /** EntityScript:FaceAwayFromPoint(dest, force). */
  FaceAwayFromPoint(dest: { readonly x: number; readonly z: number }, force?: boolean): void;
  /** Transform:SetRotation. */
  setRotation(degrees: number): void;
  getPosition(): Vector3;
}

interface GrassGekkoSpec {
  mem: {
    thawing: boolean;
    data: unknown;
    fx: unknown;
    not_interrupted: boolean;
    target: unknown;
    /** sg.mem, kept across states: the fields commonstates.lua reads. */
    burn_on_electrocute: boolean;
    noelectrocute: boolean;
    nocorpse: boolean;
  } & Required<FallMem & KnockbackMem>;
  data: {};
  action: import('./bufferedaction').BufferedAction;
}
export type GrassGekkoStateGraph = StateGraphInstance<GrassGekkoStateInst, GrassGekkoStateName, GrassGekkoSpec>;
type State = StateDefinition<GrassGekkoStateInst, GrassGekkoStateName, GrassGekkoSpec>;
type Callback = (inst: GrassGekkoStateInst) => void;
const Event = (name: string, fn: Callback) =>
  EventHandler<GrassGekkoStateInst, GrassGekkoStateName, string, GrassGekkoSpec>(name, fn);
const Time = (time: number, fn: Callback): TimelineEvent<GrassGekkoStateInst, GrassGekkoStateName, GrassGekkoSpec> =>
  TimeEvent(time, fn);
const play = (inst: GrassGekkoStateInst, sound: SoundEventPath) => inst.SoundEmitter.PlaySound(sound);

/** tuning.lua GRASSGEKKO_REGROW_TIME. */
const GRASSGEKKO_REGROW_TIME = 960;

/** function@16, the locomote handler. */
const onlocomote = luaFunction('function@16', (inst: GrassGekkoStateInst): void => {
  if (!inst.sg.hasStateTag('idle') && !inst.sg.hasStateTag('moving')) {
    return;
  }

  const is_moving = inst.sg.hasStateTag('moving');
  const is_running = inst.sg.hasStateTag('running');

  const should_move = inst.components.locomotor.WantsToMoveForward();
  const should_run = inst.components.locomotor.WantsToRun();

  if (!should_move) {
    if (!inst.sg.hasStateTag('idle')) {
      if (!inst.sg.hasStateTag('running')) {
        inst.sg.goToState('idle');
      } else if (is_moving) {
        inst.sg.goToState(is_running ? 'run_stop' : 'walk_stop');
      } else {
        // Unreachable: every running state is also moving.
        inst.sg.goToState('idle');
      }
    }
  } else if (should_run) {
    if (!inst.sg.hasStateTag('running')) {
      inst.sg.goToState('scare');
    }
  } else if (!inst.sg.hasStateTag('moving')) {
    inst.sg.goToState('walk_start');
  }
});

const idle_onenter = luaFunction('idle.onenter', (inst: GrassGekkoStateInst): void => {
  inst.components.locomotor.StopMoving();
  if (inst.tailGrowthPending) {
    inst.sg.goToState('regrow_tail');
  } else {
    inst.AnimState.PlayAnimation('idle_loop');
  }
});
const idle_onanimover = luaFunction('function@70', (inst: GrassGekkoStateInst) => inst.sg.goToState('idle'));

const walk_start_onenter = luaFunction('walk_start.onenter', (inst: GrassGekkoStateInst) =>
  inst.AnimState.PlayAnimation('walk_pre'),
);
const walk_start_onanimover = luaFunction('function@84', (inst: GrassGekkoStateInst) => inst.sg.goToState('walk'));

const walk_onenter = luaFunction('walk.onenter', (inst: GrassGekkoStateInst): void => {
  inst.components.locomotor.WalkForward();
  inst.AnimState.PlayAnimation('walk_loop');
});
const walk_onanimover = luaFunction('function@98', (inst: GrassGekkoStateInst) => inst.sg.goToState('walk'));
const walk_footstep1 = luaFunction('function@102', PlayFootstep);
const walk_footstep8 = luaFunction('function@103', PlayFootstep);
const walk_footstep15 = luaFunction('function@104', PlayFootstep);
const walk_footstep23 = luaFunction('function@105', PlayFootstep);

const walk_stop_onenter = luaFunction('walk_stop.onenter', (inst: GrassGekkoStateInst): void => {
  inst.components.locomotor.StopMoving();
  inst.AnimState.PlayAnimation('walk_pst');
});
const walk_stop_onanimover = luaFunction('function@120', (inst: GrassGekkoStateInst) => inst.sg.goToState('idle'));

const run_start_onenter = luaFunction('run_start.onenter', (inst: GrassGekkoStateInst) =>
  inst.AnimState.PlayAnimation('walk_pre'),
);
const run_start_onanimover = luaFunction('function@134', (inst: GrassGekkoStateInst) => inst.sg.goToState('run'));

const scare_onenter = luaFunction('scare.onenter', (inst: GrassGekkoStateInst): void => {
  inst.components.locomotor.StopMoving();
  inst.AnimState.PlayAnimation('tail_off');
});
const scare_onanimover = luaFunction('function@148', (inst: GrassGekkoStateInst) => inst.sg.goToState('run'));
const scare_tail_off_sound = luaFunction('function@152', (inst: GrassGekkoStateInst) =>
  play(inst, 'dontstarve/creatures/together/grass_gekko/tail_off'),
);
const scare_drop_tail = luaFunction('function@154', (inst: GrassGekkoStateInst): void => {
  if (inst.hasTail) {
    inst.components.lootdropper.SpawnLootPrefab('cutgrass');
    inst.hasTail = false;
    inst.components.timer.StartTimer('growTail', GRASSGEKKO_REGROW_TIME);
  }
});
const scare_run = luaFunction('function@162', (inst: GrassGekkoStateInst) => inst.sg.goToState('run'));
const scare_onexit = luaFunction('scare.onexit', (inst: GrassGekkoStateInst): void => {
  if (!inst.hasTail) {
    inst.AnimState.Hide('tail');
  }
});

const run_onenter = luaFunction('run.onenter', (inst: GrassGekkoStateInst): void => {
  inst.components.locomotor.RunForward();
  inst.AnimState.PlayAnimation('run_loop');
});
const run_onanimover = luaFunction('function@181', (inst: GrassGekkoStateInst) => inst.sg.goToState('run'));
const run_footstep1 = luaFunction('function@185', PlayFootstep);
const run_footstep8 = luaFunction('function@186', PlayFootstep);
const run_footstep15 = luaFunction('function@187', PlayFootstep);
const run_footstep23 = luaFunction('function@188', PlayFootstep);

const run_stop_onenter = luaFunction('run_stop.onenter', (inst: GrassGekkoStateInst): void => {
  inst.components.locomotor.StopMoving();
  inst.AnimState.PlayAnimation('run_pst');
});
const run_stop_onanimover = luaFunction('function@203', (inst: GrassGekkoStateInst) => inst.sg.goToState('idle'));

const regrow_tail_onenter = luaFunction('regrow_tail.onenter', (inst: GrassGekkoStateInst): void => {
  inst.AnimState.PlayAnimation('tail_regrow');
  inst.tailGrowthPending = undefined;
  inst.AnimState.Show('tail');
  inst.hasTail = true;
});
const regrow_tail_onanimover = luaFunction('function@219', (inst: GrassGekkoStateInst) => inst.sg.goToState('idle'));
const regrow_tail_sound = luaFunction('function@223', (inst: GrassGekkoStateInst) =>
  play(inst, 'dontstarve/creatures/together/grass_gekko/tail_regrow'),
);

const emerge_onenter = luaFunction('emerge.onenter', (inst: GrassGekkoStateInst): void => {
  inst.components.locomotor.StopMoving();

  const player = inst.GetNearestPlayer();
  if (player !== undefined && inst.IsNear(player, 7 * WORLD_SCALE)) {
    inst.FaceAwayFromPoint(player.getPosition(), true);
  } else {
    // math.random(360): an integer from 1 to 360.
    inst.setRotation(Math.floor(inst.random() * 360) + 1);
  }

  inst.AnimState.PlayAnimation('gecko_pop');
});
const emerge_pickup_sound = luaFunction('function@248', (inst: GrassGekkoStateInst) =>
  play(inst, 'dontstarve/wilson/pickup_reeds'),
);
const emerge_sound = luaFunction('function@251', (inst: GrassGekkoStateInst) =>
  play(inst, 'dontstarve/creatures/together/grass_gekko/emerge'),
);
const emerge_electrocutable = luaFunction('function@254', (inst: GrassGekkoStateInst): void => {
  inst.sg.removeStateTag('noelectrocute');
  inst.sg.removeStateTag('noknockback');
});
const emerge_onanimover = luaFunction('function@261', (inst: GrassGekkoStateInst): void => {
  if (inst.AnimState.AnimDone()) {
    inst.sg.goToState('idle');
  }
});

const hit_run = luaFunction('function@275', (inst: GrassGekkoStateInst) => inst.sg.goToState('run'));
const death_sound = luaFunction('function@280', (inst: GrassGekkoStateInst) =>
  play(inst, 'dontstarve/creatures/together/grass_gekko/death'),
);
const death_body_fall = luaFunction('function@281', (inst: GrassGekkoStateInst) =>
  play(inst, 'dontstarve/creatures/together/grass_gekko/body_fall'),
);
const sleep_pre_sound = luaFunction('function@294', (inst: GrassGekkoStateInst) =>
  play(inst, 'dontstarve/creatures/together/grass_gekko/sleep_pre'),
);
const sleeping_sound15 = luaFunction('function@299', (inst: GrassGekkoStateInst) =>
  play(inst, 'dontstarve/creatures/together/grass_gekko/sleep'),
);
const sleeping_sound28 = luaFunction('function@300', (inst: GrassGekkoStateInst) =>
  play(inst, 'dontstarve/creatures/together/grass_gekko/sleep'),
);
const wake_scare = luaFunction('function@305', (inst: GrassGekkoStateInst): void => {
  if (inst.components.locomotor.WantsToRun()) {
    inst.sg.goToState('scare');
  }
});
const wake_idle = luaFunction('function@310', (inst: GrassGekkoStateInst) => inst.sg.goToState('idle'));
/** Lua 319-321, of the electrocute and knockback states. */
const _gotoscare = luaFunction('function@321', (inst: GrassGekkoStateInst) => inst.sg.goToState('scare'));

const states: State[] = [
  {
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: idle_onenter,
    events: [Event('animover', idle_onanimover)],
  },
  {
    name: 'walk_start',
    tags: ['moving', 'canrotate'],
    onenter: walk_start_onenter,
    events: [Event('animover', walk_start_onanimover)],
  },
  {
    name: 'walk',
    tags: ['moving', 'canrotate'],
    onenter: walk_onenter,
    events: [Event('animover', walk_onanimover)],
    timeline: [
      Time(FRAMES, walk_footstep1),
      Time(8 * FRAMES, walk_footstep8),
      Time(15 * FRAMES, walk_footstep15),
      Time(23 * FRAMES, walk_footstep23),
    ],
  },
  {
    name: 'walk_stop',
    tags: ['canrotate'],
    onenter: walk_stop_onenter,
    events: [Event('animover', walk_stop_onanimover)],
  },
  {
    name: 'run_start',
    tags: ['moving', 'canrotate'],
    onenter: run_start_onenter,
    events: [Event('animover', run_start_onanimover)],
  },
  {
    name: 'scare',
    tags: ['moving', 'canrotate', 'running'],
    onenter: scare_onenter,
    events: [Event('animover', scare_onanimover)],
    timeline: [Time(3 * FRAMES, scare_tail_off_sound), Time(4 * FRAMES, scare_drop_tail), Time(15 * FRAMES, scare_run)],
    onexit: scare_onexit,
  },
  {
    name: 'run',
    tags: ['moving', 'canrotate', 'running'],
    onenter: run_onenter,
    events: [Event('animover', run_onanimover)],
    timeline: [
      Time(FRAMES, run_footstep1),
      Time(8 * FRAMES, run_footstep8),
      Time(15 * FRAMES, run_footstep15),
      Time(23 * FRAMES, run_footstep23),
    ],
  },
  {
    name: 'run_stop',
    tags: ['canrotate'],
    onenter: run_stop_onenter,
    events: [Event('animover', run_stop_onanimover)],
  },
  {
    name: 'regrow_tail',
    tags: ['busy'],
    onenter: regrow_tail_onenter,
    events: [Event('animover', regrow_tail_onanimover)],
    timeline: [Time(5 * FRAMES, regrow_tail_sound)],
  },
  {
    name: 'emerge',
    tags: ['busy', 'noelectrocute', 'noknockback'],
    onenter: emerge_onenter,
    timeline: [
      Time(12 * FRAMES, emerge_pickup_sound),
      Time(32 * FRAMES, emerge_sound),
      // FrameEvent(45, fn) is TimeEvent(45 * FRAMES, fn).
      Time(45 * FRAMES, emerge_electrocutable),
    ],
    events: [Event('animover', emerge_onanimover)],
  },
];

CommonStates.AddCombatStates(
  states,
  {
    hittimeline: [Time(5 * FRAMES, hit_run)],
    deathtimeline: [Time(3 * FRAMES, death_sound), Time(9 * FRAMES, death_body_fall)],
  },
  undefined,
  undefined,
  { has_corpse_handler: true },
);
CommonStates.AddSleepStates(states, {
  starttimeline: [Time(15 * FRAMES, sleep_pre_sound)],
  sleeptimeline: [Time(15 * FRAMES, sleeping_sound15), Time(28 * FRAMES, sleeping_sound28)],
  waketimeline: [Time(1 * FRAMES, wake_scare), Time(12 * FRAMES, wake_idle)],
});
CommonStates.AddFrozenStates(states);
// Lua 316-317
CommonStates.AddSinkAndWashAshoreStates(states);
CommonStates.AddVoidFallStates(states);
CommonStates.AddElectrocuteStates(states, { pst: [Time(4 * FRAMES, _gotoscare)] });
// Lua 331-345
CommonStates.AddKnockbackStates(
  states,
  {
    knockback: [Time(33 * FRAMES, _gotoscare)],
    knockbacklanded: [Time(10 * FRAMES, _gotoscare)],
  },
  undefined,
  {
    knockback_onanimover: 'scare',
    knockbacklanded_onanimover: 'scare',
  },
);
CommonStates.AddInitState(states, 'idle');

/** StateGraph("grassgekko", states, events, "init", actionhandlers), entering init as it is made. */
export function GrassGekkoStateGraph(inst: GrassGekkoStateInst): GrassGekkoStateGraph {
  const sg = new StateGraphInstance(inst, states, []);
  for (const event of [
    CommonHandlers.OnSleep<GrassGekkoStateInst, GrassGekkoStateName, GrassGekkoSpec>(),
    CommonHandlers.OnFreeze<GrassGekkoStateInst, GrassGekkoStateName, GrassGekkoSpec>(),
    CommonHandlers.OnElectrocute<GrassGekkoStateInst, GrassGekkoStateName, GrassGekkoSpec>(),
    CommonHandlers.OnKnockback<GrassGekkoStateInst, GrassGekkoStateName, GrassGekkoSpec>(),
    CommonHandlers.OnAttacked<GrassGekkoStateInst, GrassGekkoStateName, GrassGekkoSpec>(),
    CommonHandlers.OnDeath<GrassGekkoStateInst, GrassGekkoStateName, GrassGekkoSpec>(),
    Event('locomote', onlocomote),
    CommonHandlers.OnSink<GrassGekkoStateInst, GrassGekkoStateName, GrassGekkoSpec>(),
    CommonHandlers.OnFallInVoid<GrassGekkoStateInst, GrassGekkoStateName, GrassGekkoSpec>(),
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.goToState('init');
  return sg;
}
