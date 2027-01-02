import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { luaFunction } from '../../componets/src/luaTrace';
import { Vector3 } from 'three';
import type { FruitFlyEntity as Inst } from '../../prefab/src/fruitfly_common';
import { LORDFRUITFLY_CONFIG as CONFIG } from '../../prefab/src/generated/lordfruitfly.schema';
import type { FruitFlyInstance } from '../../prefab/src/lordfruitfly';
import { LandFlyingCreature, RaiseFlyingCreature } from '../../prefab/src/ocean_util';
import { GetRandomWithVariance } from '../../prefab/src/util';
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
import { SpawnPrefab } from '../../prefab/src/SpawnPrefab';

/** stategraphs/SGfruitfly.lua: the lordfruitfly, its fruitflies and the friendlyfruitfly. */
export type FruitFlyStateName =
  | 'idle'
  | 'bored'
  | 'plant_dance'
  | 'plant_dance_pst'
  | 'plant_attack'
  | 'plant_attack_minion'
  | 'plant_attack_pst'
  | 'land'
  | 'buzz'
  | 'taunt'
  | 'hit'
  | 'attack'
  | 'death'
  | 'walk_start'
  | 'walk'
  | 'walk_stop'
  | 'sleep'
  | 'sleeping'
  | 'wake'
  | 'frozen'
  | 'thaw'
  | 'electrocute'
  | 'electrocute_pst'
  | 'knockback'
  | 'knockbacklanded';
type Name = FruitFlyStateName;

export type FruitFlyGraph = StateGraphInstance<Inst, Name>;
type Callback = (inst: Inst) => void;
const { clips } = CONFIG;

const Frame = (frame: number, fn: Callback) => TimeEvent<Inst, Name>(frame * FRAMES, fn);
const Event = <E extends string>(name: E, fn: Callback) => EventHandler<Inst, Name, E>(name, fn);

// Lua 27-31
const StartFlap = luaFunction('StartFlap', (inst: Inst): void => {
  if (!inst.SoundEmitter.PlayingSound('flap')) {
    inst.SoundEmitter.PlaySound(inst.sounds.flap, 'flap');
  }
});

// Lua 33-37
const StopFlap = luaFunction('StopFlap', (inst: Inst): void => {
  if (inst.SoundEmitter.PlayingSound('flap')) {
    inst.SoundEmitter.KillSound('flap');
  }
});

/**
 * Lua 39-54. Lua 40-41 asks for TheWorld.components.hounded, which forest.lua and cave.lua always add. The entity is
 * set down 20 units up, and its body with it.
 */
const SpawnFruitFly = luaFunction('SpawnFruitFly', (inst: Inst): void => {
  const num = inst.NumFruitFliesToSpawn!();
  const pt = inst.getPosition();
  for (let i = 1; i <= num; i++) {
    const x = pt.x + dstUnitsToWorld(GetRandomWithVariance(0, 10));
    const z = pt.z + dstUnitsToWorld(GetRandomWithVariance(0, 10));
    const fruitfly = SpawnPrefab(CONFIG.minionPrefab, new Vector3(x, 0, z)) as FruitFlyInstance;
    fruitfly.setPosition(x, dstUnitsToWorld(20), z);
    fruitfly.physics.Teleport();
    fruitfly.sg.goToState('land');
    fruitfly.components.follower.SetLeader(inst);
  }
});

/** Physics:SetMotorVelOverride(0, -12/sy, 0): the motor's speed is in the scaled body's frame. */
const Descend = (inst: Inst) => inst.physics.SetMotorVelOverride(0, dstUnitsToWorld(-12) / inst.scale.y, 0);

const ruin: Callback = inst => {
  inst.PerformBufferedAction();
  inst.hascausedhavoc = true;
  inst.sg.goToState('plant_attack_pst');
};

const states: StateDefinition<Inst, Name>[] = [
  // Lua 58-78
  State<Inst, Name>({
    name: 'idle',
    tags: ['idle'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.idle.name);
      StartFlap(inst);
    },
    events: [
      Event('animover', inst => {
        if (inst.random() < 0.05) {
          inst.sg.goToState('bored');
        } else {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),

  // Lua 79-93
  State<Inst, Name>({
    name: 'bored',
    tags: ['idle'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.spin.name);
      StartFlap(inst);
    },
    events: [Event('animover', inst => inst.sg.goToState('idle'))],
  }),

  // Lua 94-116
  State<Inst, Name>({
    name: 'plant_dance', //friendlyfruitfly only
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.plant_dance_pre.name, false);
      inst.AnimState.PushAnimation(clips.plant_dance_loop.name, true);
      StartFlap(inst);
    },
    onexit: inst => {
      inst.ClearBufferedAction();
    },
    timeline: [
      Frame(77, inst => {
        inst.PerformBufferedAction();
        inst.sg.goToState('plant_dance_pst');
      }),
    ],
  }),

  // Lua 117-134
  State<Inst, Name>({
    name: 'plant_dance_pst', //friendlyfruitfly only
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.plant_dance_pst.name, false);
      StartFlap(inst);
    },
    events: [
      Event('animover', inst => {
        inst.PerformBufferedAction();
        inst.sg.goToState('idle');
      }),
    ],
  }),

  // Lua 135-158
  State<Inst, Name>({
    name: 'plant_attack', //lordfruitfly
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.plant_attack_pre.name, false);
      inst.AnimState.PushAnimation(clips.plant_attack_loop.name, true);
      StartFlap(inst);
    },
    timeline: [
      Frame(12, inst => inst.SoundEmitter.PlaySound(inst.sounds.spin!)),
      Frame(16, inst => inst.SoundEmitter.PlaySound(inst.sounds.plant_attack!)),
      Frame(20, inst => inst.SoundEmitter.PlaySound(inst.sounds.plant_attack!)),
      Frame(37, ruin),
    ],
  }),

  // Lua 159-185
  State<Inst, Name>({
    name: 'plant_attack_minion', //fruitfly
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.plant_attack_pre.name, false);
      inst.AnimState.PushAnimation(clips.plant_attack_loop.name, true);
      StartFlap(inst);
    },
    timeline: [
      Frame(12, inst => inst.SoundEmitter.PlaySound(inst.sounds.spin!)),
      Frame(16, inst => inst.SoundEmitter.PlaySound(inst.sounds.plant_attack!)),
      Frame(20, inst => inst.SoundEmitter.PlaySound(inst.sounds.plant_attack!)),
      Frame(38, inst => inst.SoundEmitter.PlaySound(inst.sounds.spin!)),
      Frame(42, inst => inst.SoundEmitter.PlaySound(inst.sounds.plant_attack!)),
      Frame(46, inst => inst.SoundEmitter.PlaySound(inst.sounds.plant_attack!)),
      Frame(63, ruin),
    ],
  }),

  // Lua 186-202
  State<Inst, Name>({
    name: 'plant_attack_pst',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.plant_attack_pst.name, false);
      StartFlap(inst);
    },
    events: [Event('animover', inst => inst.sg.goToState('idle'))],
  }),

  // Lua 203-233
  State<Inst, Name>({
    name: 'land',
    tags: ['flight', 'busy', 'noelectrocute', 'noknockback'],
    onenter: inst => {
      inst.AnimState.PlayAnimation(clips.idle.name, true);
      Descend(inst);
      StartFlap(inst);
    },
    onupdate: inst => {
      Descend(inst);
      const { x, y, z } = inst.getPosition();
      if (y < dstUnitsToWorld(0.2) || inst.IsAsleep()) {
        inst.physics.ClearMotorVelOverride();
        inst.physics.Stop();
        inst.setPosition(x, 0, z);
        inst.physics.Teleport();
        inst.sg.goToState('idle');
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

  // Lua 234-259
  State<Inst, Name>({
    name: 'buzz',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.plant_dance_pre.name, false);
      inst.AnimState.PushAnimation(clips.plant_dance_loop.name, false);
      inst.AnimState.PushAnimation(clips.plant_dance_pst.name, false);
      StartFlap(inst);
      inst.SoundEmitter.PlaySound(inst.sounds.buzz);
    },
    timeline: [Frame(32, SpawnFruitFly)],
    events: [Event('animqueueover', inst => inst.sg.goToState('idle'))],
  }),

  // Lua 260-276
  State<Inst, Name>({
    name: 'taunt',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.plant_dance_pre.name, false);
      inst.AnimState.PushAnimation(clips.plant_dance_loop.name, false);
      inst.AnimState.PushAnimation(clips.plant_dance_pst.name, false);
      inst.SoundEmitter.PlaySound(inst.sounds.buzz);
    },
    events: [Event('animqueueover', inst => inst.sg.goToState('idle'))],
  }),
];

// Lua 280-302
CommonStates.AddCombatStates<Inst, Name, DefaultStateGraphSpec>(states, {
  hittimeline: [Frame(0, inst => StartFlap(inst)), Frame(0, inst => inst.SoundEmitter.PlaySound(inst.sounds.hurt))],
  attacktimeline: [
    Frame(0, inst => StartFlap(inst)),
    Frame(8, inst => inst.components.combat.DoAttack(inst.sg.statemem.target as never)),
    // Lua 291: the friendlyfruitfly has no attack sound, and never attacks.
    Frame(7, inst => inst.SoundEmitter.PlaySound(inst.sounds.attack!)),
  ],
  deathtimeline: [
    Frame(0, inst => StartFlap(inst)),
    Frame(0, inst => inst.SoundEmitter.PlaySound(inst.sounds.die)),
    Frame(10, inst => StopFlap(inst)),
    Frame(10, LandFlyingCreature),
    Frame(18, inst => inst.SoundEmitter.PlaySound(inst.sounds.die_ground)),
  ],
});
// Lua 303-308
CommonStates.AddWalkStates<Inst, Name, DefaultStateGraphSpec>(states, {
  starttimeline: [Frame(0, inst => StartFlap(inst))],
  walktimeline: [Frame(0, inst => StartFlap(inst))],
  endtimeline: [Frame(0, inst => StartFlap(inst))],
});
// Lua 309-322. Lua 317 passes the wake state's StartFlap as `endtimeline`, a key AddSleepStates does not read: idle
// starts the flap again.
CommonStates.AddSleepStates<Inst, Name, DefaultStateGraphSpec>(
  states,
  {
    starttimeline: [Frame(0, inst => StartFlap(inst))],
    sleeptimeline: [
      Frame(0, inst => StopFlap(inst)),
      Frame(35, inst => StartFlap(inst)),
      Frame(35, inst => inst.SoundEmitter.PlaySound(inst.sounds.sleep)),
    ],
  },
  {
    onsleep: LandFlyingCreature,
    onwake: RaiseFlyingCreature,
  },
);
// Lua 323-324
CommonStates.AddFrozenStates<Inst, Name, DefaultStateGraphSpec>(states, LandFlyingCreature, RaiseFlyingCreature);
CommonStates.AddElectrocuteStates<Inst, Name, DefaultStateGraphSpec>(states);
CommonStates.AddKnockbackStates<Inst, Name, DefaultStateGraphSpec>(states);

/** StateGraph("fruitfly", states, events, "taunt", actionhandlers), Lua 326. */
export function FruitFlyStateGraph(inst: Inst): FruitFlyGraph {
  // Lua 4-14
  const attackplant = (fly: Inst): Name => (fly.hasTag('lordfruitfly') ? 'plant_attack' : 'plant_attack_minion');
  const sg = new StateGraphInstance<Inst, Name>(inst, states, [
    ActionHandler<Inst, Name>('INTERACT_WITH', 'plant_dance'),
    ActionHandler<Inst, Name>('ATTACKPLANT', attackplant),
    ActionHandler<Inst, Name>('PLANTWEED', attackplant),
  ]);
  // Lua 16-25
  for (const event of [
    CommonHandlers.OnSleep<Inst, Name>(),
    CommonHandlers.OnFreeze<Inst, Name>(),
    CommonHandlers.OnElectrocute<Inst, Name>(),
    CommonHandlers.OnKnockback<Inst, Name>(),
    CommonHandlers.OnAttack<Inst, Name>(),
    CommonHandlers.OnAttacked<Inst, Name>(),
    CommonHandlers.OnDeath<Inst, Name>(),
    CommonHandlers.OnLocomote<Inst, Name, DefaultStateGraphSpec>(false, true),
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.goToState('taunt');
  return sg;
}
