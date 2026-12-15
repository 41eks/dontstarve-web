import type { AnimPlayback } from '../../componets/src/animPlayback';
import type { LocoMotor } from '../../componets/src/locomotor';
import type { PhysicsState } from '../../componets/src/physicsState';
import type { Freezable } from '../../componets/src/freezable';
import type { Sleeper } from '../../componets/src/sleeper';
import type { Health } from '../../componets/src/health';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import type { EventData } from '../../componets/src/entityEvents';
import { CANARY_CONFIG as CONFIG } from '../../prefab/src/generated/canary.schema';
import type { SoundEmitter } from '../../prefab/src/soundEmitter';
import type { InstanceAnimState } from '../../prefab/src/instanceAnimState';
import { RemovePhysicsColliders } from '../../prefab/src/standardcomponents';
import { EventHandler, FRAMES, StateGraphInstance, State, TimeEvent, type StateDefinition } from './stategraph';

/**
 * SGbird.lua with commonstates.lua's AddSleepStates and AddFrozenStates, for the birds whose bank is crow.
 * Not ported: IsStuck (honey_ammo_afflicted / gelblob_ammo_afflicted come from unported slingshot ammo), delay_glide
 * (birdspawner's SpawnBird), the wagpunk arena's noescape (IsPointInWagPunkArenaAndBarrierIsUp is always false
 * here), the floater events of the water birds, CommonHandlers.OnElectrocute / AddElectrocuteStates, the corpse states
 * and handlers (birdcorpse), lunar_eat / peck's shard fx and the mutation and swoop states of the lunar birds,
 * and DynamicShadow (no prefab ports it).
 */
type BirdStateName =
  | 'init'
  | 'idle'
  | 'death'
  | 'caw'
  | 'distress_pre'
  | 'distress'
  | 'glide'
  | 'switch'
  | 'peck'
  | 'flyaway'
  | 'hop'
  | 'hit'
  | 'fall'
  | 'trapped'
  | 'stunned'
  | 'sleep'
  | 'sleeping'
  | 'wake'
  | 'frozen'
  | 'thaw';

/** The clips of the crow bank. */
type BirdClip = keyof typeof CONFIG.clips;

export interface BirdStateInst {
  readonly components: {
    locomotor: LocoMotor;
    inventoryitem: { IsHeld(): boolean; canbepickedup: boolean; TryToSink(): void };
    health: Health;
    sleeper?: Sleeper;
    freezable: Freezable;
    burnable?: { IsBurning(): boolean };
  };
  readonly sounds: typeof CONFIG.sounds;
  readonly SoundEmitter: SoundEmitter;
  readonly physics: PhysicsState;
  readonly animstate: AnimPlayback;
  readonly AnimState: InstanceAnimState;
  readonly rotation: number;
  /** Transform:GetWorldPosition()'s y in source units. */
  GetHeight(): number;
  setRotation(degrees: number): void;
  addTag(tag: string): void;
  removeTag(tag: string): void;
  /** Physics:SetMotorVel(x, y, z): forward, up and right in the bird's own frame. */
  setMotorVel(x: number, y: number, z: number): void;
  /** Physics:Stop(). */
  stopMotor(): void;
  /** Physics:Teleport(x, 0, z). */
  land(): void;
  PerformBufferedAction(): boolean | undefined;
  readonly bufferedaction?: { readonly action: string };
  DropDeathLoot(inst: this): void;
  /** FlyAwayToSky: inst:Remove(). */
  remove(): void;
  /** flyaway's BIRD_LEAVINGS_CHANCE roll for periodicspawner:TrySpawn. */
  TryDropLeavings(inst: this): void;
  random(): number;
}

function play(inst: BirdStateInst, clip: BirdClip, loop = false): void {
  const { name } = CONFIG.clips[clip];
  inst.animstate.PlayAnimation(name, loop);
  inst.AnimState.PlayAnimation(name, loop);
}

function push(inst: BirdStateInst, clip: BirdClip, loop: boolean): void {
  const { name } = CONFIG.clips[clip];
  inst.animstate.PushAnimation(name, loop);
  inst.AnimState.PushAnimation(name, loop);
}

function overrideFrozenSymbol(inst: BirdStateInst, frozen: boolean): void {
  if (frozen) {
    inst.AnimState.OverrideSymbol('swap_frozen', 'frozen.zip', 'frozen');
  } else {
    inst.AnimState.ClearOverrideSymbol('swap_frozen');
  }
}

interface BirdSpec {
  mem: { vert: boolean; thawing: boolean };
  data: { idle: BirdClip | true | undefined; death: EventData<'death'> | undefined };
  action: import('./bufferedaction').BufferedAction;
}
type SG = StateGraphInstance<BirdStateInst, BirdStateName, BirdSpec>;
type State = StateDefinition<BirdStateInst, BirdStateName, BirdSpec>;
const Event = <E extends string>(name: E, fn: (sg: SG, data: EventData<E>) => void) =>
  EventHandler<BirdStateInst, BirdStateName, E, BirdSpec>(name, fn);

/** GetRandomWithVariance(baseval, randomval). */
const withVariance = (inst: BirdStateInst, base: number, variance: number) =>
  base + (inst.random() * 2 * variance - variance);

/** inst.Transform:GetWorldPosition()'s y, in source units. */
const height = (inst: BirdStateInst) => inst.GetHeight();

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

/** commonstates.lua onunfreeze: the bird has a hit state. */
const onUnfreeze = (sg: SG) => sg.goToState('hit');
const onThaw = (sg: SG) => {
  sg.statemem.thawing = true;
  sg.goToState('thaw');
};

const states: State[] = [
  // CommonStates.AddInitState(states, "glide")
  { name: 'init', onenter: sg => sg.goToState('glide') },
  State<BirdStateInst, BirdStateName, BirdSpec, 'idle'>({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: (sg, pushanim) => {
      const inst = sg.context;
      inst.stopMotor();
      if (pushanim) {
        if (typeof pushanim === 'string') {
          play(inst, pushanim);
        }
        push(inst, 'idle', true);
      } else if (!inst.animstate.IsCurrentAnimation(CONFIG.clips.idle.name)) {
        play(inst, 'idle', true);
      }
      sg.setTimeout(1 + inst.random());
    },
    ontimeout: sg => {
      const inst = sg.context;
      if (inst.bufferedaction?.action === 'EAT') {
        sg.goToState('peck');
      } else {
        const r = inst.random();
        sg.goToState(
          r < 0.5 ? 'idle' : r < 0.6 ? 'switch' : r < 0.7 ? 'peck' : r < 0.8 ? 'hop' : r < 0.9 ? 'flyaway' : 'caw',
        );
      }
    },
  }),
  {
    name: 'death',
    tags: ['busy'],
    onenter: sg => {
      const inst = sg.context;
      play(inst, 'death');
      inst.stopMotor();
      RemovePhysicsColliders(inst);
      inst.DropDeathLoot(inst);
      inst.SoundEmitter.PlaySound(inst.sounds.death);
    },
    // CommonHandlers.OnCorpseDeathAnimOver: health.is_corpsing is never set without birdcorpse.
  },
  {
    name: 'caw',
    tags: ['idle'],
    onenter: sg => {
      const inst = sg.context;
      if (!inst.animstate.IsCurrentAnimation(CONFIG.clips.caw.name)) {
        play(inst, 'caw', true);
      }
      sg.setTimeout(inst.animstate.length);
      inst.SoundEmitter.PlaySound(inst.sounds.chirp);
    },
    ontimeout: sg => sg.goToState(sg.context.random() < 0.5 ? 'caw' : 'idle'),
  },
  {
    name: 'distress_pre',
    tags: ['busy'],
    onenter: sg => play(sg.context, 'flap_pre'),
    events: [Event('animover', sg => sg.goToState('distress'))],
  },
  {
    name: 'distress',
    tags: ['busy'],
    onenter: sg => {
      const inst = sg.context;
      play(inst, 'flap_loop');
      inst.SoundEmitter.PlaySound('dontstarve/birds/wingflap_cage');
      inst.SoundEmitter.PlaySound(inst.sounds.chirp);
    },
    events: [
      Event('onextinguish', sg => {
        if (!sg.context.components.health.IsDead()) {
          sg.goToState('idle', 'flap_post');
        }
      }),
      Event('animover', sg => sg.goToState('distress')),
    ],
  },
  {
    name: 'glide',
    tags: ['idle', 'flight', 'notarget', 'noelectrocute'],
    timeline: [
      TimeEvent(1 * FRAMES, sg => {
        if (!sg.context.components.inventoryitem.IsHeld()) {
          sg.context.SoundEmitter.PlaySound(sg.context.sounds.flyin);
        }
      }),
    ],
    onenter: sg => {
      const inst = sg.context;
      inst.addTag('NOCLICK');
      inst.addTag('NOBLOCK');
      if (!inst.animstate.IsCurrentAnimation(CONFIG.clips.glide.name)) {
        play(inst, 'glide', true);
      }
      sg.setTimeout(inst.animstate.length);
      inst.setMotorVel(0, inst.random() * 10 - 20, 0);
    },
    onupdate: sg => {
      const inst = sg.context;
      const y = height(inst);
      if (y < 2) {
        inst.setMotorVel(0, 0, 0);
      }
      if (y <= 0.1) {
        inst.stopMotor();
        inst.land();
        play(inst, 'land');
        sg.goToState('idle', true);
      }
    },
    ontimeout: sg => sg.goToState('glide'),
    onexit: sg => {
      sg.context.removeTag('NOCLICK');
      sg.context.removeTag('NOBLOCK');
    },
  },
  {
    name: 'switch',
    tags: ['idle'],
    onenter: sg => {
      const inst = sg.context;
      inst.setRotation(inst.rotation + 180);
      play(inst, 'switch');
    },
    events: [Event('animover', sg => sg.goToState('idle'))],
  },
  {
    name: 'peck',
    onenter: sg => {
      const inst = sg.context;
      inst.stopMotor();
      if (!inst.animstate.IsCurrentAnimation(CONFIG.clips.peck.name)) {
        play(inst, 'peck', true);
      }
      sg.setTimeout(inst.animstate.length);
    },
    // The FrameEvent(4) / FrameEvent(9) shard fx are the bird_mutant_rift's.
    ontimeout: sg => {
      const inst = sg.context;
      if (inst.random() < 0.3) {
        inst.PerformBufferedAction();
        sg.goToState('idle');
      } else {
        sg.goToState('peck');
      }
    },
  },
  {
    name: 'flyaway',
    tags: ['flight', 'busy', 'notarget', 'noelectrocute'],
    timeline: [TimeEvent(2, sg => sg.context.remove())],
    onenter: sg => {
      const inst = sg.context;
      inst.components.locomotor.Stop();
      inst.components.locomotor.Clear();
      inst.addTag('NOCLICK');
      inst.addTag('NOBLOCK');
      inst.stopMotor();
      sg.setTimeout(0.1 + inst.random() * 0.2);
      sg.statemem.vert = inst.random() < 0.5;
      inst.SoundEmitter.PlaySound(inst.sounds.takeoff);
      inst.TryDropLeavings(inst);
      play(inst, sg.statemem.vert ? 'takeoff_vertical_pre' : 'takeoff_diagonal_pre');
    },
    ontimeout: sg => {
      const inst = sg.context;
      if (sg.statemem.vert) {
        push(inst, 'takeoff_vertical_loop', true);
        const horix = inst.random() * 4 - 2,
          horiz = inst.random() * 4 - 2;
        inst.setMotorVel(horix, inst.random() * 5 + 15, horiz);
      } else {
        push(inst, 'takeoff_diagonal_loop', true);
        inst.setMotorVel(inst.random() * 8 + 8, inst.random() * 5 + 15, inst.random() * 4 - 2);
      }
    },
    onexit: sg => {
      sg.context.removeTag('NOCLICK');
      sg.context.removeTag('NOBLOCK');
    },
  },
  {
    name: 'hop',
    tags: ['moving', 'canrotate', 'hopping'],
    timeline: [
      TimeEvent(8 * FRAMES, sg => {
        sg.context.stopMotor();
        sg.context.components.inventoryitem.TryToSink();
      }),
    ],
    onenter: sg => {
      play(sg.context, 'hop');
      sg.context.setMotorVel(5, 0, 0);
    },
    events: [Event('animover', sg => sg.goToState('idle'))],
  },
  {
    name: 'hit',
    tags: ['busy'],
    onenter: sg => {
      const inst = sg.context;
      if (height(inst) > 1) {
        sg.goToState('fall');
        return;
      }
      play(inst, 'hit');
      inst.stopMotor();
    },
    events: [
      Event('animover', sg => sg.goToState(sg.context.components.burnable?.IsBurning() ? 'distress_pre' : 'flyaway')),
    ],
  },
  {
    name: 'fall',
    tags: ['busy', 'noelectrocute'],
    onenter: sg => {
      sg.context.stopMotor();
      play(sg.context, 'fall_loop', true);
    },
    onupdate: sg => {
      const inst = sg.context;
      if (height(inst) <= 0.2) {
        inst.stopMotor();
        inst.land();
        sg.goToState('stunned');
      }
    },
  },
  {
    name: 'trapped',
    tags: ['busy', 'noelectrocute'],
    onenter: sg => {
      sg.context.stopMotor();
      play(sg.context, 'stunned_loop', true);
      sg.setTimeout(1);
    },
    ontimeout: sg => sg.goToState('flyaway'),
  },
  {
    name: 'stunned',
    tags: ['busy'],
    onenter: sg => {
      const inst = sg.context;
      inst.stopMotor();
      play(inst, 'stunned_loop', true);
      sg.setTimeout(withVariance(inst, 6, 2));
      inst.components.inventoryitem.canbepickedup = true;
    },
    ontimeout: sg => sg.goToState('flyaway'),
    onexit: sg => {
      sg.context.components.inventoryitem.canbepickedup = false;
    },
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

/** StateGraph("bird", states, events, "init", actionhandlers). EAT's lunar_eat is the lunar birds' state. */
export function BirdStateGraph(inst: BirdStateInst, scheduler: GameTimeScheduler): SG {
  const sg = new StateGraphInstance(inst, states, [], scheduler);
  sg.listenForEvent('gotosleep', () => {
    if (!inst.components.health.IsDead()) {
      sg.goToState(height(inst) > 1 ? 'fall' : sg.hasStateTag('sleeping') ? 'sleeping' : 'sleep');
    }
  });
  // CommonHandlers.OnFreeze.
  sg.listenForEvent('freeze', () => {
    if (!inst.components.health.IsDead()) {
      sg.goToState('frozen');
    }
  });
  // CommonHandlers.OnDeath.
  sg.listenForEvent('death', data => {
    if (!sg.hasStateTag('dead')) {
      sg.goToState('death', data);
    }
  });
  sg.listenForEvent('attacked', () => {
    if (!inst.components.health.IsDead() && !sg.hasStateTag('electrocute')) {
      sg.goToState('hit');
    }
  });
  sg.listenForEvent('flyaway', () => {
    if (!(sg.hasStateTag('busy') || inst.components.health.IsDead())) {
      sg.goToState('flyaway');
    }
  });
  sg.listenForEvent('onignite', () => {
    if (!(inst.components.health.IsDead() || sg.hasStateTag('electrocute'))) {
      sg.goToState('distress_pre');
    }
  });
  sg.listenForEvent('trapped', () => sg.goToState('trapped'));
  sg.listenForEvent('stunbomb', () => sg.goToState('stunned'));
  // locomote is the bird_mutant_rift's.
  sg.goToState('init');
  return sg;
}
