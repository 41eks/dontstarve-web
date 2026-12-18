import { type StateGraphOwner, EventHandler, FRAMES, State, StateGraphInstance, TimeEvent } from './stategraph.ts';
import type { StateDefinition } from './stategraph.ts';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import type { SoundEmitter } from '../../prefab/src/soundEmitter';
import type { SoundEventPath } from '../../prefab/src/sound';
import { BOAT_CONFIG } from '../../prefab/src/generated/boat.schema';
import type { InstanceAnimState } from '../../prefab/src/instanceAnimState';

export type BoatStateName = 'place' | 'idle' | 'ready_to_snap' | 'snapping' | 'popping';
const { clips } = BOAT_CONFIG;

interface PlatformEntity {
  PushEvent(event: 'abandon_ship' | 'onpresink'): void;
}

/** What SGboat.lua reads from and writes to its inst. */
export interface BoatStateInst extends StateGraphOwner {
  readonly AnimState: InstanceAnimState;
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
  TimeEvent<BoatStateInst, BoatStateName>(frame * FRAMES, inst =>
    inst.SoundEmitter.PlaySoundWithParams(inst.sounds.damage, { intensity }),
  );
const creak = (inst: Graph['inst']) => {
  if (inst.sounds.creak) {
    inst.SoundEmitter.PlaySoundWithParams(inst.sounds.creak);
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
    onenter: inst => {
      inst.SoundEmitter.PlaySound(inst.sounds.place);
      inst.SoundEmitter.PlaySound('turnoftides/common/together/water/splash/large', null, 0.3);
      inst.AnimState.PlayAnimation(clips.place.name);
    },
    events: [
      EventHandler('animover', inst => {
        if (inst.components.health.IsDead()) {
          // NOTES(JBK): Boats can take damage during the building phase and we want to keep this to not have bullets
          // shatter on an indestructible boat.
          inst.sg.goToState('ready_to_snap');
        } else {
          inst.sg.goToState('idle');
        }
      }),
    ],
  }),
  State<BoatStateInst, BoatStateName>({
    name: 'idle',
    onenter: inst => inst.AnimState.PlayAnimation(clips.idle_full.name, true),
    events: [EventHandler('death', inst => inst.sg.goToState('ready_to_snap'))],
  }),
  State<BoatStateInst, BoatStateName>({
    name: 'ready_to_snap',
    onenter: inst => {
      // Keep this in sync with InstantlyBreakBoat.
      for (const ent of inst.components.walkableplatform.GetEntitiesOnPlatform()) {
        ent.PushEvent('abandon_ship');
      }
      inst.sg.setTimeout(0.75);
    },
    ontimeout: inst => inst.sg.goToState('snapping'),
  }),
  State<BoatStateInst, BoatStateName>({
    name: 'snapping',
    onenter: inst => {
      inst.SpawnCrackle();
      inst.AnimState.PlayAnimation(clips.crack.name);
      inst.sg.setTimeout(1);
      // Keep this in sync with InstantlyBreakBoat.
      for (const player of inst.components.walkableplatform.GetPlayersOnPlatform()) {
        player.PushEvent('onpresink');
      }
    },
    events: [EventHandler('animover', inst => inst.sg.goToState('popping'))],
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
    onenter: inst => {
      // Keep this in sync with InstantlyBreakBoat.
      inst.sinkloot();
      inst.postsinkfn?.();
      inst.remove();
    },
  }),
];

/** stategraphs/SGboat.lua, initial state `idle`. */
export function BoatStateGraph(inst: BoatStateInst, scheduler: GameTimeScheduler): Graph {
  const sg = new StateGraphInstance(inst, states, [], scheduler);
  sg.goToState('idle');
  return sg;
}
