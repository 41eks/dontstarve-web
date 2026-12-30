import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { CombatInst } from '../../componets/src/combat';
import { luaFunction } from '../../componets/src/luaTrace';
import type { DeerInstance as Inst } from '../../prefab/src/deer';
import { DEER_CONFIG as CONFIG } from '../../prefab/src/generated/deer.schema';
import { PlayFootstep } from '../../prefab/src/worldtiledefs';
import { CommonHandlers, CommonStates } from './commonstates';
import { EventHandler, FRAMES, State, StateGraphInstance, TimeEvent, type StateDefinition } from './stategraph';
import { SpawnPrefab } from '../../prefab/src/SpawnPrefab';

/**
 * stategraphs/SGdeer.lua for the deer without a gem (inst.gem == nil). Not ported: the gemmed deer's branches and
 * states, deercast, unshackle, magic_pre, magic_loop, magic_pst (Lua 45-54, 57-68, 76-84, 97-104, 257-472);
 * CommonHandlers.OnSink with AddSinkAndWashAshoreStates (no drownable); and OnCorpseChomped (no deercorpse).
 */
export type DeerStateName =
  | 'init'
  | 'idle'
  | 'alert'
  | 'idle_grazing'
  | 'growantler'
  | 'knockoffantler'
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
  | 'corpse'
  | 'frozen'
  | 'thaw'
  | 'electrocute'
  | 'electrocute_pst'
  | 'sleep'
  | 'sleeping'
  | 'wake';
type Name = DeerStateName;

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
    // sg.mem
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

// Lua 43-56. Not ported (Lua 45-54): the gemmed deer's cast.
const ondoattack = luaFunction('function@43', (inst: Inst, data?: { target?: CombatInst }): void => {
  if (!(inst.sg.hasStateTag('busy') || inst.components.health.IsDead())) {
    inst.sg.goToState('attack', data?.target);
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
    // Not ported (Lua 97-104, 107-108, 112): wantstocast and wantstounshackle, which only a gemmed deer sets.
    onenter: luaFunction('idle.onenter', (inst: Inst, _playanim?: unknown): void => {
      if (inst.sg.mem.wantstogrowantler) {
        inst.sg.goToState('growantler');
      } else if (inst.random() < 0.25) {
        inst.sg.goToState('idle_grazing');
      } else {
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

// Lua 565-655. Not ported (Lua 610-614, 630-634): the gemmed deer's hit recovery and gem drop.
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
        luaFunction('function@598', (inst: Inst) => DoFootstep(inst)),
      ),
      Time(
        13 * FRAMES,
        luaFunction('function@603', (inst: Inst) => inst.sg.removeStateTag('busy')),
      ),
      Time(14 * FRAMES, alone(DoChainSound)),
      Time(18 * FRAMES, alone(DoBellSound)),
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
          if (inst.hasantler !== undefined) {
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
    // Lua 648-650: inst.gem ~= nil and "hit_2" or "hit"
    hit: luaFunction('hit', (_inst: Inst) => 'hit'),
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

// Lua 692-693
CommonStates.AddInitState(states, 'idle');
CommonStates.AddCorpseStates<Inst, Name, DeerSpec>(states);

/** Lua 695: StateGraph("deer", states, events, "init"), entering init as it is made. */
export function DeerStateGraph(inst: Inst): DeerStateGraph {
  const sg = new StateGraphInstance<Inst, Name, DeerSpec>(inst, states, []);
  for (const event of [
    CommonHandlers.OnLocomote<Inst, Name, DeerSpec>(true, true),
    CommonHandlers.OnSleepEx<Inst, Name, DeerSpec>(),
    CommonHandlers.OnWakeEx<Inst, Name, DeerSpec>(),
    CommonHandlers.OnFreeze<Inst, Name, DeerSpec>(),
    CommonHandlers.OnElectrocute<Inst, Name, DeerSpec>(),
    CommonHandlers.OnAttacked<Inst, Name, DeerSpec>(CONFIG.combat.hitRecovery, CONFIG.combat.maxStunLocks),
    CommonHandlers.OnDeath<Inst, Name, DeerSpec>(),
    EventHandler<Inst, Name, 'doattack', DeerSpec>('doattack', ondoattack as never),
    Event('growantler', ongrowantler),
  ]) {
    sg.listenForEvent(event.name, event.fn as never);
  }
  sg.goToState('init');
  return sg;
}
