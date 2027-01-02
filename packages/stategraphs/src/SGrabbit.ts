import type { DynamicShadow } from '../../prefab/src/dynamicShadow';
import type { LocoMotor } from '../../componets/src/locomotor';
import type { PhysicsState } from '../../componets/src/physicsState';
import type { Freezable } from '../../componets/src/freezable';
import type { Sleeper } from '../../componets/src/sleeper';
import type { Health } from '../../componets/src/health';
import type { Combat } from '../../componets/src/combat';
import type { Drownable } from '../../componets/src/drownable';
import type { Vector3 } from 'three';
import {
  CommonHandlers,
  CommonStates,
  type FallHost,
  type FallMem,
  type KnockbackHost,
  type KnockbackMem,
} from './commonstates';
import type { EventData } from '../../componets/src/entityEvents';
import { RABBIT_CONFIG as CONFIG } from '../../prefab/src/generated/rabbit.schema';
import type { SoundEmitter } from '../../prefab/src/soundEmitter';
import type { InstanceAnimState } from '../../prefab/src/instanceAnimState';
import { RemovePhysicsColliders } from '../../prefab/src/standardcomponents';
import { WORLD_SCALE } from '../../prefab/src/tile';
import {
  type StateGraphMem,
  type StateGraphOwner,
  ActionHandler,
  EventHandler,
  FRAMES,
  StateGraphInstance,
  State,
  TimeEvent,
  type StateDefinition,
} from './stategraph';

/**
 * SGrabbit.lua with commonstates.lua's AddSleepStates and AddFrozenStates. Not ported:
 * CommonHandlers.OnElectrocute / AddElectrocuteStates and TryElectrocuteOnAttacked, and
 * the corpse states and handlers (rabbitcorpse is not ported, so the death state never becomes a corpse).
 */
type RabbitStateName =
  | 'init'
  | 'idle'
  | 'look'
  | 'action'
  | 'eat'
  | 'hop'
  | 'run'
  | 'run_loop'
  | 'death'
  | 'fall'
  | 'stunned'
  | 'trapped'
  | 'hit'
  | 'sleep'
  | 'sleeping'
  | 'wake'
  | 'frozen'
  | 'thaw'
  | 'knockback'
  | 'knockbacklanded'
  | 'sink'
  | 'washed_ashore'
  | 'abyss_fall'
  | 'abyss_drop';

/** The clips of rabbit.lua's bank. */
type RabbitClip = keyof typeof CONFIG.clips;

export interface RabbitStateInst
  extends StateGraphOwner,
    Omit<FallHost, 'sg' | 'components' | 'AnimState' | 'DynamicShadow' | 'physics' | 'getPosition'>,
    Omit<KnockbackHost, 'sg' | 'components' | 'AnimState' | 'SoundEmitter' | 'physics' | 'getPosition'> {
  readonly sg: SG;
  readonly components: {
    locomotor: LocoMotor;
    inventoryitem: NonNullable<KnockbackHost['components']['inventoryitem']> & {
      IsHeld(): boolean;
      canbepickedup: boolean;
    };
    health: Health;
    sleeper?: Sleeper;
    freezable: Freezable;
    drownable: Drownable;
    combat: Combat;
  };
  /** commonstates.lua's hit state would play inst.sounds.hit, which these tables leave nil. */
  readonly sounds: (typeof CONFIG.sounds | typeof CONFIG.winterSounds) & { readonly hit?: undefined };
  readonly SoundEmitter: SoundEmitter;
  readonly DynamicShadow: DynamicShadow;
  readonly physics: PhysicsState;
  readonly AnimState: InstanceAnimState;
  /** Transform:GetWorldPosition / SetPosition in world units. */
  getPosition(): Vector3;
  PerformBufferedAction(): boolean | undefined;
  ClearBufferedAction(): void;
  DropDeathLoot(): void;
  GetDeathLootLevel(): number;
  getTime(): number;
  random(): number;
}

function play(inst: RabbitStateInst, clip: RabbitClip, loop = false): void {
  const { name } = CONFIG.clips[clip];
  inst.AnimState.PlayAnimation(name, loop);
}

function push(inst: RabbitStateInst, clip: RabbitClip, loop: boolean): void {
  const { name } = CONFIG.clips[clip];
  inst.AnimState.PushAnimation(name, loop);
}

function overrideFrozenSymbol(inst: RabbitStateInst, frozen: boolean): void {
  if (frozen) {
    inst.AnimState.OverrideSymbol('swap_frozen', 'frozen', 'frozen');
  } else {
    inst.AnimState.ClearOverrideSymbol('swap_frozen');
  }
}

interface RabbitSpec {
  mem: { lookingup: boolean; donelooking: boolean; thawing: boolean } & Required<
    FallMem & KnockbackMem & StateGraphMem
  >;
  data: { idle: RabbitClip | undefined; death: EventData<'death'> | undefined };
  action: import('./bufferedaction').BufferedAction;
}
type SG = StateGraphInstance<RabbitStateInst, RabbitStateName, RabbitSpec>;
type State = StateDefinition<RabbitStateInst, RabbitStateName, RabbitSpec>;
const Event = <E extends string>(name: E, fn: (inst: SG['inst'], data: EventData<E>) => void) =>
  EventHandler<RabbitStateInst, RabbitStateName, E, RabbitSpec>(name, fn);

/** GetRandomWithVariance(baseval, randomval). */
const withVariance = (inst: RabbitStateInst, base: number, variance: number) =>
  base + (inst.random() * 2 * variance - variance);

/** commonstates.lua idleonanimover / sleeponanimover. */
const idleOnAnimOver = Event('animover', inst => {
  if (inst.AnimState.AnimDone()) {
    inst.sg.goToState('idle');
  }
});
const sleepOnAnimOver = Event('animover', inst => {
  if (inst.AnimState.AnimDone()) {
    inst.sg.goToState('sleeping');
  }
});
const onWakeUp = Event('onwakeup', inst => {
  if (!inst.sg.hasStateTag('nowake')) {
    inst.sg.goToState('wake');
  }
});

/** commonstates.lua onunfreeze: the rabbit has a hit state. */
const onUnfreeze = (inst: SG['inst']) => inst.sg.goToState('hit');
const onThaw = (inst: SG['inst']) => {
  inst.sg.statemem.thawing = true;
  inst.sg.goToState('thaw');
};

const states: State[] = [
  { name: 'init', onenter: inst => inst.sg.goToState('idle') },
  {
    name: 'look',
    tags: ['idle', 'canrotate'],
    onenter: inst => {
      if (inst.random() > 0.5) {
        play(inst, 'lookup_pre');
        push(inst, 'lookup_loop', true);
        inst.sg.statemem.lookingup = true;
      } else {
        play(inst, 'lookdown_pre');
        push(inst, 'lookdown_loop', true);
      }
      inst.sg.setTimeout(1 + inst.random());
    },
    ontimeout: inst => {
      inst.sg.statemem.donelooking = true;
      play(inst, inst.sg.statemem.lookingup ? 'lookup_pst' : 'lookdown_pst');
    },
    events: [
      Event('animover', inst => {
        if (inst.sg.statemem.donelooking) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  },
  State<RabbitStateInst, RabbitStateName, RabbitSpec, 'idle'>({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: (inst, playanim) => {
      inst.physics.Stop();
      if (playanim) {
        play(inst, playanim);
        push(inst, 'idle', true);
      } else if (!inst.AnimState.IsCurrentAnimation(CONFIG.clips.idle.name)) {
        play(inst, 'idle', true);
      }
      inst.sg.setTimeout(1 + inst.random() * 1);
    },
    ontimeout: inst => inst.sg.goToState('look'),
  }),
  {
    name: 'action',
    onenter: inst => {
      inst.physics.Stop();
      play(inst, 'idle');
      inst.PerformBufferedAction();
    },
    events: [Event('animover', inst => inst.sg.goToState('idle'))],
  },
  {
    name: 'eat',
    onenter: inst => {
      inst.physics.Stop();
      play(inst, 'rabbit_eat_pre', false);
      push(inst, 'rabbit_eat_loop', true);
      inst.sg.setTimeout(2 + inst.random() * 4);
    },
    ontimeout: inst => {
      inst.PerformBufferedAction();
      inst.sg.goToState('idle', 'rabbit_eat_pst');
    },
  },
  {
    name: 'hop',
    tags: ['moving', 'canrotate', 'hopping'],
    timeline: [
      TimeEvent(5 * FRAMES, inst => {
        inst.physics.Stop();
        inst.SoundEmitter.PlaySound('dontstarve/rabbit/hop');
      }),
    ],
    onenter: inst => {
      play(inst, 'walk');
      inst.components.locomotor.WalkForward();
      inst.sg.setTimeout(2 * inst.random() + 0.5);
    },
    onupdate: inst => {
      if (!inst.components.locomotor.WantsToMoveForward()) {
        inst.sg.goToState('idle');
      }
    },
    ontimeout: inst => inst.sg.goToState('hop'),
  },
  {
    name: 'run',
    tags: ['moving', 'running', 'canrotate'],
    onenter: inst => {
      if (!inst.components.inventoryitem.IsHeld()) {
        inst.SoundEmitter.PlaySound(inst.sounds.scream);
      }
      play(inst, 'run_pre');
      inst.components.locomotor.RunForward();
    },
    events: [
      Event('animover', inst => {
        if (inst.AnimState.AnimDone()) {
          inst.sg.goToState('run_loop');
        }
      }),
    ],
  },
  {
    name: 'run_loop',
    tags: ['moving', 'running', 'canrotate'],
    onenter: inst => {
      if (!inst.AnimState.IsCurrentAnimation(CONFIG.clips.run.name)) {
        play(inst, 'run', true);
      }
      inst.components.locomotor.RunForward();
      inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
    },
    ontimeout: inst => inst.sg.goToState('run_loop'),
  },
  State<RabbitStateInst, RabbitStateName, RabbitSpec, 'death'>({
    name: 'death',
    tags: ['busy'],
    onenter: inst => {
      inst.SoundEmitter.PlaySound(inst.sounds.scream);
      play(inst, 'death');
      inst.physics.Stop();
      RemovePhysicsColliders(inst);
      inst.DropDeathLoot();
    },
    // CommonHandlers.OnCorpseDeathAnimOver: health.is_corpsing is never set without rabbitcorpse.
  }),
  {
    name: 'fall',
    tags: ['busy', 'stunned'],
    onenter: inst => {
      inst.physics.SetDamping(0);
      inst.physics.SetMotorVel(0, (-20 + inst.random() * 10) * WORLD_SCALE, 0);
      play(inst, 'stunned_loop', true);
    },
    // The motor stops two units up; gravity, which is the physics world's, brings the rabbit the rest of the way.
    onupdate: inst => {
      const { x, y, z } = inst.getPosition();
      const height = y / WORLD_SCALE;
      if (height < 2) {
        inst.physics.SetMotorVel(0, 0, 0);
      }
      if (height <= 0.1) {
        inst.physics.Stop();
        inst.physics.SetDamping(5);
        inst.setPosition(x, 0, z);
        inst.physics.Teleport();
        inst.DynamicShadow.Enable(true);
        inst.sg.goToState('stunned');
      }
    },
    onexit: inst => {
      const { x, z } = inst.getPosition();
      inst.setPosition(x, 0, z);
    },
  },
  {
    name: 'stunned',
    tags: ['busy', 'stunned'],
    onenter: inst => {
      inst.physics.Stop();
      play(inst, 'stunned_loop', true);
      inst.sg.setTimeout(withVariance(inst, 6, 2));
      inst.components.inventoryitem.canbepickedup = true;
    },
    onexit: inst => {
      inst.components.inventoryitem.canbepickedup = false;
    },
    ontimeout: inst => inst.sg.goToState('idle'),
  },
  {
    name: 'trapped',
    tags: ['busy', 'trapped', 'noelectrocute', 'noknockback'],
    onenter: inst => {
      inst.physics.Stop();
      inst.ClearBufferedAction();
      play(inst, 'stunned_loop', true);
      inst.sg.setTimeout(1);
    },
    ontimeout: inst => inst.sg.goToState('idle'),
  },
  {
    name: 'hit',
    tags: ['busy'],
    onenter: inst => {
      inst.SoundEmitter.PlaySound(inst.sounds.hurt);
      play(inst, 'hit');
      inst.physics.Stop();
    },
    events: [Event('animover', inst => inst.sg.goToState('idle'))],
  },
  // CommonStates.AddSleepStates(states)
  {
    name: 'sleep',
    tags: ['busy', 'sleeping'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      play(inst, 'sleep_pre');
    },
    events: [sleepOnAnimOver, onWakeUp],
  },
  {
    name: 'sleeping',
    tags: ['busy', 'sleeping'],
    onenter: inst => play(inst, 'sleep_loop'),
    events: [sleepOnAnimOver, onWakeUp],
  },
  {
    name: 'wake',
    tags: ['busy', 'waking'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      play(inst, 'sleep_pst');
      if (inst.components.sleeper?.IsAsleep()) {
        inst.components.sleeper.WakeUp();
      }
    },
    events: [idleOnAnimOver],
  },
  // CommonStates.AddFrozenStates(states)
  {
    name: 'frozen',
    tags: ['busy', 'frozen'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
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
      inst.components.locomotor.StopMoving();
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

// Lua 315-317
CommonStates.AddKnockbackStates(states);
CommonStates.AddSinkAndWashAshoreStates(states);
CommonStates.AddVoidFallStates(states);

const actionhandlers = [
  ActionHandler<RabbitStateInst, RabbitStateName, RabbitSpec>('EAT', 'eat'),
  ActionHandler<RabbitStateInst, RabbitStateName, RabbitSpec>('GOHOME', 'action'),
];

/** StateGraph("rabbit", states, events, "init", actionhandlers). */
export function RabbitStateGraph(inst: RabbitStateInst): SG {
  const sg = new StateGraphInstance(inst, states, actionhandlers);
  // Lua 11-14. The electrocute states are not ported.
  for (const event of [
    CommonHandlers.OnSleep<RabbitStateInst, RabbitStateName, RabbitSpec>(),
    CommonHandlers.OnFreeze<RabbitStateInst, RabbitStateName, RabbitSpec>(),
    CommonHandlers.OnKnockback<RabbitStateInst, RabbitStateName, RabbitSpec>(),
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.listenForEvent('attacked', inst => {
    if (
      !inst.components.health.IsDead() &&
      // Not ported (Lua 17, 19): TryElectrocuteOnAttacked and the electrocute tag.
      (!inst.sg.hasStateTag('knockback') || inst.sg.hasStateTag('caninterrupt'))
    ) {
      inst.sg.goToState('hit');
    }
  });
  sg.listenForEvent('trapped', inst => inst.sg.goToState('trapped'));
  sg.listenForEvent('locomote', inst => {
    if (!inst.sg.hasStateTag('idle') && !inst.sg.hasStateTag('moving')) {
      return;
    }
    if (!inst.components.locomotor.WantsToMoveForward()) {
      if (!inst.sg.hasStateTag('idle')) {
        inst.sg.goToState('idle');
      }
    } else if (inst.components.locomotor.WantsToRun()) {
      if (!inst.sg.hasStateTag('running')) {
        inst.sg.goToState('run');
      }
    } else if (!inst.sg.hasStateTag('hopping')) {
      inst.sg.goToState('hop');
    }
  });
  // Lua 43-44
  for (const event of [
    CommonHandlers.OnSink<RabbitStateInst, RabbitStateName, RabbitSpec>(),
    CommonHandlers.OnFallInVoid<RabbitStateInst, RabbitStateName, RabbitSpec>(),
  ]) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.listenForEvent('stunbomb', inst => inst.sg.goToState('stunned'));
  // CommonHandlers.OnDeath: the rabbit's death state has no "dead" tag, and no file_load corpse state.
  sg.listenForEvent('death', (inst, data) => {
    if (!inst.sg.hasStateTag('dead')) {
      inst.sg.goToState('death', data);
    }
  });
  sg.goToState('init');
  return sg;
}
