import { TheWorld } from '../../prefab/src/TheWorld';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { Vector3 } from 'three';
import type { CombatInst } from '../../componets/src/combat';
import { luaFunction } from '../../componets/src/luaTrace';
import type { BeeGuardInstance as Inst } from '../../prefab/src/beeguard';
import type { BeeQueenInstance } from '../../prefab/src/beequeen';
import { BEEGUARD_CONFIG as CONFIG } from '../../prefab/src/generated/beeguard.schema';
import { LandFlyingCreature, RaiseFlyingCreature } from '../../prefab/src/ocean_util';
import { RemovePhysicsColliders } from '../../prefab/src/standardcomponents';
import { CommonHandlers, CommonStates, oncorpsedeathanimover, type KnockbackMem } from './commonstates';
import { EventHandler, FRAMES, State, StateGraphInstance, TimeEvent, type StateDefinition } from './stategraph';
import { SpawnPrefab } from '../../prefab/src/SpawnPrefab';

/**
 * stategraphs/SGbeeguard.lua. Not ported: CommonHandlers.OnCorpseChomped (Lua 39) and the corpse prefab's states of
 * AddCorpseStates, as no beeguardcorpse is made.
 */
export type BeeGuardStateName =
  | 'init'
  | 'idle'
  | 'spawnin'
  | 'walk_start'
  | 'walk'
  | 'walk_stop'
  | 'flyaway'
  | 'hit'
  | 'death'
  | 'attack'
  | 'sleep'
  | 'sleeping'
  | 'wake'
  | 'frozen'
  | 'thaw'
  | 'electrocute'
  | 'electrocute_pst'
  | 'knockback'
  | 'knockbacklanded'
  | 'corpse';
type Name = BeeGuardStateName;

/** The graph's statemem and mem fields, and the data its states are entered with. */
interface BeeGuardSpec {
  mem: {
    // sg.statemem
    queen: BeeQueenInstance;
    vel: Vector3;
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
    dash: boolean;
    wantstoflyaway: boolean;
    // sg.mem of commonstates.lua
    sleeping: boolean;
    burn_on_electrocute: boolean;
    noelectrocute: boolean;
    nocorpse: boolean;
  } & Required<KnockbackMem>;
  data: { spawnin: BeeQueenInstance };
  action: import('./bufferedaction').BufferedAction;
}

export type BeeGuardStateGraph = StateGraphInstance<Inst, Name, BeeGuardSpec>;
type Callback = (inst: Inst) => void;
const { clips, tuning: TUNING } = CONFIG;
const GUARD_RANGE = dstUnitsToWorld(TUNING.BEEGUARD_GUARD_RANGE);
const WALK_SPEED = dstUnitsToWorld(TUNING.BEEGUARD_SPEED);

/** TimeEvent(frame * FRAMES, fn). */
const Frame = (frame: number, fn: Callback) => TimeEvent<Inst, Name, BeeGuardSpec>(frame * FRAMES, fn);
const Event = <E extends string>(name: E, fn: Parameters<typeof EventHandler<Inst, Name, E, BeeGuardSpec>>[1]) =>
  EventHandler<Inst, Name, E, BeeGuardSpec>(name, fn);
/** EventHandler("animover", ...) to `next` once AnimDone. */
const animover = (next: Name) =>
  Event('animover', inst => {
    if (inst.AnimState.AnimDone()) {
      inst.sg.goToState(next);
    }
  });

// Lua 42-44
const StartBuzz = luaFunction('StartBuzz', (inst: Inst): void => {
  inst.EnableBuzz(inst, true);
});

// Lua 46-48
const StopBuzz = luaFunction('StopBuzz', (inst: Inst): void => {
  inst.EnableBuzz(inst, false);
});

/** The end of spawnin's invulnerability, Lua 105-108 and 134-137. */
const vulnerable: Callback = inst => {
  inst.components.health.SetInvincible(false);
  if (!inst.components.health.IsDead()) {
    inst.removeTag('NOCLICK');
  }
};
/** walk_start's and walk's onenter: a puffy guard dashes. */
const walkOnenter =
  (dash: string, walk: string): Callback =>
  inst => {
    inst.components.locomotor.WalkForward();
    inst.sg.mem.dash = inst.components.locomotor.walkspeed > WALK_SPEED;
    inst.AnimState.PlayAnimation(inst.sg.mem.dash ? dash : walk);
  };

const states: StateDefinition<Inst, Name, BeeGuardSpec>[] = [
  // Lua 54-69
  State<Inst, Name, BeeGuardSpec>({
    name: 'idle',
    tags: ['idle'],
    onenter: inst => {
      if (inst.sg.mem.wantstoflyaway) {
        inst.sg.goToState('flyaway');
      } else if (inst.sg.mem.sleeping) {
        inst.sg.goToState('sleep');
      } else {
        inst.physics.Stop();
        inst.AnimState.PlayAnimation(clips.idle.name, true);
      }
    },
  }),

  // Lua 71-139
  State<Inst, Name, BeeGuardSpec, 'spawnin'>({
    name: 'spawnin',
    tags: ['busy', 'nosleep', 'nofreeze', 'noattack', 'noelectrocute', 'noknockback'],
    onenter: (inst, queen) => {
      StopBuzz(inst);
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.spawn_in.name);
      inst.components.health.SetInvincible(true);
      inst.addTag('NOCLICK');
      inst.physics.SetMotorVel(dstUnitsToWorld(2), 0, 0);
      inst.sg.statemem.queen = queen;
    },
    onupdate: inst => {
      const { queen } = inst.sg.statemem;
      if (queen === undefined) {
        inst.physics.Stop();
      } else if (queen.isValid() && inst.IsNear(queen, GUARD_RANGE)) {
        inst.physics.SetMotorVel(dstUnitsToWorld(2), 0, 0);
      } else {
        inst.sg.statemem.queen = undefined;
        inst.physics.SetMotorVel(dstUnitsToWorld(1), 0, 0);
        vulnerable(inst);
      }
    },
    timeline: [
      Frame(3, inst => {
        const position = inst.getPosition();
        if (TheWorld.Map.IsOceanAtPoint(position.x, position.y, position.z)) {
          SpawnPrefab(inst.random() < 0.5 ? 'ocean_splash_med1' : 'ocean_splash_med2', position);
        }
      }),
      Frame(6, StartBuzz),
    ],
    events: [CommonHandlers.OnNoSleepAnimOver<Inst, Name, BeeGuardSpec>('idle')],
    onexit: inst => {
      StartBuzz(inst);
      vulnerable(inst);
    },
  }),

  // Lua 141-160
  State<Inst, Name, BeeGuardSpec>({
    name: 'walk_start',
    tags: ['moving', 'canrotate'],
    onenter: walkOnenter(clips.run_pre.name, clips.walk_pre.name),
    events: [animover('walk')],
  }),

  // Lua 162-181
  State<Inst, Name, BeeGuardSpec>({
    name: 'walk',
    tags: ['moving', 'canrotate'],
    onenter: walkOnenter(clips.run_loop.name, clips.walk_loop.name),
    events: [animover('walk')],
  }),

  // Lua 183-201
  State<Inst, Name, BeeGuardSpec>({
    name: 'walk_stop',
    tags: ['canrotate'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(inst.sg.mem.dash ? clips.run_pst.name : clips.walk_pst.name);
    },
    events: [animover('idle')],
  }),

  // Lua 203-232
  State<Inst, Name, BeeGuardSpec>({
    name: 'flyaway',
    tags: ['busy', 'nosleep', 'nofreeze', 'noelectrocute', 'noknockback', 'flight'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.components.health.SetInvincible(true);
      inst.AnimState.PlayAnimation(clips.walk_pre.name);
      inst.AnimState.PushAnimation(clips.walk_loop.name);
      inst.DynamicShadow.Enable(false);
      const x = inst.random() * 3;
      inst.sg.statemem.vel = new Vector3(x, 7 + inst.random() * 2, 0);
    },
    onupdate: inst => {
      const { x, y, z } = inst.sg.statemem.vel!;
      inst.physics.SetMotorVel(dstUnitsToWorld(x), dstUnitsToWorld(y), dstUnitsToWorld(z));
    },
    timeline: [TimeEvent<Inst, Name, BeeGuardSpec>(3.5, inst => inst.remove())],
    onexit: inst => {
      //Should NOT happen!
      inst.components.health.SetInvincible(false);
    },
  }),

  // Lua 234-272
  State<Inst, Name, BeeGuardSpec>({
    name: 'hit',
    tags: ['hit', 'busy'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.evade.name);
      inst.SoundEmitter.PlaySound(inst.sounds.hit);
    },
    timeline: [
      Frame(10, inst => {
        if (inst.sg.statemem.doattack) {
          if (!inst.components.health.IsDead()) {
            inst.sg.goToState('attack');
            return;
          }
          inst.sg.statemem.doattack = undefined;
        }
        inst.sg.removeStateTag('busy');
      }),
    ],
    events: [
      Event('doattack', inst => {
        inst.sg.statemem.doattack = true;
      }),
      Event('animover', inst => {
        if (inst.AnimState.AnimDone()) {
          inst.sg.goToState(inst.sg.statemem.doattack ? 'attack' : 'idle');
        }
      }),
    ],
  }),

  // Lua 274-299
  State<Inst, Name, BeeGuardSpec>({
    name: 'death',
    tags: ['busy'],
    onenter: inst => {
      StopBuzz(inst);
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.death.name);
      inst.DropDeathLoot();
      inst.SoundEmitter.PlaySound(inst.sounds.death);
    },
    events: [Event('animover', inst => oncorpsedeathanimover(inst))],
    timeline: [
      Frame(13, inst => {
        RemovePhysicsColliders(inst);
        LandFlyingCreature(inst);
      }),
    ],
  }),

  // Lua 301-332
  State<Inst, Name, BeeGuardSpec>({
    name: 'attack',
    tags: ['attack', 'busy', 'caninterrupt'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.atk.name);
      inst.components.combat.StartAttack();
      inst.sg.statemem.target = inst.components.combat.target;
    },
    timeline: [
      Frame(10, inst => inst.SoundEmitter.PlaySound(inst.sounds.attack)),
      Frame(13, inst => inst.components.combat.DoAttack(inst.sg.statemem.target)),
      Frame(21, inst => inst.sg.removeStateTag('busy')),
    ],
    events: [Event('animover', inst => inst.sg.goToState('idle'))],
  }),
];

// Lua 335-340
const CleanupIfSleepInterrupted = luaFunction('CleanupIfSleepInterrupted', (inst: Inst): void => {
  if (!inst.sg.statemem.continuesleeping) {
    StartBuzz(inst);
  }
  RaiseFlyingCreature(inst);
});
// Lua 341-376
CommonStates.AddSleepExStates<Inst, Name, BeeGuardSpec>(
  states,
  {
    starttimeline: [
      Frame(15, inst => {
        inst.sg.removeStateTag('caninterrupt');
        LandFlyingCreature(inst);
      }),
      Frame(23, StopBuzz),
    ],
    waketimeline: [
      Frame(1, StartBuzz),
      Frame(20, RaiseFlyingCreature),
      CommonHandlers.OnNoSleepTimeEvent<Inst, Name, BeeGuardSpec>(24 * FRAMES, inst => {
        inst.sg.removeStateTag('busy');
        inst.sg.removeStateTag('nosleep');
      }),
    ],
  },
  {
    onsleep: inst => inst.sg.addStateTag('caninterrupt'),
    onexitsleep: CleanupIfSleepInterrupted,
    onsleeping: LandFlyingCreature,
    onexitsleeping: CleanupIfSleepInterrupted,
    onwake: LandFlyingCreature,
    onexitwake: inst => {
      StartBuzz(inst);
      RaiseFlyingCreature(inst);
    },
  },
);
// Lua 377-389
CommonStates.AddFrozenStates<Inst, Name, BeeGuardSpec>(
  states,
  inst => {
    StopBuzz(inst);
    LandFlyingCreature(inst);
  },
  inst => {
    StartBuzz(inst);
    RaiseFlyingCreature(inst);
  },
);
CommonStates.AddElectrocuteStates<Inst, Name, BeeGuardSpec>(states);
// Lua 357-373
CommonStates.AddKnockbackStates<Inst, Name, BeeGuardSpec>(
  states,
  {
    //timelines
    knockback: [Frame(13, LandFlyingCreature), Frame(25, StartBuzz), Frame(28, RaiseFlyingCreature)],
  },
  undefined, //anims
  {
    //fns
    knockback_onenter: StopBuzz,
    knockback_onexit: inst => {
      StartBuzz(inst);
      RaiseFlyingCreature(inst);
    },
  },
);
CommonStates.AddInitState<Inst, Name, BeeGuardSpec>(states, 'idle');
CommonStates.AddCorpseStates<Inst, Name, BeeGuardSpec>(states);

/** StateGraph("beeguard", states, events, "init"), Lua 5-40 and the file's end. */
export function BeeGuardStateGraph(inst: Inst): BeeGuardStateGraph {
  const sg = new StateGraphInstance<Inst, Name, BeeGuardSpec>(inst, states, []);
  for (const event of [
    CommonHandlers.OnLocomote<Inst, Name, BeeGuardSpec>(false, true),
    CommonHandlers.OnDeath<Inst, Name, BeeGuardSpec>(),
    CommonHandlers.OnFreeze<Inst, Name, BeeGuardSpec>(),
    CommonHandlers.OnElectrocute<Inst, Name, BeeGuardSpec>(),
    CommonHandlers.OnKnockback<Inst, Name, BeeGuardSpec>(),
    CommonHandlers.OnSleepEx<Inst, Name, BeeGuardSpec>(),
    CommonHandlers.OnWakeEx<Inst, Name, BeeGuardSpec>(),
    Event('doattack', inst => {
      if (!(inst.sg.hasStateTag('busy') || inst.components.health.IsDead())) {
        inst.sg.goToState('attack');
      }
    }),
    Event('attacked', (inst, data) => {
      if (inst.components.health && !inst.components.health.IsDead()) {
        if (CommonHandlers.TryElectrocuteOnAttacked(inst, data as never)) {
          return;
        } else if (!inst.sg.hasStateTag('busy') || inst.sg.hasStateTag('caninterrupt')) {
          inst.sg.goToState('hit');
        }
      }
    }),
    Event('flee', inst => {
      if (!(inst.sg.hasStateTag('busy') || inst.components.health.IsDead())) {
        inst.sg.goToState('flyaway');
      } else {
        inst.sg.mem.wantstoflyaway = true;
      }
    }),
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.goToState('init');
  return sg;
}
