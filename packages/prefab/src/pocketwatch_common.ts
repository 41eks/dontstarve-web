import { registerItemEntityClass, ItemEntity } from '@dontstarve-web/inventory';
import { Vector3 } from 'three';
import { AnimPlayback } from '../../componets/src/animPlayback';
import { LootDropper } from '../../componets/src/lootdropper';
import { PocketWatch } from '../../componets/src/pocketwatch';
import { RecallMark } from '../../componets/src/recallmark';
import { Rechargeable } from '../../componets/src/rechargeable';
import { animationFrameRates, animationLengths } from './animationTimings';
import { addComponent } from './components';
import { groundItemPrefab, type ItemPrefabDefinition } from './groundItems';
import { instLootSpawner, type ItemPrefabWorld } from './groundPrefab';
import type { PlayerInstance } from './player_common';
import { PrefabInstance, type EntityEventListener } from './prefabInstance';
import { GetShardId } from './shard';
import { MakeHauntableLaunch } from './standardcomponents';
import type { RecallMarkerInstance } from './pocketwatch_marker';
import { SpawnPrefab } from './SpawnPrefab';

export const POCKETWATCH_IDS = [
  'pocketwatch_heal',
  'pocketwatch_revive',
  'pocketwatch_warp',
  'pocketwatch_recall',
  'pocketwatch_portal',
] as const;
export type PocketWatchId = (typeof POCKETWATCH_IDS)[number];
export const isPocketWatch = (id: string): id is PocketWatchId => (POCKETWATCH_IDS as readonly string[]).includes(id);

const ARCHIVE = 'pocketwatch.zip';
const LENGTHS = animationLengths(ARCHIVE);
const FRAME_RATES = animationFrameRates(ARCHIVE);

/** A watch PocketWatchCommon.common_fn made, with the fields MakeRecallMarkable and warpfn keep on it. */
export class PocketWatchInstance extends ItemEntity {
  declare readonly components: ItemEntity['components'] & {
    pocketwatch: PocketWatch<ItemEntity, PlayerInstance>;
    rechargeable: Rechargeable<ItemEntity>;
    lootdropper: LootDropper;
  };
  marker?: RecallMarkerInstance;
  _owner?: PrefabInstance;
  _respawnedfromghost_handler?: EntityEventListener<never>;
  /** pocketwatch.lua warpfn: whose warp marker the watch shows. */
  marker_owner?: PrefabInstance;
}
for (const id of POCKETWATCH_IDS) {
  registerItemEntityClass(id, (...args) => new PocketWatchInstance(...args));
}

type WatchPocketWatch = PocketWatchInstance['components']['pocketwatch'];

/** Lua 2-10: `local function OnDropped`. */
function OnDropped(inst: ItemEntity): void {
  // Lua 3
  const { rechargeable } = inst.components;
  // Lua 4
  if (rechargeable !== undefined && !rechargeable.IsCharged()) {
    // Lua 5
    inst.AnimState.PlayAnimation(rechargeable.chargetime > 4 ? 'cooldown_long' : 'cooldown_short');
    // Lua 6
    const anim_length = inst.AnimState.GetCurrentAnimationLength();
    // Lua 7
    inst.AnimState.SetTime(anim_length * rechargeable.GetPercent());
    // Lua 8
    inst.AnimState.SetDeltaTimeMultiplier(anim_length / rechargeable.chargetime);
  }
}

/** Lua 12-17: `local function OnCharged`. */
function OnCharged(inst: ItemEntity): void {
  // Lua 13
  if (inst.components.pocketwatch !== undefined) {
    // Lua 14
    inst.components.pocketwatch.inactive = true;
    // Lua 15
    inst.AnimState.PlayAnimation('idle');
  }
}

/** Lua 19-24: `local function OnDischarged`. */
function OnDischarged(inst: ItemEntity): void {
  // Lua 20
  if (inst.components.pocketwatch !== undefined) {
    // Lua 21
    inst.components.pocketwatch.inactive = false;
  }
  // Lua 23
  OnDropped(inst);
}

/** Lua 26-29: `local function GetStatus`. */
function GetStatus(inst: ItemEntity): string | undefined {
  // Lua 27-28
  return inst.components.rechargeable !== undefined && !inst.components.rechargeable.IsCharged()
    ? 'RECHARGING'
    : undefined;
}

/**
 * Lua 31-93: `local function common_fn`. `inst` is the ground item its catalog entry makes, with Lua's `bank` and
 * `build`, its physics, floater and inventoryitem (Lua 32-47, 74); the caller's own lines run after it, where Lua's
 * `common_postinit` and `master_postinit` (Lua 62-64, 89-91), which no watch passes, would.
 */
export function common_fn(
  inst: PocketWatchInstance,
  build: string,
  DoCastSpell: WatchPocketWatch['DoCastSpell'],
  cast_from_inventory: boolean,
  tags?: readonly string[],
): void {
  // Lua 36
  inst.AddSoundEmitter();
  // The clock of the cooldown clips, which OnDropped starts part of the way through.
  const playback = new AnimPlayback(LENGTHS, () => {}, FRAME_RATES);
  inst.AnimState.BindPlayback(playback);
  inst.onRemove(() => playback.dispose());
  // Lua 42: the build SGwilson's watch states take the watchprop from.
  inst.AnimState.SetBuild(`${build}.zip`);
  // Lua 43
  inst.AnimState.PlayAnimation('idle');

  // Lua 49-50
  inst.addTag('pocketwatch');
  inst.addTag('cattoy');
  // Lua 52-54
  if (cast_from_inventory) {
    inst.addTag('pocketwatch_castfrominventory');
  }
  // Lua 56-60
  for (const tag of tags ?? []) {
    inst.addTag(tag);
  }

  // Lua 72
  addComponent(inst, 'lootdropper', LootDropper, instLootSpawner(inst));
  // Lua 75
  inst.components.inventoryitem.SetOnDroppedFn(OnDropped);
  // Lua 77-79
  const rechargeable = addComponent(inst, 'rechargeable', Rechargeable<ItemEntity>);
  rechargeable.SetOnDischargedFn(OnDischarged);
  rechargeable.SetOnChargedFn(OnCharged);
  // Lua 81-82
  const pocketwatch = addComponent(inst, 'pocketwatch', PocketWatch<ItemEntity, PlayerInstance>);
  pocketwatch.DoCastSpell = DoCastSpell;
  // Lua 84-85: every item has its inspectable.
  inst.components.inspectable!.getstatus = () => GetStatus(inst);
  // Lua 87
  MakeHauntableLaunch(inst);
}

/** Lua 97-102: `local function recallmarker_remove`. */
function recallmarker_remove(inst: PocketWatchInstance): void {
  // Lua 98
  if (inst.marker !== undefined && inst.marker.isValid()) {
    // Lua 99-100
    inst.marker.RemoveMarker();
    inst.marker = undefined;
  }
}

/** Lua 104-111: `local function recallmarker_ondropped`. */
function recallmarker_ondropped(inst: PocketWatchInstance): void {
  // Lua 105
  if (inst._owner !== undefined) {
    // Lua 106-107
    inst.RemoveEventCallback('ms_respawnedfromghost', inst._respawnedfromghost_handler!, inst._owner);
    inst._owner = undefined;
  }
  // Lua 110
  recallmarker_remove(inst);
}

/** Lua 113-135: `local function recallmarker_create`. */
function recallmarker_create(inst: PocketWatchInstance): void {
  // Lua 114
  recallmarker_remove(inst);
  // Lua 116
  if (inst.components.recallmark!.IsMarked()) {
    // Lua 117
    const owner = inst.components.inventoryitem.GetGrandOwner();
    // Lua 118
    if (owner instanceof PrefabInstance && !owner.hasTag('playerghost')) {
      // Lua 119
      const position = inst.components.recallmark!.GetMarkedPosition();
      // Lua 120
      if (position !== undefined) {
        // Lua 121-122
        const marker = SpawnPrefab('pocketwatch_recall_marker', new Vector3(position.x, position.y, position.z)) as
          | RecallMarkerInstance
          | undefined;
        if (marker === undefined) {
          return;
        }
        inst.marker = marker;
        // Lua 123
        marker.setRotation(Math.floor(Math.random() * 360) + 1);
        // Lua 124
        marker.ShowMarker(owner);
        // Lua 126
        marker.ListenForEvent('death', () => recallmarker_remove(inst), owner);
        // Lua 128-131
        if (inst._owner === undefined) {
          inst._owner = owner;
          inst.ListenForEvent('ms_respawnedfromghost', inst._respawnedfromghost_handler!, owner);
        }
      }
    }
  }
}

/** Lua 137-141: `local function RecallMarkable_GetStatus`. */
function RecallMarkable_GetStatus(
  inst: PocketWatchInstance,
  viewer: { hasTag(tag: string): boolean } | undefined,
): string | undefined {
  // Lua 138
  if (!inst.components.rechargeable.IsCharged()) {
    return 'RECHARGING';
  }
  // Lua 139-140
  if (!viewer?.hasTag('pocketwatchcaster')) {
    return undefined;
  }
  const { recallmark } = inst.components;
  return recallmark?.IsMarked()
    ? recallmark.recall_worldid === GetShardId()
      ? 'MARKED_SAMESHARD'
      : 'MARKED_DIFFERENTSHARD'
    : 'UNMARKED';
}

/** Lua 143-158: `local function MakeRecallMarkable`. */
export function MakeRecallMarkable(inst: PocketWatchInstance): void {
  // Lua 144-145
  const recallmark = addComponent(inst, 'recallmark', RecallMark, () => GetShardId());
  recallmark.onMarkPosition = () => recallmarker_create(inst);
  // Lua 147-150
  inst.ListenForEvent('onputininventory', recallmarker_create);
  inst.ListenForEvent('onownerputininventory', recallmarker_create);
  inst.ListenForEvent('ondropped', recallmarker_ondropped);
  inst.ListenForEvent('onownerdropped', recallmarker_ondropped);
  inst.ListenForEvent('onremove', recallmarker_remove);
  // Lua 152
  inst._respawnedfromghost_handler = () => recallmarker_create(inst);
  // Lua 154
  inst.components.inspectable!.getstatus = (_inst, viewer) =>
    RecallMarkable_GetStatus(inst, viewer as { hasTag(tag: string): boolean } | undefined);
  // Lua 156
  inst.DoTaskInTime(0, () => recallmarker_create(inst));
}

/**
 * Prefab(id, fn): the ground item of the watch's catalog entry, then its fn. The fn's components exist before the saved
 * record is read.
 */
export function pocketWatchPrefab(
  id: PocketWatchId,
  world: ItemPrefabWorld,
  construct: (inst: PocketWatchInstance) => void,
): ItemPrefabDefinition {
  const definition = groundItemPrefab(id, world);
  return {
    ...definition,
    fn: (position, sprites) => {
      const inst = definition.fn(position, sprites);
      if (!(inst instanceof PocketWatchInstance)) {
        throw new Error(`Expected a watch: ${id}`);
      }
      construct(inst);
      return inst;
    },
  };
}
