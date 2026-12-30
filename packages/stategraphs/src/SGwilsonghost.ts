import { dstUnitsToWorld } from '../../animation/src/units';
import {
  ActionHandler as DefineActionHandler,
  EventHandler,
  FRAMES,
  State as DefineState,
  TimeEvent,
} from './stategraph.ts';
import type { StateActionHandler } from './stategraph.ts';
import type {
  WilsonAnimationClip,
  WilsonState,
  WilsonStateInst,
  WilsonStateName,
  WilsonStateSpec,
} from './SGwilson.ts';
import { SpawnPrefab } from '../../prefab/src/SpawnPrefab';

const State = <N extends WilsonStateName>(definition: WilsonState<N>) => DefineState(definition);
/** SpawnPrefab("pocketwatch_portal_exit_fx") at (x, 4, z), above who comes out of it. */
export function SpawnPortalExitFx(inst: WilsonStateInst): void {
  const { x, z } = inst.position;
  SpawnPrefab('pocketwatch_portal_exit_fx', inst.position.clone())?.setPosition(x, dstUnitsToWorld(4), z);
}

/** ghost.zip's clips are selected by name from the `ghost` bank. */
const ghostClip = (name: string, loop = false): WilsonAnimationClip => ({
  key: 'ghost',
  name,
  ...(loop ? { loop } : {}),
});
const GHOST_HOWL = 'dontstarve/ghost/ghost_howl';

/** SGwilsonghost idle/run: `if not inst.AnimState:IsCurrentAnimation("idle") then PlayAnimation("idle", true)`. */
function playGhostIdle(inst: WilsonStateInst): void {
  const current = inst.sg.currentClip;
  if (current?.key !== 'ghost' || current.name !== 'idle') {
    inst.sg.playClips([ghostClip('idle', true)]);
  }
}
const GHOST_HAUNT = 'dontstarve/ghost/ghost_haunt';

/** SGwilsonghost.lua actionhandlers: HAUNT, JUMPIN and REMOTERESURRECT (migrate and climb need their actions). */
export const ghostActionHandlers: StateActionHandler<WilsonStateInst, WilsonStateName, WilsonStateSpec>[] = [
  DefineActionHandler<WilsonStateInst, WilsonStateName, WilsonStateSpec>('HAUNT', 'haunt_pre'),
  DefineActionHandler<WilsonStateInst, WilsonStateName, WilsonStateSpec>('JUMPIN', 'jumpin_pre'),
  DefineActionHandler<WilsonStateInst, WilsonStateName, WilsonStateSpec>('REMOTERESURRECT', 'remoteresurrect'),
];

/**
 * SGwilsonghost.lua: the ghost's idle, run, appear, remoteresurrect, start_rewindtime_revive, haunt_pre, haunt, hit and jumpin states. The
 * dissipate, talk, migrate and climb states and the other actions are not ported, so every other buffered
 * action is refused. `walk` is the browser's slower movement request and plays the same idle loop.
 */
export const ghostStates: WilsonState[] = [
  State({
    name: 'idle',
    tags: ['idle', 'canrotate'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.clearBufferedAction();
      playGhostIdle(inst);
      // The movement the browser requested during the state before it resumes, as the living idle does.
      const movement = inst.sg.requestedMovement;
      if (movement === 'walk' || movement === 'run') {
        inst.sg.goToState(movement);
      }
    },
  }),
  ...(['walk', 'run'] as const).map(name =>
    State({
      name,
      tags: ['moving', 'running', 'canrotate', 'autopredict'],
      // `if not inst.AnimState:IsCurrentAnimation("idle") then PlayAnimation("idle", true)`
      onenter: inst => playGhostIdle(inst),
    }),
  ),
  State({
    // A freshly dead player appears with a howl; a ghost loaded from a save (`loading_ghost`) goes straight to idle.
    name: 'appear',
    tags: ['nopredict'],
    onenter: inst => {
      if (inst.sg.loadingGhost) {
        inst.sg.goToState('idle');
        return;
      }
      inst.sg.playClips([ghostClip('appear')]);
      inst.SoundEmitter.PlaySound(GHOST_HOWL);
    },
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
  State({
    // Lua 156-203
    name: 'remoteresurrect',
    tags: ['doing', 'busy'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.playClips([ghostClip('dissipate')]);
      inst.SoundEmitter.PlaySound(GHOST_HAUNT);
      inst.ScreenFade?.(false, 2);
      inst.sg.statemem.faded = true;
      inst.sg.setTimeout(2);
    },
    timeline: [TimeEvent(10 * FRAMES, inst => inst.EnableGhostLight?.(false))],
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.Hide();
          inst.EnableGhostLight?.(false);
        }
      }),
    ],
    ontimeout: inst => {
      if (inst.sg.performBufferedAction()) {
        inst.sg.statemem.isresurrecting = true;
      } else {
        inst.sg.goToState('haunt');
      }
    },
    onexit: inst => {
      // Cancelled
      if (inst.sg.statemem.faded) {
        inst.ScreenFade?.(true, 0.5);
      }
      inst.Show();
      inst.EnableGhostLight?.(true);
    },
  }),
  State({
    // Lua 328-360
    name: 'start_rewindtime_revive',
    tags: ['busy', 'pausepredict'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.clearBufferedAction();
      inst.EnableGhostLight?.(false);
      inst.sg.playClips([ghostClip('dissipate')]);
      inst.SoundEmitter.PlaySound(GHOST_HOWL);
      inst.ScreenFade?.(false, 2);
      inst.sg.statemem.faded = true;
    },
    onexit: inst => {
      // This is cleared in DoMoveToRezPosition.
      if (inst.sg.statemem.faded) {
        inst.ScreenFade?.(true, 0.5);
      }
    },
  }),
  State({
    name: 'haunt_pre',
    tags: ['doing', 'busy'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.playClips([ghostClip('dissipate')]);
      inst.SoundEmitter.PlaySound(GHOST_HAUNT);
    },
    timeline: [
      TimeEvent(15 * FRAMES, inst => {
        inst.sg.performBufferedAction();
      }),
    ],
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('haunt');
        }
      }),
    ],
  }),
  State({
    name: 'haunt',
    tags: ['doing', 'busy', 'nopredict'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.playClips([ghostClip('appear')]);
    },
    events: [
      // Hidden if resurrecting.
      EventHandler('animover', inst => {
        if (inst.sg.animationDone && inst.IsVisible()) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
  State({
    name: 'jumpin_pre',
    tags: ['doing', 'busy', 'canrotate'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.playClips([ghostClip('dissipate')]);
      inst.SoundEmitter.PlaySound(GHOST_HAUNT);
    },
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          if (inst.sg.getBufferedAction()) {
            inst.sg.performBufferedAction();
          } else {
            inst.sg.goToState('idle');
          }
        }
      }),
    ],
  }),
  State({
    name: 'jumpin',
    tags: ['doing', 'busy', 'canrotate'],
    onenter: (inst, data) => {
      inst.locomotor?.stop();
      inst.sg.statemem.target = data.teleporter;
      inst.sg.statemem.teleportarrivestate = 'jumpout';
      inst.sg.statemem.target?.PushEvent('starttravelsound', inst);
      if (inst.sg.statemem.target?.components.teleporter?.Activate(inst)) {
        inst.sg.statemem.isteleporting = true;
        inst.controllerEnabled = false;
        inst.Hide();
      } else {
        inst.sg.goToState('jumpout');
      }
    },
    onexit: inst => {
      if (inst.sg.statemem.isteleporting) {
        inst.controllerEnabled = true;
        inst.Show();
      }
    },
  }),
  State({
    name: 'jumpout',
    tags: ['doing', 'busy', 'canrotate', 'nopredict'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.playClips([ghostClip('appear')]);
    },
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
  State({
    // SGwilsonghost.lua 550-572
    name: 'pocketwatch_portal_land',
    tags: ['doing', 'busy', 'canrotate', 'nopredict'],
    onenter: inst => {
      inst.locomotor?.stop();
      inst.sg.playClips([ghostClip('appear')]);
      SpawnPortalExitFx(inst);
    },
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
  State({
    name: 'hit',
    tags: ['busy', 'pausepredict'],
    onenter: inst => {
      inst.SoundEmitter.PlaySound(GHOST_HOWL);
      inst.sg.playClips([ghostClip('hit')]);
      inst.sg.clearBufferedAction();
      inst.locomotor?.stop();
    },
    timeline: [
      TimeEvent(3 * FRAMES, inst => {
        inst.sg.removeStateTag('busy');
        inst.sg.removeStateTag('pausepredict');
      }),
    ],
    events: [
      EventHandler('animover', inst => {
        if (inst.sg.animationDone) {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
];
