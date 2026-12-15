import type { AnimPlayback } from '../../componets/src/animPlayback';
import type { Combat } from '../../componets/src/combat';
import type { EventData } from '../../componets/src/entityEvents';
import type { Freezable } from '../../componets/src/freezable';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import type { Health } from '../../componets/src/health';
import type { PhysicsState } from '../../componets/src/physicsState';
import { TENTACLE_CONFIG as CONFIG } from '../../prefab/src/generated/tentacle.schema';
import type { InstanceAnimState } from '../../prefab/src/instanceAnimState';
import type { SoundEmitter } from '../../prefab/src/soundEmitter';
import { RemovePhysicsColliders } from '../../prefab/src/standardcomponents';
import { EventHandler, FRAMES, StateGraphInstance, State, TimeEvent, type StateDefinition } from './stategraph';

/**
 * SGtentacle.lua with commonstates.lua's AddInitState and AddFrozenStates. Not ported: CommonHandlers.OnElectrocute /
 * AddElectrocuteStates and TryElectrocuteOnAttacked (no electrocute), the corpse states and handlers (tentaclecorpse is
 * not ported, so the death state never becomes a corpse), DynamicShadow, and AddSleepStates (the tentacle has no
 * sleeper).
 */
type TentacleStateName =
  | 'init'
  | 'idle'
  | 'rumble'
  | 'taunt'
  | 'attack_pre'
  | 'attack'
  | 'attack_post'
  | 'death'
  | 'hit'
  | 'frozen'
  | 'thaw';

/** The clips of the tentacle bank. */
type TentacleClip = keyof typeof CONFIG.clips;

export interface TentacleStateInst {
  readonly components: { health: Health; combat: Combat; freezable: Freezable };
  readonly SoundEmitter: SoundEmitter;
  readonly AnimState: InstanceAnimState;
  readonly animstate: AnimPlayback;
  readonly physics: PhysicsState;
  /** inst:IsAsleep(). */
  IsAsleep(): boolean;
  ListenForEvent(name: string, fn: (inst: unknown, data: unknown) => void): () => void;
  /** math.random. */
  random(): number;
  DropDeathLoot(inst: this): void;
}

function play(inst: TentacleStateInst, clip: TentacleClip, loop = false): void {
  const { name } = CONFIG.clips[clip];
  inst.animstate.PlayAnimation(name, loop);
  inst.AnimState.PlayAnimation(name, loop);
}

function push(inst: TentacleStateInst, clip: TentacleClip, loop: boolean): void {
  const { name } = CONFIG.clips[clip];
  inst.animstate.PushAnimation(name, loop);
  inst.AnimState.PushAnimation(name, loop);
}

function overrideFrozenSymbol(inst: TentacleStateInst, frozen: boolean): void {
  if (frozen) {
    inst.AnimState.OverrideSymbol('swap_frozen', 'frozen.zip', 'frozen');
  } else {
    inst.AnimState.ClearOverrideSymbol('swap_frozen');
  }
}

/** SGtentacle.lua OnEntitySleep: the rumble loop stops while asleep. The Lua reads inst.sg; here the graph is passed. */
function OnEntitySleep(sg: SG): void {
  sg.context.SoundEmitter.KillSound('tentacle');
}

/** SGtentacle.lua OnEntityWake: restart the rumble loop at the mem state and give it that parameter. */
function OnEntityWake(sg: SG): void {
  const state = sg.mem.rumblesoundstate;
  const inst = sg.context;
  if (state !== undefined && state !== false) {
    if (!inst.SoundEmitter.PlayingSound('tentacle')) {
      inst.SoundEmitter.PlaySound('dontstarve/tentacle/tentacle_rumble_LP', 'tentacle');
    }
    inst.SoundEmitter.SetParameter('tentacle', 'state', state);
  }
}

/** SGtentacle.lua StartRumbleSound: the sleep/wake listeners exist only while the rumble sound is on. */
function StartRumbleSound(sg: SG, state: number): void {
  if (sg.mem.rumblesoundstate !== state) {
    const inst = sg.context;
    if (sg.mem.rumblesoundstate === undefined) {
      inst.ListenForEvent('entitysleep', () => OnEntitySleep(sg));
      inst.ListenForEvent('entitywake', () => OnEntityWake(sg));
    }
    sg.mem.rumblesoundstate = state;
    if (!inst.IsAsleep()) {
      OnEntityWake(sg);
    }
  }
}

/** SGtentacle.lua StopRumbleSound: a state that keeps the sound across its exit says so in statemem. */
function StopRumbleSound(sg: SG): void {
  if (!sg.statemem.keeprumblesound) {
    sg.mem.rumblesoundstate = false;
    sg.context.SoundEmitter.KillSound('tentacle');
  }
}

interface TentacleSpec {
  mem: { rumblesoundstate: number | false; keeprumblesound: boolean; thawing: boolean };
  data: { death: EventData<'death'> };
  action: import('./bufferedaction').BufferedAction;
}
type SG = StateGraphInstance<TentacleStateInst, TentacleStateName, TentacleSpec>;
type State = StateDefinition<TentacleStateInst, TentacleStateName, TentacleSpec>;
const Event = <E extends string>(name: E, fn: (sg: SG, data: EventData<E>) => void) =>
  EventHandler<TentacleStateInst, TentacleStateName, E, TentacleSpec>(name, fn);

/** GetRandomWithVariance(baseval, randomval). */
const withVariance = (inst: TentacleStateInst, base: number, variance: number) =>
  base + (inst.random() * 2 * variance - variance);

/** commonstates.lua onunfreeze: the tentacle has a hit state. */
const onUnfreeze = (sg: SG) => sg.goToState(sg.hasState('hit') ? 'hit' : 'idle');
const onThaw = (sg: SG) => {
  sg.statemem.thawing = true;
  sg.goToState('thaw');
};

const states: State[] = [
  {
    name: 'rumble',
    tags: ['idle', 'invisible', 'noelectrocute'],
    onenter: sg => {
      const inst = sg.context;
      StartRumbleSound(sg, 0);
      play(inst, 'ground_pre');
      push(inst, 'ground_loop', true);
      sg.setTimeout(withVariance(inst, 10, 5));
    },
    ontimeout: sg => {
      push(sg.context, 'ground_pst', false);
      sg.goToState('idle');
    },
    onexit: sg => StopRumbleSound(sg),
  },
  {
    name: 'idle',
    tags: ['idle', 'invisible', 'noelectrocute'],
    onenter: sg => {
      const inst = sg.context;
      push(inst, 'idle', true);
      sg.setTimeout(withVariance(inst, 10, 5));
      inst.SoundEmitter.KillAllSounds();
    },
    ontimeout: sg => sg.goToState('rumble'),
  },
  {
    name: 'taunt',
    tags: ['taunting', 'noelectrocute'],
    onenter: sg => {
      const inst = sg.context;
      StartRumbleSound(sg, 0);
      play(inst, 'breach_pre');
      push(inst, 'breach_loop', true);
    },
    onupdate: sg => {
      const inst = sg.context;
      if (sg.timeInState > 0.75 && inst.components.combat.TryAttack()) {
        sg.goToState('attack_pre');
      } else if (inst.components.combat.target === undefined) {
        play(inst, 'breach_pst');
        sg.goToState('idle');
      }
    },
    onexit: sg => StopRumbleSound(sg),
  },
  {
    name: 'attack_pre',
    tags: ['attack'],
    onenter: sg => {
      const inst = sg.context;
      inst.SoundEmitter.PlaySound('dontstarve/tentacle/tentacle_emerge');
      inst.components.combat.StartAttack();
      play(inst, 'atk_pre');
      StartRumbleSound(sg, 1);
    },
    events: [
      Event('animover', sg => {
        sg.statemem.keeprumblesound = true;
        sg.goToState('attack');
      }),
    ],
    timeline: [
      TimeEvent(20 * FRAMES, sg => sg.context.SoundEmitter.PlaySound('dontstarve/tentacle/tentacle_emerge_VO')),
    ],
    onexit: sg => StopRumbleSound(sg),
  },
  {
    name: 'attack',
    tags: ['attack'],
    onenter: sg => {
      play(sg.context, 'atk_loop');
      push(sg.context, 'atk_idle', false);
    },
    timeline: [
      TimeEvent(2 * FRAMES, sg => sg.context.SoundEmitter.PlaySound('dontstarve/tentacle/tentacle_attack')),
      TimeEvent(7 * FRAMES, sg => sg.context.components.combat.DoAttack()),
      TimeEvent(15 * FRAMES, sg => sg.context.SoundEmitter.PlaySound('dontstarve/tentacle/tentacle_attack')),
      TimeEvent(17 * FRAMES, sg => sg.context.components.combat.DoAttack()),
      TimeEvent(18 * FRAMES, sg => sg.removeStateTag('attack')),
    ],
    events: [
      Event('animqueueover', sg => {
        sg.statemem.keeprumblesound = true;
        if (sg.context.components.combat.target !== undefined) {
          sg.goToState('attack');
        } else {
          sg.goToState('attack_post');
        }
      }),
    ],
    onexit: sg => StopRumbleSound(sg),
  },
  {
    name: 'attack_post',
    tags: ['noelectrocute'],
    onenter: sg => {
      sg.context.SoundEmitter.PlaySound('dontstarve/tentacle/tentacle_disappear');
      play(sg.context, 'atk_pst');
    },
    events: [
      Event('animover', sg => {
        sg.context.SoundEmitter.KillAllSounds();
        sg.goToState('idle');
      }),
    ],
    onexit: sg => StopRumbleSound(sg),
  },
  {
    name: 'death',
    tags: ['busy'],
    onenter: sg => {
      const inst = sg.context;
      inst.SoundEmitter.PlaySound('dontstarve/tentacle/tentacle_death_VO');
      play(inst, 'death');
      RemovePhysicsColliders(inst);
      inst.DropDeathLoot(inst);
    },
    // CommonHandlers.OnCorpseDeathAnimOver: health.is_corpsing is never set without tentaclecorpse.
    timeline: [TimeEvent(20 * FRAMES, sg => sg.context.SoundEmitter.PlaySound('dontstarve/tentacle/tentacle_splat'))],
  },
  {
    name: 'hit',
    tags: ['busy', 'hit'],
    onenter: sg => {
      play(sg.context, 'hit');
      sg.context.SoundEmitter.PlaySound('dontstarve/tentacle/tentacle_hurt_VO');
    },
    events: [Event('animover', sg => sg.goToState('attack'))],
  },
  // CommonStates.AddInitState(states, "idle")
  { name: 'init', onenter: sg => sg.goToState('idle') },
  // CommonStates.AddFrozenStates(states)
  {
    name: 'frozen',
    tags: ['busy', 'frozen'],
    onenter: sg => {
      const inst = sg.context;
      play(inst, 'frozen', true);
      inst.SoundEmitter.PlaySound('dontstarve/common/freezecreature');
      overrideFrozenSymbol(inst, true);
      if (inst.components.freezable.IsThawing()) {
        onThaw(sg);
      } else if (!inst.components.freezable.IsFrozen()) {
        onUnfreeze(sg);
      }
    },
    events: [Event('unfreeze', onUnfreeze), Event('onthaw', onThaw)],
    onexit: sg => {
      if (!sg.statemem.thawing) {
        overrideFrozenSymbol(sg.context, false);
      }
    },
  },
  {
    name: 'thaw',
    tags: ['busy', 'thawing'],
    onenter: sg => {
      const inst = sg.context;
      play(inst, 'frozen_loop_pst', true);
      inst.SoundEmitter.PlaySound('dontstarve/common/freezethaw', 'thawing');
      overrideFrozenSymbol(inst, true);
      if (!inst.components.freezable.IsFrozen()) {
        onUnfreeze(sg);
      }
    },
    events: [Event('unfreeze', onUnfreeze)],
    onexit: sg => {
      sg.context.SoundEmitter.KillSound('thawing');
      overrideFrozenSymbol(sg.context, false);
    },
  },
];

/** StateGraph("tentacle", states, events, "init"). */
export function TentacleStateGraph(inst: TentacleStateInst, scheduler: GameTimeScheduler): SG {
  const sg = new StateGraphInstance(inst, states, [], scheduler);
  // CommonHandlers.OnFreeze.
  sg.listenForEvent('freeze', () => {
    if (!inst.components.health.IsDead()) {
      sg.goToState('frozen');
    }
  });
  sg.listenForEvent('attacked', () => {
    // CommonHandlers.TryElectrocuteOnAttacked is not ported (no electrocute states).
    if (!inst.components.health.IsDead() && !sg.hasAnyStateTag('hit', 'attack')) {
      sg.goToState('hit');
    }
  });
  // newcombattarget: data.target from combat.lua EngageTarget.
  sg.listenForEvent('newcombattarget', data => {
    if (sg.hasStateTag('idle') && data.target) {
      sg.goToState('taunt');
    }
  });
  // CommonHandlers.OnDeath: the death state has no "dead" tag, and no file_load corpse state.
  sg.listenForEvent('death', data => {
    if (!sg.hasStateTag('dead')) {
      sg.goToState('death', data);
    }
  });
  sg.goToState('init');
  return sg;
}
