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
import {
  type StateGraphOwner,
  EventHandler,
  FRAMES,
  StateGraphInstance,
  State,
  TimeEvent,
  type StateDefinition,
} from './stategraph';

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

export interface TentacleStateInst extends StateGraphOwner {
  readonly components: { health: Health; combat: Combat; freezable: Freezable };
  readonly SoundEmitter: SoundEmitter;
  readonly AnimState: InstanceAnimState;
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
  inst.AnimState.PlayAnimation(name, loop);
}

function push(inst: TentacleStateInst, clip: TentacleClip, loop: boolean): void {
  const { name } = CONFIG.clips[clip];
  inst.AnimState.PushAnimation(name, loop);
}

function overrideFrozenSymbol(inst: TentacleStateInst, frozen: boolean): void {
  if (frozen) {
    inst.AnimState.OverrideSymbol('swap_frozen', 'frozen.zip', 'frozen');
  } else {
    inst.AnimState.ClearOverrideSymbol('swap_frozen');
  }
}

/** SGtentacle.lua OnEntitySleep: the rumble loop stops while asleep. */
function OnEntitySleep(inst: SG['inst']): void {
  inst.SoundEmitter.KillSound('tentacle');
}

/** SGtentacle.lua OnEntityWake: restart the rumble loop at the mem state and give it that parameter. */
function OnEntityWake(inst: SG['inst']): void {
  const state = inst.sg.mem.rumblesoundstate;

  if (state !== undefined && state !== false) {
    if (!inst.SoundEmitter.PlayingSound('tentacle')) {
      inst.SoundEmitter.PlaySound('dontstarve/tentacle/tentacle_rumble_LP', 'tentacle');
    }
    inst.SoundEmitter.SetParameter('tentacle', 'state', state);
  }
}

/** SGtentacle.lua StartRumbleSound: the sleep/wake listeners exist only while the rumble sound is on. */
function StartRumbleSound(inst: SG['inst'], state: number): void {
  if (inst.sg.mem.rumblesoundstate !== state) {
    if (inst.sg.mem.rumblesoundstate === undefined) {
      inst.ListenForEvent('entitysleep', () => OnEntitySleep(inst));
      inst.ListenForEvent('entitywake', () => OnEntityWake(inst));
    }
    inst.sg.mem.rumblesoundstate = state;
    if (!inst.IsAsleep()) {
      OnEntityWake(inst);
    }
  }
}

/** SGtentacle.lua StopRumbleSound: a state that keeps the sound across its exit says so in statemem. */
function StopRumbleSound(inst: SG['inst']): void {
  if (!inst.sg.statemem.keeprumblesound) {
    inst.sg.mem.rumblesoundstate = false;
    inst.SoundEmitter.KillSound('tentacle');
  }
}

interface TentacleSpec {
  mem: { rumblesoundstate: number | false; keeprumblesound: boolean; thawing: boolean };
  data: { death: EventData<'death'> };
  action: import('./bufferedaction').BufferedAction;
}
type SG = StateGraphInstance<TentacleStateInst, TentacleStateName, TentacleSpec>;
type State = StateDefinition<TentacleStateInst, TentacleStateName, TentacleSpec>;
const Event = <E extends string>(name: E, fn: (inst: SG['inst'], data: EventData<E>) => void) =>
  EventHandler<TentacleStateInst, TentacleStateName, E, TentacleSpec>(name, fn);

/** GetRandomWithVariance(baseval, randomval). */
const withVariance = (inst: TentacleStateInst, base: number, variance: number) =>
  base + (inst.random() * 2 * variance - variance);

/** commonstates.lua onunfreeze: the tentacle has a hit state. */
const onUnfreeze = (inst: SG['inst']) => inst.sg.goToState(inst.sg.hasState('hit') ? 'hit' : 'idle');
const onThaw = (inst: SG['inst']) => {
  inst.sg.statemem.thawing = true;
  inst.sg.goToState('thaw');
};

const states: State[] = [
  {
    name: 'rumble',
    tags: ['idle', 'invisible', 'noelectrocute'],
    onenter: inst => {
      StartRumbleSound(inst, 0);
      play(inst, 'ground_pre');
      push(inst, 'ground_loop', true);
      inst.sg.setTimeout(withVariance(inst, 10, 5));
    },
    ontimeout: inst => {
      push(inst, 'ground_pst', false);
      inst.sg.goToState('idle');
    },
    onexit: StopRumbleSound,
  },
  {
    name: 'idle',
    tags: ['idle', 'invisible', 'noelectrocute'],
    onenter: inst => {
      push(inst, 'idle', true);
      inst.sg.setTimeout(withVariance(inst, 10, 5));
      inst.SoundEmitter.KillAllSounds();
    },
    ontimeout: inst => inst.sg.goToState('rumble'),
  },
  {
    name: 'taunt',
    tags: ['taunting', 'noelectrocute'],
    onenter: inst => {
      StartRumbleSound(inst, 0);
      play(inst, 'breach_pre');
      push(inst, 'breach_loop', true);
    },
    onupdate: inst => {
      if (inst.sg.timeInState > 0.75 && inst.components.combat.TryAttack()) {
        inst.sg.goToState('attack_pre');
      } else if (inst.components.combat.target === undefined) {
        play(inst, 'breach_pst');
        inst.sg.goToState('idle');
      }
    },
    onexit: StopRumbleSound,
  },
  {
    name: 'attack_pre',
    tags: ['attack'],
    onenter: inst => {
      inst.SoundEmitter.PlaySound('dontstarve/tentacle/tentacle_emerge');
      inst.components.combat.StartAttack();
      play(inst, 'atk_pre');
      StartRumbleSound(inst, 1);
    },
    events: [
      Event('animover', inst => {
        inst.sg.statemem.keeprumblesound = true;
        inst.sg.goToState('attack');
      }),
    ],
    timeline: [TimeEvent(20 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve/tentacle/tentacle_emerge_VO'))],
    onexit: StopRumbleSound,
  },
  {
    name: 'attack',
    tags: ['attack'],
    onenter: inst => {
      play(inst, 'atk_loop');
      push(inst, 'atk_idle', false);
    },
    timeline: [
      TimeEvent(2 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve/tentacle/tentacle_attack')),
      TimeEvent(7 * FRAMES, inst => inst.components.combat.DoAttack()),
      TimeEvent(15 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve/tentacle/tentacle_attack')),
      TimeEvent(17 * FRAMES, inst => inst.components.combat.DoAttack()),
      TimeEvent(18 * FRAMES, inst => inst.sg.removeStateTag('attack')),
    ],
    events: [
      Event('animqueueover', inst => {
        inst.sg.statemem.keeprumblesound = true;
        if (inst.components.combat.target !== undefined) {
          inst.sg.goToState('attack');
        } else {
          inst.sg.goToState('attack_post');
        }
      }),
    ],
    onexit: StopRumbleSound,
  },
  {
    name: 'attack_post',
    tags: ['noelectrocute'],
    onenter: inst => {
      inst.SoundEmitter.PlaySound('dontstarve/tentacle/tentacle_disappear');
      play(inst, 'atk_pst');
    },
    events: [
      Event('animover', inst => {
        inst.SoundEmitter.KillAllSounds();
        inst.sg.goToState('idle');
      }),
    ],
    onexit: StopRumbleSound,
  },
  {
    name: 'death',
    tags: ['busy'],
    onenter: inst => {
      inst.SoundEmitter.PlaySound('dontstarve/tentacle/tentacle_death_VO');
      play(inst, 'death');
      RemovePhysicsColliders(inst);
      inst.DropDeathLoot(inst);
    },
    // CommonHandlers.OnCorpseDeathAnimOver: health.is_corpsing is never set without tentaclecorpse.
    timeline: [TimeEvent(20 * FRAMES, inst => inst.SoundEmitter.PlaySound('dontstarve/tentacle/tentacle_splat'))],
  },
  {
    name: 'hit',
    tags: ['busy', 'hit'],
    onenter: inst => {
      play(inst, 'hit');
      inst.SoundEmitter.PlaySound('dontstarve/tentacle/tentacle_hurt_VO');
    },
    events: [Event('animover', inst => inst.sg.goToState('attack'))],
  },
  // CommonStates.AddInitState(states, "idle")
  { name: 'init', onenter: inst => inst.sg.goToState('idle') },
  // CommonStates.AddFrozenStates(states)
  {
    name: 'frozen',
    tags: ['busy', 'frozen'],
    onenter: inst => {
      play(inst, 'frozen', true);
      inst.SoundEmitter.PlaySound('dontstarve/common/freezecreature');
      overrideFrozenSymbol(inst, true);
      if (inst.components.freezable.IsThawing()) {
        onThaw(inst);
      } else if (!inst.components.freezable.IsFrozen()) {
        onUnfreeze(inst);
      }
    },
    events: [Event('unfreeze', onUnfreeze), Event('onthaw', onThaw)],
    onexit: inst => {
      if (!inst.sg.statemem.thawing) {
        overrideFrozenSymbol(inst, false);
      }
    },
  },
  {
    name: 'thaw',
    tags: ['busy', 'thawing'],
    onenter: inst => {
      play(inst, 'frozen_loop_pst', true);
      inst.SoundEmitter.PlaySound('dontstarve/common/freezethaw', 'thawing');
      overrideFrozenSymbol(inst, true);
      if (!inst.components.freezable.IsFrozen()) {
        onUnfreeze(inst);
      }
    },
    events: [Event('unfreeze', onUnfreeze)],
    onexit: inst => {
      inst.SoundEmitter.KillSound('thawing');
      overrideFrozenSymbol(inst, false);
    },
  },
];

/** StateGraph("tentacle", states, events, "init"). */
export function TentacleStateGraph(inst: TentacleStateInst, scheduler: GameTimeScheduler): SG {
  const sg = new StateGraphInstance(inst, states, [], scheduler);
  // CommonHandlers.OnFreeze.
  sg.listenForEvent('freeze', inst => {
    if (!inst.components.health.IsDead()) {
      inst.sg.goToState('frozen');
    }
  });
  sg.listenForEvent('attacked', inst => {
    // CommonHandlers.TryElectrocuteOnAttacked is not ported (no electrocute states).
    if (!inst.components.health.IsDead() && !inst.sg.hasAnyStateTag('hit', 'attack')) {
      inst.sg.goToState('hit');
    }
  });
  // newcombattarget: data.target from combat.lua EngageTarget.
  sg.listenForEvent('newcombattarget', (inst, data) => {
    if (inst.sg.hasStateTag('idle') && data.target) {
      inst.sg.goToState('taunt');
    }
  });
  // CommonHandlers.OnDeath: the death state has no "dead" tag, and no file_load corpse state.
  sg.listenForEvent('death', (inst, data) => {
    if (!inst.sg.hasStateTag('dead')) {
      inst.sg.goToState('death', data);
    }
  });
  sg.goToState('init');
  return sg;
}
