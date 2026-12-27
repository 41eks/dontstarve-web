import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { Vector3 } from 'three';
import type { Combat, CombatInst } from '../../componets/src/combat';
import type { EventData } from '../../componets/src/entityEvents';
import type { PhysicsState } from '../../componets/src/physicsState';
import type { SoundEventPath } from '../../prefab/src/sound';
import { RemovePhysicsColliders } from '../../prefab/src/standardcomponents';
import {
  type StateGraphOwner,
  ActionHandler,
  EventHandler,
  FRAMES,
  State,
  StateGraphInstance,
  TimeEvent,
  type StateDefinition,
} from './stategraph';

/**
 * stategraphs/SGshadowcreature.lua with commonstates.lua's AddWalkStates and OnLocomote(false, true).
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
  | 'teleport_to_sea'
  | 'walk_start'
  | 'walk'
  | 'walk_stop';

/** inst.sounds: MakeShadowCreature's table, keyed as the states play them. */
export type ShadowCreatureSounds = Readonly<
  Record<'attack' | 'attack_grunt' | 'death' | 'idle' | 'taunt' | 'appear' | 'disappear', SoundEventPath>
>;

/** The shadow creature as its stategraph reads and drives it. */
export interface ShadowCreatureStateInst extends StateGraphOwner {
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
  /** SpawnPrefab of an fx at a point; only a creature that follows its target to sea teleports. */
  SpawnFx?(prefab: 'shadow_teleport_out', point: Vector3): void;
  /** shadowcreature.lua gives it to the terrorbeak of a world with an ocean. */
  ExchangeWithOceanTerror?(): void;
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
const Event = <E extends string>(name: E, fn: (inst: SG['inst'], data: EventData<E>) => void) =>
  EventHandler<ShadowCreatureStateInst, ShadowCreatureStateName, E, ShadowCreatureSpec>(name, fn);

/** Lua 8-12. */
function canteleport(inst: SG['inst']): boolean {
  return !(
    inst.sg.hasStateTag('attack') ||
    inst.sg.hasStateTag('hit') ||
    inst.sg.hasStateTag('teleporting') ||
    inst.sg.hasStateTag('noattack') ||
    inst.components.health.IsDead()
  );
}

/** Lua 43-49. */
function FinishExtendedSound(inst: SG['inst'], soundid: number): void {
  inst.SoundEmitter.KillSound(`sound_${soundid}`);
  inst.sg.mem.soundcache?.delete(soundid);
  if (inst.sg.statemem.readytoremove && inst.sg.mem.soundcache?.size === 0) {
    inst.remove();
  }
}

/** Lua 51-61. */
function PlayExtendedSound(inst: SG['inst'], soundname: keyof ShadowCreatureSounds): void {
  if (inst.sg.mem.soundcache === undefined) {
    inst.sg.mem.soundcache = new Map();
    inst.sg.mem.soundid = 0;
  } else {
    inst.sg.mem.soundid = (inst.sg.mem.soundid ?? 0) + 1;
  }
  const soundid = inst.sg.mem.soundid!;
  inst.sg.mem.soundcache.set(soundid, true);
  inst.SoundEmitter.PlaySound(inst.sounds[soundname], `sound_${soundid}`);
  inst.DoTaskInTime(5, () => FinishExtendedSound(inst, soundid));
}

/** Lua 63-70. */
function OnAnimOverRemoveAfterSounds(inst: SG['inst']): void {
  if (inst.sg.mem.soundcache === undefined || inst.sg.mem.soundcache.size === 0) {
    inst.remove();
  } else {
    inst.Hide();
    inst.sg.statemem.readytoremove = true;
  }
}

/** Lua 72-80. */
function TryDropTarget(inst: SG['inst']): boolean {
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
function TryDespawn(inst: SG['inst']): boolean {
  if (inst.sg.mem.forcedespawn || (inst.wantstodespawn && !inst.components.combat.HasTarget())) {
    inst.sg.goToState('disappear');
    return true;
  }
  return false;
}

/** commonstates.lua idleonanimover / walkonanimover: only once the queue is done. */
const onAnimDone = (state: ShadowCreatureStateName) => (inst: SG['inst']) => {
  if (inst.AnimState.AnimDone()) {
    inst.sg.goToState(state);
  }
};

const states: StateDef[] = [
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
        inst.AnimState.PlayAnimation('idle_loop', true);
      }
      inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
    },
    ontimeout: inst => inst.sg.goToState('idle'),
  },
  State<ShadowCreatureStateInst, ShadowCreatureStateName, ShadowCreatureSpec, 'attack'>({
    name: 'attack',
    tags: ['attack', 'busy'],
    onenter: (inst, target) => {
      inst.sg.statemem.target = target;
      inst.physics.Stop();
      inst.components.combat.StartAttack();
      inst.AnimState.PlayAnimation('atk_pre');
      inst.AnimState.PushAnimation('atk', false);
      PlayExtendedSound(inst, 'attack_grunt');
    },
    timeline: [
      TimeEvent(14 * FRAMES, inst => PlayExtendedSound(inst, 'attack')),
      TimeEvent(16 * FRAMES, inst => {
        // The stategraph event handler is delayed, so it won't be accurate for detecting attacks due to damage
        // reflection
        const stop = inst.ListenForEvent('attacked', () => {
          inst.sg.statemem.attackreflected = true;
        });
        inst.components.combat.DoAttack(inst.sg.statemem.target);
        stop();
      }),
      TimeEvent(17 * FRAMES, inst => {
        if (inst.sg.statemem.attackreflected && !inst.components.health.IsDead()) {
          inst.sg.goToState('hit');
        }
      }),
    ],
    events: [
      Event('animqueueover', inst => {
        if (inst.random() < 0.333) {
          TryDropTarget(inst);
          // V2C: try to keep legacy behaviour; it used SetTarget(nil) here, which would always result in a retarget
          inst.forceretarget = true;
          inst.sg.goToState('taunt');
        } else {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
  {
    name: 'hit',
    tags: ['busy', 'hit'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation('disappear');
    },
    events: [
      Event('animover', inst => {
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
        inst.sg.goToState('appear');
      }),
    ],
  },
  {
    name: 'taunt',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      inst.AnimState.PlayAnimation('taunt');
      PlayExtendedSound(inst, 'taunt');
    },
    events: [Event('animover', inst => inst.sg.goToState('idle'))],
  },
  {
    name: 'appear',
    tags: ['busy'],
    onenter: inst => {
      TryDropTarget(inst);
      inst.AnimState.PlayAnimation('appear');
      inst.physics.Stop();
      PlayExtendedSound(inst, 'appear');
    },
    events: [Event('animover', inst => inst.sg.goToState('idle'))],
  },
  {
    name: 'death',
    tags: ['busy'],
    onenter: inst => {
      PlayExtendedSound(inst, 'death');
      inst.AnimState.PlayAnimation('disappear');
      inst.physics.Stop();
      RemovePhysicsColliders(inst);
      inst.components.lootdropper.DropLoot(inst.getPosition());
      inst.addTag('NOCLICK');
      inst.persists = false;
    },
    events: [Event('animover', OnAnimOverRemoveAfterSounds)],
    onexit: inst => inst.removeTag('NOCLICK'),
  },
  {
    name: 'disappear',
    tags: ['busy', 'noattack'],
    onenter: inst => {
      PlayExtendedSound(inst, 'death');
      inst.AnimState.PlayAnimation('disappear');
      inst.physics.Stop();
      inst.addTag('NOCLICK');
      inst.persists = false;
    },
    events: [Event('animover', OnAnimOverRemoveAfterSounds)],
    onexit: inst => inst.removeTag('NOCLICK'),
  },
  {
    name: 'action',
    onenter: inst => {
      inst.physics.Stop();
      inst.PerformBufferedAction();
    },
    events: [Event('animover', inst => inst.sg.goToState('idle'))],
  },
  {
    name: 'teleport_to_sea',
    tags: ['busy', 'noattack', 'teleporting'],
    onenter: inst => {
      inst.SpawnFx!('shadow_teleport_out', inst.getPosition());

      inst.physics.Stop();
      inst.AnimState.PlayAnimation('taunt', false);
      inst.AnimState.PushAnimation('disappear', false);
    },
    timeline: [TimeEvent(40 * FRAMES, inst => inst.SpawnFx!('shadow_teleport_out', inst.getPosition()))],
    events: [
      Event('animqueueover', inst => {
        inst.ExchangeWithOceanTerror!();
        inst.remove();
      }),
    ],
  },
  // CommonStates.AddWalkStates(states, { walktimeline = ... })
  {
    name: 'walk_start',
    tags: ['moving', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.WalkForward();
      inst.AnimState.PlayAnimation('walk_pre');
    },
    events: [Event('animover', onAnimDone('walk'))],
  },
  {
    name: 'walk',
    tags: ['moving', 'canrotate'],
    onenter: inst => {
      inst.components.locomotor.WalkForward();
      inst.AnimState.PlayAnimation('walk_loop', true);
      inst.sg.setTimeout(inst.AnimState.GetCurrentAnimationLength());
    },
    timeline: [
      TimeEvent(0, inst => {
        const dropped = TryDropTarget(inst);
        if (TryDespawn(inst)) {
          return;
        } else if (dropped) {
          inst.sg.goToState('taunt');
        }
      }),
    ],
    ontimeout: inst => inst.sg.goToState('walk'),
  },
  {
    name: 'walk_stop',
    tags: ['canrotate'],
    onenter: inst => {
      inst.components.locomotor.StopMoving();
      inst.AnimState.PlayAnimation('walk_pst');
    },
    events: [Event('animqueueover', onAnimDone('idle'))],
  },
];

/** StateGraph("shadowcreature", states, events, "appear", actionhandlers). */
export function ShadowCreatureStateGraph(inst: ShadowCreatureStateInst): ShadowCreatureStateGraph {
  const sg = new StateGraphInstance(inst, states, [
    ActionHandler<ShadowCreatureStateInst, ShadowCreatureStateName, ShadowCreatureSpec>('GOHOME', 'action'),
  ]);
  sg.listenForEvent('attacked', inst => {
    if (!(inst.sg.hasAnyStateTag('attack', 'hit', 'noattack') || inst.components.health.IsDead())) {
      inst.sg.goToState('hit');
    }
  });
  sg.listenForEvent('death', inst => inst.sg.goToState('death'));
  sg.listenForEvent('doattack', (inst, data) => {
    if (!(inst.sg.hasStateTag('busy') || inst.components.health.IsDead())) {
      inst.sg.goToState('attack', data.target);
    }
  });
  sg.listenForEvent('teleport_to_sea', inst => {
    if (canteleport(inst)) {
      inst.sg.goToState('teleport_to_sea');
    }
  });
  sg.listenForEvent('dispelsanityshadowcreature', inst => {
    if (inst.sg.stateName !== 'disappear') {
      inst.wantstodespawn = true; // Setting flags in case of metatable watchers.
      inst.sg.mem.forcedespawn = true; // Setting flags in case of metatable watchers.
      inst.sg.goToState('disappear');
    }
  });
  // CommonHandlers.OnLocomote(false, true): no state is tagged running, and can_run is false, so only the walk
  // states are entered.
  sg.listenForEvent('locomote', inst => {
    const is_moving = inst.sg.hasStateTag('moving');
    const is_idling = inst.sg.hasStateTag('idle');
    const should_move = inst.components.locomotor.WantsToMoveForward();
    if (is_moving && !should_move) {
      inst.sg.goToState('walk_stop');
    } else if (is_idling && should_move) {
      inst.sg.goToState('walk_start');
    }
  });
  sg.goToState('appear');
  return sg;
}
