import type { Combat } from '../../componets/src/combat';
import { SHADOWTENTACLE_CONFIG as CONFIG } from '../../prefab/src/generated/shadowtentacle.schema';
import type { InstanceAnimState } from '../../prefab/src/instanceAnimState';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { RemovePhysicsColliders } from '../../prefab/src/standardcomponents';
import { CommonStates, type CommonStatesInst } from './commonstates';
import {
  EventHandler,
  FRAMES,
  State,
  StateGraphInstance,
  TimeEvent,
  type DefaultStateGraphSpec,
  type StateDefinition,
  type StateEvent,
} from './stategraph';

/** What the graph reads of shadowtentacle.lua's inst. */
type Inst = PrefabInstance &
  CommonStatesInst & {
    readonly components: { combat: Combat };
    readonly AnimState: InstanceAnimState;
    readonly sg: ShadowtentacleStateGraph;
    /** The bat's wielder, who takes the aggro of what the tentacle hits. */
    owner?: PrefabInstance;
  };
/** The states that the file names, with those that CommonStates.AddFrozenStates adds. */
export type ShadowtentacleStateName =
  | 'idle'
  | 'taunt'
  | 'attack_pre'
  | 'attack_post'
  | 'attack'
  | 'death'
  | 'frozen'
  | 'thaw';
type Name = ShadowtentacleStateName;
export type ShadowtentacleStateGraph = StateGraphInstance<Inst, Name>;
const { clips } = CONFIG;

/** Lua 13-25. */
function DoAttack(inst: Inst): void {
  // Lua 14: the target before the blow, which may drop it.
  const target = inst.components.combat.target;
  // Lua 15
  inst.components.combat.DoAttack();
  // Lua 16-20
  if (
    inst.owner !== undefined &&
    target !== undefined &&
    target.components.combat !== undefined &&
    target.components.combat.TargetIs(inst) &&
    target.components.combat.CanTarget(inst.owner)
  ) {
    // Lua 21-23: forward aggro back to the owner
    target.components.combat.SetTarget(inst.owner);
  }
}

/** Lua 3-11: `local events`. */
const events: StateEvent<Inst, Name>[] = [
  // Lua 5
  EventHandler<Inst, Name>('death', inst => {
    inst.sg.goToState('death');
  }),
  // Lua 6-10
  EventHandler<Inst, Name, 'newcombattarget'>('newcombattarget', (inst, data) => {
    // Lua 7
    if (inst.sg.hasStateTag('idle') && data.target) {
      // Lua 8
      inst.sg.goToState('taunt');
    }
  }),
];

/** Lua 27-120: `local states`. */
const states: StateDefinition<Inst, Name>[] = [
  // Lua 29-35
  State<Inst, Name>({
    name: 'idle',
    tags: ['idle', 'invisible'],
    onenter: inst => {
      // Lua 33
      inst.AnimState.PushAnimation(clips.idle.name, true);
    },
  }),
  // Lua 37-60
  State<Inst, Name>({
    name: 'taunt',
    tags: ['taunting'],
    onenter: inst => {
      // Lua 41-42
      inst.AnimState.PlayAnimation(clips.breach_pre.name);
      inst.AnimState.PushAnimation(clips.breach_loop.name, true);
    },
    onupdate: inst => {
      // Lua 46-47
      if (inst.sg.timeInState > 0.75 && inst.components.combat.TryAttack()) {
        inst.sg.goToState('attack_pre');
      }
    },
    events: [
      // Lua 54-58
      EventHandler<Inst, Name>('animover', inst => {
        if (inst.components.combat.target === undefined) {
          inst.sg.goToState('attack_post');
        }
      }),
    ],
  }),
  // Lua 62-73
  State<Inst, Name>({
    name: 'attack_pre',
    tags: ['attack'],
    onenter: inst => {
      // Lua 66-67
      inst.components.combat.StartAttack();
      inst.AnimState.PlayAnimation(clips.atk_pre.name);
    },
    events: [
      // Lua 71
      EventHandler<Inst, Name>('animover', inst => {
        inst.sg.goToState('attack');
      }),
    ],
  }),
  // Lua 75-96
  State<Inst, Name>({
    name: 'attack',
    tags: ['attack'],
    onenter: inst => {
      // Lua 79-80
      inst.AnimState.PlayAnimation(clips.atk_loop.name);
      inst.AnimState.PushAnimation(clips.atk_idle.name, false);
    },
    timeline: [
      // Lua 85-86
      TimeEvent<Inst, Name>(7 * FRAMES, DoAttack),
      TimeEvent<Inst, Name>(17 * FRAMES, DoAttack),
      // Lua 87
      TimeEvent<Inst, Name>(18 * FRAMES, inst => {
        inst.sg.removeStateTag('attack');
      }),
    ],
    events: [
      // Lua 92-94
      EventHandler<Inst, Name>('animqueueover', inst => {
        inst.sg.goToState('attack_post');
      }),
    ],
  }),
  // Lua 98-107
  State<Inst, Name>({
    name: 'attack_post',
    onenter: inst => {
      // Lua 101
      inst.AnimState.PlayAnimation(clips.atk_pst.name);
    },
    events: [
      // Lua 105
      EventHandler<Inst, Name>('animover', inst => {
        inst.remove();
      }),
    ],
  }),
  // Lua 110-118
  State<Inst, Name>({
    name: 'death',
    tags: ['busy'],
    onenter: inst => {
      // Lua 115-116
      inst.AnimState.PlayAnimation(clips.death.name);
      RemovePhysicsColliders(inst);
    },
  }),
];

// Lua 121. `local events` has no "freeze" handler, so only a GoToState by name enters them.
CommonStates.AddFrozenStates<Inst, Name, DefaultStateGraphSpec>(states);

/** Lua 123: StateGraph("shadowtentacle", states, events, "idle"). */
export function ShadowtentacleStateGraph(inst: Inst): ShadowtentacleStateGraph {
  const sg = new StateGraphInstance<Inst, Name>(inst, states, []);
  for (const event of events) {
    sg.listenForEvent(event.name, event.fn);
  }
  sg.goToState('idle');
  return sg;
}
