import { definePrefabIds } from './prefabRegistration';
import { SpriteState } from '@dontstarve-web/display';
import type { GetWatchWorldContent } from '@dontstarve-web/signals';
import { PlayerProx } from '../../componets/src/playerprox';
import { Inspectable } from '../../componets/src/dragonflySignatures';
import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { animationLengths } from './animationTimings';
import { WormholeStateGraph, type WormholeStateInst } from '../../stategraphs/src/SGwormhole';
import { addComponent } from './components';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import type { SoundEmitter } from './soundEmitter';
import { TILE_SIZE, WORLD_SCALE } from './tile';
import { Teleporter, type TeleporterTraveller } from '../../componets/src/teleporter';
import type { EventData } from '../../componets/src/entityEvents';

export const WORMHOLE_ID = 'wormhole' as const;
// prefabskins.lua order; wormhole_init_fn swaps the build, retaining the base bank.
export const WORMHOLE_SKINS = [
  'wormhole_claw',
  'wormhole_fantasy',
  'wormhole_gothic',
  'wormhole_lureplant',
  'wormhole_spider',
  'wormhole_worm',
] as const;
/** playerprox:SetDist(4, 5). */
export const WORMHOLE_ENTER_DISTANCE = 4 * (TILE_SIZE / 4);
export const WORMHOLE_EXIT_DISTANCE = 5 * (TILE_SIZE / 4);

/** TUNING.SANITY_MED, which a player loses on jumping in. */
const SANITY_MED = 15;
/** constants.lua WORMHOLETYPE.WORM, the travel sound the wormholetravel event asks the player's front end for. */
const WORMHOLETYPE_WORM = 0;

/** teleporter_worm's clips, from the source anim.bin; the skins swap only the build. */
const ANIMATION_LENGTHS = animationLengths('teleporter_worm.zip');

export interface WormholeWorld {
  scheduler: GameTimeScheduler;
  /** The player positions playerprox follows. */
  getWatchWorldContent?: GetWatchWorldContent;
}

/**
 * wormhole.lua fn and its SGwormhole. The trader (giving it an item to swallow), its inventory, roseinspectable, the
 * hidden wormholetracker map icon and disable_sanity_drain (which nothing sets) are not ported.
 */
export class WormholeInstance extends PrefabInstance implements WormholeStateInst {
  declare sg: ReturnType<typeof WormholeStateGraph>;
  declare SoundEmitter: SoundEmitter;
  declare readonly components: PrefabInstance['components'] & { readonly teleporter: Teleporter };
  /** inst.AnimState's playback: clips end after their source length in game time, whether or not their art is drawn. */
  animstate!: AnimPlayback;
  /** inst.closetask: OnDoneTeleporting's pending close. */
  closetask?: EntityTask;
  constructor() {
    super(WORMHOLE_ID, new SpriteState({ name: 'idle_loop', billboard: true }));
  }
  // conventions-allow instance-method: the AnimState call SGwormhole makes; the logical clip's end is the animover.
  playAnimation(name: string, loop = false): void {
    this.animstate.PlayAnimation(name, loop);
    if (loop) {
      this.sprite.start(name);
    } else {
      this.sprite.playOnce(name);
    }
  }
  // conventions-allow instance-method: SGwormhole's SetGroundLayering / SetBBLayering.
  setGroundLayering(ground: boolean): void {
    this.sprite.setLayer(ground ? 'background' : 'world');
    this.sprite.setMeshOrder(ground ? -0.5 : 0);
  }
}

function GetStatus(inst: WormholeInstance): string | undefined {
  return inst.sg.stateName !== 'idle' ? 'OPEN' : undefined;
}

function OnDoneTeleporting(inst: WormholeInstance, obj: TeleporterTraveller | undefined): void {
  inst.closetask?.Cancel();
  inst.closetask = inst.DoTaskInTime(1.5, () => {
    if (!(inst.components.teleporter.IsBusy() || inst.components.playerprox?.IsPlayerClose())) {
      inst.sg.goToState('closing');
    }
  });
  if (obj instanceof PrefabInstance && obj.hasTag('player')) {
    // for wisecracker
    obj.DoTaskInTime(1, () => obj.PushEvent('wormholespit'));
  }
}

/** ProfileStatsSet / AwardPlayerAchievement are not ported. */
function OnActivate(inst: WormholeInstance, doer: TeleporterTraveller): void {
  if (doer.hasTag('player')) {
    const other = inst.components.teleporter.targetTeleporter;
    if (other instanceof PrefabInstance) {
      DeleteCloseEntsWithTag(['WORM_DANGER'], other, 15);
    }
    if (doer instanceof PrefabInstance) {
      doer.components.talker?.ShutUp();
      if (!doer.hasTag('nowormholesanityloss')) {
        doer.components.sanity?.DoDelta(-SANITY_MED);
      }
    }
    // Sounds are triggered in player's stategraph
  } else {
    inst.SoundEmitter.PlaySound('dontstarve/common/teleportworm/swallow');
  }
}

/** util.lua DeleteCloseEntsWithTag: removes every entity with the tags within `dist` of `inst`. */
function DeleteCloseEntsWithTag(tags: readonly string[], inst: PrefabInstance, dist: number): void {
  for (const ent of inst.TheSim.FindEntities(inst.position, dist * WORLD_SCALE, tags)) {
    ent.remove();
  }
}

function OnActivateByOther(inst: WormholeInstance): void {
  if (!inst.sg.hasStateTag('open')) {
    inst.sg.goToState('opening');
  }
}

function onnear(inst: WormholeInstance): void {
  if (inst.components.teleporter.IsActive() && !inst.sg.hasStateTag('open')) {
    inst.sg.goToState('opening');
  }
}

function onfar(inst: WormholeInstance): void {
  if (!inst.components.teleporter.IsBusy() && inst.sg.hasStateTag('open')) {
    inst.sg.goToState('closing');
  }
}

function StartTravelSound(inst: WormholeInstance, doer: EventData<'starttravelsound'>): void {
  inst.SoundEmitter.PlaySound('dontstarve/common/teleportworm/swallow');
  // Event for playing local travel sound
  doer.PushEvent('wormholetravel', WORMHOLETYPE_WORM);
}

function fn(world: WormholeWorld): WormholeInstance {
  const inst = new WormholeInstance();
  inst.BindScheduler(world.scheduler);
  inst.AddSoundEmitter();
  inst.animstate = new AnimPlayback(world.scheduler, ANIMATION_LENGTHS, event => inst.PushEvent(event));
  inst.onRemove(() => inst.animstate.dispose());
  // no collision, this is just for buffered actions
  inst.physics.ClearCollisionMask();
  inst.physics.SetSphere(1);
  inst.sprite.start('idle_loop');
  for (const tag of ['trader', 'alltrader', 'antlion_sinkhole_blocker', 'wormhole']) {
    inst.addTag(tag);
  }
  inst.SetStateGraph(inst => WormholeStateGraph(inst, world.scheduler));
  addComponent(inst, 'inspectable', Inspectable).getstatus = () => GetStatus(inst);
  const teleporter = addComponent(inst, 'teleporter', Teleporter);
  teleporter.onActivate = OnActivate;
  teleporter.onActivateByOther = OnActivateByOther;
  teleporter.offset = 0;
  // triggered by player stategraph
  inst.ListenForEvent('starttravelsound', (_inst, doer) => StartTravelSound(inst, doer));
  inst.ListenForEvent('doneteleporting', (_inst, obj) => OnDoneTeleporting(inst, obj));
  return inst;
}

/** The Prefab wormhole.lua returns, with its PREFAB_SKINS. */
export function wormholePrefabs(
  world: WormholeWorld,
): Readonly<Record<typeof WORMHOLE_ID, PrefabEntityDefinition<WormholeInstance>>> {
  return {
    [WORMHOLE_ID]: {
      fn: () => fn(world),
      assets: {
        animationArchive: 'teleporter_worm.zip',
        buildArchives: ['teleporter_worm_build.zip'],
        bank: 'teleporter_worm',
      },
      skins: Object.fromEntries(WORMHOLE_SKINS.map(id => [id, `dynamic/${id}.zip`])),
      minimapIcon: 'wormhole.png',
      onSpawned: inst => {
        // playerprox reads the position once, so it starts where the entity has spawned.
        const playerprox = addComponent(inst, 'playerprox', PlayerProx, world.getWatchWorldContent);
        playerprox.SetDist(WORMHOLE_ENTER_DISTANCE, WORMHOLE_EXIT_DISTANCE);
        playerprox.SetOnPlayerNear(() => onnear(inst));
        playerprox.SetOnPlayerFar(() => onfar(inst));
        playerprox.ForceUpdate();
      },
    },
  };
}

export const wormholeRegistration = {
  create: wormholePrefabs,
  families: { wormholes: definePrefabIds([WORMHOLE_ID], true) },
};
