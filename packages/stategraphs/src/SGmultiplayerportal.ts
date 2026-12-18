import { type StateGraphOwner, EventHandler, FRAMES, State, StateGraphInstance, TimeEvent } from './stategraph.ts';
import type { StateDefinition } from './stategraph.ts';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import type { SoundEmitter } from '../../prefab/src/soundEmitter';
import type { SoundEventPath } from '../../prefab/src/sound';

export type MultiplayerPortalStateName = 'idle' | 'funnyidle' | 'spawn_pre' | 'spawn_loop' | 'spawn_pst';
/** The multiplayer_portal.lua `inst.sounds` keys the ported states play. */
export type MultiplayerPortalSound =
  | 'idle_loop'
  | 'jacob'
  | 'blink'
  | 'vines'
  | 'spawning_loop'
  | 'armswing'
  | 'shake'
  | 'open';

/** The multiplayer_portal.lua inst fields and methods SGmultiplayerportal.lua reads. */
export interface MultiplayerPortalStateInst extends StateGraphOwner {
  /** sg.mem.nofunny: set by the construction portal only. */
  readonly nofunny?: boolean;
  /** The local PlayAnimation: the portal and its `inst.fx`; a main clip's end pushes `animover` to the stategraph. */
  playAnimation(name: string): void;
  /** inst.sounds: the portal's sound paths; a key it leaves nil plays nothing. */
  readonly sounds: Readonly<Partial<Record<MultiplayerPortalSound, SoundEventPath>>>;
  readonly SoundEmitter: Pick<SoundEmitter, 'PlaySound' | 'PlayingSound' | 'KillSound'>;
}

/** The local PlaySound: `inst.sounds[sound]`, unless it is nil or the named slot `id` is still playing. */
function PlaySound(inst: MultiplayerPortalStateInst, sound: MultiplayerPortalSound, id?: string): void {
  const path = inst.sounds[sound];
  if (path !== undefined && (id === undefined || !inst.SoundEmitter.PlayingSound(id))) {
    inst.SoundEmitter.PlaySound(path, id);
  }
}

type Graph = StateGraphInstance<MultiplayerPortalStateInst, MultiplayerPortalStateName>;
const state = State<MultiplayerPortalStateInst, MultiplayerPortalStateName>;
const at = (frames: number, fn: (inst: Graph['inst']) => void) =>
  TimeEvent<MultiplayerPortalStateInst, MultiplayerPortalStateName>(frames * FRAMES, fn);
const on = EventHandler<MultiplayerPortalStateInst, MultiplayerPortalStateName>;

// The construction states (placeconstruction, constructed, constructionphase2-4) belong to the unported construction portal.
const states: StateDefinition<MultiplayerPortalStateInst, MultiplayerPortalStateName>[] = [
  state({
    name: 'idle',
    tags: ['idle'],
    onenter: inst => {
      inst.playAnimation('idle_loop');
      PlaySound(inst, 'jacob');
      PlaySound(inst, 'idle_loop', 'portalidle');
    },
    events: [on('animover', inst => inst.sg.goToState(!inst.nofunny && Math.random() < 0.3 ? 'funnyidle' : 'idle'))],
    timeline: [
      at(1, inst => PlaySound(inst, 'blink')),
      at(9, inst => PlaySound(inst, 'vines')),
      at(18, inst => PlaySound(inst, 'vines')),
      at(30, inst => PlaySound(inst, 'jacob')),
    ],
  }),
  state({
    name: 'funnyidle',
    tags: ['idle', 'canrotate'],
    onenter: inst => {
      inst.playAnimation('idle_eyescratch');
      PlaySound(inst, 'jacob');
    },
    events: [on('animover', inst => inst.sg.goToState('idle'))],
    timeline: [at(1, inst => PlaySound(inst, 'blink')), at(30, inst => PlaySound(inst, 'jacob'))],
  }),
  state({
    name: 'spawn_pre',
    tags: ['idle', 'open'],
    onenter: inst => {
      // AnimateWhilePaused(update_while_paused): the port has no paused simulation to animate through.
      inst.playAnimation('pre_fx');
      inst.SoundEmitter.KillSound('portalidle');
      PlaySound(inst, 'spawning_loop', 'portalactivate');
      PlaySound(inst, 'armswing');
      PlaySound(inst, 'shake');
    },
    events: [
      on('animover', inst => {
        inst.sg.statemem.keepactivatesound = true;
        inst.sg.goToState('spawn_loop');
      }),
    ],
    timeline: [at(11, inst => PlaySound(inst, 'blink'))],
    onexit: inst => {
      if (!inst.sg.statemem.keepactivatesound) {
        inst.SoundEmitter.KillSound('portalactivate');
      }
    },
  }),
  state({
    name: 'spawn_loop',
    tags: ['busy', 'open'],
    onenter: inst => {
      inst.playAnimation('fx');
      PlaySound(inst, 'idle_loop', 'portalidle');
    },
    events: [on('animover', inst => inst.sg.goToState('spawn_pst'))],
    timeline: [at(55, inst => PlaySound(inst, 'open'))],
    onexit: inst => inst.SoundEmitter.KillSound('portalactivate'),
  }),
  state({
    name: 'spawn_pst',
    tags: ['busy'],
    onenter: inst => inst.playAnimation('pst_fx'),
    events: [
      on('animover', inst => {
        PlaySound(inst, 'blink');
        inst.sg.goToState('idle');
      }),
    ],
    timeline: [at(12, inst => inst.sg.removeStateTag('busy')), at(22, inst => PlaySound(inst, 'armswing'))],
  }),
];

/** stategraphs/SGmultiplayerportal.lua, initial state `idle`. */
export function createMultiplayerPortalStateGraph(
  inst: MultiplayerPortalStateInst,
  scheduler: GameTimeScheduler,
): Graph {
  const sg = new StateGraphInstance(inst, states, [], scheduler);
  sg.goToState('idle');
  return sg;
}
