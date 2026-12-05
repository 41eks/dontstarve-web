import { EventHandler, FRAMES, State, StateGraphInstance, TimeEvent } from './stategraph.ts';
import type { StateDefinition } from './stategraph.ts';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import type { SoundEmitter } from '../../prefab/src/soundEmitter';
import type { SoundEventPath } from '../../prefab/src/sound';
import type { BOAT_CONFIG } from '../../prefab/src/generated/boat.schema';

export type BoatStateName = 'place' | 'idle' | 'ready_to_snap' | 'snapping' | 'popping';
/** The clips SGboat plays, keys of the boat's clip table. */
export type BoatClip = keyof typeof BOAT_CONFIG.clips;

interface PlatformEntity {
  PushEvent(event: 'abandon_ship' | 'onpresink'): void;
}

/** What SGboat.lua reads from and writes to its inst. */
export interface BoatStateInst {
  /** AnimState:PlayAnimation; a non-looping clip pushes `animover` to the stategraph when it ends. */
  playAnimation(clip: BoatClip, loop?: boolean): void;
  readonly components: {
    readonly health: { IsDead(): boolean };
    readonly walkableplatform: {
      GetEntitiesOnPlatform(): Iterable<PlatformEntity>;
      GetPlayersOnPlatform(): Iterable<PlatformEntity>;
    };
  };
  /** SpawnPrefab(inst.boat_crackle) at the boat; the prefab decides what it can spawn. */
  SpawnCrackle(): void;
  readonly sounds: { readonly place: SoundEventPath; readonly creak?: SoundEventPath; readonly damage: SoundEventPath };
  readonly SoundEmitter: Pick<SoundEmitter, 'PlaySound' | 'PlaySoundWithParams'>;
  sinkloot(): void;
  postsinkfn?(): void;
  remove(): void;
}

type Graph = StateGraphInstance<BoatStateInst, BoatStateName>;
type Definition = StateDefinition<BoatStateInst, BoatStateName>;

/** The damage sound at `frame` with `intensity`. */
const damageAt = (frame: number, intensity: number) =>
  TimeEvent<BoatStateInst, BoatStateName>(frame * FRAMES, sg =>
    sg.context.SoundEmitter.PlaySoundWithParams(sg.context.sounds.damage, { intensity }),
  );
const creak = (sg: Graph) => {
  if (sg.context.sounds.creak) {
    sg.context.SoundEmitter.PlaySoundWithParams(sg.context.sounds.creak);
  }
};

/**
 * stategraphs/SGboat.lua. The platform's entities and players are those walkableplatform tracks, which is not ported,
 * so the events go to nobody.
 */
const states: Definition[] = [
  // Entered from the boat kit's ondeploy.
  State<BoatStateInst, BoatStateName>({
    name: 'place',
    onenter: sg => {
      sg.context.SoundEmitter.PlaySound(sg.context.sounds.place);
      sg.context.SoundEmitter.PlaySound('turnoftides/common/together/water/splash/large', null, 0.3);
      sg.context.playAnimation('place');
    },
    events: [
      EventHandler('animover', sg => {
        if (sg.context.components.health.IsDead()) {
          // NOTES(JBK): Boats can take damage during the building phase and we want to keep this to not have bullets
          // shatter on an indestructible boat.
          sg.goToState('ready_to_snap');
        } else {
          sg.goToState('idle');
        }
      }),
    ],
  }),
  State<BoatStateInst, BoatStateName>({
    name: 'idle',
    onenter: sg => sg.context.playAnimation('idle_full', true),
    events: [EventHandler('death', sg => sg.goToState('ready_to_snap'))],
  }),
  State<BoatStateInst, BoatStateName>({
    name: 'ready_to_snap',
    onenter: sg => {
      // Keep this in sync with InstantlyBreakBoat.
      for (const ent of sg.context.components.walkableplatform.GetEntitiesOnPlatform()) {
        ent.PushEvent('abandon_ship');
      }
      sg.setTimeout(0.75);
    },
    ontimeout: sg => sg.goToState('snapping'),
  }),
  State<BoatStateInst, BoatStateName>({
    name: 'snapping',
    onenter: sg => {
      sg.context.SpawnCrackle();
      sg.context.playAnimation('crack');
      sg.setTimeout(1);
      // Keep this in sync with InstantlyBreakBoat.
      for (const player of sg.context.components.walkableplatform.GetPlayersOnPlatform()) {
        player.PushEvent('onpresink');
      }
    },
    events: [EventHandler('animover', sg => sg.goToState('popping'))],
    timeline: [
      // The fountain_small_LP of a leaky boat is not played: hullhealth's leaks are not ported.
      TimeEvent(0 * FRAMES, creak),
      damageAt(2, 0.1),
      damageAt(17, 0.2),
      damageAt(32, 0.3),
      damageAt(39, 0.3),
      TimeEvent(39 * FRAMES, creak),
      damageAt(51, 0.4),
      damageAt(58, 0.4),
      damageAt(60, 0.5),
      damageAt(71, 0.5),
      damageAt(75, 0.6),
      damageAt(82, 0.6),
    ],
  }),
  State<BoatStateInst, BoatStateName>({
    name: 'popping',
    tags: ['popping'],
    onenter: sg => {
      // Keep this in sync with InstantlyBreakBoat.
      sg.context.sinkloot();
      sg.context.postsinkfn?.();
      sg.context.remove();
    },
  }),
];

/** stategraphs/SGboat.lua, initial state `idle`. */
export function BoatStateGraph(inst: BoatStateInst, scheduler: GameTimeScheduler): Graph {
  const sg = new StateGraphInstance(inst, states, [], scheduler);
  sg.goToState('idle');
  return sg;
}
