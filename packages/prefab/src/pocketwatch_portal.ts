import type { ItemEntity } from '@dontstarve-web/inventory';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { SpriteState } from '@dontstarve-web/display';
import { FindWalkableOffset } from '../../behaviours/src/simutil';
import { Vector3 } from 'three';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { Inspectable } from '../../componets/src/dragonflySignatures';
import type { PocketWatchCastResult } from '../../componets/src/pocketwatch';
import { GetString } from '../../componets/src/stringutil';
import { Teleporter, type TeleporterTraveller } from '../../componets/src/teleporter';
import { Timer } from '../../componets/src/timer';
import { animationFrameRates, animationLengths } from './animationTimings';
import { BOAT_LIP_MESH_ORDER, WORLD_BACKGROUND_MESH_ORDER } from './boat';
import { addComponent } from './components';
import type { ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { IsPointNearHole } from './mapEntities';
import type { PlayerInstance } from './player_common';
import { MarkCasterPosition, POCKETWATCH_RECALL_COOLDOWN, Recall_GetActionVerb } from './pocketwatch';
import { common_fn, MakeRecallMarkable, pocketWatchPrefab, type PocketWatchInstance } from './pocketwatch_common';
import { definePrefabIds } from './prefabRegistration';
import { PrefabInstance, type EntityTask, type PrefabEntityDefinition } from './prefabInstance';
import { GetShardId } from './shard';
import type { SoundEmitter } from './soundEmitter';
import type { ReadonlyVector3 } from './transform';
import type { PrefabWorldContext } from './worldContext';

const FRAMES = 1 / 30;
/** TUNING.SANITY_MEDLARGE */
const SANITY_MEDLARGE = 20;

export const POCKETWATCH_PORTAL_ENTRANCE_ID = 'pocketwatch_portal_entrance' as const;
export const POCKETWATCH_PORTAL_ENTRANCE_OVERLAY_ID = 'pocketwatch_portal_entrance_overlay' as const;
export const POCKETWATCH_PORTAL_ENTRANCE_UNDERLAY_ID = 'pocketwatch_portal_entrance_underlay' as const;
export const POCKETWATCH_PORTAL_EXIT_ID = 'pocketwatch_portal_exit' as const;
export const POCKETWATCH_PORTAL_EXIT_FX_ID = 'pocketwatch_portal_exit_fx' as const;

const ARCHIVE = 'pocketwatch_portal_fx.zip';
const ASSETS = { animationArchive: ARCHIVE, buildArchives: [ARCHIVE], bank: 'pocketwatch_portal_fx' } as const;
const LENGTHS = animationLengths(ARCHIVE);
const FRAME_RATES = animationFrameRates(ARCHIVE);

/** The timers portal_entrance_fn starts, with their lengths. */
export const PORTAL_ENTRANCE_TIMERS = {
  closeportal: 10,
  start_loop_sfx: 25 * FRAMES,
  turn_on_light: 10 * FRAMES,
} as const;

/** What the portal reaches of TheWorld. */
export type PocketWatchPortalWorld = Pick<PrefabWorldContext, 'shard' | 'groundMap' | 'spawnPrefab'>;

/** Lua 27: NOTENTCHECK_CANT_TAGS. */
const NOTENTCHECK_CANT_TAGS = ['FX', 'INLIMBO'];

/** Lua 36-38: `local function noentcheckfn`. */
function noentcheckfn(inst: PrefabInstance, pt: Vector3): boolean {
  // Lua 37
  return (
    !IsPointNearHole(inst.TheSim, pt) &&
    inst.TheSim.FindEntities(pt, dstUnitsToWorld(1), undefined, NOTENTCHECK_CANT_TAGS).length === 0
  );
}

/** Lua 40-87: `local function DoCastSpell`. */
function DoCastSpell(inst: ItemEntity, doer: PlayerInstance): PocketWatchCastResult {
  // Lua 41
  const recallmark = inst.components.recallmark!;
  // Lua 43
  if (recallmark.IsMarked()) {
    const services = inst.worldServices;
    // Lua 44
    const pt = doer.getPosition().clone();
    // Lua 45-50
    const map = doer.worldServices?.groundMap;
    if (map !== undefined) {
      const world = {
        isAboveGroundAtPoint: (x: number, y: number, z: number) => map.isLandTileAtPoint(new Vector3(x, y, z)),
      };
      for (const radius of [3, 5, 7]) {
        const found = FindWalkableOffset(
          world,
          pt,
          Math.random() * Math.PI * 2,
          dstUnitsToWorld(radius + Math.random()),
          16,
          point => noentcheckfn(doer, new Vector3(point.x, point.y, point.z)),
        );
        if (found !== undefined) {
          pt.add(new Vector3(found.offset.x, found.offset.y, found.offset.z));
          break;
        }
      }
    }
    // Lua 52-54
    if (services?.shard !== undefined && !services.shard.isWorldAvailable(recallmark.recall_worldid!)) {
      return { ok: false, reason: 'SHARD_UNAVAILABLE' };
    }

    // Lua 56-57
    const portal = services?.spawnPrefab?.(POCKETWATCH_PORTAL_ENTRANCE_ID, pt);
    if (!(portal instanceof PortalEntranceInstance)) {
      return false;
    }
    // Lua 58
    portal.SpawnExit(recallmark.recall_worldid, recallmark.recall_x!, recallmark.recall_y!, recallmark.recall_z!);
    // Lua 59
    inst.SoundEmitter!.PlaySound('wanda1/wanda/portal_entrance_pre');

    // Lua 61, 64-65. A held watch is replaced in its slot, and the one left over from the ground lies where it was.
    const { slot } = inst.components.inventoryitem;
    const at = inst.getPosition().clone();
    const new_watch = (
      slot
        ? services?.spawnItem?.({ itemId: 'pocketwatch_recall', count: 1 })
        : services?.spawnPrefab?.('pocketwatch_recall', at)
    ) as ItemEntity | undefined;
    // Lua 62
    new_watch?.components.recallmark!.Copy(inst);
    // Lua 66
    new_watch?.components.rechargeable!.Discharge(POCKETWATCH_RECALL_COOLDOWN);
    // Lua 68-76
    inst.remove();
    if (new_watch !== undefined) {
      slot?.GiveItem?.(new_watch, slot.address);
    }
    // Lua 78
    return true;
  }
  // Lua 80-86
  return MarkCasterPosition(inst, doer);
}

/** Lua 94-106: `local function onPreBuilt`. */
function onPreBuilt(
  inst: ItemEntity,
  _builder: object | undefined,
  materials: ReadonlyMap<string, readonly ItemEntity[]>,
): void {
  // Lua 95-97
  const from_watch = materials.get('pocketwatch_recall')?.[0];
  if (from_watch !== undefined) {
    // Lua 98
    inst.components.recallmark!.Copy(from_watch);
    // Lua 99
    const charge = from_watch.components.rechargeable!;
    if (!charge.IsCharged()) {
      // Lua 100-102
      inst.components.rechargeable!.SetChargeTime(charge.chargetime);
      inst.components.rechargeable!.SetCharge(charge.current);
      inst.components.pocketwatch!.inactive = false;
    }
  }
}

/** Lua 108-122: `local function fn`. */
function fn(inst: PocketWatchInstance): void {
  // Lua 109
  common_fn(inst, 'pocketwatch_portal', DoCastSpell, true);
  // Lua 111. Lua 89-92: `local function GetActionVerb` is pocketwatch.lua's Recall_GetActionVerb.
  inst.GetActionVerb_CAST_POCKETWATCH = Recall_GetActionVerb;
  // Lua 117
  MakeRecallMarkable(inst);
  // Lua 119
  inst.onPreBuilt = onPreBuilt;
}

/** Prefab("pocketwatch_portal", fn, assets, prefabs). */
export function pocketWatchPortalItemPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  return { pocketwatch_portal: pocketWatchPrefab('pocketwatch_portal', world, fn) };
}

/** Lua 125 */
const MAX_LIGHT_FRAME = 14;

/** The entrance and the exit's effect: a light that grows and fades by frames. */
class PortalLightInstance extends PrefabInstance {
  declare SoundEmitter: SoundEmitter;
  animstate!: AnimPlayback;
  _lightframe = 0;
  _islighton = false;
  _lighttask?: EntityTask;
  lightupdaterate?: number;
}

/** `Prefab("pocketwatch_portal_entrance")`. */
export class PortalEntranceInstance extends PortalLightInstance {
  declare readonly components: PrefabInstance['components'] & {
    readonly teleporter: Teleporter;
    readonly timer: Timer;
  };
  overlay?: PrefabInstance;
  underlay?: PrefabInstance;
  /** Lua 298: `inst.SpawnExit`. */
  SpawnExit!: (worldid: string | undefined, x: number, y: number, z: number) => void;
}

/** `Prefab("pocketwatch_portal_exit")`. */
export class PortalExitInstance extends PrefabInstance {
  declare readonly components: PrefabInstance['components'] & { readonly teleporter: Teleporter };
  queued_close?: boolean;
}

/** `Prefab("pocketwatch_portal_exit_fx")`. */
export class PortalExitFxInstance extends PortalLightInstance {
  closing?: boolean;
}

/** AddAnimState and AddSoundEmitter, the clips on the game clock. */
function AddPortalAnimState(inst: PortalLightInstance): void {
  inst.AddSoundEmitter();
  inst.animstate = new AnimPlayback(LENGTHS, event => inst.PushEvent(event), FRAME_RATES);
  inst.AnimState.BindPlayback(inst.animstate);
  inst.onRemove(() => inst.animstate.dispose());
}

/** Lua 127-147: `local function OnUpdateLight`. */
function OnUpdateLight(inst: PortalLightInstance, dframes: number): void {
  let done: boolean;
  // Lua 129
  if (inst._islighton) {
    // Lua 130-132
    const frame = inst._lightframe + dframes * (inst.lightupdaterate ?? 1);
    done = frame >= MAX_LIGHT_FRAME;
    inst._lightframe = done ? MAX_LIGHT_FRAME : frame;
  } else {
    // Lua 134-136
    const frame = inst._lightframe - dframes * 3;
    done = frame <= 0;
    inst._lightframe = done ? 0 : frame;
  }

  // Lua 139, with Lua 230-234 / 465-469.
  inst.light.set({
    radius: dstUnitsToWorld((2.5 * inst._lightframe) / MAX_LIGHT_FRAME),
    intensity: 0.6,
    falloff: 1.5,
    colour: [1, 1, 1],
  });

  // Lua 141-144
  if (done) {
    inst._lighttask?.Cancel();
    inst._lighttask = undefined;
  }
}

/** Lua 149-154: `local function OnLightDirty`. */
function OnLightDirty(inst: PortalLightInstance): void {
  // Lua 150-152
  inst._lighttask ??= inst.DoPeriodicTask(FRAMES, () => OnUpdateLight(inst, 1));
  // Lua 153
  OnUpdateLight(inst, 0);
}

/** Lua 156-163: `local function CloseExit`. */
function CloseExit(inst: PortalExitInstance): void {
  // Lua 157
  if (!inst.components.teleporter.IsBusy()) {
    // Lua 158
    inst.remove();
  } else if (!inst.queued_close) {
    // Lua 160-161
    inst.queued_close = true;
    inst.ListenForEvent('doneteleporting', () => CloseExit(inst));
  }
}

/** Lua 165-187: `local function CloseEntrance`. */
function CloseEntrance(inst: PortalEntranceInstance): void {
  const { teleporter } = inst.components;
  // Lua 166-170
  const exit = teleporter.GetTarget();
  if (exit !== undefined) {
    teleporter.Target(undefined);
    CloseExit(exit as PortalExitInstance);
  }

  // Lua 172-173
  inst._islighton = false;
  OnLightDirty(inst);

  // Lua 175-177
  inst.AnimState.PlayAnimation('portal_entrance_pst');
  inst.SoundEmitter.KillSound('loop');
  inst.SoundEmitter.PlaySound('wanda1/wanda/portal_entrance_pst');

  // Lua 179-184
  if (inst.overlay?.isValid()) {
    inst.overlay.AnimState.PlayAnimation('portal_entrance_pst');
  }
  if (inst.underlay?.isValid()) {
    inst.underlay.AnimState.PlayAnimation('portal_entrance_pst');
  }
  // Lua 185-186
  inst.persists = false;
  inst.DoTaskInTime(LENGTHS.get('portal_entrance_pst')! + 1, () => inst.remove());
}

/** Lua 189-202: `local function OnTimerDone`. */
function OnTimerDone(inst: PortalEntranceInstance, data: { readonly name: string }): void {
  if (data.name === 'closeportal') {
    // Lua 192
    CloseEntrance(inst);
  } else if (data.name === 'start_loop_sfx') {
    // Lua 194-196
    if (inst.components.teleporter.targetTeleporter !== undefined) {
      inst.SoundEmitter.PlaySound('wanda2/characters/wanda/watch/portal_LP', 'loop');
    }
  } else if (data.name === 'turn_on_light') {
    // Lua 198-199
    inst._islighton = true;
    OnLightDirty(inst);
  }
}

/** Lua 204-219: `local function SpawnExit`. */
function SpawnExit(inst: PortalEntranceInstance, worldid: string | undefined, x: number, y: number, z: number): void {
  const { teleporter } = inst.components;
  // Lua 205
  if (worldid !== undefined && worldid !== GetShardId(inst)) {
    // Lua 206
    teleporter.MigrationTarget(worldid, x, y, z);
  } else {
    // Lua 208-209
    const exit = inst.worldServices?.spawnPrefab?.(POCKETWATCH_PORTAL_EXIT_ID, new Vector3(x, y, z));
    if (exit instanceof PortalExitInstance) {
      // Lua 211
      teleporter.Target(exit);
      // Lua 214: if the exit is removed, then shutdown the entrance
      inst.ListenForEvent(
        'onremove',
        () => {
          if (inst.isValid()) {
            teleporter.Target(undefined);
          }
        },
        exit,
      );
      // Lua 215: if the entrance is removed, then shutdown the exit
      exit.ListenForEvent('onremove', () => CloseExit(exit), inst);
    }
  }
  // Lua 218
  inst.SoundEmitter.PlaySound('wanda2/characters/wanda/watch/portal_LP', 'loop');
}

/** Lua 221-229: `local function OnActivate`. */
function OnActivate(_inst: object, doer: TeleporterTraveller): void {
  if (!(doer instanceof PrefabInstance)) {
    return;
  }
  // Lua 222-224
  doer.components.talker?.ShutUp();
  // Lua 226-228
  if (!(doer.hasTag('pocketwatchcaster') || doer.hasTag('nowormholesanityloss'))) {
    doer.components.sanity?.DoDelta(-SANITY_MEDLARGE);
  }
}

/** Lua 231-234: `local function GetStatus`. */
function GetStatus(inst: PortalEntranceInstance): string | undefined {
  // Lua 232-233
  return inst.components.teleporter.migration_data !== undefined ? 'DIFFERENTSHARD' : undefined;
}

/** Lua 236-313: `local function portal_entrance_fn`. */
function portal_entrance_fn(world: PocketWatchPortalWorld, at: ReadonlyVector3): PortalEntranceInstance {
  const position = new Vector3(at.x, at.y, at.z);
  // Lua 237-243. Lua 245-246: SetBank and SetBuild are the definition's assets.
  const inst = new PortalEntranceInstance(
    POCKETWATCH_PORTAL_ENTRANCE_ID,
    new SpriteState({ name: 'portal_entrance_pre', billboard: true }),
  );
  inst.BindWorld(world);
  AddPortalAnimState(inst);
  // Lua 247-248
  inst.AnimState.PlayAnimation('portal_entrance_pre');
  inst.AnimState.PushAnimation('portal_entrance_loop', true);
  // Not ported (Lua 249): the bloom effect, which no art here renders.
  // Lua 250: under everything the world sorts by its foot.
  inst.sprite.setLayer('background');
  inst.sprite.setMeshOrder(WORLD_BACKGROUND_MESH_ORDER);
  // Lua 251-252
  inst.AnimState.Hide('front');
  inst.AnimState.Hide('water_shadow');

  // Lua 261-262
  inst.addTag('scarytoprey');
  inst.addTag('ignorewalkableplatforms');
  // Lua 264
  inst.physicsRadiusOverride = 1;

  // Lua 281-282
  addComponent(inst, 'inspectable', Inspectable).getstatus = () => GetStatus(inst);

  // Lua 284-286
  const timer = addComponent(inst, 'timer', Timer);
  timer.StartTimer('closeportal', PORTAL_ENTRANCE_TIMERS.closeportal);
  inst.ListenForEvent('timerdone', (_inst, data) => OnTimerDone(inst, data as { readonly name: string }));

  // Lua 288-290
  const teleporter = addComponent(inst, 'teleporter', Teleporter);
  teleporter.onActivate = OnActivate;
  teleporter.offset = 0;
  // Not ported (Lua 291): teleporter.jumpinanim = "jumpportal", which no Lua reads.

  // Lua 293-294
  timer.StartTimer('start_loop_sfx', PORTAL_ENTRANCE_TIMERS.start_loop_sfx);
  timer.StartTimer('turn_on_light', PORTAL_ENTRANCE_TIMERS.turn_on_light);

  // Lua 296
  inst.SpawnExit = (worldid, x, y, z) => SpawnExit(inst, worldid, x, y, z);

  // Lua 298-299, 301-302. Not ported (Lua 300): highlightchildren; only the entity under the mouse is tinted.
  inst.overlay = world.spawnPrefab?.(POCKETWATCH_PORTAL_ENTRANCE_OVERLAY_ID, position);
  inst.underlay = world.spawnPrefab?.(POCKETWATCH_PORTAL_ENTRANCE_UNDERLAY_ID, position);
  // entity:SetParent: the entrance never moves, so its layers only leave with it.
  inst.onRemove(() => {
    inst.overlay?.remove();
    inst.underlay?.remove();
  });
  return inst;
}

/** Lua 321-351: `local function portal_entrance_overlayfn`. */
function portal_entrance_overlayfn(): PrefabInstance {
  const inst = new PrefabInstance(
    POCKETWATCH_PORTAL_ENTRANCE_OVERLAY_ID,
    new SpriteState({ name: 'portal_entrance_pre', billboard: true }),
  );
  // Lua 330-331
  inst.AnimState.PlayAnimation('portal_entrance_pre');
  inst.AnimState.PushAnimation('portal_entrance_loop', true);
  // Not ported (Lua 332-333): the bloom effect; SetInheritsSortKey(false), as the layer sorts by its own foot.
  // Lua 334-335
  inst.AnimState.Hide('back');
  inst.AnimState.Hide('water_shadow');
  // Lua 337
  inst.addTag('FX');
  // Lua 347
  inst.persists = false;
  return inst;
}

/** Lua 353-385: `local function portal_entrance_underlayfn`. */
function portal_entrance_underlayfn(): PrefabInstance {
  const inst = new PrefabInstance(
    POCKETWATCH_PORTAL_ENTRANCE_UNDERLAY_ID,
    new SpriteState({ name: 'portal_entrance_pre', billboard: true }),
  );
  // Lua 362-363
  inst.AnimState.PlayAnimation('portal_entrance_pre');
  inst.AnimState.PushAnimation('portal_entrance_loop', true);
  // Lua 364-366: seen only through the sea, whose surface tints it (Lua 367).
  inst.sprite.setLayer('background');
  inst.sprite.setMeshOrder(BOAT_LIP_MESH_ORDER);
  inst.sprite.setDepthOffset(true);
  // Lua 369-370
  inst.AnimState.Hide('front');
  inst.AnimState.Hide('back');
  // Lua 372
  inst.addTag('FX');
  // Lua 380
  inst.persists = false;
  return inst;
}

// Not ported (Lua 390-399): `local function OnSave` / `OnLoadPostPass`. The exit does not persist, so neither runs.
//   data.queued_close = inst.queued_close
//   if data.queued_close then
//     inst.queued_close = true
//     inst:ListenForEvent("doneteleporting", CloseExit)
//   end

/** Lua 401-403: `local function Exit_DoneTeleportingTalker`. */
function Exit_DoneTeleportingTalker(player: PrefabInstance): void {
  // Lua 402
  const line = GetString(player as PlayerInstance, 'ANNOUNCE_POCKETWATCH_PORTAL');
  if (line !== undefined) {
    player.components.talker?.Say(line);
  }
}

/** Lua 405-415: `local function Exit_OnDoneTeleporting`. */
function Exit_OnDoneTeleporting(_inst: object, obj: TeleporterTraveller | undefined): void {
  // Lua 406
  if (obj instanceof PrefabInstance) {
    // Lua 407-409
    (obj as PlayerInstance).components.positionalwarp?.Reset();
    // Lua 411-413
    if (obj.hasTag('player')) {
      obj.DoTaskInTime(obj.hasTag('pocketwatchcaster') ? 1.25 : 2.5, () => Exit_DoneTeleportingTalker(obj));
    }
  }
}

/** Lua 417-448: `local function portal_exit_fn`. It has no AnimState, so it draws nothing. */
function portal_exit_fn(world: PocketWatchPortalWorld): PortalExitInstance {
  const inst = new PortalExitInstance(POCKETWATCH_PORTAL_EXIT_ID, new SpriteState({ name: '', none: true }));
  inst.BindWorld(world);
  // Lua 424-427
  inst.persists = false;
  inst.addTag('CLASSIFIED');
  inst.addTag('ignorewalkableplatforms');
  // Lua 435
  addComponent(inst, 'inspectable', Inspectable);
  // Lua 437-441
  const teleporter = addComponent(inst, 'teleporter', Teleporter);
  teleporter.trynooffset = true;
  teleporter.offset = 3;
  teleporter.overrideteleportarrivestate = 'pocketwatch_portal_land';
  teleporter.OnDoneTeleporting = Exit_OnDoneTeleporting;
  return inst;
}

/** Lua 450-461: `local function portal_fx_close`. */
function portal_fx_close(inst: PortalExitFxInstance): void {
  // Lua 451
  if (!inst.closing) {
    // Lua 452-455
    inst.closing = true;
    inst.AnimState.PlayAnimation('portal_exit_pst', false);
    inst.SoundEmitter.KillSound('loop');
    inst.SoundEmitter.PlaySound('wanda1/wanda/portal_exit_pst');
    // Lua 457-459
    inst._islighton = false;
    OnLightDirty(inst);
    inst.DoTaskInTime(1, () => inst.remove());
  }
}

/** Lua 463-517: `local function portal_exit_fx_fn`. */
function portal_exit_fx_fn(): PortalExitFxInstance {
  const inst = new PortalExitFxInstance(
    POCKETWATCH_PORTAL_EXIT_FX_ID,
    new SpriteState({ name: 'portal_exit_pre', billboard: true }),
  );
  AddPortalAnimState(inst);
  // Lua 474-475
  inst.AnimState.PlayAnimation('portal_exit_pre');
  inst.AnimState.PushAnimation('portal_exit_loop', false);
  // Not ported (Lua 476): the bloom effect. Lua 477
  inst.sprite.setDepthOffset(true);
  // Lua 479
  inst.sprite.setAnimScale(0.9, 0.9);
  // Lua 488
  inst.addTag('ignorewalkableplatforms');
  // Lua 493, 495
  inst._islighton = true;
  inst.lightupdaterate = 2;
  // Lua 508
  inst.ListenForEvent('animqueueover', () => portal_fx_close(inst));
  // Lua 510-511
  inst.SoundEmitter.PlaySound('wanda1/wanda/portal_exit_pre');
  inst.DoTaskInTime(FRAMES * 10, () => inst.SoundEmitter.PlaySound('wanda2/characters/wanda/watch/portal_LP', 'loop'));
  // Lua 497, 513
  addComponent(inst, 'inspectable', Inspectable).nameoverride = POCKETWATCH_PORTAL_EXIT_ID;
  // Not in the Lua: the port's portal effect is a passing one and is not saved.
  inst.persists = false;
  // Lua 515
  OnLightDirty(inst);
  return inst;
}

/** Lua 521-526, without the watch. */
export function pocketWatchPortalPrefabs(world: PocketWatchPortalWorld) {
  return {
    [POCKETWATCH_PORTAL_ENTRANCE_ID]: {
      fn: position => portal_entrance_fn(world, position),
      assets: ASSETS,
    } satisfies PrefabEntityDefinition<PortalEntranceInstance>,
    [POCKETWATCH_PORTAL_ENTRANCE_OVERLAY_ID]: {
      fn: portal_entrance_overlayfn,
      assets: ASSETS,
      targetable: false,
    } satisfies PrefabEntityDefinition<PrefabInstance>,
    [POCKETWATCH_PORTAL_ENTRANCE_UNDERLAY_ID]: {
      fn: portal_entrance_underlayfn,
      assets: ASSETS,
      targetable: false,
    } satisfies PrefabEntityDefinition<PrefabInstance>,
    // Lua 423: SetCanSleep(false).
    [POCKETWATCH_PORTAL_EXIT_ID]: {
      fn: () => portal_exit_fn(world),
      targetable: false,
      alwaysActive: true,
    } satisfies PrefabEntityDefinition<PortalExitInstance>,
    [POCKETWATCH_PORTAL_EXIT_FX_ID]: {
      fn: portal_exit_fx_fn,
      assets: ASSETS,
      loadsWithDependents: true,
    } satisfies PrefabEntityDefinition<PortalExitFxInstance>,
  } as const;
}

export const pocketWatchPortalRegistration = {
  create: pocketWatchPortalPrefabs,
  families: { pocketWatchPortals: definePrefabIds([POCKETWATCH_PORTAL_ENTRANCE_ID]) },
};
