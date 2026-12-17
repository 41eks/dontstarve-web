import { MoonTrader, type OfferingResult } from '../../componets/src/moontrader';
import type { ItemEntity } from '@dontstarve-web/inventory';
import type { PlayerWithInventory, RerollData } from './player_common';
import type { WorldEventEmitter } from './worldContext';
import type { EntityTask } from './prefabInstance';
import type { EntityPersistData } from './saveRecord';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { definePrefabIds } from './prefabRegistration';
import { addComponent, removeComponent } from './components';
import { SpriteState } from '@dontstarve-web/display';
import { createEffect, watchSignal, type GameTimeScheduler, type ReadonlySignal } from '@dontstarve-web/signals';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Inspectable } from '../../componets/src/dragonflySignatures';
import { Hauntable, HAUNT_INSTANT_REZ } from '../../componets/src/hauntable';
import {
  createMultiplayerPortalStateGraph,
  type MultiplayerPortalSound,
  type MultiplayerPortalStateInst,
} from '../../stategraphs/src/SGmultiplayerportal';
import { animationLengths } from './animationTimings';
import { PrefabInstance, type PrefabEntityDefinition } from './prefabInstance';
import type { RezSource } from './player_common_extensions';
import type { SoundEventPath } from './sound';
import type { SoundEmitter } from './soundEmitter';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { MULTIPLAYER_PORTAL_MOONROCK_CONFIG as CONFIG } from './generated/multiplayer_portal_moonrock.schema';

export const PORTAL_ID = 'multiplayer_portal_moonrock' as const;
export const PORTAL_FX_ID = 'multiplayer_portal_moonrock_fx' as const;

/** assets_moonrock / assets_fx: the portal_moonrock bank and build, with symbols from portal_stone. */
const ASSETS = {
  animationArchive: CONFIG.archive,
  buildArchives: [CONFIG.archive, CONFIG.stoneArchive],
  bank: CONFIG.bank,
};

/** The portal_moonrock_dst clips SGmultiplayerportal plays, from the source anim.bin. */
const PORTAL_ANIMATION_LENGTHS = animationLengths('portal_moonrock.zip');

/** multiplayer_portal.lua MOONROCK_SOUNDS; the keys it leaves nil are absent. */
const MOONROCK_SOUNDS: Partial<Record<MultiplayerPortalSound, SoundEventPath>> = CONFIG.sounds;

export interface PortalWorld {
  worldEvents?: WorldEventEmitter;
  scheduler: GameTimeScheduler;
  /** GetPortalRez, which ms_onportalrez announces as it changes. */
  portalRez?: ReadonlySignal<boolean>;
  /** SpawnPrefab for the moonrock fx child. */
  spawnPrefab(prefab: typeof PORTAL_FX_ID, position: ReadonlyVector3): PrefabInstance;
  /** TheWorld:HasTag("cave"): the portal's cave art branch and no fx child. */
  isCave?: boolean;
}

/**
 * multiplayer_portal.lua MakePortal("multiplayer_portal_moonrock", ...) with moonrock_common_postinit and
 * moonrock_master_postinit. The construction portal is a separate prefab.
 */
export class PortalInstance extends PrefabInstance implements MultiplayerPortalStateInst, RezSource {
  declare readonly components: PrefabInstance['components'] & { moontrader: MoonTrader<PortalInstance> };
  _task?: EntityTask;
  _savedata: Record<string, RerollData> = {};
  fx?: PrefabInstance;
  declare sg: ReturnType<typeof createMultiplayerPortalStateGraph>;
  declare SoundEmitter: SoundEmitter;
  /** inst.sounds = MOONROCK_SOUNDS (moonrock_master_postinit). */
  readonly sounds = MOONROCK_SOUNDS;
  /** inst.AnimState's playback: a clip ends after its source length in game time, whether or not its art is drawn. */
  readonly animstate: AnimPlayback;

  constructor(world: PortalWorld, position: ReadonlyVector3) {
    super(PORTAL_ID, new SpriteState({ name: CONFIG.clips[CONFIG.initialClip].name, billboard: true }));
    this.BindWorld({ scheduler: world.scheduler, isCave: world.isCave, worldEvents: world.worldEvents });
    this.setPosition(position.x, 0, position.z);
    this.AddSoundEmitter();
    for (const tag of CONFIG.tags) {
      this.addTag(tag);
    }
    this.deploySmartRadius = dstUnitsToWorld(CONFIG.deployRadius);

    // moonrock_common_postinit.
    if (world.isCave) {
      for (const { symbol, build, source } of CONFIG.cave.symbols) {
        this.sprite.setSymbolOverride(symbol, `${build}.zip`, source);
      }
      for (const layer of CONFIG.cave.hiddenLayers) {
        this.sprite.hideLayer(layer);
      }
    } else {
      for (const { symbol, build, source } of CONFIG.symbols) {
        this.sprite.setSymbolOverride(symbol, `${build}.zip`, source);
      }
      this.sprite.setLightOverride(CONFIG.lightOverride);
      for (const layer of CONFIG.hiddenLayers) {
        this.sprite.hideLayer(layer);
      }
      this.addTag(CONFIG.moonportalTag);
    }
    this.addTag(CONFIG.moontraderTag);
    if (!world.isCave) {
      // inst.fx = SpawnPrefab("multiplayer_portal_moonrock_fx"); fx.entity:SetParent(inst.entity).
      this.fx = world.spawnPrefab(CONFIG.fxPrefab, position);
    }

    this.animstate = new AnimPlayback(world.scheduler, PORTAL_ANIMATION_LENGTHS, event => {
      if (!this.isRemoved) {
        this.sg.pushEvent(event);
      }
    });
    this.AnimState.BindPlayback(this.animstate);
    this.SetStateGraph(inst => createMultiplayerPortalStateGraph(inst, world.scheduler));
    this.addTag('inspectable');
    addComponent(this, 'inspectable', Inspectable);

    // OnGetPortalRez(inst, GetPortalRez()) and its ms_onportalrez listener.
    const cleanups: (() => void)[] = [];
    if (world.portalRez) {
      const portalRez = watchSignal(world.portalRez, stop => cleanups.push(stop));
      cleanups.push(createEffect(() => OnGetPortalRez(this, world.scheduler, portalRez.get())));
    }
    cleanups.push(this.ListenForEvent('rez_player', () => OnRezPlayer(this)));

    // Lua 107-124
    if (world.worldEvents) {
      cleanups.push(
        world.worldEvents.on('ms_newplayercharacterspawned', ({ player }) => {
          player.AnimState.SetMultColour(0, 0, 0, 1);
          player.Hide();
          player.controllerEnabled = false;
          player.DoTaskInTime(12 * FRAMES, inst => {
            inst.Show();
            inst.DoTaskInTime(60 * FRAMES, () => {
              inst.components.colourtweener?.StartTween([1, 1, 1, 1], 14 * FRAMES, () => {
                inst.controllerEnabled = true;
              });
            });
          });
          if (!this.sg.hasStateTag('construction')) {
            this.sg.goToState('spawn_pre', true);
          }
        }),
      );
    }
    moonrock_master_postinit(this);
    // The stategraph and the clip it waits for sleep with the entity.
    const status = watchSignal(this.status, stop => cleanups.push(stop));
    cleanups.push(
      createEffect(() => {
        const value = status.get();
        if (value === 'asleep') {
          this.animstate.pause();
        } else if (value === 'active') {
          this.animstate.resume();
        }
      }),
    );
    this.onRemove(() => {
      this.animstate.dispose();
      cleanups.splice(0).forEach(stop => stop());
    });
  }

  /** inst:IsValid(). */
  override isValid(): boolean {
    return !this.isRemoved;
  }

  /** SGmultiplayerportal's PlayAnimation: inst.AnimState and inst.fx.AnimState. */
  playAnimation(name: string): void {
    this.AnimState.PlayAnimation(name);
    this.fx?.AnimState.PlayAnimation(name);
  }
}

function OnRezPlayer(inst: PortalInstance): void {
  if (!inst.sg.hasStateTag('construction')) {
    inst.sg.goToState('spawn_pre');
  }
}

function OnGetPortalRez(inst: PortalInstance, scheduler: GameTimeScheduler, portalrez: boolean): void {
  if (portalrez) {
    if (inst.components.hauntable) {
      return;
    }
    addComponent(inst, 'hauntable', Hauntable, scheduler).SetHauntValue(HAUNT_INSTANT_REZ);
    inst.addTag('resurrector');
  } else if (inst.components.hauntable) {
    removeComponent(inst, 'hauntable');
    inst.removeTag('resurrector');
  }
}

// Lua 333-353
function moonrock_onsleep(inst: PortalInstance): void {
  if (inst._task) {
    inst._task.Cancel();
    inst._task = undefined;
  }
}
const MOONPORTALKEY_TAGS = ['moonportalkey'];
function moonrock_onupdate(inst: PortalInstance, instant?: boolean): void {
  for (const v of inst.TheSim.FindEntities(inst.position, dstUnitsToWorld(8), MOONPORTALKEY_TAGS)) {
    v.PushEvent('ms_moonportalproximity', { instant });
  }
}
function moonrock_onwake(inst: PortalInstance): void {
  if (!inst._task) {
    inst._task = inst.DoPeriodicTask(1, moonrock_onupdate);
    moonrock_onupdate(inst, true);
  }
}
// Lua 355-362
function moonrock_canaccept(inst: PortalInstance, item: ItemEntity): OfferingResult {
  if (!item.hasTag('moonportalkey')) {
    return [false];
  }
  if (inst.worldServices?.isCave) {
    return [false, 'NOMOON'];
  }
  return [true];
}
// Lua 364-389
function moonrock_onaccept(inst: PortalInstance, giver: PlayerWithInventory): void {
  giver.PushEvent('ms_playerreroll');
  giver.components.inventory.DropEverything();
  // Not ported (Lua 370-385): the player has no leader with follower inventories or socketholders.
  // for k, v in pairs(giver.components.leader.followers) do ... end
  inst._savedata[giver.userid] = giver.SaveForReroll();
  inst.worldServices?.worldEvents?.emit('ms_playerdespawnanddelete', giver);
}
// Lua 391-397
function moonrock_onsave(inst: PortalInstance, data: EntityPersistData): void {
  if (Object.keys(inst._savedata).length) {
    data.players = structuredClone(inst._savedata);
  }
}
function moonrock_onload(inst: PortalInstance, data: EntityPersistData): void {
  if (data.players) {
    inst._savedata = structuredClone(data.players);
  }
}
function moonrock_master_postinit(inst: PortalInstance): void {
  // Lua 399-402
  const trader = addComponent(inst, 'moontrader', MoonTrader<PortalInstance>);
  trader.SetCanAcceptFn(moonrock_canaccept);
  trader.SetOnAcceptFn(moonrock_onaccept);
  // Lua 404-411
  if (!inst.worldServices?.isCave) {
    inst.fx!.entityParent = inst;
    inst.OnEntitySleep = moonrock_onsleep;
    inst.OnEntityWake = moonrock_onwake;
    inst.OnSave = moonrock_onsave;
    inst.OnLoad = moonrock_onload;
    const events = inst.worldServices?.worldEvents;
    if (events) {
      // Lua 413-425
      inst.onRemove(
        events.on('ms_newplayerspawned', player => {
          const data = inst._savedata[player.userid];
          if (data) {
            player.LoadForReroll(data);
            delete inst._savedata[player.userid];
          }
        }),
      );
      inst.onRemove(
        events.on('ms_playerjoined', player => {
          delete inst._savedata[player.userid];
        }),
      );
    }
  }
}

/** moonrockfxfn: the non-networked half drawn over the portal, never saved. */
function createPortalFx(position: ReadonlyVector3): PrefabInstance {
  const inst = new PrefabInstance(PORTAL_FX_ID, new SpriteState({ name: 'idle_loop', billboard: true }));
  inst.setPosition(position.x, 0, position.z);
  inst.sprite.hideLayer('portal');
  inst.sprite.setSymbolOverride('FX_ray1', 'portal_stone.zip', 'FX_ray1');
  inst.sprite.setLightOverride(0.2);
  inst.addTag('FX');
  inst.persists = false;
  return inst;
}

/** The moonrock Prefab multiplayer_portal.lua returns, and its fx. */
export function portalPrefabs(
  world: PortalWorld,
): Readonly<
  Record<typeof PORTAL_ID, PrefabEntityDefinition<PortalInstance>> &
    Record<typeof PORTAL_FX_ID, PrefabEntityDefinition<PrefabInstance>>
> {
  return {
    [PORTAL_ID]: { fn: position => new PortalInstance(world, position), assets: ASSETS, minimapIcon: 'portal_dst.png' },
    [PORTAL_FX_ID]: { fn: createPortalFx, assets: ASSETS, targetable: false },
  };
}

export const portalRegistration = {
  create: portalPrefabs,
  families: { portals: definePrefabIds([PORTAL_ID], true) },
};
