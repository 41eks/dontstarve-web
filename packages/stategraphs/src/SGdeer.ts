import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { CombatInst } from '../../componets/src/combat';
import { luaFunction } from '../../componets/src/luaTrace';
import type { DeerInstance as Inst } from '../../prefab/src/deer';
import type { DeerFxInstance } from '../../prefab/src/deer_fx';
import { DEER_CONFIG as CONFIG } from '../../prefab/src/generated/deer.schema';
import { LaunchAt } from '../../prefab/src/physics';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { FindClosestPlayerToInst } from '../../prefab/src/simutil';
import { PlayFootstep } from '../../prefab/src/worldtiledefs';
import { CommonHandlers, CommonStates } from './commonstates';
import { EventHandler, FRAMES, State, StateGraphInstance, TimeEvent, type StateDefinition } from './stategraph';
import { SpawnPrefab } from '../../prefab/src/SpawnPrefab';

/**
 * stategraphs/SGdeer.lua, for the deer and for deer_red and deer_blue. Not ported: OnCorpseChomped (no deercorpse).
 */
export type DeerStateName =
  | 'init'
  | 'idle'
  | 'alert'
  | 'idle_grazing'
  | 'growantler'
  | 'knockoffantler'
  | 'magic_pre'
  | 'magic_loop'
  | 'magic_pst'
  | 'unshackle'
  | 'unshackle_pst'
  | 'walk_start'
  | 'walk'
  | 'walk_stop'
  | 'run_start'
  | 'run'
  | 'run_stop'
  | 'hit'
  | 'attack'
  | 'death'
  | 'sink'
  | 'washed_ashore'
  | 'corpse'
  | 'frozen'
  | 'thaw'
  | 'electrocute'
  | 'electrocute_pst'
  | 'sleep'
  | 'sleeping'
  | 'wake';
type Name = DeerStateName;

/** What magic_pre, magic_loop and magic_pst hand on. */
interface MagicData {
  readonly fx?: DeerFxInstance;
  readonly spells?: readonly DeerFxInstance[];
  readonly targets?: readonly PrefabInstance[];
  looped?: number;
}

/** The graph's statemem and mem fields, and the data its states are entered with. */
interface DeerSpec {
  mem: {
    // sg.statemem of commonstates.lua
    target: CombatInst;
    continuesleeping: boolean;
    exitingSleep: boolean;
    thawing: boolean;
    data: unknown;
    fx: unknown;
    not_interrupted: boolean;
    deathtimeelapsed: number;
    collisionmask: number;
    has_anim: boolean;
    isteleporting: boolean;
    // sg.statemem of the magic states; `fx` and `data` are above
    spells: readonly DeerFxInstance[];
    targets: readonly PrefabInstance[];
    magic: boolean;
    // sg.mem
    wantstocast: boolean;
    wantstounshackle: boolean;
    wantstogrowantler: boolean;
    // sg.mem of commonstates.lua
    sleeping: boolean;
    burn_on_electrocute: boolean;
    noelectrocute: boolean;
    nocorpse: boolean;
  };
  data: {};
  action: import('./bufferedaction').BufferedAction;
}
export type DeerStateGraph = StateGraphInstance<Inst, Name, DeerSpec>;
type Callback = (inst: Inst) => void;
const Event = (name: string, fn: Callback) => EventHandler<Inst, Name, string, DeerSpec>(name, fn);
const Time = (time: number, fn: Callback) => TimeEvent<Inst, Name, DeerSpec>(time, fn);

// Lua 5-7
const DoChainSound = luaFunction('DoChainSound', (inst: Inst, volume?: number): void => {
  inst.DoChainSound(volume);
});

// Lua 9-11
const DoChainIdleSound = luaFunction('DoChainIdleSound', (inst: Inst, volume?: number): void => {
  inst.DoChainIdleSound(volume);
});

// Lua 13-15
const DoBellSound = luaFunction('DoBellSound', (inst: Inst, volume?: number): void => {
  inst.DoBellSound(volume);
});

// Lua 17-19
const DoBellIdleSound = luaFunction('DoBellIdleSound', (inst: Inst, volume?: number): void => {
  inst.DoBellIdleSound(volume);
});

// Lua 21-24
const DoFootstep = luaFunction('DoFootstep', (inst: Inst, volume?: number): void => {
  inst.SoundEmitter.PlaySound('dontstarve/creatures/together/deer/footstep', undefined, volume);
  PlayFootstep(inst, volume);
});

// Lua 26-29
const DoFootstepRun = luaFunction('DoFootstepRun', (inst: Inst, volume?: number): void => {
  inst.SoundEmitter.PlaySound('dontstarve/creatures/together/deer/footstep_run', undefined, volume);
  PlayFootstep(inst, volume);
});

/** A timeline's TimeEvent(time, DoXSound): the stategraph calls it with the inst alone. */
const alone = (fn: (inst: Inst, volume?: number) => void) => (inst: Inst) => fn(inst);

// Lua 43-56
const ondoattack = luaFunction('function@43', (inst: Inst, data?: { target?: CombatInst }): void => {
  if (!(inst.sg.hasStateTag('busy') || inst.components.health.IsDead())) {
    if (
      inst.gem !== undefined &&
      inst.components.entitytracker!.GetEntity('keeper') === undefined &&
      !inst.components.timer.TimerExists('deercast_cd')
    ) {
      const targets = inst.FindCastTargets!(inst, data?.target as unknown as PrefabInstance | undefined);
      if (targets !== undefined) {
        inst.sg.goToState('magic_pre', targets);
        return;
      }
    }
    inst.sg.goToState('attack', data?.target);
  }
});

// Lua 57-68
const ondeercast = luaFunction('function@57', (inst: Inst): void => {
  if (inst.gem !== undefined && !inst.components.health.IsDead()) {
    if (!inst.sg.hasStateTag('busy')) {
      const targets = inst.FindCastTargets!(inst);
      if (targets !== undefined) {
        inst.sg.goToState('magic_pre', targets);
      }
    } else {
      inst.sg.mem.wantstocast = true;
    }
  }
});

// Lua 69-75
const ongrowantler = luaFunction('function@69', (inst: Inst): void => {
  if (!(inst.sg.hasStateTag('busy') || inst.components.health.IsDead())) {
    inst.sg.goToState('growantler');
  } else {
    inst.sg.mem.wantstogrowantler = true;
  }
});

// Lua 76-84
const onunshackle = luaFunction('function@76', (inst: Inst): void => {
  if (!inst.engaged) {
    if (!(inst.sg.hasStateTag('busy') || inst.components.health.IsDead())) {
      inst.sg.goToState('unshackle');
    } else {
      inst.sg.mem.wantstounshackle = true;
    }
  }
});

/** The `animover` handler most states share: EventHandler("animover", ...) at the given line. */
const idleWhenDone = (name: string) =>
  luaFunction(name, (inst: Inst): void => {
    if (inst.AnimState.AnimDone()) {
      inst.sg.goToState('idle');
    }
  });

const states: StateDefinition<Inst, Name, DeerSpec>[] = [
  // Lua 92-138
  State<Inst, Name, DeerSpec>({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: luaFunction('idle.onenter', (inst: Inst, _playanim?: unknown): void => {
      if (inst.sg.mem.wantstocast) {
        const targets = inst.FindCastTargets!(inst);
        if (targets !== undefined) {
          inst.sg.goToState('magic_pre', targets);
          return;
        }
        inst.sg.mem.wantstocast = undefined;
      }
      if (inst.sg.mem.wantstogrowantler) {
        inst.sg.goToState('growantler');
      } else if (inst.sg.mem.wantstounshackle && !inst.engaged) {
        inst.sg.goToState('unshackle');
      } else if (inst.gem === undefined && inst.random() < 0.25) {
        inst.sg.goToState('idle_grazing');
      } else {
        inst.sg.mem.wantstounshackle = undefined;
        inst.components.locomotor.StopMoving();
        inst.AnimState.PlayAnimation('idle_loop');
      }
    }),
    timeline: [
      Time(10 * FRAMES, alone(DoBellIdleSound)),
      Time(12 * FRAMES, alone(DoChainIdleSound)),
      Time(
        20 * FRAMES,
        luaFunction('function@122', (inst: Inst) => DoBellIdleSound(inst, 0.4)),
      ),
      Time(
        23 * FRAMES,
        luaFunction('function@125', (inst: Inst) => DoChainIdleSound(inst, 0.4)),
      ),
    ],
    events: [Event('animover', idleWhenDone('function@132'))],
  }),

  // Lua 140-151
  State<Inst, Name, DeerSpec>({
    name: 'alert',
    tags: ['idle', 'canrotate'],
    onenter: luaFunction('alert.onenter', (inst: Inst): void => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation('alert_pre');
      inst.AnimState.PushAnimation('alert_idle', true);
      inst.SoundEmitter.PlaySound('dontstarve/creatures/together/deer/curious');
      //don't need gem deer chain sounds
    }),
  }),

  // Lua 153-196
  State<Inst, Name, DeerSpec>({
    name: 'idle_grazing',
    tags: ['idle', 'canrotate'],
    onenter: luaFunction('idle_grazing.onenter', (inst: Inst): void => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation('eat');
    }),
    timeline: [
      Time(0, alone(DoChainSound)),
      Time(6 * FRAMES, alone(DoBellSound)),
      Time(
        7 * FRAMES,
        luaFunction('function@166', (inst: Inst) =>
          inst.SoundEmitter.PlaySound('dontstarve/creatures/together/deer/eat'),
        ),
      ),
      Time(
        9 * FRAMES,
        luaFunction('function@169', (inst: Inst) => DoChainIdleSound(inst, 0.5)),
      ),
      Time(
        19 * FRAMES,
        luaFunction('function@172', (inst: Inst) => DoBellIdleSound(inst, 0.3)),
      ),
      Time(
        20 * FRAMES,
        luaFunction('function@175', (inst: Inst) => DoChainIdleSound(inst, 0.5)),
      ),
      Time(
        32 * FRAMES,
        luaFunction('function@178', (inst: Inst) => DoBellIdleSound(inst, 0.7)),
      ),
      Time(
        33 * FRAMES,
        luaFunction('function@181', (inst: Inst) => DoChainIdleSound(inst, 0.5)),
      ),
      Time(47 * FRAMES, alone(DoChainSound)),
      Time(48 * FRAMES, alone(DoBellSound)),
    ],
    events: [Event('animover', idleWhenDone('function@190'))],
  }),

  // Lua 198-233
  State<Inst, Name, DeerSpec>({
    name: 'growantler',
    tags: ['busy'],
    onenter: luaFunction('growantler.onenter', (inst: Inst): void => {
      inst.sg.mem.wantstogrowantler = undefined;
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation('unshackle');
      //don't need gem deer chain sounds
    }),
    timeline: [
      Time(12 * FRAMES, alone(DoFootstep)),
      Time(
        13 * FRAMES,
        luaFunction('function@212', (inst: Inst) => inst.SoundEmitter.PlaySound('dontstarve/common/deathpoof')),
      ),
    ],
    events: [
      Event(
        'animover',
        luaFunction('function@219', (inst: Inst): void => {
          if (inst.AnimState.AnimDone()) {
            const fx = SpawnPrefab(CONFIG.growantlerFx.prefab, inst.getPosition());
            fx?.setRotation(inst.rotation);

            inst.sg.goToState('unshackle_pst');
          }
        }),
      ),
    ],
    onexit: luaFunction('growantler.onexit', (inst: Inst): void => {
      inst.ShowAntler(inst);
    }),
  }),

  // Lua 235-254
  State<Inst, Name, DeerSpec>({
    name: 'knockoffantler',
    tags: ['busy'],
    onenter: luaFunction('knockoffantler.onenter', (inst: Inst): void => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation('hit_2');
      inst.SoundEmitter.PlaySound('dontstarve/creatures/together/deer/hit');
      //don't need gem deer chain sounds
    }),
    events: [Event('animover', idleWhenDone('function@248'))],
  }),

  // Lua 256-311
  State<Inst, Name, DeerSpec>({
    name: 'magic_pre',
    tags: ['attack', 'busy', 'casting'],
    onenter: luaFunction('magic_pre.onenter', (inst: Inst, targets: unknown): void => {
      inst.components.combat.StartAttack();
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation('atk_magic_pre');

      inst.sg.statemem.targets = targets as readonly PrefabInstance[];
      inst.sg.mem.wantstocast = undefined;

      const fx = SpawnPrefab(
        inst.gem === 'red' ? 'deer_fire_charge' : 'deer_ice_charge',
        inst.getPosition(),
      ) as DeerFxInstance;
      inst.sg.statemem.fx = fx;
      fx.entityParent = inst;
      fx.AddFollower().FollowSymbol(inst, 'swap_antler_red', 0, 0, 0);
    }),
    timeline: [
      Time(0, alone(DoChainIdleSound)),
      Time(FRAMES, alone(DoBellIdleSound)),
      Time(
        3 * FRAMES,
        luaFunction('function@278', (inst: Inst) =>
          inst.SoundEmitter.PlaySound('dontstarve/creatures/together/deer/huff'),
        ),
      ),
      Time(
        14 * FRAMES,
        luaFunction('function@281', (inst: Inst): void => {
          DoChainSound(inst);
          DoBellSound(inst);
        }),
      ),
      Time(
        19.5 * FRAMES,
        luaFunction('function@285', (inst: Inst): void => {
          if (inst.gem !== 'red') {
            inst.sg.statemem.spells = inst.DoCast!(inst, inst.sg.statemem.targets);
            inst.sg.statemem.targets = undefined;
          }
        }),
      ),
      Time(22 * FRAMES, alone(DoBellSound)),
      Time(23 * FRAMES, alone(DoChainSound)),
    ],
    events: [
      Event(
        'animover',
        luaFunction('function@297', (inst: Inst): void => {
          if (inst.AnimState.AnimDone()) {
            const fx = inst.sg.statemem.fx as DeerFxInstance;
            const { spells, targets } = inst.sg.statemem;
            inst.sg.statemem.magic = true;
            if (spells === undefined && targets === undefined) {
              inst.sg.goToState('magic_pst', { fx });
            } else {
              inst.sg.goToState('magic_loop', { fx, spells, targets });
            }
          }
        }),
      ),
    ],
    onexit: luaFunction('magic_pre.onexit', (inst: Inst): void => {
      if (!inst.sg.statemem.magic) {
        (inst.sg.statemem.fx as DeerFxInstance).KillFX();
      }
    }),
  }),

  // Lua 313-353
  State<Inst, Name, DeerSpec>({
    name: 'magic_loop',
    tags: ['attack', 'busy', 'casting'],
    onenter: luaFunction('magic_loop.onenter', (inst: Inst, params: unknown): void => {
      const data = params as MagicData;
      if (inst.gem === 'red') {
        inst.sg.statemem.magic = true;
        inst.sg.goToState('magic_pst', data);
      } else {
        data.looped = (data.looped ?? 0) + 1;
        inst.sg.statemem.data = data;
        if (!inst.AnimState.IsCurrentAnimation('atk_magic_loop')) {
          inst.AnimState.PlayAnimation('atk_magic_loop', true);
        }
        inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
      }
    }),
    timeline: [
      Time(0, alone(DoChainIdleSound)),
      Time(
        9 * FRAMES,
        luaFunction('function@337', (inst: Inst) =>
          inst.SoundEmitter.PlaySound('dontstarve/creatures/together/deer/scratch'),
        ),
      ),
      Time(14 * FRAMES, alone(DoBellIdleSound)),
    ],
    ontimeout: luaFunction('magic_loop.ontimeout', (inst: Inst): void => {
      const data = inst.sg.statemem.data as MagicData;
      inst.sg.statemem.magic = true;
      inst.sg.goToState(data.looped! < 3 ? 'magic_loop' : 'magic_pst', data);
    }),
    onexit: luaFunction('magic_loop.onexit', (inst: Inst): void => {
      const data = inst.sg.statemem.data as MagicData | undefined;
      if (!inst.sg.statemem.magic && data?.fx !== undefined) {
        data.fx.KillFX();
      }
    }),
  }),

  // Lua 355-431
  State<Inst, Name, DeerSpec>({
    name: 'magic_pst',
    tags: ['attack', 'busy', 'casting'],
    onenter: luaFunction('magic_pst.onenter', (inst: Inst, params: unknown): void => {
      const data = params as MagicData | undefined;
      if (data !== undefined) {
        inst.sg.statemem.fx = data.fx;
        inst.sg.statemem.spells = data.spells;
        inst.sg.statemem.targets = data.targets;
      }
      inst.AnimState.PlayAnimation('atk_magic_pst');
    }),
    timeline: [
      Time(
        2 * FRAMES,
        luaFunction('function@370', (inst: Inst) =>
          inst.SoundEmitter.PlaySound('dontstarve/creatures/together/deer/grrr'),
        ),
      ),
      Time(5 * FRAMES, alone(DoBellSound)),
      Time(11 * FRAMES, alone(DoChainSound)),
      Time(20 * FRAMES, alone(DoBellSound)),
      Time(21 * FRAMES, alone(DoFootstepRun)),
      Time(22 * FRAMES, alone(DoChainSound)),
      Time(
        25 * FRAMES,
        luaFunction('function@378', (inst: Inst): void => {
          let success = false;
          if (inst.sg.statemem.spells !== undefined) {
            for (const v of inst.sg.statemem.spells) {
              if (v.isValid()) {
                success = true;
                v.TriggerFX!();
              }
            }
          } else if (inst.gem === 'red') {
            const spells = inst.DoCast!(inst, inst.sg.statemem.targets);
            if (spells !== undefined) {
              success = true;
              for (const v of spells) {
                v.TriggerFX!();
              }
            }
          }
          if (inst.sg.statemem.fx !== undefined) {
            (inst.sg.statemem.fx as DeerFxInstance).KillFX(success ? 'blast' : undefined);
            inst.sg.statemem.fx = undefined;
          }
          inst.sg.removeStateTag('casting');
        }),
      ),
      Time(
        26 * FRAMES,
        luaFunction('function@402', (inst: Inst): void => {
          DoChainSound(inst);
          DoBellIdleSound(inst);
        }),
      ),
      Time(35 * FRAMES, alone(DoBellSound)),
      Time(36 * FRAMES, alone(DoFootstep)),
      Time(39 * FRAMES, alone(DoChainSound)),
      Time(41 * FRAMES, alone(DoBellSound)),
      Time(45 * FRAMES, alone(DoFootstep)),
      Time(46 * FRAMES, alone(DoBellIdleSound)),
      Time(
        47 * FRAMES,
        luaFunction('function@412', (inst: Inst) => inst.sg.removeStateTag('busy')),
      ),
    ],
    events: [Event('animover', idleWhenDone('function@419'))],
    onexit: luaFunction('magic_pst.onexit', (inst: Inst): void => {
      (inst.sg.statemem.fx as DeerFxInstance | undefined)?.KillFX();
    }),
  }),

  // Lua 433-473
  State<Inst, Name, DeerSpec>({
    name: 'unshackle',
    tags: ['busy'],
    onenter: luaFunction('unshackle.onenter', (inst: Inst): void => {
      inst.sg.mem.wantstounshackle = undefined;
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation('unshackle');
    }),
    timeline: [
      Time(0, alone(DoBellIdleSound)),
      Time(2 * FRAMES, alone(DoChainSound)),
      Time(13 * FRAMES, alone(DoFootstep)),
    ],
    events: [
      Event(
        'animover',
        luaFunction('function@452', (inst: Inst): void => {
          if (inst.AnimState.AnimDone()) {
            if (inst.gem !== undefined) {
              const player = FindClosestPlayerToInst(inst, Infinity);
              LaunchAt(SpawnPrefab(`${inst.gem}gem`, inst.getPosition()) as never, inst, player as never, 1, 4, 0.5);
            }
            const at = inst.getPosition().clone();
            const rot = inst.rotation;
            inst.remove();

            const deer = SpawnPrefab('deer', at) as Inst | undefined;
            deer?.setRotation(rot);
            deer?.sg.goToState('unshackle_pst');

            SpawnPrefab('deer_unshackle_fx', at)?.setRotation(rot);
          }
        }),
      ),
    ],
  }),

  // Lua 475-500
  State<Inst, Name, DeerSpec>({
    name: 'unshackle_pst',
    tags: ['busy'],
    onenter: luaFunction('unshackle_pst.onenter', (inst: Inst): void => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation('unshackle_pst');
      inst.SoundEmitter.PlaySound('dontstarve/creatures/together/deer/huff');
    }),
    timeline: [
      Time(
        30 * FRAMES,
        luaFunction('function@487', (inst: Inst) => inst.sg.removeStateTag('busy')),
      ),
    ],
    events: [Event('animover', idleWhenDone('function@494'))],
  }),
];

// Lua 503-539
CommonStates.AddWalkStates<Inst, Name, DeerSpec>(states, {
  starttimeline: [
    Time(
      0,
      luaFunction('function@507', (inst: Inst): void => {
        DoChainIdleSound(inst, 0.5);
        DoBellIdleSound(inst, 0.5);
      }),
    ),
  ],
  walktimeline: [
    Time(
      0,
      luaFunction('function@514', (inst: Inst): void => {
        DoFootstep(inst);
        DoChainIdleSound(inst);
        DoBellIdleSound(inst);
      }),
    ),
    Time(6 * FRAMES, alone(DoBellIdleSound)),
    Time(7 * FRAMES, alone(DoFootstep)),
    Time(8 * FRAMES, alone(DoChainIdleSound)),
    Time(9 * FRAMES, alone(DoFootstep)),
    Time(10 * FRAMES, alone(DoChainIdleSound)),
    Time(12 * FRAMES, alone(DoBellIdleSound)),
    Time(
      17 * FRAMES,
      luaFunction('function@525', (inst: Inst): void => {
        DoFootstep(inst);
        DoBellIdleSound(inst);
      }),
    ),
    Time(18 * FRAMES, alone(DoChainIdleSound)),
  ],
  endtimeline: [
    Time(
      3 * FRAMES,
      luaFunction('function@533', (inst: Inst): void => {
        DoFootstep(inst, 0.5);
        DoBellIdleSound(inst, 0.5);
        DoChainIdleSound(inst, 0.5);
      }),
    ),
  ],
});

// Lua 540-564
CommonStates.AddRunStates<Inst, Name, DeerSpec>(states, {
  starttimeline: [
    Time(4 * FRAMES, alone(DoBellSound)),
    Time(5 * FRAMES, alone(DoChainSound)),
    Time(8 * FRAMES, alone(DoFootstepRun)),
  ],
  runtimeline: [
    Time(0, alone(DoFootstepRun)),
    Time(3 * FRAMES, alone(DoBellSound)),
    Time(4 * FRAMES, alone(DoChainSound)),
    Time(14 * FRAMES, alone(DoFootstepRun)),
  ],
  endtimeline: [
    Time(
      FRAMES,
      luaFunction('function@557', (inst: Inst): void => {
        DoChainSound(inst);
        DoBellSound(inst);
      }),
    ),
    Time(2 * FRAMES, alone(DoFootstep)),
    Time(4 * FRAMES, alone(DoFootstep)),
  ],
});

// Lua 565-655
CommonStates.AddCombatStates<Inst, Name, DeerSpec>(
  states,
  {
    attacktimeline: [
      Time(0, alone(DoBellSound)),
      Time(
        FRAMES,
        luaFunction('function@570', (inst: Inst) => DoChainSound(inst, 0.6)),
      ),
      Time(
        3 * FRAMES,
        luaFunction('function@573', (inst: Inst) =>
          inst.SoundEmitter.PlaySound('dontstarve/creatures/together/deer/swish'),
        ),
      ),
      Time(
        5 * FRAMES,
        luaFunction('function@576', (inst: Inst) =>
          inst.SoundEmitter.PlaySound('dontstarve/creatures/together/deer/taunt'),
        ),
      ),
      Time(11 * FRAMES, alone(DoBellSound)),
      Time(
        12 * FRAMES,
        luaFunction('function@580', (inst: Inst): void => {
          inst.components.combat.DoAttack(inst.sg.statemem.target);
          DoChainSound(inst);
        }),
      ),
      Time(23 * FRAMES, alone(DoFootstep)),
      Time(25 * FRAMES, alone(DoFootstepRun)),
      Time(
        26 * FRAMES,
        luaFunction('function@586', (inst: Inst): void => {
          DoBellSound(inst);
          DoChainSound(inst);
        }),
      ),
      Time(
        28 * FRAMES,
        luaFunction('function@590', (inst: Inst) => inst.sg.removeStateTag('busy')),
      ),
    ],
    hittimeline: [
      Time(0, alone(DoChainSound)),
      Time(FRAMES, alone(DoBellSound)),
      Time(
        12 * FRAMES,
        luaFunction('function@598', (inst: Inst): void => {
          if (inst.gem === undefined) {
            DoFootstep(inst);
          }
        }),
      ),
      Time(
        13 * FRAMES,
        luaFunction('function@603', (inst: Inst): void => {
          if (inst.gem === undefined) {
            inst.sg.removeStateTag('busy');
          }
        }),
      ),
      Time(14 * FRAMES, alone(DoChainSound)),
      Time(18 * FRAMES, alone(DoBellSound)),
      Time(
        22 * FRAMES,
        luaFunction('function@610', (inst: Inst): void => {
          if (inst.gem !== undefined) {
            inst.sg.removeStateTag('busy');
          }
        }),
      ),
    ],
    deathtimeline: [
      Time(0, alone(DoChainIdleSound)),
      Time(
        5 * FRAMES,
        luaFunction('function@619', (inst: Inst): void => {
          inst.SoundEmitter.PlaySound('dontstarve/creatures/together/deer/bodyfall_2');
          DoBellIdleSound(inst);
        }),
      ),
      Time(15 * FRAMES, alone(DoChainSound)),
      Time(
        20 * FRAMES,
        luaFunction('function@624', (inst: Inst) =>
          inst.SoundEmitter.PlaySound('dontstarve/creatures/together/deer/hit'),
        ),
      ),
      Time(
        23 * FRAMES,
        luaFunction('function@627', (inst: Inst): void => {
          inst.SoundEmitter.PlaySound('dontstarve/creatures/together/deer/bodyfall_2');
          DoBellSound(inst);
          if (inst.gem !== undefined) {
            const pt = inst.getPosition().clone();
            pt.y = dstUnitsToWorld(1);
            inst.AnimState.Hide('swap_antler');
            inst.components.lootdropper.SpawnLootPrefab(`${inst.gem}gem`, pt);
          } else if (inst.hasantler !== undefined) {
            const pt = inst.getPosition().clone();
            pt.y = dstUnitsToWorld(1);
            inst.SetAntlered(inst, undefined, false);
            // math.random(2)
            const count = Math.floor(inst.random() * 2) + 1;
            for (let i = 1; i <= count; i++) {
              inst.components.lootdropper.SpawnLootPrefab('boneshard', pt);
            }
          }
        }),
      ),
      Time(24 * FRAMES, alone(DoChainSound)),
    ],
  },
  {
    // Lua 648-650
    hit: luaFunction('hit', (inst: Inst) => (inst.gem !== undefined ? 'hit_2' : 'hit')),
  },
  undefined,
  { has_corpse_handler: true },
);

// Lua 657-658
CommonStates.AddFrozenStates<Inst, Name, DeerSpec>(states);
CommonStates.AddElectrocuteStates<Inst, Name, DeerSpec>(states);

// Lua 660-689
CommonStates.AddSleepExStates<Inst, Name, DeerSpec>(states, {
  starttimeline: [
    Time(
      0,
      luaFunction('function@664', (inst: Inst): void => {
        DoChainSound(inst);
        DoBellSound(inst, 0.3);
      }),
    ),
    Time(
      9 * FRAMES,
      luaFunction('function@668', (inst: Inst): void => {
        inst.SoundEmitter.PlaySound('dontstarve/creatures/together/deer/bodyfall');
        DoBellSound(inst, 0.5);
      }),
    ),
    Time(16 * FRAMES, alone(DoChainSound)),
  ],
  sleeptimeline: [
    Time(
      9 * FRAMES,
      luaFunction('function@676', (inst: Inst) => DoBellSound(inst, 0.2)),
    ),
    Time(
      31 * FRAMES,
      luaFunction('function@679', (inst: Inst) => DoBellIdleSound(inst, 0.2)),
    ),
  ],
  waketimeline: [
    Time(2 * FRAMES, alone(DoBellIdleSound)),
    Time(22 * FRAMES, alone(DoChainSound)),
    Time(24 * FRAMES, alone(DoBellSound)),
  ],
});

// Lua 690-693
CommonStates.AddSinkAndWashAshoreStates<Inst, Name, DeerSpec>(states);
CommonStates.AddInitState(states, 'idle');
CommonStates.AddCorpseStates<Inst, Name, DeerSpec>(states);

/** Lua 695: StateGraph("deer", states, events, "init"), entering init as it is made. */
export function DeerStateGraph(inst: Inst): DeerStateGraph {
  const sg = new StateGraphInstance<Inst, Name, DeerSpec>(inst, states, []);
  for (const event of [
    CommonHandlers.OnLocomote<Inst, Name, DeerSpec>(true, true),
    CommonHandlers.OnSink<Inst, Name, DeerSpec>(),
    CommonHandlers.OnSleepEx<Inst, Name, DeerSpec>(),
    CommonHandlers.OnWakeEx<Inst, Name, DeerSpec>(),
    CommonHandlers.OnFreeze<Inst, Name, DeerSpec>(),
    CommonHandlers.OnElectrocute<Inst, Name, DeerSpec>(),
    CommonHandlers.OnAttacked<Inst, Name, DeerSpec>(CONFIG.combat.hitRecovery, CONFIG.combat.maxStunLocks),
    CommonHandlers.OnDeath<Inst, Name, DeerSpec>(),
    EventHandler<Inst, Name, 'doattack', DeerSpec>('doattack', ondoattack as never),
    Event('deercast', ondeercast),
    Event('growantler', ongrowantler),
    Event('unshackle', onunshackle),
  ]) {
    sg.listenForEvent(event.name, event.fn as never);
  }
  sg.goToState('init');
  return sg;
}
