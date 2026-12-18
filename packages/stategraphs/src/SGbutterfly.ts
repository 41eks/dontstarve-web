import { type ButterflyEntity, BUTTERFLY_ANIMATION_LENGTHS } from '../../prefab/src/butterfly';
import { ActionHandler, EventHandler, FRAMES, State, StateGraphInstance, TimeEvent } from './stategraph.ts';
import type { StateActionHandler, StateDefinition } from './stategraph.ts';
import type { GameTimeScheduler } from '../../signals/src/gameTimeScheduler';

export type ButterflyStateName = 'moving' | 'death' | 'idle' | 'land' | 'land_idle' | 'pollinate' | 'takeoff';

// Frozen and electrocute states (commonstates.lua) need combat systems that are not ported.
function PlayAnimation(inst: ButterflyEntity, name: string, loop = false): void {
  if (loop) {
    inst.animation.start(name);
  } else {
    inst.animation.playOnce(name, () => {
      inst.animationOver = true;
    });
  }
}

function LandFlyingCreature(inst: ButterflyEntity): void {
  inst.removeTag('flying');
  inst.PushEvent('on_landed');
}

function RaiseFlyingCreature(inst: ButterflyEntity): void {
  inst.addTag('flying');
  inst.PushEvent('on_no_longer_landed');
}

const states: StateDefinition<ButterflyEntity, ButterflyStateName>[] = [
  State<ButterflyEntity, ButterflyStateName>({
    name: 'moving',
    tags: ['moving', 'canrotate'],
    onenter: inst => {
      inst.locomotor.WalkForward();
      PlayAnimation(inst, 'flight_cycle', true);
    },
  }),
  State<ButterflyEntity, ButterflyStateName>({
    name: 'death',
    tags: ['busy'],
    onenter: inst => {
      PlayAnimation(inst, 'death');
      inst.physics.Stop();
      // Not ported (Lua 57): no collider on a flying creature. RemovePhysicsColliders(inst)
      const items = inst.definition.generateLoot(() => inst.random());
      inst.dropLootItems?.(items, inst.getPosition().clone());
    },
    timeline: [TimeEvent(10 * FRAMES, LandFlyingCreature)],
  }),
  State<ButterflyEntity, ButterflyStateName>({
    name: 'idle',
    tags: ['idle'],
    onenter: inst => {
      inst.physics.Stop();
      if (inst.animation.currentAnimation !== 'idle_flight_loop') {
        PlayAnimation(inst, 'idle_flight_loop', true);
      }
      const length = BUTTERFLY_ANIMATION_LENGTHS.get(inst.animation.currentAnimation);
      if (length === undefined) {
        throw new Error(`butterfly_basic.zip has no animation ${inst.animation.currentAnimation}`);
      }
      inst.sg.setTimeout(length);
    },
    ontimeout: inst => {
      if (inst.sg.statemem.wantstomove) {
        inst.sg.goToState('moving');
      } else {
        inst.sg.goToState('idle');
      }
    },
  }),
  State<ButterflyEntity, ButterflyStateName>({
    name: 'land',
    tags: ['busy', 'landing'],
    onenter: inst => {
      inst.physics.Stop();
      PlayAnimation(inst, 'land');
      LandFlyingCreature(inst);
    },
    events: [
      EventHandler('animover', inst => {
        const action = inst.bufferedaction?.action;
        if (action === 'POLLINATE') {
          inst.sg.goToState('pollinate');
        } else if (action === 'GOHOME') {
          inst.remove();
        } else {
          inst.sg.goToState('land_idle');
        }
      }),
    ],
    onexit: RaiseFlyingCreature,
  }),
  State<ButterflyEntity, ButterflyStateName>({
    name: 'land_idle',
    tags: ['busy', 'landed'],
    onenter: inst => {
      PlayAnimation(inst, 'idle', true);
      LandFlyingCreature(inst);
    },
    onexit: RaiseFlyingCreature,
  }),
  State<ButterflyEntity, ButterflyStateName>({
    name: 'pollinate',
    tags: ['busy', 'landed'],
    onenter: inst => {
      PlayAnimation(inst, 'idle', true);
      inst.PerformBufferedAction();
      // GetRandomWithVariance(3, 1)
      inst.sg.setTimeout(3 + (inst.random() * 2 - 1));
      LandFlyingCreature(inst);
    },
    ontimeout: inst => inst.sg.goToState('takeoff'),
    onexit: RaiseFlyingCreature,
  }),
  State<ButterflyEntity, ButterflyStateName>({
    name: 'takeoff',
    tags: ['busy'],
    onenter: inst => {
      inst.physics.Stop();
      PlayAnimation(inst, 'take_off');
    },
    events: [EventHandler('animover', inst => inst.sg.goToState('idle'))],
  }),
];

const actionHandlers: StateActionHandler<ButterflyEntity, ButterflyStateName>[] = [
  ActionHandler('GOHOME', 'land'),
  ActionHandler('POLLINATE', inst => (inst.sg.hasStateTag('landed') ? 'pollinate' : 'land')),
];

/** stategraphs/SGbutterfly.lua, initial state `takeoff`. */
export class ButterflyStateGraph extends StateGraphInstance<ButterflyEntity, ButterflyStateName> {
  constructor(inst: ButterflyEntity, scheduler: GameTimeScheduler, initialState: ButterflyStateName = 'takeoff') {
    super(inst, states, actionHandlers, scheduler);
    this.listenForEvent('locomote', inst => {
      if (!inst.sg.hasStateTag('busy')) {
        const isMoving = inst.sg.hasStateTag('moving');
        const wantsToMove = inst.locomotor.WantsToMoveForward();
        if (isMoving !== wantsToMove) {
          if (wantsToMove) {
            inst.sg.statemem.wantstomove = true;
          } else {
            inst.sg.goToState('idle');
          }
        }
      }
    });
    this.listenForEvent('death', inst => inst.sg.goToState('death'));
    this.goToState(initialState);
  }
}
