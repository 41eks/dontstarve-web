import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import type { EventData } from '../../componets/src/entityEvents';
import type { RABBIT_CONFIG } from '../../prefab/src/generated/rabbit.schema';
import type { SoundEmitter } from '../../prefab/src/soundEmitter';
import type { SoundEventPath } from '../../prefab/src/sound';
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
 * SGrabbit.lua with commonstates.lua's AddSleepStates and AddFrozenStates. Not ported: the fall state (molebat.lua and
 * cavelightmoon.lua spawn its other users), CommonHandlers.OnElectrocute / AddElectrocuteStates and
 * TryElectrocuteOnAttacked, OnSink / AddSinkAndWashAshoreStates (no drownable), OnFallInVoid / AddVoidFallStates, and
 * the corpse states and handlers (rabbitcorpse is not ported, so the death state never becomes a corpse).
 */
export type RabbitStateName =
  | 'idle'
  | 'look'
  | 'action'
  | 'eat'
  | 'hop'
  | 'run'
  | 'run_loop'
  | 'death'
  | 'stunned'
  | 'trapped'
  | 'hit'
  | 'sleep'
  | 'sleeping'
  | 'wake'
  | 'frozen'
  | 'thaw';

/** The clips of rabbit.lua's bank. */
export type RabbitClip = keyof typeof RABBIT_CONFIG.clips;

export interface RabbitStateInst {
  readonly locomotor: {
    StopMoving(): void;
    WalkForward(): void;
    RunForward(): void;
    WantsToMoveForward(): boolean;
    WantsToRun(): boolean;
  };
  /** inst.sounds: rabbit.lua's rabbitsounds or wintersounds. */
  readonly sounds: { readonly scream: SoundEventPath; readonly hurt: SoundEventPath };
  readonly SoundEmitter: Pick<SoundEmitter, 'PlaySound' | 'KillSound'>;
  readonly sleeper?: { IsAsleep(): boolean; WakeUp(): void };
  readonly freezable?: { IsFrozen(): boolean; IsThawing(): boolean };
  playAnimation(name: RabbitClip, loop?: boolean): void;
  pushAnimation(name: RabbitClip, loop?: boolean): void;
  isCurrentAnimation(name: RabbitClip): boolean;
  animDone(): boolean;
  getCurrentAnimationLength(): number;
  /** Physics:Stop(). */
  stopPhysics(): void;
  /** RemovePhysicsColliders(inst). */
  removePhysicsColliders(): void;
  performBufferedAction(): void;
  clearBufferedAction(): void;
  /** inventoryitem:IsHeld(). */
  isHeld(): boolean;
  /** inventoryitem.canbepickedup. */
  setCanBePickedUp(canbepickedup: boolean): void;
  isDead(): boolean;
  /**
   * death: inst:DropDeathLoot(). health.lua's death event carries no afflicter here, so inst.causeofdeath, which only
   * LootSetupFunction's unported crazy-guy branch reads, is not set.
   */
  dropDeathLoot(): void;
  /** AnimState:OverrideSymbol("swap_frozen", "frozen", "frozen") / ClearOverrideSymbol("swap_frozen"). */
  overrideFrozenSymbol(frozen: boolean): void;
  random(): number;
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
  if (sg.context.animDone()) {
    sg.goToState('idle');
  }
});
const sleepOnAnimOver = Event('animover', sg => {
  if (sg.context.animDone()) {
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
  {
    name: 'look',
    tags: ['idle', 'canrotate'],
    onenter: sg => {
      const inst = sg.context;
      if (inst.random() > 0.5) {
        inst.playAnimation('lookup_pre');
        inst.pushAnimation('lookup_loop', true);
        sg.statemem.lookingup = true;
      } else {
        inst.playAnimation('lookdown_pre');
        inst.pushAnimation('lookdown_loop', true);
      }
      sg.setTimeout(1 + inst.random());
    },
    ontimeout: sg => {
      sg.statemem.donelooking = true;
      sg.context.playAnimation(sg.statemem.lookingup ? 'lookup_pst' : 'lookdown_pst');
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
      inst.stopPhysics();
      if (playanim) {
        inst.playAnimation(playanim);
        inst.pushAnimation('idle', true);
      } else if (!inst.isCurrentAnimation('idle')) {
        inst.playAnimation('idle', true);
      }
      sg.setTimeout(1 + inst.random() * 1);
    },
    ontimeout: sg => sg.goToState('look'),
  }),
  {
    name: 'action',
    onenter: sg => {
      sg.context.stopPhysics();
      sg.context.playAnimation('idle');
      sg.context.performBufferedAction();
    },
    events: [Event('animover', sg => sg.goToState('idle'))],
  },
  {
    name: 'eat',
    onenter: sg => {
      const inst = sg.context;
      inst.stopPhysics();
      inst.playAnimation('rabbit_eat_pre', false);
      inst.pushAnimation('rabbit_eat_loop', true);
      sg.setTimeout(2 + inst.random() * 4);
    },
    ontimeout: sg => {
      sg.context.performBufferedAction();
      sg.goToState('idle', 'rabbit_eat_pst');
    },
  },
  {
    name: 'hop',
    tags: ['moving', 'canrotate', 'hopping'],
    timeline: [
      TimeEvent(5 * FRAMES, sg => {
        sg.context.stopPhysics();
        sg.context.SoundEmitter.PlaySound('dontstarve/rabbit/hop');
      }),
    ],
    onenter: sg => {
      const inst = sg.context;
      inst.playAnimation('walk');
      inst.locomotor.WalkForward();
      sg.setTimeout(2 * inst.random() + 0.5);
    },
    onupdate: sg => {
      if (!sg.context.locomotor.WantsToMoveForward()) {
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
      if (!inst.isHeld()) {
        inst.SoundEmitter.PlaySound(inst.sounds.scream);
      }
      inst.playAnimation('run_pre');
      inst.locomotor.RunForward();
    },
    events: [
      Event('animover', sg => {
        if (sg.context.animDone()) {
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
      if (!inst.isCurrentAnimation('run')) {
        inst.playAnimation('run', true);
      }
      inst.locomotor.RunForward();
      sg.setTimeout(inst.getCurrentAnimationLength());
    },
    ontimeout: sg => sg.goToState('run_loop'),
  },
  State<RabbitStateInst, RabbitStateName, RabbitSpec, 'death'>({
    name: 'death',
    tags: ['busy'],
    onenter: sg => {
      const inst = sg.context;
      inst.SoundEmitter.PlaySound(inst.sounds.scream);
      inst.playAnimation('death');
      inst.stopPhysics();
      inst.removePhysicsColliders();
      inst.dropDeathLoot();
    },
    // CommonHandlers.OnCorpseDeathAnimOver: health.is_corpsing is never set without rabbitcorpse.
  }),
  {
    name: 'stunned',
    tags: ['busy', 'stunned'],
    onenter: sg => {
      const inst = sg.context;
      inst.stopPhysics();
      inst.playAnimation('stunned_loop', true);
      sg.setTimeout(withVariance(inst, 6, 2));
      inst.setCanBePickedUp(true);
    },
    onexit: sg => sg.context.setCanBePickedUp(false),
    ontimeout: sg => sg.goToState('idle'),
  },
  {
    name: 'trapped',
    tags: ['busy', 'trapped', 'noelectrocute'],
    onenter: sg => {
      const inst = sg.context;
      inst.stopPhysics();
      inst.clearBufferedAction();
      inst.playAnimation('stunned_loop', true);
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
      inst.playAnimation('hit');
      inst.stopPhysics();
    },
    events: [Event('animover', sg => sg.goToState('idle'))],
  },
  // CommonStates.AddSleepStates(states)
  {
    name: 'sleep',
    tags: ['busy', 'sleeping'],
    onenter: sg => {
      sg.context.locomotor.StopMoving();
      sg.context.playAnimation('sleep_pre');
    },
    events: [sleepOnAnimOver, onWakeUp],
  },
  {
    name: 'sleeping',
    tags: ['busy', 'sleeping'],
    onenter: sg => sg.context.playAnimation('sleep_loop'),
    events: [sleepOnAnimOver, onWakeUp],
  },
  {
    name: 'wake',
    tags: ['busy', 'waking'],
    onenter: sg => {
      const inst = sg.context;
      inst.locomotor.StopMoving();
      inst.playAnimation('sleep_pst');
      if (inst.sleeper?.IsAsleep()) {
        inst.sleeper.WakeUp();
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
      inst.locomotor.StopMoving();
      inst.playAnimation('frozen', true);
      inst.SoundEmitter.PlaySound('dontstarve/common/freezecreature');
      inst.overrideFrozenSymbol(true);
      if (!inst.freezable) {
        onUnfreeze(sg);
      } else if (inst.freezable.IsThawing()) {
        onThaw(sg);
      } else if (!inst.freezable.IsFrozen()) {
        onUnfreeze(sg);
      }
    },
    events: [Event('unfreeze', onUnfreeze), Event('onthaw', onThaw)],
    onexit: sg => {
      if (!sg.statemem.thawing) {
        sg.context.overrideFrozenSymbol(false);
      }
    },
  },
  {
    name: 'thaw',
    tags: ['busy', 'thawing'],
    onenter: sg => {
      const inst = sg.context;
      inst.locomotor.StopMoving();
      inst.playAnimation('frozen_loop_pst', true);
      inst.SoundEmitter.PlaySound('dontstarve/common/freezethaw', 'thawing');
      inst.overrideFrozenSymbol(true);
      if (!inst.freezable?.IsFrozen()) {
        onUnfreeze(sg);
      }
    },
    events: [Event('unfreeze', onUnfreeze)],
    onexit: sg => {
      sg.context.SoundEmitter.KillSound('thawing');
      sg.context.overrideFrozenSymbol(false);
    },
  },
];

const actionhandlers = [
  ActionHandler<RabbitStateInst, RabbitStateName, RabbitSpec>('EAT', 'eat'),
  ActionHandler<RabbitStateInst, RabbitStateName, RabbitSpec>('GOHOME', 'action'),
];

/** StateGraph("rabbit", states, events, "init", actionhandlers): init enters idle, as the rabbit is never a corpse. */
export class RabbitStateGraph {
  readonly sg: SG;

  constructor(inst: RabbitStateInst, scheduler: GameTimeScheduler) {
    const sg = (this.sg = new StateGraphInstance(inst, states, actionhandlers, scheduler));
    // CommonHandlers.OnSleep: no drownable, so never sink or abyss_fall; the electrocute states are not ported.
    sg.listenForEvent('gotosleep', () => {
      if (!inst.isDead()) {
        sg.goToState(sg.hasStateTag('sleeping') ? 'sleeping' : 'sleep');
      }
    });
    // CommonHandlers.OnFreeze.
    sg.listenForEvent('freeze', () => {
      if (!inst.isDead()) {
        sg.goToState('frozen');
      }
    });
    sg.listenForEvent('attacked', () => {
      if (!inst.isDead()) {
        sg.goToState('hit');
      }
    });
    sg.listenForEvent('trapped', () => sg.goToState('trapped'));
    sg.listenForEvent('locomote', () => {
      if (!sg.hasStateTag('idle') && !sg.hasStateTag('moving')) {
        return;
      }
      if (!inst.locomotor.WantsToMoveForward()) {
        if (!sg.hasStateTag('idle')) {
          sg.goToState('idle');
        }
      } else if (inst.locomotor.WantsToRun()) {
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
    sg.goToState('idle');
  }

  get stateName(): RabbitStateName {
    return this.sg.stateName;
  }
  hasStateTag(tag: string): boolean {
    return this.sg.hasStateTag(tag);
  }
  goToState(name: RabbitStateName): void {
    this.sg.goToState(name);
  }
  update(dt: number): void {
    this.sg.update(dt);
  }
}
