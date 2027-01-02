import { WORM_CONFIG as CONFIG } from '../../prefab/src/generated/worm.schema';
import type { SoundEventPath } from '../../prefab/src/sound';
import {
  ChangeToCharacterPhysics,
  ChangeToInventoryPhysics,
  RemovePhysicsColliders,
} from '../../prefab/src/standardcomponents';
import type { WormInstance } from '../../prefab/src/worm';
import type { EventData } from '../../componets/src/entityEvents';
import { luaFunction } from '../../componets/src/luaTrace';
import { GetTime } from '../../signals/src/gameTimeScheduler';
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

/**
 * stategraphs/SGworm.lua, the graph of prefabs/worm.lua. Not ported:
 * - CommonHandlers.OnSleep (Lua 68): the worm has no sleeper, and the graph has no "sleep" state.
 * - the first "locomote" handler (Lua 51-62): CommonHandlers.OnLocomote, the next of the same name, replaces it in
 *   StateGraph.events, so nothing sets statemem.walking when a worm starts or stops walking.
 * - inst.loop_sound with kill_loop_sound (Lua 79-83 and every use): only yots_worm has one.
 */
export type WormStateName =
  | 'idle_enter'
  | 'idle'
  | 'idle_exit'
  | 'action'
  | 'eat'
  | 'taunt'
  | 'attack_pre'
  | 'attack'
  | 'death'
  | 'hit'
  | 'walk_start'
  | 'walk'
  | 'walk_stop'
  | 'lure_enter'
  | 'lure'
  | 'lure_exit'
  | 'frozen'
  | 'thaw'
  | 'electrocute'
  | 'electrocute_pst'
  | 'abyss_fall'
  | 'abyss_drop';
type Name = WormStateName;
type Inst = WormInstance;
export type WormGraph = StateGraphInstance<Inst, Name>;

const { clips, tuning } = CONFIG;

const time = (frame: number, fn: (inst: Inst) => void) => TimeEvent<Inst, Name>(frame * FRAMES, fn);
const play = (frame: number, sound: SoundEventPath) => time(frame, inst => inst.SoundEmitter.PlaySound(sound));
const tag = (frame: number, name: string) => time(frame, inst => inst.sg.addStateTag(name));
const toIdle = (inst: Inst) => inst.sg.goToState('idle');

// Lua 3-7
const doattackfn = luaFunction('doattackfn', (inst: Inst): void => {
  if (!(inst.sg.hasStateTag('busy') || inst.components.health.IsDead())) {
    inst.sg.goToState(inst.sg.hasStateTag('lure') ? 'attack_pre' : 'attack');
  }
});

// Lua 9-17
const onattackedfn = luaFunction('onattackedfn', (inst: Inst, data: EventData<'attacked'>): void => {
  if (!(inst.components.health.IsDead() || inst.sg.hasStateTag('invisible'))) {
    if (CommonHandlers.TryElectrocuteOnAttacked(inst, data as never)) {
      return;
    } else if (!(inst.sg.hasStateTag('busy') || inst.sg.hasStateTag('nohit'))) {
      inst.sg.goToState('hit');
    }
  }
});

// Lua 19-23
const ChangeToLure = luaFunction('ChangeToLure', (inst: Inst): void => {
  inst.components.pickable.canbepicked = true;
  ChangeToInventoryPhysics(inst);
  inst.components.sanityaura.aura = 0;
});

// Lua 25-29
const ChangeToWorm = luaFunction('ChangeToWorm', (inst: Inst): void => {
  inst.components.pickable.canbepicked = false;
  ChangeToCharacterPhysics(inst);
  inst.components.sanityaura.aura = -tuning.SANITYAURA_SMALL;
});

// Lua 31-43
const ExtinguishFire = luaFunction('ExtinguishFire', (inst: Inst): void => {
  if (inst.components.burnable === undefined) {
    return;
  }
  // Not ported (Lua 36-42): only yots_worm has a burnable.
  //     inst:AddTag("fireimmune")
  //
  //     if inst.components.burnable:IsBurning() then
  //         inst.components.burnable.fastextinguish = true
  //         inst.components.burnable:Extinguish()
  //         inst.components.burnable.fastextinguish = false
  //     end
});

// Lua 380-382, 407-409 and 443-445
const PlayWalkLoop = (inst: Inst): void => {
  if (!inst.SoundEmitter.PlayingSound('walkloop')) {
    inst.SoundEmitter.PlaySound('dontstarve/creatures/worm/move', 'walkloop');
  }
};

// Lua 393-397, 425-429 and 455-459
const KillWalkLoop = (inst: Inst): void => {
  if (!inst.sg.statemem.walking) {
    inst.SoundEmitter.KillSound('walkloop');
  }
};

// Lua 387-390 and 419-422
const KeepWalking = (inst: Inst): void => {
  inst.sg.statemem.walking = true;
  inst.sg.goToState('walk');
};

// Lua 45-51
const actionhandlers = [
  ActionHandler<Inst, Name>('PICKUP', 'action'),
  ActionHandler<Inst, Name>('PICK', 'action'),
  ActionHandler<Inst, Name>('HARVEST', 'action'),
  ActionHandler<Inst, Name>('EAT', 'eat'),
];

const states: StateDefinition<Inst, Name>[] = [
  State<Inst, Name>({
    name: 'idle_enter',
    tags: ['idle', 'invisible', 'dirt', 'noelectrocute'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.mound.name);
      inst.SoundEmitter.KillAllSounds();
    },
    events: [EventHandler('animover', toIdle)],
  }),
  State<Inst, Name>({
    name: 'idle',
    tags: ['idle', 'invisible', 'dirt', 'noelectrocute'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.mound_idle.name, true);
      inst.SoundEmitter.KillAllSounds();
    },
    events: [EventHandler('animover', toIdle)],
  }),
  State<Inst, Name>({
    name: 'idle_exit',
    tags: ['idle', 'invisible', 'dirt', 'noelectrocute'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.mound_out.name);
      inst.SoundEmitter.KillAllSounds();
    },
    events: [EventHandler('animover', toIdle)],
  }),
  State<Inst, Name>({
    name: 'action',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.pickup.name);
      inst.SoundEmitter.KillAllSounds();
      inst.SoundEmitter.PlaySound('dontstarve/creatures/worm/emerge');
    },
    timeline: [
      tag(10, 'nohit'),
      time(15, inst => {
        inst.SoundEmitter.PlaySound('dontstarve/creatures/worm/bite');
        inst.PerformBufferedAction();
      }),
      tag(19, 'noelectrocute'),
      time(20, ExtinguishFire),
      play(23, 'dontstarve/creatures/worm/retract'),
    ],
    events: [EventHandler('animover', toIdle)],
  }),
  State<Inst, Name>({
    name: 'eat',
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.eat.name);
      inst.SoundEmitter.PlaySound('dontstarve/creatures/worm/emerge');
    },
    timeline: [
      play(20, 'dontstarve/creatures/worm/eat'),
      play(30, 'dontstarve/creatures/worm/eat'),
      play(40, 'dontstarve/creatures/worm/eat'),
      time(60, inst => {
        inst.sg.addStateTag('nohit');
        inst.PerformBufferedAction();
      }),
      tag(65, 'noelectrocute'),
      time(66, ExtinguishFire),
      play(75, 'dontstarve/creatures/worm/retract'),
    ],
    events: [EventHandler('animover', toIdle)],
  }),
  State<Inst, Name>({
    name: 'taunt',
    tags: ['taunting'],
    onenter: inst => {
      inst.physics.Stop();
      inst.SoundEmitter.PlaySound('dontstarve/creatures/worm/emerge');
      inst.AnimState.PlayAnimation(clips.taunt.name);
    },
    timeline: [
      tag(20, 'nohit'),
      tag(26, 'noelectrocute'),
      time(27, ExtinguishFire),
      play(30, 'dontstarve/creatures/worm/retract'),
    ],
    events: [EventHandler('animover', toIdle)],
  }),
  State<Inst, Name>({
    name: 'attack_pre',
    tags: ['canrotate', 'invisible', 'noelectrocute'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.atk_pre.name);
      inst.turnofflight(inst);
    },
    events: [EventHandler('animover', inst => inst.sg.goToState('attack'))],
  }),
  State<Inst, Name>({
    name: 'attack',
    tags: ['attack', 'nohit'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.atk.name);
      inst.components.combat.StartAttack();
      inst.SoundEmitter.PlaySound('dontstarve/creatures/worm/emerge');
    },
    timeline: [
      time(25, inst => {
        inst.SoundEmitter.PlaySound('dontstarve/creatures/worm/bite');
        inst.components.combat.DoAttack();
      }),
      tag(35, 'noelectrocute'),
      time(36, ExtinguishFire),
      play(40, 'dontstarve/creatures/worm/retract'),
    ],
    events: [EventHandler('animover', toIdle)],
  }),
  State<Inst, Name>({
    name: 'death',
    tags: ['busy'],
    onenter: inst => {
      inst.AnimState.PlayAnimation(clips.death.name);
      RemovePhysicsColliders(inst);
      inst.physics.Stop();
      inst.components.lootdropper.DropLoot(inst.getPosition());
    },
    timeline: [
      time(1, inst => {
        inst.SoundEmitter.PlaySound('dontstarve/creatures/worm/retract');
        inst.SoundEmitter.PlaySound('dontstarve/creatures/worm/death');
      }),
      time(32, ExtinguishFire),
    ],
  }),
  State<Inst, Name>({
    name: 'hit',
    tags: ['busy', 'hit'],
    onenter: inst => {
      inst.AnimState.PlayAnimation(clips.hit.name);
    },
    timeline: [
      play(1, 'dontstarve/creatures/worm/hurt'),
      tag(15, 'noelectrocute'),
      time(16, ExtinguishFire),
      play(20, 'dontstarve/creatures/worm/retract'),
    ],
    events: [EventHandler('animover', toIdle)],
  }),
  State<Inst, Name>({
    name: 'walk_start',
    tags: ['moving', 'canrotate', 'dirt', 'invisible', 'noelectrocute'],
    onenter: inst => {
      inst.components.locomotor.WalkForward();
      inst.AnimState.PlayAnimation(clips.walk_pre.name);
      PlayWalkLoop(inst);
    },
    events: [EventHandler('animover', KeepWalking)],
    onexit: KillWalkLoop,
  }),
  State<Inst, Name>({
    name: 'walk',
    tags: ['moving', 'canrotate', 'dirt', 'invisible', 'noelectrocute'],
    onenter: inst => {
      inst.components.locomotor.WalkForward();
      inst.AnimState.PlayAnimation(clips.walk_loop.name);
      PlayWalkLoop(inst);
    },
    timeline: [
      play(0, 'dontstarve/creatures/worm/dirt'),
      play(10, 'dontstarve/creatures/worm/dirt'),
      play(20, 'dontstarve/creatures/worm/dirt'),
    ],
    events: [EventHandler('animover', KeepWalking)],
    onexit: KillWalkLoop,
  }),
  State<Inst, Name>({
    name: 'walk_stop',
    tags: ['canrotate', 'dirt', 'invisible', 'noelectrocute'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation(clips.walk_pst.name);
      PlayWalkLoop(inst);
    },
    events: [EventHandler('animover', inst => inst.sg.goToState('idle_enter'))],
    onexit: KillWalkLoop,
  }),
  State<Inst, Name>({
    name: 'lure_enter',
    tags: ['invisible', 'lure', 'noelectrocute'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.lure_enter.name);
      inst.SoundEmitter.KillAllSounds();
      ChangeToLure(inst);
      inst.turnonlight(inst);
    },
    timeline: [play(1, 'dontstarve/creatures/worm/lure_emerge')],
    events: [
      EventHandler('animover', inst => {
        inst.sg.statemem.islure = true;
        inst.sg.goToState('lure', true);
      }),
    ],
    onexit: inst => {
      if (!inst.sg.statemem.islure) {
        ChangeToWorm(inst);
      }
    },
  }),
  State<Inst, Name>({
    name: 'lure',
    tags: ['invisible', 'lure', 'noelectrocute'],
    onenter: (inst, islure) => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation(clips.idle_loop.name, true);
      inst.SoundEmitter.KillAllSounds();
      if (!islure) {
        ChangeToLure(inst);
      }
      // GetRandomWithVariance(TUNING.WORM_LURE_TIME, TUNING.WORM_LURE_VARIANCE)
      inst.sg.setTimeout(tuning.WORM_LURE_TIME + (inst.random() * 2 - 1) * tuning.WORM_LURE_VARIANCE);
    },
    ontimeout: inst => {
      inst.sg.statemem.islure = true;
      inst.sg.goToState('lure_exit', true);
    },
    onexit: inst => {
      inst.lastluretime = GetTime();
      if (!inst.sg.statemem.islure) {
        ChangeToWorm(inst);
      }
    },
  }),
  State<Inst, Name>({
    name: 'lure_exit',
    tags: ['invisible', 'lure', 'noelectrocute'],
    onenter: (inst, islure) => {
      inst.AnimState.PlayAnimation(clips.lure_exit.name);
      inst.SoundEmitter.KillAllSounds();
      if (!islure) {
        ChangeToLure(inst);
      }
      inst.turnofflight(inst);
    },
    timeline: [play(1, 'dontstarve/creatures/worm/lure_retract')],
    events: [EventHandler('animover', inst => inst.sg.goToState('idle_enter'))],
    onexit: ChangeToWorm,
  }),
];

// Lua 549-550
CommonStates.AddFrozenStates(states);
CommonStates.AddElectrocuteStates(states);
CommonStates.AddVoidFallStates(states, { voiddrop: clips.hit.name });

export function WormStateGraph(inst: Inst): WormGraph {
  const sg = new StateGraphInstance<Inst, Name>(inst, states, actionhandlers);
  // Lua 53-76
  for (const event of [
    CommonHandlers.OnLocomote<Inst, Name, DefaultStateGraphSpec>(false, true),
    CommonHandlers.OnFallInVoid<Inst, Name>(),
    CommonHandlers.OnFreeze<Inst, Name>(),
    CommonHandlers.OnElectrocute<Inst, Name>(),
    CommonHandlers.OnDeath<Inst, Name>(),
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.listenForEvent('doattack', inst => doattackfn(inst));
  sg.listenForEvent('attacked', (inst, data) => onattackedfn(inst, data));
  sg.listenForEvent('dolure', inst => {
    inst.sg.goToState('lure_enter');
  });
  sg.goToState('idle');
  return sg;
}
