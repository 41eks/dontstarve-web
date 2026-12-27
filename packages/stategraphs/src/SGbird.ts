import type { DynamicShadow } from '../../prefab/src/dynamicShadow';
import type { LocoMotor } from '../../componets/src/locomotor';
import type { PhysicsState } from '../../componets/src/physicsState';
import type { Freezable } from '../../componets/src/freezable';
import type { Sleeper } from '../../componets/src/sleeper';
import type { Health } from '../../componets/src/health';
import type { EventData } from '../../componets/src/entityEvents';
import { CANARY_CONFIG as CONFIG } from '../../prefab/src/generated/canary.schema';
import type { SoundEmitter } from '../../prefab/src/soundEmitter';
import type { InstanceAnimState } from '../../prefab/src/instanceAnimState';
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
 * SGbird.lua with commonstates.lua's AddSleepStates and AddFrozenStates, for the birds whose bank is crow.
 * Not ported: IsStuck (honey_ammo_afflicted / gelblob_ammo_afflicted come from unported slingshot ammo), delay_glide
 * (birdspawner's SpawnBird), the wagpunk arena's noescape (IsPointInWagPunkArenaAndBarrierIsUp is always false
 * here), the floater events of the water birds, CommonHandlers.OnElectrocute / AddElectrocuteStates, the corpse states
 * and handlers (birdcorpse), lunar_eat / peck's shard fx and the mutation and swoop states of the lunar birds.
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

export interface BirdStateInst extends StateGraphOwner {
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
  readonly DynamicShadow: DynamicShadow;
  readonly physics: PhysicsState;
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
  inst.AnimState.PlayAnimation(name, loop);
}

function push(inst: BirdStateInst, clip: BirdClip, loop: boolean): void {
  const { name } = CONFIG.clips[clip];
  inst.AnimState.PushAnimation(name, loop);
}

function overrideFrozenSymbol(inst: BirdStateInst, frozen: boolean): void {
  if (frozen) {
    inst.AnimState.OverrideSymbol('swap_frozen', 'frozen', 'frozen');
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
const Event = <E extends string>(name: E, fn: (inst: SG['inst'], data: EventData<E>) => void) =>
  EventHandler<BirdStateInst, BirdStateName, E, BirdSpec>(name, fn);

/** GetRandomWithVariance(baseval, randomval). */
const withVariance = (inst: BirdStateInst, base: number, variance: number) =>
  base + (inst.random() * 2 * variance - variance);

/** inst.Transform:GetWorldPosition()'s y, in source units. */
const height = (inst: BirdStateInst) => inst.GetHeight();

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

/** commonstates.lua onunfreeze: the bird has a hit state. */
const onUnfreeze = (inst: SG['inst']) => inst.sg.goToState('hit');
const onThaw = (inst: SG['inst']) => {
  inst.sg.statemem.thawing = true;
  inst.sg.goToState('thaw');
};

const states: State[] = [
  // CommonStates.AddInitState(states, "glide")
  { name: 'init', onenter: inst => inst.sg.goToState('glide') },
  State<BirdStateInst, BirdStateName, BirdSpec, 'idle'>({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: (inst, pushanim) => {
      inst.stopMotor();
      if (pushanim) {
        if (typeof pushanim === 'string') {
          play(inst, pushanim);
        }
        push(inst, 'idle', true);
      } else if (!inst.AnimState.IsCurrentAnimation(CONFIG.clips.idle.name)) {
        play(inst, 'idle', true);
      }
      inst.sg.setTimeout(1 + inst.random());
    },
    ontimeout: inst => {
      if (inst.bufferedaction?.action === 'EAT') {
        inst.sg.goToState('peck');
      } else {
        const r = inst.random();
        inst.sg.goToState(
          r < 0.5 ? 'idle' : r < 0.6 ? 'switch' : r < 0.7 ? 'peck' : r < 0.8 ? 'hop' : r < 0.9 ? 'flyaway' : 'caw',
        );
      }
    },
  }),
  {
    name: 'death',
    tags: ['busy'],
    onenter: inst => {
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
    onenter: inst => {
      if (!inst.AnimState.IsCurrentAnimation(CONFIG.clips.caw.name)) {
        play(inst, 'caw', true);
      }
      inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
      inst.SoundEmitter.PlaySound(inst.sounds.chirp);
    },
    ontimeout: inst => inst.sg.goToState(inst.random() < 0.5 ? 'caw' : 'idle'),
  },
  {
    name: 'distress_pre',
    tags: ['busy'],
    onenter: inst => play(inst, 'flap_pre'),
    events: [Event('animover', inst => inst.sg.goToState('distress'))],
  },
  {
    name: 'distress',
    tags: ['busy'],
    onenter: inst => {
      play(inst, 'flap_loop');
      inst.SoundEmitter.PlaySound('dontstarve/birds/wingflap_cage');
      inst.SoundEmitter.PlaySound(inst.sounds.chirp);
    },
    events: [
      Event('onextinguish', inst => {
        if (!inst.components.health.IsDead()) {
          inst.sg.goToState('idle', 'flap_post');
        }
      }),
      Event('animover', inst => inst.sg.goToState('distress')),
    ],
  },
  {
    name: 'glide',
    tags: ['idle', 'flight', 'notarget', 'noelectrocute'],
    timeline: [
      TimeEvent(1 * FRAMES, inst => {
        if (!inst.components.inventoryitem.IsHeld()) {
          inst.SoundEmitter.PlaySound(inst.sounds.flyin);
        }
      }),
    ],
    onenter: inst => {
      inst.addTag('NOCLICK');
      inst.addTag('NOBLOCK');
      if (!inst.AnimState.IsCurrentAnimation(CONFIG.clips.glide.name)) {
        play(inst, 'glide', true);
      }
      inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
      inst.setMotorVel(0, inst.random() * 10 - 20, 0);
      inst.DynamicShadow.Enable(false);
    },
    onupdate: inst => {
      const y = height(inst);
      if (y < 2) {
        inst.setMotorVel(0, 0, 0);
      }
      if (y <= 0.1) {
        inst.stopMotor();
        inst.land();
        play(inst, 'land');
        inst.DynamicShadow.Enable(true);
        inst.sg.goToState('idle', true);
      }
    },
    ontimeout: inst => inst.sg.goToState('glide'),
    onexit: inst => {
      inst.removeTag('NOCLICK');
      inst.removeTag('NOBLOCK');
      if (!inst.components.inventoryitem.IsHeld()) {
        inst.DynamicShadow.Enable(true);
      }
    },
  },
  {
    name: 'switch',
    tags: ['idle'],
    onenter: inst => {
      inst.setRotation(inst.rotation + 180);
      play(inst, 'switch');
    },
    events: [Event('animover', inst => inst.sg.goToState('idle'))],
  },
  {
    name: 'peck',
    onenter: inst => {
      inst.stopMotor();
      if (!inst.AnimState.IsCurrentAnimation(CONFIG.clips.peck.name)) {
        play(inst, 'peck', true);
      }
      inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
    },
    // The FrameEvent(4) / FrameEvent(9) shard fx are the bird_mutant_rift's.
    ontimeout: inst => {
      if (inst.random() < 0.3) {
        inst.PerformBufferedAction();
        inst.sg.goToState('idle');
      } else {
        inst.sg.goToState('peck');
      }
    },
  },
  {
    name: 'flyaway',
    tags: ['flight', 'busy', 'notarget', 'noelectrocute'],
    timeline: [
      TimeEvent(5 * FRAMES, inst => inst.DynamicShadow.SetSize(0.6, 0.5)),
      TimeEvent(2, inst => inst.remove()),
    ],
    onenter: inst => {
      inst.components.locomotor.Stop();
      inst.components.locomotor.Clear();
      inst.addTag('NOCLICK');
      inst.addTag('NOBLOCK');
      inst.stopMotor();
      inst.sg.setTimeout(0.1 + inst.random() * 0.2);
      inst.sg.statemem.vert = inst.random() < 0.5;
      inst.SoundEmitter.PlaySound(inst.sounds.takeoff);
      inst.TryDropLeavings(inst);
      play(inst, inst.sg.statemem.vert ? 'takeoff_vertical_pre' : 'takeoff_diagonal_pre');
    },
    ontimeout: inst => {
      if (inst.sg.statemem.vert) {
        push(inst, 'takeoff_vertical_loop', true);
        const horix = inst.random() * 4 - 2,
          horiz = inst.random() * 4 - 2;
        inst.setMotorVel(horix, inst.random() * 5 + 15, horiz);
      } else {
        push(inst, 'takeoff_diagonal_loop', true);
        inst.setMotorVel(inst.random() * 8 + 8, inst.random() * 5 + 15, inst.random() * 4 - 2);
      }
      inst.DynamicShadow.Enable(false);
    },
    onexit: inst => {
      inst.removeTag('NOCLICK');
      inst.removeTag('NOBLOCK');
      inst.DynamicShadow.SetSize(1, 0.75);
      inst.DynamicShadow.Enable(true);
    },
  },
  {
    name: 'hop',
    tags: ['moving', 'canrotate', 'hopping'],
    timeline: [
      TimeEvent(8 * FRAMES, inst => {
        inst.stopMotor();
        inst.components.inventoryitem.TryToSink();
      }),
    ],
    onenter: inst => {
      play(inst, 'hop');
      inst.setMotorVel(5, 0, 0);
    },
    events: [Event('animover', inst => inst.sg.goToState('idle'))],
  },
  {
    name: 'hit',
    tags: ['busy'],
    onenter: inst => {
      if (height(inst) > 1) {
        inst.sg.goToState('fall');
        return;
      }
      play(inst, 'hit');
      inst.stopMotor();
    },
    events: [
      Event('animover', inst => inst.sg.goToState(inst.components.burnable?.IsBurning() ? 'distress_pre' : 'flyaway')),
    ],
  },
  {
    name: 'fall',
    tags: ['busy', 'noelectrocute'],
    onenter: inst => {
      inst.stopMotor();
      play(inst, 'fall_loop', true);
      inst.DynamicShadow.Enable(false);
    },
    onupdate: inst => {
      if (height(inst) <= 0.2) {
        inst.stopMotor();
        inst.land();
        inst.DynamicShadow.Enable(true);
        inst.sg.goToState('stunned');
      }
    },
    onexit: inst => inst.DynamicShadow.Enable(true),
  },
  {
    name: 'trapped',
    tags: ['busy', 'noelectrocute'],
    onenter: inst => {
      inst.stopMotor();
      play(inst, 'stunned_loop', true);
      inst.sg.setTimeout(1);
    },
    ontimeout: inst => inst.sg.goToState('flyaway'),
  },
  {
    name: 'stunned',
    tags: ['busy'],
    onenter: inst => {
      inst.stopMotor();
      play(inst, 'stunned_loop', true);
      inst.sg.setTimeout(withVariance(inst, 6, 2));
      inst.components.inventoryitem.canbepickedup = true;
    },
    ontimeout: inst => inst.sg.goToState('flyaway'),
    onexit: inst => {
      inst.components.inventoryitem.canbepickedup = false;
    },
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

/** StateGraph("bird", states, events, "init", actionhandlers). EAT's lunar_eat is the lunar birds' state. */
export function BirdStateGraph(inst: BirdStateInst): SG {
  const sg = new StateGraphInstance(inst, states, []);
  sg.listenForEvent('gotosleep', inst => {
    if (!inst.components.health.IsDead()) {
      inst.sg.goToState(height(inst) > 1 ? 'fall' : inst.sg.hasStateTag('sleeping') ? 'sleeping' : 'sleep');
    }
  });
  // CommonHandlers.OnFreeze.
  sg.listenForEvent('freeze', inst => {
    if (!inst.components.health.IsDead()) {
      inst.sg.goToState('frozen');
    }
  });
  // CommonHandlers.OnDeath.
  sg.listenForEvent('death', (inst, data) => {
    if (!inst.sg.hasStateTag('dead')) {
      inst.sg.goToState('death', data);
    }
  });
  sg.listenForEvent('attacked', inst => {
    if (!inst.components.health.IsDead() && !inst.sg.hasStateTag('electrocute')) {
      inst.sg.goToState('hit');
    }
  });
  sg.listenForEvent('flyaway', inst => {
    if (!(inst.sg.hasStateTag('busy') || inst.components.health.IsDead())) {
      inst.sg.goToState('flyaway');
    }
  });
  sg.listenForEvent('onignite', inst => {
    if (!(inst.components.health.IsDead() || inst.sg.hasStateTag('electrocute'))) {
      inst.sg.goToState('distress_pre');
    }
  });
  sg.listenForEvent('trapped', inst => inst.sg.goToState('trapped'));
  sg.listenForEvent('stunbomb', inst => inst.sg.goToState('stunned'));
  // locomote is the bird_mutant_rift's.
  sg.goToState('init');
  return sg;
}
