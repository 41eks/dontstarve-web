import { type StateGraphOwner, State, StateGraphInstance } from './stategraph.ts';
import type { StateDefinition } from './stategraph.ts';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { BOAT_CONFIG } from '../../prefab/src/generated/boat.schema';
import type { InstanceAnimState } from '../../prefab/src/instanceAnimState';

export type WalkingPlankStateName = 'retracted';
/** What SGwalkingplank.lua reads from and writes to its inst. */
export interface WalkingPlankStateInst extends StateGraphOwner {
  readonly AnimState: InstanceAnimState;
  addTag(tag: string): void;
  removeTag(tag: string): void;
}

type Graph = StateGraphInstance<WalkingPlankStateInst, WalkingPlankStateName>;

/**
 * stategraphs/SGwalkingplank.lua's `retracted`, its initial state. The others (extending, extended, retracting,
 * mounted, abandon_ship) are entered from the walkingplank component's Extend / Retract / Mount events, which are not
 * ported.
 */
const states: StateDefinition<WalkingPlankStateInst, WalkingPlankStateName>[] = [
  State<WalkingPlankStateInst, WalkingPlankStateName>({
    name: 'retracted',
    onenter: inst => {
      // PlayAnimation("plank_idle") without a loop: the engine's default plays it once.
      inst.AnimState.PlayAnimation(BOAT_CONFIG.plank.clips.plank_idle.name, false);
      inst.removeTag('plank_extended');
      inst.addTag('interactable');
    },
  }),
];

/** stategraphs/SGwalkingplank.lua, initial state `retracted`. */
export function WalkingPlankStateGraph(inst: WalkingPlankStateInst, scheduler: GameTimeScheduler): Graph {
  const sg = new StateGraphInstance(inst, states, [], scheduler);
  sg.goToState('retracted');
  return sg;
}
