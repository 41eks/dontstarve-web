import type { AnimPlayback } from '../../componets/src/animPlayback';
import type { LocoMotor } from '../../componets/src/locomotor';
import type { PhysicsState } from '../../componets/src/physicsState';
import type { Freezable } from '../../componets/src/freezable';
import type { Sleeper } from '../../componets/src/sleeper';
import type { Health } from '../../componets/src/health';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import type { EventData } from '../../componets/src/entityEvents';
import { RABBIT_CONFIG as CONFIG } from '../../prefab/src/generated/rabbit.schema';
import type { SoundEmitter } from '../../prefab/src/soundEmitter';
import type { InstanceAnimState } from '../../prefab/src/instanceAnimState';
import { RemovePhysicsColliders } from '../../prefab/src/standardcomponents';
import { WORLD_SCALE } from '../../prefab/src/tile';
import {
  ActionHandler,
  EventHandler,
  FRAMES,
  StateGraphInstance,
  State,
  TimeEvent,
  type StateDefinition,
} from './stategraph';

/**
 * SGrabbit.lua with commonstates.lua's AddSleepStates and AddFrozenStates. Not ported: DynamicShadow (no prefab ports
 * it), CommonHandlers.OnElectrocute / AddElectrocuteStates and
 * TryElectrocuteOnAttacked, OnSink / AddSinkAndWashAshoreStates (no drownable), OnFallInVoid / AddVoidFallStates, and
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
  | 'thaw';

/** The clips of rabbit.lua's bank. */
type RabbitClip = keyof typeof CONFIG.clips;

export interface RabbitStateInst {
  readonly components: {
    locomotor: LocoMotor;
    inventoryitem: { IsHeld(): boolean; canbepickedup: boolean };
    health: Health;
    sleeper?: Sleeper;
    freezable: Freezable;
  };
  readonly sounds: typeof CONFIG.sounds | typeof CONFIG.winterSounds;
  readonly SoundEmitter: SoundEmitter;
  readonly physics: PhysicsState;
  readonly animstate: AnimPlayback;
  readonly AnimState: InstanceAnimState;
  /** Transform:GetWorldPosition / SetPosition in world units. */
  getPosition(): { readonly x: number; readonly y: number; readonly z: number };
  setPosition(x: number, y: number, z: number): void;
  PerformBufferedAction(): boolean | undefined;
  ClearBufferedAction(): void;
  DropDeathLoot(inst: this): void;
  random(): number;
}

function play(inst: RabbitStateInst, clip: RabbitClip, loop = false): void {
  const { name } = CONFIG.clips[clip];
  inst.animstate.PlayAnimation(name, loop);
  inst.AnimState.PlayAnimation(name, loop);
}

function push(inst: RabbitStateInst, clip: RabbitClip, loop: boolean): void {
  const { name } = CONFIG.clips[clip];
  inst.animstate.PushAnimation(name, loop);
  inst.AnimState.PushAnimation(name, loop);
}

function overrideFrozenSymbol(inst: RabbitStateInst, frozen: boolean): void {
  if (frozen) {
    inst.AnimState.OverrideSymbol('swap_frozen', 'frozen.zip', 'frozen');
  } else {
    inst.AnimState.ClearOverrideSymbol('swap_frozen');
  }
}

interface RabbitSpec {
  mem: { lookingup: boolean; donelooking: boolean; thawing: boolean };
  data: { idle: RabbitClip | undefined; death: EventData<'death'> | undefined };
  action: import('./bufferedaction').BufferedAction;
}
type SG = StateGraphInstance<RabbitStateInst, RabbitStateName, RabbitSpec>;
type State = StateDefinition<RabbitStateInst, RabbitStateName, RabbitSpec>;
const Event = <E extends string>(name: E, fn: (sg: SG, data: EventData<E>) => void) =>
  EventHandler<RabbitStateInst, RabbitStateName, E, RabbitSpec>(name, fn);

/** GetRandomWithVariance(baseval, randomval). */
const withVariance = (inst: RabbitStateInst, base: number, variance: number) =>
  base + (inst.random() * 2 * variance - variance);

/** commonstates.lua idleonanimover / sleeponanimover. */
const idleOnAnimOver = Event('animover', sg => {
  if (sg.context.animstate.AnimDone()) {
    sg.goToState('idle');
  }
});
const sleepOnAnimOver = Event('animover', sg => {
  if (sg.context.animstate.AnimDone()) {
    sg.goToState('sleeping');
  }
});
const onWakeUp = Event('onwakeup', sg => {
  if (!sg.hasStateTag('nowake')) {
    sg.goToState('wake');
  }
});

/** commonstates.lua onunfreeze: the rabbit has a hit state. */
const onUnfreeze = (sg: SG) => sg.goToState('hit');
const onThaw = (sg: SG) => {
  sg.statemem.thawing = true;
  sg.goToState('thaw');
};

const states: State[] = [
  { name: 'init', onenter: sg => sg.goToState('idle') },
  {
    name: 'look',
    tags: ['idle', 'canrotate'],
    onenter: sg => {
      const inst = sg.context;
      if (inst.random() > 0.5) {
        play(inst, 'lookup_pre');
        push(inst, 'lookup_loop', true);
        sg.statemem.lookingup = true;
      } else {
        play(inst, 'lookdown_pre');
        push(inst, 'lookdown_loop', true);
      }
      sg.setTimeout(1 + inst.random());
    },
    ontimeout: sg => {
      sg.statemem.donelooking = true;
      play(sg.context, sg.statemem.lookingup ? 'lookup_pst' : 'lookdown_pst');
    },
    events: [
      Event('animover', sg => {
        if (sg.statemem.donelooking) {
          sg.goToState('idle');
        }
      }),
    ],
  },
  State<RabbitStateInst, RabbitStateName, RabbitSpec, 'idle'>({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: (sg, playanim) => {
      const inst = sg.context;
      inst.physics.Stop();
      if (playanim) {
        play(inst, playanim);
        push(inst, 'idle', true);
      } else if (!inst.animstate.IsCurrentAnimation(CONFIG.clips.idle.name)) {
        play(inst, 'idle', true);
      }
      sg.setTimeout(1 + inst.random() * 1);
    },
    ontimeout: sg => sg.goToState('look'),
  }),
  {
    name: 'action',
    onenter: sg => {
      sg.context.physics.Stop();
      play(sg.context, 'idle');
      sg.context.PerformBufferedAction();
    },
    events: [Event('animover', sg => sg.goToState('idle'))],
  },
  {
    name: 'eat',
    onenter: sg => {
      const inst = sg.context;
      inst.physics.Stop();
      play(inst, 'rabbit_eat_pre', false);
      push(inst, 'rabbit_eat_loop', true);
      sg.setTimeout(2 + inst.random() * 4);
    },
    ontimeout: sg => {
      sg.context.PerformBufferedAction();
      sg.goToState('idle', 'rabbit_eat_pst');
    },
  },
  {
    name: 'hop',
    tags: ['moving', 'canrotate', 'hopping'],
    timeline: [
      TimeEvent(5 * FRAMES, sg => {
        sg.context.physics.Stop();
        sg.context.SoundEmitter.PlaySound('dontstarve/rabbit/hop');
      }),
    ],
    onenter: sg => {
      const inst = sg.context;
      play(inst, 'walk');
      inst.components.locomotor.WalkForward();
      sg.setTimeout(2 * inst.random() + 0.5);
    },
    onupdate: sg => {
      if (!sg.context.components.locomotor.WantsToMoveForward()) {
        sg.goToState('idle');
      }
    },
    ontimeout: sg => sg.goToState('hop'),
  },
  {
    name: 'run',
    tags: ['moving', 'running', 'canrotate'],
    onenter: sg => {
      const inst = sg.context;
      if (!inst.components.inventoryitem.IsHeld()) {
        inst.SoundEmitter.PlaySound(inst.sounds.scream);
      }
      play(inst, 'run_pre');
      inst.components.locomotor.RunForward();
    },
    events: [
      Event('animover', sg => {
        if (sg.context.animstate.AnimDone()) {
          sg.goToState('run_loop');
        }
      }),
    ],
  },
  {
    name: 'run_loop',
    tags: ['moving', 'running', 'canrotate'],
    onenter: sg => {
      const inst = sg.context;
      if (!inst.animstate.IsCurrentAnimation(CONFIG.clips.run.name)) {
        play(inst, 'run', true);
      }
      inst.components.locomotor.RunForward();
      sg.setTimeout(inst.animstate.length);
    },
    ontimeout: sg => sg.goToState('run_loop'),
  },
  State<RabbitStateInst, RabbitStateName, RabbitSpec, 'death'>({
    name: 'death',
    tags: ['busy'],
    onenter: sg => {
      const inst = sg.context;
      inst.SoundEmitter.PlaySound(inst.sounds.scream);
      play(inst, 'death');
      inst.physics.Stop();
      RemovePhysicsColliders(inst);
      inst.DropDeathLoot(inst);
    },
    // CommonHandlers.OnCorpseDeathAnimOver: health.is_corpsing is never set without rabbitcorpse.
  }),
  {
    name: 'fall',
    tags: ['busy', 'stunned'],
    onenter: sg => {
      const inst = sg.context;
      inst.physics.SetDamping(0);
      inst.physics.SetMotorVel(0, (-20 + inst.random() * 10) * WORLD_SCALE, 0);
      play(inst, 'stunned_loop', true);
    },
    // The motor stops two units up; gravity, which is the physics world's, brings the rabbit the rest of the way.
    onupdate: sg => {
      const inst = sg.context;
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
        // inst.DynamicShadow:Enable(true): no DynamicShadow, see above.
        sg.goToState('stunned');
      }
    },
    onexit: sg => {
      const { x, z } = sg.context.getPosition();
      sg.context.setPosition(x, 0, z);
    },
  },
  {
    name: 'stunned',
    tags: ['busy', 'stunned'],
    onenter: sg => {
      const inst = sg.context;
      inst.physics.Stop();
      play(inst, 'stunned_loop', true);
      sg.setTimeout(withVariance(inst, 6, 2));
      inst.components.inventoryitem.canbepickedup = true;
    },
    onexit: sg => {
      sg.context.components.inventoryitem.canbepickedup = false;
    },
    ontimeout: sg => sg.goToState('idle'),
  },
  {
    name: 'trapped',
    tags: ['busy', 'trapped', 'noelectrocute'],
    onenter: sg => {
      const inst = sg.context;
      inst.physics.Stop();
      inst.ClearBufferedAction();
      play(inst, 'stunned_loop', true);
      sg.setTimeout(1);
    },
    ontimeout: sg => sg.goToState('idle'),
  },
  {
    name: 'hit',
    tags: ['busy'],
    onenter: sg => {
      const inst = sg.context;
      inst.SoundEmitter.PlaySound(inst.sounds.hurt);
      play(inst, 'hit');
      inst.physics.Stop();
    },
    events: [Event('animover', sg => sg.goToState('idle'))],
  },
  // CommonStates.AddSleepStates(states)
  {
    name: 'sleep',
    tags: ['busy', 'sleeping'],
    onenter: sg => {
      sg.context.components.locomotor.StopMoving();
      play(sg.context, 'sleep_pre');
    },
    events: [sleepOnAnimOver, onWakeUp],
  },
  {
    name: 'sleeping',
    tags: ['busy', 'sleeping'],
    onenter: sg => play(sg.context, 'sleep_loop'),
    events: [sleepOnAnimOver, onWakeUp],
  },
  {
    name: 'wake',
    tags: ['busy', 'waking'],
    onenter: sg => {
      const inst = sg.context;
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
    onenter: sg => {
      const inst = sg.context;
      inst.components.locomotor.StopMoving();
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
      inst.components.locomotor.StopMoving();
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

const actionhandlers = [
  ActionHandler<RabbitStateInst, RabbitStateName, RabbitSpec>('EAT', 'eat'),
  ActionHandler<RabbitStateInst, RabbitStateName, RabbitSpec>('GOHOME', 'action'),
];

/** StateGraph("rabbit", states, events, "init", actionhandlers). */
export function RabbitStateGraph(inst: RabbitStateInst, scheduler: GameTimeScheduler): SG {
  const sg = new StateGraphInstance(inst, states, actionhandlers, scheduler);
  // CommonHandlers.OnSleep: no drownable, so never sink or abyss_fall; the electrocute states are not ported.
  sg.listenForEvent('gotosleep', () => {
    if (!inst.components.health.IsDead()) {
      sg.goToState(sg.hasStateTag('sleeping') ? 'sleeping' : 'sleep');
    }
  });
  // CommonHandlers.OnFreeze.
  sg.listenForEvent('freeze', () => {
    if (!inst.components.health.IsDead()) {
      sg.goToState('frozen');
    }
  });
  sg.listenForEvent('attacked', () => {
    if (!inst.components.health.IsDead()) {
      sg.goToState('hit');
    }
  });
  sg.listenForEvent('trapped', () => sg.goToState('trapped'));
  sg.listenForEvent('locomote', () => {
    if (!sg.hasStateTag('idle') && !sg.hasStateTag('moving')) {
      return;
    }
    if (!inst.components.locomotor.WantsToMoveForward()) {
      if (!sg.hasStateTag('idle')) {
        sg.goToState('idle');
      }
    } else if (inst.components.locomotor.WantsToRun()) {
      if (!sg.hasStateTag('running')) {
        sg.goToState('run');
      }
    } else if (!sg.hasStateTag('hopping')) {
      sg.goToState('hop');
    }
  });
  sg.listenForEvent('stunbomb', () => sg.goToState('stunned'));
  // CommonHandlers.OnDeath: the rabbit's death state has no "dead" tag, and no file_load corpse state.
  sg.listenForEvent('death', data => {
    if (!sg.hasStateTag('dead')) {
      sg.goToState('death', data);
    }
  });
  sg.goToState('init');
  return sg;
}
