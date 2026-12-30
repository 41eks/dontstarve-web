import { TheWorld } from '../../prefab/src/TheWorld';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { Vector3 } from 'three';
import { isValidInst, type CombatInst } from '../../componets/src/combat';
import type { EventData } from '../../componets/src/entityEvents';
import { RUINSNIGHTMARE_CONFIG as CONFIG } from '../../prefab/src/generated/ruinsnightmare.schema';
import type { NightmareCreatureInstance } from '../../prefab/src/nightmarecreature';
import type { SoundEventPath } from '../../prefab/src/sound';
import { RemovePhysicsColliders } from '../../prefab/src/standardcomponents';
import { CommonHandlers, CommonStates } from './commonstates';
import {
  ActionHandler,
  EventHandler,
  FRAMES,
  State,
  StateGraphInstance,
  TimeEvent,
  type StateDefinition,
} from './stategraph';

/** stategraphs/SGruinsnightmare.lua, whose graph is named "shadowcreature" too. */
export type RuinsNightmareStateName =
  | 'idle'
  | 'attack'
  | 'hit'
  | 'horn_attack'
  | 'taunt'
  | 'appear'
  | 'death'
  | 'disappear'
  | 'action'
  | 'walk_start'
  | 'walk'
  | 'walk_stop';
type Name = RuinsNightmareStateName;

/** The graph's statemem and mem fields, and the data its states are entered with. */
interface RuinsNightmareSpec {
  mem: {
    // sg.mem: PlayExtendedSound's playing sounds and their last id, and the forced despawn.
    soundcache: Set<number>;
    soundid: number;
    forcedespawn: boolean;
    // sg.statemem
    was_moving: boolean;
    target: CombatInst | undefined;
    dash: boolean;
    attackreflected: boolean;
    readytoremove: boolean;
  };
  data: { attack: CombatInst | undefined; horn_attack: CombatInst | undefined; hit: CombatInst | undefined };
  action: import('./bufferedaction').BufferedAction;
}
/** The creature with this graph as its inst.sg. */
export interface Inst extends NightmareCreatureInstance {
  sg: RuinsNightmareStateGraph;
}
export type RuinsNightmareStateGraph = StateGraphInstance<Inst, Name, RuinsNightmareSpec>;
type SGInst = RuinsNightmareStateGraph['inst'];
type Callback = (inst: SGInst) => void;
type Clip = keyof typeof CONFIG.clips;

const FrameEvent = (frame: number, fn: Callback) => TimeEvent<Inst, Name, RuinsNightmareSpec>(frame * FRAMES, fn);
const Event = <E extends string>(name: E, fn: (inst: SGInst, data: EventData<E>) => void) =>
  EventHandler<Inst, Name, E, RuinsNightmareSpec>(name, fn);
const PlayAnimation = (inst: SGInst, clip: Clip, loop?: boolean): void => inst.AnimState.PlayAnimation(clip, loop);

/** The creature3 sounds the states name. */
type SoundName = 'attack' | 'attack_grunt' | 'taunt' | 'appear' | 'die' | 'death';

/**
 * Lua 57: "dontstarve/sanity/creature3/"..soundname. dontstarve.fev has no creature3/death, so the source's `disappear`
 * is silent; the extended sound is still kept for its five seconds.
 */
const soundPath = (soundname: SoundName): SoundEventPath | undefined =>
  soundname === 'death' ? undefined : `dontstarve/sanity/creature3/${soundname}`;

/** Lua 43-50. */
function FinishExtendedSound(inst: SGInst, soundid: number): void {
  inst.SoundEmitter.KillSound(`sound_${soundid}`);
  inst.sg.mem.soundcache?.delete(soundid);

  if (inst.sg.statemem.readytoremove && inst.sg.mem.soundcache?.size === 0) {
    inst.remove();
  }
}

/** Lua 52-65. */
function PlayExtendedSound(inst: SGInst, soundname: SoundName): void {
  const { mem } = inst.sg;
  if (mem.soundcache === undefined) {
    mem.soundcache = new Set<number>();
    mem.soundid = 0;
  } else {
    mem.soundid = mem.soundid! + 1;
  }
  const soundid = mem.soundid;

  mem.soundcache.add(soundid);

  const path = soundPath(soundname);
  if (path !== undefined) {
    inst.SoundEmitter.PlaySound(path, `sound_${soundid}`);
  }

  inst.DoTaskInTime(5, () => FinishExtendedSound(inst, soundid));
}

/** Lua 67-74. */
function OnAnimOverRemoveAfterSounds(inst: SGInst): void {
  if (inst.sg.mem.soundcache === undefined || inst.sg.mem.soundcache.size === 0) {
    inst.remove();
  } else {
    inst.Hide();
    inst.sg.statemem.readytoremove = true;
  }
}

/** Lua 76-89. */
function TryDropTarget(inst: SGInst): boolean {
  // Nightmarecreatures don't drop target naturally.
  if (inst.ShouldKeepTarget === undefined) {
    return false;
  }

  const { target } = inst.components.combat;

  if (target !== undefined && !inst.ShouldKeepTarget(target)) {
    inst.components.combat.DropTarget();

    return true;
  }
  return false;
}

/** Lua 91-97. */
function TryDespawn(inst: SGInst): boolean {
  if (inst.sg.mem.forcedespawn || (inst.wantstodespawn && !inst.components.combat.HasTarget())) {
    inst.sg.goToState('disappear');

    return true;
  }
  return false;
}

/** Lua 99-114. */
function TryReappearingTeleport(inst: SGInst): void {
  const { x: x0, z: z0 } = inst.getPosition();

  for (let k = 1; k <= 12; k++) {
    const mult = Math.random() > 0.5 ? -1 : 1;

    const x = x0 + dstUnitsToWorld((10 - k + Math.random() * 5) * mult);
    const z = z0 + dstUnitsToWorld((10 - k + Math.random() * 5) * mult);

    const point: Vector3 = inst.getPosition().clone().set(x, 0, z);
    if (TheWorld.Map.IsPassableAtPoint(point.x, point.y, point.z)) {
      inst.setPosition(x, 0, z);
      inst.physics.Teleport();

      return;
    }
  }
}

/** Lua 118-124. */
function SpawnDoubleHornAttack(inst: SGInst, target: CombatInst): void {
  const left = inst.SpawnHornAttack!();
  const right = inst.SpawnHornAttack!();

  left.SetUp(left, inst, target, undefined);
  right.SetUp(right, inst, target, left);
}

// Lua 128-136
const idle_on_animover_handler = [Event('animover', inst => inst.sg.goToState('idle'))];
const remove_after_sounds_on_animover_handler = [Event('animover', OnAnimOverRemoveAfterSounds)];

/** Lua 140-142. */
function SetEightFaced(inst: Inst): void {
  inst.SetEightFaced();
}

/** Lua 144-146. */
function SetFourFaced(inst: Inst): void {
  inst.SetFourFaced();
}

/** Lua 150-152. */
const WasMovingFrameEventWrap = (time: number, fn: Callback) =>
  FrameEvent(time + 4, inst => {
    if (inst.sg.statemem.was_moving) {
      fn(inst);
    }
  });

/** Lua 154-156. */
const WasMovingAndDashFrameEventWrap = (time: number, fn: Callback) =>
  FrameEvent(time + 4, inst => {
    if (inst.sg.statemem.was_moving && inst.sg.statemem.dash) {
      fn(inst);
    }
  });

/** Lua 158-160. */
const WasNotMovingFrameEventWrap = (time: number, fn: Callback) =>
  FrameEvent(time, inst => {
    if (!inst.sg.statemem.was_moving) {
      fn(inst);
    }
  });

/** Lua 162-164. */
const WasNotMovingAndDashFrameEventWrap = (time: number, fn: Callback) =>
  FrameEvent(time, inst => {
    if (!inst.sg.statemem.was_moving && inst.sg.statemem.dash) {
      fn(inst);
    }
  });

/** Lua 221-227 and 245-251: the hit, whose reflected damage `attacked` reports at once. */
const DoAttack: Callback = inst => {
  // The stategraph event handler is delayed, so it won't be
  // accurate for detecting attacks due to damage reflection
  const stop = inst.ListenForEvent('attacked', () => {
    inst.sg.statemem.attackreflected = true;
  });
  inst.components.combat.DoAttack(inst.sg.statemem.target);
  stop();
};
/** Lua 228-232 and 252-256. */
const HitIfReflected: Callback = inst => {
  if (inst.sg.statemem.attackreflected && !inst.components.health.IsDead()) {
    inst.sg.goToState('hit', undefined);
  }
};
const Dash =
  (speed: number): Callback =>
  inst =>
    inst.physics.SetMotorVelOverride(dstUnitsToWorld(speed), 0, 0);
const EndDash: Callback = inst => {
  inst.physics.ClearMotorVelOverride();
  inst.physics.Stop();
};

const states: StateDefinition<Inst, Name, RuinsNightmareSpec>[] = [
  // Lua 168-196
  {
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: inst => {
      const dropped = TryDropTarget(inst);

      if (TryDespawn(inst)) {
        return;
      } else if (dropped) {
        inst.sg.goToState('taunt');

        return;
      }

      inst.components.locomotor.StopMoving();

      if (!inst.AnimState.IsCurrentAnimation('idle_loop')) {
        PlayAnimation(inst, 'idle_loop', true);
      }

      inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
    },
    ontimeout: inst => inst.sg.goToState('idle'),
  },
  // Lua 198-280
  State<Inst, Name, RuinsNightmareSpec, 'attack'>({
    name: 'attack',
    tags: ['attack', 'busy'],
    onenter: (inst, target) => {
      inst.sg.statemem.was_moving = inst.sg.lasttags?.has('moving') ?? false;
      inst.sg.statemem.target = target;

      inst.physics.Stop();
      inst.components.combat.StartAttack();

      PlayAnimation(inst, inst.sg.statemem.was_moving ? 'atk_walk_pre' : 'atk_pre');
      inst.AnimState.PushAnimation('atk' satisfies Clip, false);

      PlayExtendedSound(inst, 'attack_grunt');

      inst.sg.statemem.dash = inst.components.planarentity !== undefined;
    },
    timeline: [
      // NOTES: from idle.
      WasNotMovingFrameEventWrap(14, inst => PlayExtendedSound(inst, 'attack')),
      WasNotMovingFrameEventWrap(16, DoAttack),
      // Lua 228: a plain FrameEvent, so an attack from walking runs it too, before its own hit at frame 20.
      FrameEvent(17, HitIfReflected),

      WasNotMovingAndDashFrameEventWrap(9, Dash(10)),
      WasNotMovingAndDashFrameEventWrap(10, Dash(20)),
      WasNotMovingAndDashFrameEventWrap(17, Dash(10)),
      WasNotMovingAndDashFrameEventWrap(18, Dash(5)),
      WasNotMovingAndDashFrameEventWrap(19, Dash(2.5)),
      WasNotMovingAndDashFrameEventWrap(20, Dash(1.25)),
      WasNotMovingAndDashFrameEventWrap(21, Dash(0.67)),
      WasNotMovingAndDashFrameEventWrap(22, EndDash),

      WasMovingFrameEventWrap(14, inst => PlayExtendedSound(inst, 'attack')),
      WasMovingFrameEventWrap(16, DoAttack),
      WasMovingFrameEventWrap(17, HitIfReflected),

      WasMovingAndDashFrameEventWrap(9, Dash(10)),
      WasMovingAndDashFrameEventWrap(10, Dash(20)),
      WasMovingAndDashFrameEventWrap(17, Dash(10)),
      WasMovingAndDashFrameEventWrap(18, Dash(5)),
      WasMovingAndDashFrameEventWrap(19, Dash(2.5)),
      WasMovingAndDashFrameEventWrap(20, Dash(1.25)),
      WasMovingAndDashFrameEventWrap(21, Dash(0.67)),
      WasMovingAndDashFrameEventWrap(22, EndDash),
    ],
    events: [
      Event('animqueueover', inst => {
        if (Math.random() < 0.333) {
          TryDropTarget(inst);
          inst.forceretarget = true;
          inst.sg.goToState('taunt');
        } else {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
  // Lua 282-299
  {
    name: 'hit',
    tags: ['busy', 'hit'],
    onenter: inst => {
      inst.physics.Stop();
      PlayAnimation(inst, 'disappear');
    },
    events: [
      Event('animover', inst => {
        TryReappearingTeleport(inst);

        inst.sg.goToState('appear');
      }),
    ],
  },
  // Lua 301-325
  State<Inst, Name, RuinsNightmareSpec, 'horn_attack'>({
    name: 'horn_attack',
    tags: ['busy', 'hit'],
    onenter: (inst, target) => {
      inst.physics.Stop();
      PlayAnimation(inst, 'disappear');

      inst.sg.statemem.target = target;
    },
    events: [
      Event('animover', inst => {
        TryReappearingTeleport(inst);

        const { target } = inst.sg.statemem;
        if (target !== undefined && isValidInst(target) && !inst.components.health.IsDead()) {
          SpawnDoubleHornAttack(inst, target);
        }

        inst.Hide();
        inst.sg.addStateTag('invisible');
      }),
    ],
  }),
  // Lua 327-339
  {
    name: 'taunt',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      PlayAnimation(inst, 'taunt');

      PlayExtendedSound(inst, 'taunt');
    },
    events: idle_on_animover_handler,
  },
  // Lua 341-355
  {
    name: 'appear',
    tags: ['busy'],
    onenter: inst => {
      TryDropTarget(inst);

      PlayAnimation(inst, 'appear');
      inst.physics.Stop();

      PlayExtendedSound(inst, 'appear');
    },
    events: idle_on_animover_handler,
  },
  // Lua 357-379
  {
    name: 'death',
    tags: ['busy'],
    onenter: inst => {
      RemovePhysicsColliders(inst);
      inst.components.lootdropper.DropLoot(inst.getPosition());

      PlayAnimation(inst, 'disappear');
      inst.physics.Stop();

      PlayExtendedSound(inst, 'die');

      inst.addTag('NOCLICK');
      inst.persists = false;
    },
    events: remove_after_sounds_on_animover_handler,
    onexit: inst => inst.removeTag('NOCLICK'),
  },
  // Lua 381-398
  {
    name: 'disappear',
    tags: ['busy', 'noattack'],
    onenter: inst => {
      PlayExtendedSound(inst, 'death');
      PlayAnimation(inst, 'disappear');
      inst.physics.Stop();
      inst.addTag('NOCLICK');
      inst.persists = false;
    },
    events: remove_after_sounds_on_animover_handler,
    onexit: inst => inst.removeTag('NOCLICK'),
  },
  // Lua 400-409
  {
    name: 'action',
    onenter: inst => {
      inst.physics.Stop();
      inst.PerformBufferedAction();
    },
    events: idle_on_animover_handler,
  },
];

// Lua 412-440
CommonStates.AddWalkStates(
  states,
  {
    walktimeline: [
      FrameEvent(0, inst => {
        const dropped = TryDropTarget(inst);

        if (TryDespawn(inst)) {
          return;
        } else if (dropped) {
          inst.sg.goToState('taunt');
        }
      }),
    ],
  },
  undefined, // anims
  undefined, // softstop
  undefined, // delaystart
  {
    startonenter: SetEightFaced,
    startonexit: SetFourFaced,
    walkonenter: SetEightFaced,
    walkonexit: SetFourFaced,
    endonenter: SetEightFaced,
    endonexit: SetFourFaced,
  },
);

/** StateGraph("shadowcreature", states, events, "appear", actionhandlers), Lua 442. */
export function RuinsNightmareStateGraph(inst: NightmareCreatureInstance): RuinsNightmareStateGraph {
  const sg = new StateGraphInstance<Inst, Name, RuinsNightmareSpec>(inst as Inst, states, [
    // Lua 3-6
    ActionHandler<Inst, Name, RuinsNightmareSpec>('GOHOME', 'action'),
  ]);
  // Lua 10-35
  sg.listenForEvent('attacked', (inst, data) => {
    if (!(inst.sg.hasAnyStateTag('attack', 'hit', 'noattack') || inst.components.health.IsDead())) {
      inst.sg.goToState(Math.random() <= CONFIG.combat.hornAttackChance ? 'horn_attack' : 'hit', data.attacker);
    }
  });
  sg.listenForEvent('doattack', (inst, data) => {
    if (!(inst.sg.hasStateTag('busy') || inst.components.health.IsDead())) {
      inst.sg.goToState('attack', data.target);
    }
  });
  sg.listenForEvent('reappear', inst => {
    if (inst.sg.hasStateTag('invisible') && !inst.components.health.IsDead()) {
      inst.Show();
      inst.sg.goToState('appear');
    }
  });
  const locomote = CommonHandlers.OnLocomote<Inst, Name, RuinsNightmareSpec>(false, true);
  sg.listenForEvent(locomote.name, locomote.fn);
  // CommonHandlers.OnDeath, for a graph without the dead state tag or corpse states.
  sg.listenForEvent('death', inst => inst.sg.goToState('death'));
  sg.goToState('appear');
  return sg;
}
