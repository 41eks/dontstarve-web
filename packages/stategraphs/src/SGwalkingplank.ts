import { State, StateGraphInstance } from './stategraph.ts';
import type { StateDefinition } from './stategraph.ts';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import type { BOAT_CONFIG } from '../../prefab/src/generated/boat.schema';

export type WalkingPlankStateName = 'retracted';
/** The clips SGwalkingplank plays, keys of the plank's clip table. */
export type WalkingPlankClip = keyof typeof BOAT_CONFIG.plank.clips;

/** What SGwalkingplank.lua reads from and writes to its inst. */
export interface WalkingPlankStateInst {
  playAnimation(clip: WalkingPlankClip, loop?: boolean): void;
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
    onenter: sg => {
      // PlayAnimation("plank_idle") without a loop: the engine's default plays it once.
      sg.context.playAnimation('plank_idle', false);
      sg.context.removeTag('plank_extended');
      sg.context.addTag('interactable');
    },
  }),
];

/** stategraphs/SGwalkingplank.lua, initial state `retracted`. */
export function WalkingPlankStateGraph(inst: WalkingPlankStateInst, scheduler: GameTimeScheduler): Graph {
  const sg = new StateGraphInstance(inst, states, [], scheduler);
  sg.goToState('retracted');
  return sg;
}
