import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { Vector3 } from 'three';
import type { Combat, CombatInst } from '../../componets/src/combat';
import type { EventData } from '../../componets/src/entityEvents';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import type { PhysicsState } from '../../componets/src/physicsState';
import type { SoundEventPath } from '../../prefab/src/sound';
import { RemovePhysicsColliders } from '../../prefab/src/standardcomponents';
import {
  ActionHandler,
  EventHandler,
  FRAMES,
  State,
  StateGraphInstance,
  TimeEvent,
  type StateDefinition,
} from './stategraph';

/**
 * stategraphs/SGshadowcreature.lua with commonstates.lua's AddWalkStates and OnLocomote(false, true). Not ported (Lua
 * 8-12, 27 and 278-310): canteleport, the teleport_to_sea event and its state, which swap a terrorbeak for an
 * oceanhorror; the world has no ocean, so the brain never pushes the event and no creature follows its target to sea.
 */
export type ShadowCreatureStateName =
  | 'idle'
  | 'attack'
  | 'hit'
  | 'taunt'
  | 'appear'
  | 'death'
  | 'disappear'
  | 'action'
  | 'walk_start'
  | 'walk'
  | 'walk_stop';

/** inst.sounds: MakeShadowCreature's table, keyed as the states play them. */
export type ShadowCreatureSounds = Readonly<
  Record<'attack' | 'attack_grunt' | 'death' | 'idle' | 'taunt' | 'appear' | 'disappear', SoundEventPath>
>;

/** The shadow creature as its stategraph reads and drives it. */
export interface ShadowCreatureStateInst {
  readonly components: {
    readonly health: { IsDead(): boolean };
    readonly combat: Pick<Combat, 'target' | 'StartAttack' | 'DoAttack' | 'DropTarget' | 'HasTarget'>;
    readonly locomotor: {
      StopMoving(): void;
      WalkForward(): void;
      WantsToMoveForward(): boolean;
    };
    readonly lootdropper: { DropLoot(pt: Vector3): void };
  };
  readonly AnimState: {
    PlayAnimation(name: string, loop?: boolean): void;
    PushAnimation(name: string, loop?: boolean): void;
    IsCurrentAnimation(name: string): boolean;
    GetCurrentAnimationLength(): number;
    AnimDone(): boolean;
  };
  readonly SoundEmitter: { PlaySound(path: SoundEventPath, name?: string): void; KillSound(name: string): void };
  readonly sounds: ShadowCreatureSounds;
  readonly physics: PhysicsState;
  /** shadowcreature.lua keeptargetfn, called from the graph instead of the combat component. */
  ShouldKeepTarget?(target: CombatInst): boolean;
  /** shadowcreaturespawner's despawn request. */
  wantstodespawn?: boolean;
  /** retargetfn reads it once: the attack state's legacy forced retarget. */
  forceretarget?: boolean;
  persists: boolean;
  addTag(tag: string): void;
  removeTag(tag: string): void;
  getPosition(): Vector3;
  setPosition(x: number, y: number, z: number): void;
  ListenForEvent(name: 'attacked', fn: () => void): () => void;
  DoTaskInTime(time: number, fn: () => void): unknown;
  PerformBufferedAction(): unknown;
  Hide(): void;
  remove(): void;
  /** TheWorld.Map:IsPassableAtPoint, for the hit state's teleport. */
  IsPassableAtPoint(point: Vector3): boolean;
  /** math.random(). */
  random(): number;
}

interface ShadowCreatureSpec {
  mem: {
    /** sg.mem: PlayExtendedSound's playing sounds and their last id, and the forced despawn. */
    soundcache: Map<number, true>;
    soundid: number;
    forcedespawn: boolean;
    /** sg.statemem. */
    target: CombatInst | undefined;
    attackreflected: boolean;
    readytoremove: boolean;
  };
  data: { attack: CombatInst | undefined };
  action: import('./bufferedaction').BufferedAction;
}
export type ShadowCreatureStateGraph = StateGraphInstance<
  ShadowCreatureStateInst,
  ShadowCreatureStateName,
  ShadowCreatureSpec
>;
type SG = ShadowCreatureStateGraph;
type StateDef = StateDefinition<ShadowCreatureStateInst, ShadowCreatureStateName, ShadowCreatureSpec>;
const Event = <E extends string>(name: E, fn: (sg: SG, data: EventData<E>) => void) =>
  EventHandler<ShadowCreatureStateInst, ShadowCreatureStateName, E, ShadowCreatureSpec>(name, fn);

/** Lua 43-49. */
function FinishExtendedSound(sg: SG, soundid: number): void {
  const inst = sg.context;
  inst.SoundEmitter.KillSound(`sound_${soundid}`);
  sg.mem.soundcache?.delete(soundid);
  if (sg.statemem.readytoremove && sg.mem.soundcache?.size === 0) {
    inst.remove();
  }
}

/** Lua 51-61. */
function PlayExtendedSound(sg: SG, soundname: keyof ShadowCreatureSounds): void {
  const inst = sg.context;
  if (sg.mem.soundcache === undefined) {
    sg.mem.soundcache = new Map();
    sg.mem.soundid = 0;
  } else {
    sg.mem.soundid = (sg.mem.soundid ?? 0) + 1;
  }
  const soundid = sg.mem.soundid!;
  sg.mem.soundcache.set(soundid, true);
  inst.SoundEmitter.PlaySound(inst.sounds[soundname], `sound_${soundid}`);
  inst.DoTaskInTime(5, () => FinishExtendedSound(sg, soundid));
}

/** Lua 63-70. */
function OnAnimOverRemoveAfterSounds(sg: SG): void {
  const inst = sg.context;
  if (sg.mem.soundcache === undefined || sg.mem.soundcache.size === 0) {
    inst.remove();
  } else {
    inst.Hide();
    sg.statemem.readytoremove = true;
  }
}

/** Lua 72-80. */
function TryDropTarget(sg: SG): boolean {
  const inst = sg.context;
  if (inst.ShouldKeepTarget) {
    // nightmarecreatures don't drop target
    const target = inst.components.combat.target;
    if (target !== undefined && !inst.ShouldKeepTarget(target)) {
      inst.components.combat.DropTarget();
      return true;
    }
  }
  return false;
}

/** Lua 82-87. */
function TryDespawn(sg: SG): boolean {
  const inst = sg.context;
  if (sg.mem.forcedespawn || (inst.wantstodespawn && !inst.components.combat.HasTarget())) {
    sg.goToState('disappear');
    return true;
  }
  return false;
}

/** commonstates.lua idleonanimover / walkonanimover: only once the queue is done. */
const onAnimDone = (state: ShadowCreatureStateName) => (sg: SG) => {
  if (sg.context.AnimState.AnimDone()) {
    sg.goToState(state);
  }
};

const states: StateDef[] = [
  {
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: sg => {
      const inst = sg.context;
      const dropped = TryDropTarget(sg);
      if (TryDespawn(sg)) {
        return;
      } else if (dropped) {
        sg.goToState('taunt');
        return;
      }
      inst.components.locomotor.StopMoving();
      if (!inst.AnimState.IsCurrentAnimation('idle_loop')) {
        inst.AnimState.PlayAnimation('idle_loop', true);
      }
      sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
    },
    ontimeout: sg => sg.goToState('idle'),
  },
  State<ShadowCreatureStateInst, ShadowCreatureStateName, ShadowCreatureSpec, 'attack'>({
    name: 'attack',
    tags: ['attack', 'busy'],
    onenter: (sg, target) => {
      const inst = sg.context;
      sg.statemem.target = target;
      inst.physics.Stop();
      inst.components.combat.StartAttack();
      inst.AnimState.PlayAnimation('atk_pre');
      inst.AnimState.PushAnimation('atk', false);
      PlayExtendedSound(sg, 'attack_grunt');
    },
    timeline: [
      TimeEvent(14 * FRAMES, sg => PlayExtendedSound(sg, 'attack')),
      TimeEvent(16 * FRAMES, sg => {
        const inst = sg.context;
        // The stategraph event handler is delayed, so it won't be accurate for detecting attacks due to damage
        // reflection
        const stop = inst.ListenForEvent('attacked', () => {
          sg.statemem.attackreflected = true;
        });
        inst.components.combat.DoAttack(sg.statemem.target);
        stop();
      }),
      TimeEvent(17 * FRAMES, sg => {
        if (sg.statemem.attackreflected && !sg.context.components.health.IsDead()) {
          sg.goToState('hit');
        }
      }),
    ],
    events: [
      Event('animqueueover', sg => {
        if (sg.context.random() < 0.333) {
          TryDropTarget(sg);
          // V2C: try to keep legacy behaviour; it used SetTarget(nil) here, which would always result in a retarget
          sg.context.forceretarget = true;
          sg.goToState('taunt');
        } else {
          sg.goToState('idle');
        }
      }),
    ],
  }),
  {
    name: 'hit',
    tags: ['busy', 'hit'],
    onenter: sg => {
      sg.context.physics.Stop();
      sg.context.AnimState.PlayAnimation('disappear');
    },
    events: [
      Event('animover', sg => {
        const inst = sg.context;
        const { x: x0, z: z0 } = inst.getPosition();
        for (let k = 1; k <= 4; k++) {
          // # of attempts
          const x = x0 + dstUnitsToWorld(inst.random() * 20 - 10);
          const z = z0 + dstUnitsToWorld(inst.random() * 20 - 10);
          const point = inst.getPosition().set(x, 0, z);
          if (inst.IsPassableAtPoint(point)) {
            inst.setPosition(x, 0, z);
            inst.physics.Teleport();
            break;
          }
        }
        sg.goToState('appear');
      }),
    ],
  },
  {
    name: 'taunt',
    tags: ['busy'],
    onenter: sg => {
      sg.context.physics.Stop();
      sg.context.AnimState.PlayAnimation('taunt');
      PlayExtendedSound(sg, 'taunt');
    },
    events: [Event('animover', sg => sg.goToState('idle'))],
  },
  {
    name: 'appear',
    tags: ['busy'],
    onenter: sg => {
      TryDropTarget(sg);
      sg.context.AnimState.PlayAnimation('appear');
      sg.context.physics.Stop();
      PlayExtendedSound(sg, 'appear');
    },
    events: [Event('animover', sg => sg.goToState('idle'))],
  },
  {
    name: 'death',
    tags: ['busy'],
    onenter: sg => {
      const inst = sg.context;
      PlayExtendedSound(sg, 'death');
      inst.AnimState.PlayAnimation('disappear');
      inst.physics.Stop();
      RemovePhysicsColliders(inst);
      inst.components.lootdropper.DropLoot(inst.getPosition());
      inst.addTag('NOCLICK');
      inst.persists = false;
    },
    events: [Event('animover', OnAnimOverRemoveAfterSounds)],
    onexit: sg => sg.context.removeTag('NOCLICK'),
  },
  {
    name: 'disappear',
    tags: ['busy', 'noattack'],
    onenter: sg => {
      const inst = sg.context;
      PlayExtendedSound(sg, 'death');
      inst.AnimState.PlayAnimation('disappear');
      inst.physics.Stop();
      inst.addTag('NOCLICK');
      inst.persists = false;
    },
    events: [Event('animover', OnAnimOverRemoveAfterSounds)],
    onexit: sg => sg.context.removeTag('NOCLICK'),
  },
  {
    name: 'action',
    onenter: sg => {
      sg.context.physics.Stop();
      sg.context.PerformBufferedAction();
    },
    events: [Event('animover', sg => sg.goToState('idle'))],
  },
  // CommonStates.AddWalkStates(states, { walktimeline = ... })
  {
    name: 'walk_start',
    tags: ['moving', 'canrotate'],
    onenter: sg => {
      sg.context.components.locomotor.WalkForward();
      sg.context.AnimState.PlayAnimation('walk_pre');
    },
    events: [Event('animover', onAnimDone('walk'))],
  },
  {
    name: 'walk',
    tags: ['moving', 'canrotate'],
    onenter: sg => {
      const inst = sg.context;
      inst.components.locomotor.WalkForward();
      inst.AnimState.PlayAnimation('walk_loop', true);
      sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
    },
    timeline: [
      TimeEvent(0, sg => {
        const dropped = TryDropTarget(sg);
        if (TryDespawn(sg)) {
          return;
        } else if (dropped) {
          sg.goToState('taunt');
        }
      }),
    ],
    ontimeout: sg => sg.goToState('walk'),
  },
  {
    name: 'walk_stop',
    tags: ['canrotate'],
    onenter: sg => {
      sg.context.components.locomotor.StopMoving();
      sg.context.AnimState.PlayAnimation('walk_pst');
    },
    events: [Event('animqueueover', onAnimDone('idle'))],
  },
];

/** StateGraph("shadowcreature", states, events, "appear", actionhandlers). */
export function ShadowCreatureStateGraph(
  inst: ShadowCreatureStateInst,
  scheduler: GameTimeScheduler,
): ShadowCreatureStateGraph {
  const sg = new StateGraphInstance(
    inst,
    states,
    [ActionHandler<ShadowCreatureStateInst, ShadowCreatureStateName, ShadowCreatureSpec>('GOHOME', 'action')],
    scheduler,
  );
  sg.listenForEvent('attacked', () => {
    if (!(sg.hasAnyStateTag('attack', 'hit', 'noattack') || inst.components.health.IsDead())) {
      sg.goToState('hit');
    }
  });
  sg.listenForEvent('death', () => sg.goToState('death'));
  sg.listenForEvent('doattack', data => {
    if (!(sg.hasStateTag('busy') || inst.components.health.IsDead())) {
      sg.goToState('attack', data.target);
    }
  });
  sg.listenForEvent('dispelsanityshadowcreature', () => {
    if (sg.stateName !== 'disappear') {
      inst.wantstodespawn = true; // Setting flags in case of metatable watchers.
      sg.mem.forcedespawn = true; // Setting flags in case of metatable watchers.
      sg.goToState('disappear');
    }
  });
  // CommonHandlers.OnLocomote(false, true): no state is tagged running, and can_run is false, so only the walk
  // states are entered.
  sg.listenForEvent('locomote', () => {
    const is_moving = sg.hasStateTag('moving');
    const is_idling = sg.hasStateTag('idle');
    const should_move = inst.components.locomotor.WantsToMoveForward();
    if (is_moving && !should_move) {
      sg.goToState('walk_stop');
    } else if (is_idling && should_move) {
      sg.goToState('walk_start');
    }
  });
  sg.goToState('appear');
  return sg;
}
