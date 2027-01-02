import { ItemEntity } from '../../inventory/src/entity';
import { SLURTLE_CONFIG as CONFIG } from '../../prefab/src/generated/slurtle.schema';
import type { SlurtleInstance } from '../../prefab/src/slurtle';
import type { SoundEventPath } from '../../prefab/src/sound';
import type { EventData } from '../../componets/src/entityEvents';
import { luaFunction } from '../../componets/src/luaTrace';
import { GetTime } from '../../signals/src/gameTimeScheduler';
import { CommonHandlers, CommonStates, ondeath } from './commonstates';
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
 * stategraphs/SGslurtle.lua, the graph of prefabs/slurtle.lua. Not ported: CommonHandlers.OnCorpseChomped (Lua 45, no
 * slurtlecorpse) and salt_death_pre, salt_death_loop and salt_death_pst (Lua 236-303) with every sg.mem.dissolving
 * branch, which only salt_death_pre itself sets and nothing in the source enters.
 */
export type SlurtleStateName =
  | 'init'
  | 'idle'
  | 'taunt'
  | 'action'
  | 'shield'
  | 'shield_end'
  | 'eat_pre'
  | 'eat_loop'
  | 'steal'
  | 'walk_start'
  | 'walk'
  | 'walk_stop'
  | 'hit'
  | 'attack'
  | 'death'
  | 'frozen'
  | 'thaw'
  | 'electrocute'
  | 'electrocute_pst'
  | 'knockback'
  | 'knockbacklanded'
  | 'sink'
  | 'washed_ashore'
  | 'abyss_fall'
  | 'abyss_drop'
  | 'corpse';
type Name = SlurtleStateName;
type Inst = SlurtleInstance;
export type SlurtleGraph = StateGraphInstance<Inst, Name>;

const { clips, tuning } = CONFIG;

const time = (frame: number, fn: (inst: Inst) => void) => TimeEvent<Inst, Name>(frame * FRAMES, fn);
const play = (frame: number, sound: SoundEventPath) => time(frame, inst => inst.SoundEmitter.PlaySound(sound));
const toIdle = (inst: Inst) => inst.sg.goToState('idle');

// Lua 3-10
const actionhandlers = [
  ActionHandler<Inst, Name>('PICKUP', 'eat_pre'),
  ActionHandler<Inst, Name>('EAT', 'eat_loop'),
  ActionHandler<Inst, Name>('STEAL', 'steal'),
  ActionHandler<Inst, Name>('GOHOME', 'action'),
  ActionHandler<Inst, Name>('PICK', 'steal'),
];

const states: StateDefinition<Inst, Name>[] = [
  // Lua 49-76
  State<Inst, Name>({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: (inst, playanim) => {
      // Not ported (Lua 53-56): the dissolving branch.
      //     if inst.sg.mem.dissolving then
      //         inst.sg:GoToState("salt_death_pre")
      //         return
      //     end
      inst.physics.Stop();
      if (playanim) {
        inst.AnimState.PlayAnimation(playanim as string);
        inst.AnimState.PushAnimation(clips.idle.name, true);
      } else {
        inst.AnimState.PlayAnimation(clips.idle.name, true);
      }
    },
    timeline: [play(7, 'dontstarve/creatures/slurtle/idle')],
    events: [EventHandler('animover', toIdle)],
  }),
  // Lua 78-99
  State<Inst, Name>({
    name: 'taunt',
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.taunt.name);
    },
    timeline: [
      play(7, 'dontstarve/creatures/slurtle/taunt'),
      play(20, 'dontstarve/creatures/slurtle/taunt'),
      play(33, 'dontstarve/creatures/slurtle/taunt'),
    ],
    events: [EventHandler('animover', toIdle)],
  }),
  // Lua 101-115
  State<Inst, Name>({
    name: 'action',
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.idle.name, true);
      inst.PerformBufferedAction();
    },
    events: [EventHandler('animover', toIdle)],
  }),
  // Lua 118-141
  State<Inst, Name>({
    name: 'shield',
    tags: ['busy', 'hiding', 'shield', 'noknockback'],
    onenter: inst => {
      //If taking fire damage, spawn fire effect.
      inst.components.health.SetAbsorptionAmount(tuning.SLURTLE_SHELL_ABSORB);
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.hide.name);
      inst.AnimState.PushAnimation(clips.hide_loop.name);
      inst.addTag('shell');
    },
    onexit: inst => {
      inst.removeTag('shell');
      inst.components.health.SetAbsorptionAmount(0);
    },
    timeline: [play(1, 'dontstarve/creatures/slurtle/hide')],
  }),
  // Lua 143-160
  State<Inst, Name>({
    name: 'shield_end',
    tags: ['busy'],
    onenter: inst => {
      inst.AnimState.PlayAnimation(clips.emerge.name);
    },
    timeline: [play(1, 'dontstarve/creatures/slurtle/emerge')],
    events: [EventHandler('animqueueover', toIdle)],
  }),
  // Lua 162-181
  State<Inst, Name>({
    name: 'eat_pre',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.eat_pre.name, false);
    },
    timeline: [
      time(11, inst => {
        inst.PerformBufferedAction();
        inst.SoundEmitter.PlaySound('dontstarve/creatures/slurtle/bite');
      }), //take food
    ],
    events: [EventHandler('animover', toIdle)],
  }),
  // Lua 183-209
  State<Inst, Name>({
    name: 'eat_loop',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.eat_loop.name, true);
      inst.sg.setTimeout(2 + inst.random() * 3);
    },
    timeline: [play(7, 'dontstarve/creatures/slurtle/eat'), play(17, 'dontstarve/creatures/slurtle/eat')],
    events: [
      EventHandler('attacked', inst => {
        const food = inst.bufferedaction?.target;
        if (food instanceof ItemEntity) {
          inst.components.inventory.DropItem(food);
        }
        inst.sg.goToState('idle');
      }), //drop food
    ],
    ontimeout: inst => {
      inst.lastmeal = GetTime();
      inst.PerformBufferedAction();
      inst.sg.goToState('idle', clips.eat_pst.name);
    },
  }),
  // Lua 211-233
  State<Inst, Name>({
    name: 'steal', //aquire food aggressively
    tags: ['attack', 'busy'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.atk.name);
    },
    events: [EventHandler('animover', toIdle)],
    timeline: [
      time(11, inst => {
        inst.PerformBufferedAction();
      }),
    ],
  }),
];

// Lua 307-328
CommonStates.AddWalkStates(
  states,
  {
    starttimeline: [time(0, inst => inst.physics.Stop())],
    walktimeline: [
      time(0, inst => {
        inst.physics.Stop();
        if (inst.random() <= 0.33) {
          inst.SoundEmitter.PlaySound('dontstarve/creatures/slurtle/idle');
        }
        inst.SoundEmitter.PlaySound('dontstarve/creatures/slurtle/slide_out');
      }),
      time(13, inst => {
        inst.SoundEmitter.PlaySound('dontstarve/creatures/slurtle/slide_in');
        inst.components.locomotor.WalkForward();
      }),
      time(21, inst => inst.physics.Stop()),
    ],
  },
  undefined,
  true,
);

// Lua 331-338
const hitanim = luaFunction('hitanim', (inst: Inst): string => {
  const statename = inst.sg.stateName;
  if (statename === 'shield') {
    return clips.hit_shield.name;
  } else {
    return clips.hit_out.name;
  }
});

// Lua 366-370 and 382-386, without their sg.mem.dissolving branch.
const idleWhenDone = (inst: Inst) => {
  if (inst.AnimState.AnimDone()) {
    inst.sg.goToState('idle');
  }
};

// Lua 340-375
CommonStates.AddCombatStates(
  states,
  {
    attacktimeline: [
      time(10, inst => {
        inst.components.combat.DoAttack();
        inst.SoundEmitter.PlaySound('dontstarve/creatures/slurtle/bite');
      }),
    ],
    deathtimeline: [play(1, 'dontstarve/creatures/slurtle/death')],
  },
  { hit: hitanim },
  {
    // Not ported (Lua 363): data.corpsing's "death_2". Nothing sets corpsing without CanEntityBecomeCorpse.
    deathanimfn: () => clips.death.name,
    onhitanimover: idleWhenDone,
  },
  { has_corpse_handler: true },
);

// Lua 377-392
CommonStates.AddFrozenStates(states);
CommonStates.AddElectrocuteStates(
  states,
  undefined, //timeline
  undefined, //anims
  {
    //fns
    onanimover: idleWhenDone,
  },
);

// Lua 399-424. Not ported (Lua 400-416): the timelines, which only act while sg.mem.dissolving.
CommonStates.AddKnockbackStates(
  states,
  undefined, //timelines
  {
    //anims
    knockbacklanded: clips.hit_out.name,
  },
  {
    //fns
    knockback_onanimover: idleWhenDone,
    knockbacklanded_onanimover: idleWhenDone,
  },
);
// Lua 426-427
CommonStates.AddSinkAndWashAshoreStates(states);
CommonStates.AddVoidFallStates(states);

CommonStates.AddInitState(states, 'idle');
CommonStates.AddCorpseStates(states);

export function SlurtleStateGraph(inst: Inst): SlurtleGraph {
  const sg = new StateGraphInstance<Inst, Name>(inst, states, actionhandlers);
  // Lua 12-46
  for (const event of [
    CommonHandlers.OnLocomote<Inst, Name, DefaultStateGraphSpec>(false, true),
    CommonHandlers.OnFreeze<Inst, Name>(),
    CommonHandlers.OnElectrocute<Inst, Name>(),
    CommonHandlers.OnKnockback<Inst, Name>(),
    CommonHandlers.OnAttack<Inst, Name>(),
    CommonHandlers.OnAttacked<Inst, Name>(),
    CommonHandlers.OnSink<Inst, Name>(),
    CommonHandlers.OnFallInVoid<Inst, Name>(),
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.listenForEvent('entershield', inst => {
    if (!inst.components.health.IsDead()) {
      inst.sg.goToState('shield');
    }
  });
  sg.listenForEvent('exitshield', inst => {
    if (!inst.components.health.IsDead()) {
      inst.sg.goToState('shield_end');
    }
  });
  // Lua 30-42 is CommonHandlers.OnDeath's handler with a dissolving branch. Not ported (Lua 36-37):
  //     elseif inst.sg.mem.dissolving then
  //         inst.sg:GoToState("salt_death_pst", data)
  sg.listenForEvent('death', (inst, data) => ondeath(inst, data as EventData<'death'>));
  sg.goToState('init');
  return sg;
}
