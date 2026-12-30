import type { ItemEntity } from '@dontstarve-web/inventory';
import type { Object3D } from 'three';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { PocketWatchCastResult } from '../../componets/src/pocketwatch';
import { GetString } from '../../componets/src/stringutil';
import { Trader, type TradeAcceptance } from '../../componets/src/trader';
import { addComponent } from './components';
import type { ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { Launch } from './physics';
import type { PlayerInstance } from './player_common';
import { common_fn, MakeRecallMarkable, pocketWatchPrefab, type PocketWatchInstance } from './pocketwatch_common';
import { PrefabInstance, prefabInstance } from './prefabInstance';
import { SkeletonInstance } from './skeleton';
import { TheSim } from './TheSim';
import { SpawnPrefab } from './SpawnPrefab';

const FRAMES = 1 / 30;

// tuning.lua 5943-5951
export const POCKETWATCH_HEAL_HEALING = 20;
export const POCKETWATCH_HEAL_COOLDOWN = 120;
export const POCKETWATCH_REVIVE_COOLDOWN = 240;
export const POCKETWATCH_WARP_COOLDOWN = 2;
export const POCKETWATCH_RECALL_COOLDOWN = 480;
/** TUNING.HAUNT_SMALL */
const HAUNT_SMALL = 3;
/** TUNING.LAUNCH_SPEED_SMALL */
const LAUNCH_SPEED_SMALL = 3;

/** Lua 29-41: `local function Heal_DoCastSpell`. */
function Heal_DoCastSpell(inst: ItemEntity, doer: PlayerInstance): PocketWatchCastResult {
  // Lua 30
  const { health } = doer.components;
  // Lua 31
  if (health !== undefined && !health.IsDead()) {
    // Lua 32: only Wanda, who has an oldager, casts it.
    doer.components.oldager!.StopDamageOverTime();
    // Lua 33
    health.DoDelta(POCKETWATCH_HEAL_HEALING, true, inst.prefab);
    // Lua 35-36. Not ported: "pocketwatch_heal_fx_mount", as no rider is ported.
    const fx = SpawnPrefab('pocketwatch_heal_fx');
    if (fx) {
      fx.entityParent = doer;
    }
    // Lua 38
    inst.components.rechargeable!.Discharge(POCKETWATCH_HEAL_COOLDOWN);
    // Lua 39
    return true;
  }
  return false;
}

/** Lua 43 */
const MOUNTED_CAST_TAGS = ['pocketwatch_mountedcast'];

/** Lua 45-55: `local function healfn`. */
function healfn(inst: PocketWatchInstance): void {
  // Lua 46
  common_fn(inst, 'pocketwatch_marble', Heal_DoCastSpell, true, MOUNTED_CAST_TAGS);
  // Lua 52
  inst.castfxcolour = [255 / 255, 241 / 255, 236 / 255];
}

/** Lua 58 */
const PLAYERSKELETON_TAG = ['playerskeleton'];

/** Lua 59-71: `local function revive_onActivateResurrection`. */
function revive_onActivateResurrection(_inst: ItemEntity, target: PlayerInstance): void {
  // Lua 60-61
  const { x, y, z } = target.getPosition();
  const playerskeletons = TheSim.FindEntities(x, y, z, dstUnitsToWorld(1), PLAYERSKELETON_TAG);
  // Lua 62
  for (const skeleton of playerskeletons) {
    // Lua 63: skeleton.userid, which SetSkeletonDescription stores.
    if (skeleton instanceof SkeletonInstance && skeleton.description?.userid === target.userid) {
      // Lua 64-66
      skeleton.components.lootdropper?.DropLoot();
      // Lua 67-68
      skeleton.remove();
      break;
    }
  }
}

// Not ported (Lua 73-109): pocketwatch_revive_reviver, which only a ghost that died on the other shard is given. A death
// is remembered for the session that saw it (player_common_extensions.ts), so no ghost here has one of another shard.
// function revive_revivier_onActivateResurrection(inst: ItemEntity, target: PlayerInstance): void {
//   // Lua 74
//   revive_onActivateResurrection(inst, target);
//   // Lua 75
//   inst.remove();
// }
// function ReviveOwner(inst: ItemEntity): void {
//   // Lua 79: local owner = inst.components.inventoryitem:GetGrandOwner()
//   // Lua 80-83: if owner == nil or not owner:HasTag("playerghost") then inst:Remove() return end
//   // Lua 84-86: if owner.last_death_shardid == TheShard:GetShardId() then
//   //   owner:PushEvent("respawnfromghost", { source = inst })
//   // end
// }
// function revive_reviverfn(): ItemEntity {
//   // Lua 101-102: inst:AddComponent("inventoryitem"); inst.components.inventoryitem:SetSinks(true)
//   // Lua 104: inst:ListenForEvent("activateresurrection", revive_revivier_onActivateResurrection)
//   // Lua 106: inst:DoTaskInTime(0, ReviveOwner)
// }

/** Lua 113-116: `local function Revive_CanTarget`. */
function Revive_CanTarget(
  _inst: ItemEntity,
  _doer: object,
  target: { hasTag(tag: string): boolean } | undefined,
): boolean {
  // Lua 115
  return target !== undefined && target.hasTag('playerghost') && !target.hasTag('reviving');
}

/** The target of a cast, as the player the revive needs. */
function castTarget(target: object | undefined): PrefabInstance | undefined {
  return target instanceof PrefabInstance ? target : undefined;
}

/** Lua 118-133: `local function Revive_DoCastSpell`. */
function Revive_DoCastSpell(inst: ItemEntity, doer: PlayerInstance, cast?: object): PocketWatchCastResult {
  const target = castTarget(cast);
  // Lua 119
  if (target !== undefined && Revive_CanTarget(inst, doer, target) && inst.components.pocketwatch!.inactive) {
    // Not ported (Lua 120-123): see pocketwatch_revive_reviver above.
    //   if target.last_death_shardid ~= nil and target.last_death_shardid ~= TheShard:GetShardId() then
    //     target.components.inventory:GiveItem(SpawnPrefab("pocketwatch_revive_reviver"))
    //   end
    // Lua 125
    target.PushEvent('respawnfromghost', { source: inst, from_haunt: doer === target });
    // Lua 127
    inst.components.rechargeable!.Discharge(POCKETWATCH_REVIVE_COOLDOWN);
    // Lua 128
    return true;
  }
  // Lua 131
  return { ok: false, reason: 'REVIVE_FAILED' };
}

/** Lua 135-144: `local function Revive_OnHaunt`. */
function Revive_OnHaunt(inst: ItemEntity, haunter: { hasTag(tag: string): boolean; getPosition?(): never }): void {
  // Lua 136
  inst.components.hauntable!.SetHauntValueForHaunt(HAUNT_SMALL);
  // Lua 137
  if (
    haunter.hasTag('pocketwatchcaster') &&
    inst.components.pocketwatch!.CastSpell(haunter as unknown as PlayerInstance, haunter) === true
  ) {
    // Lua 138
    inst.components.lootdropper!.DropLoot();
    // Lua 139
    SpawnPrefab('brokentool', inst.getPosition());
    // Lua 140
    inst.remove();
  } else {
    // Lua 142
    Launch(inst, haunter, LAUNCH_SPEED_SMALL);
  }
}

/** Lua 146-165: `local function revivefn`. */
function revivefn(inst: PocketWatchInstance): void {
  // Lua 147
  common_fn(inst, 'pocketwatch_wood', Revive_DoCastSpell, false, MOUNTED_CAST_TAGS);
  // Lua 149
  inst.GetActionVerb_CAST_POCKETWATCH = 'REVIVER';
  // Lua 150
  inst.pocketwatch_CanTarget = Revive_CanTarget;
  // Lua 156
  inst.castfxcolour = [219 / 255, 153 / 255, 109 / 255];
  // Lua 158
  inst.components.pocketwatch.CanCastFn = (watch, doer, target) => Revive_CanTarget(watch, doer, castTarget(target));
  // Lua 160
  inst.components.hauntable!.SetOnHauntFn((_inst, haunter) => {
    Revive_OnHaunt(inst, haunter as Parameters<typeof Revive_OnHaunt>[1]);
    return true;
  });
  // Lua 162: the event names the player by its model.
  inst.ListenForEvent('activateresurrection', (_inst, guy) => {
    const target = prefabInstance<PlayerInstance>(guy as Object3D);
    if (target !== undefined) {
      revive_onActivateResurrection(inst, target);
    }
  });
}

/** Lua 219-224: `local function DelayedMarkTalker`. */
export function DelayedMarkTalker(player: PlayerInstance): void {
  // Lua 221: if the player starts moving right away then we can skip this
  if (player.sg === undefined || player.sg.hasStateTag('idle')) {
    // Lua 222
    const line = GetString(player, 'ANNOUNCE_POCKETWATCH_MARK');
    if (line !== undefined) {
      player.components.talker?.Say(line);
    }
  }
}

/** Lua 239-245: the cast that marks where the caster stands, which the recall and the portal watch share. */
export function MarkCasterPosition(inst: ItemEntity, doer: PlayerInstance): PocketWatchCastResult {
  // Lua 239
  const { x, y, z } = doer.getPosition();
  // Lua 240
  const success = inst.components.recallmark!.MarkPosition(x, y, z);
  // Lua 241
  if (success) {
    // Lua 242
    inst.SoundEmitter!.PlaySound('wanda2/characters/wanda/watch/MarkPosition');
    // Lua 243
    doer.DoTaskInTime(12 * FRAMES, () => DelayedMarkTalker(doer));
  }
  // Lua 245
  return success;
}

/** Lua 226-247: `local function Recall_DoCastSpell`. */
function Recall_DoCastSpell(inst: ItemEntity, doer: PlayerInstance): PocketWatchCastResult {
  // Lua 227
  const recallmark = inst.components.recallmark!;
  // Lua 229
  if (recallmark.IsMarked()) {
    // Lua 230, 235-236
    const shard = inst.worldServices?.shard;
    if (shard !== undefined && !shard.isWorldAvailable(recallmark.recall_worldid!)) {
      return { ok: false, reason: 'SHARD_UNAVAILABLE' };
    }
    // Lua 231
    inst.components.rechargeable!.Discharge(POCKETWATCH_RECALL_COOLDOWN);
    // Lua 233
    doer.sg.statemem.warpback = {
      dest_worldid: recallmark.recall_worldid,
      dest_x: recallmark.recall_x!,
      dest_y: 0,
      dest_z: recallmark.recall_z!,
      reset_warp: true,
    };
    // Lua 234
    return true;
  }
  return MarkCasterPosition(inst, doer);
}

/** Lua 249-258: `local function Recall_ItemTradeTest`. */
function Recall_ItemTradeTest(_inst: object, item: { readonly prefab: string } | undefined): TradeAcceptance {
  // Lua 250-251
  if (item === undefined) {
    return { ok: false };
  }
  // Lua 252-253
  if (!item.prefab.endsWith('gem')) {
    return { ok: false, reason: 'NOTGEM' };
  }
  // conventions-allow prefab-id-branch: pocketwatch.lua 254 compares the same prefab.
  if (item.prefab !== 'purplegem') {
    // Lua 255
    return { ok: false, reason: 'WRONGGEM' };
  }
  // Lua 257
  return { ok: true };
}

/** Lua 260-275: `local function Recall_OnGemGiven`. */
function Recall_OnGemGiven(inst: PocketWatchInstance, giver: object | undefined): void {
  const { slot } = inst.components.inventoryitem;
  const at = inst.getPosition().clone();
  // Lua 261: on the ground it is spawned where Lua 270-272 puts it.
  const portal_watch = slot
    ? inst.worldServices?.spawnItem?.({ itemId: 'pocketwatch_portal', count: 1 })
    : (SpawnPrefab('pocketwatch_portal', at) as ItemEntity | undefined);
  if (portal_watch === undefined) {
    return;
  }
  // Lua 262
  portal_watch.onPreBuilt?.(portal_watch, giver, new Map([['pocketwatch_recall', [inst]]]));
  // Lua 267, 271
  inst.remove();
  // Lua 264-268: the holder's slot the watch was in.
  slot?.GiveItem?.(portal_watch, slot.address);
  // Lua 274
  portal_watch.SoundEmitter!.PlaySound('dontstarve/common/telebase_gemplace');
}

// Not ported (Lua 277-279): the project's Builder keeps no learned recipes, so making a recall watch teaches none.
// function Recall_OnBuiltFn(inst: ItemEntity, builder: PlayerInstance): void {
//   // Lua 278: builder.components.builder:AddRecipe("pocketwatch_portal")
// }

/** Lua 281-284: `local function Recall_GetActionVerb`. */
export function Recall_GetActionVerb(inst: ItemEntity): string {
  // Lua 282-283
  return inst.hasTag('recall_unmarked') ? 'RECALL_MARK' : 'RECALL';
}

/** Lua 286 */
const RECALL_WATCH_TAGS = ['pocketwatch_warp_casting', 'gemsocket'];

/** Lua 288-306: `local function recallfn`. */
function recallfn(inst: PocketWatchInstance): void {
  // Lua 289
  common_fn(inst, 'pocketwatch_recall', Recall_DoCastSpell, true, RECALL_WATCH_TAGS);
  // Lua 291
  inst.GetActionVerb_CAST_POCKETWATCH = Recall_GetActionVerb;
  // Lua 297-299
  const trader = addComponent(inst, 'trader', Trader);
  trader.SetAbleToAcceptTest(Recall_ItemTradeTest);
  trader.SetOnAccept((_inst, giver) => Recall_OnGemGiven(inst, giver as object | undefined));
  // Not ported (Lua 301): inst.OnBuiltFn = Recall_OnBuiltFn
  // Lua 303
  MakeRecallMarkable(inst);
}

/** Lua 368-382: `local function Warp_DoCastSpell`. */
function Warp_DoCastSpell(inst: ItemEntity, doer: PlayerInstance): PocketWatchCastResult {
  // Lua 369
  const position = doer.components.positionalwarp?.GetHistoryPosition(false);
  // Lua 370
  if (position !== undefined) {
    // Lua 371
    inst.components.rechargeable!.Discharge(POCKETWATCH_WARP_COOLDOWN);
    // Lua 372
    doer.sg.statemem.warpback = { dest_x: position.x, dest_y: position.y, dest_z: position.z };
    // Lua 373
    return true;
  }
  // Not ported (Lua 376-380): no vault or wagpunk arena is ported, so teleporting is always permitted.
  //   if not IsTeleportingPermittedFromPointToPoint(tx, ty, tz, tx, ty, tz) then
  //     return false, "NO_TELEPORT_ZONE"
  //   end
  // Lua 381
  return { ok: false, reason: 'WARP_NO_POINTS_LEFT' };
}

/** Lua 384 */
const WARP_WATCH_TAGS = ['pocketwatch_warp', 'pocketwatch_warp_casting'];

/** Lua 386-391: `local function warp_hidemarker`. */
function warp_hidemarker(inst: PocketWatchInstance): void {
  // Lua 387
  if (inst.marker_owner !== undefined && inst.marker_owner.isValid()) {
    // Lua 388
    inst.marker_owner.PushEvent('hide_warp_marker');
  }
  // Lua 390
  inst.marker_owner = undefined;
}

/** Lua 394-401: `local function warp_showmarker`. */
function warp_showmarker(inst: PocketWatchInstance): void {
  // Lua 395
  warp_hidemarker(inst);
  // Lua 397
  const owner = inst.components.inventoryitem.GetGrandOwner();
  inst.marker_owner = owner instanceof PrefabInstance ? owner : undefined;
  // Lua 398-400
  inst.marker_owner?.PushEvent('show_warp_marker');
}

/** Lua 403-419: `local function warpfn`. */
function warpfn(inst: PocketWatchInstance): void {
  // Lua 404
  common_fn(inst, 'pocketwatch_warp', Warp_DoCastSpell, true, WARP_WATCH_TAGS);
  // Lua 406
  inst.GetActionVerb_CAST_POCKETWATCH = 'WARP';
  // Lua 412-416
  inst.ListenForEvent('onputininventory', warp_showmarker);
  inst.ListenForEvent('onownerputininventory', warp_showmarker);
  inst.ListenForEvent('ondropped', warp_hidemarker);
  inst.ListenForEvent('onownerdropped', warp_hidemarker);
  inst.ListenForEvent('onremove', warp_hidemarker);
}

/** Lua 423-428. */
export function pocketWatchPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  return {
    pocketwatch_heal: pocketWatchPrefab('pocketwatch_heal', world, healfn),
    pocketwatch_revive: pocketWatchPrefab('pocketwatch_revive', world, revivefn),
    pocketwatch_warp: pocketWatchPrefab('pocketwatch_warp', world, warpfn),
    pocketwatch_recall: pocketWatchPrefab('pocketwatch_recall', world, recallfn),
  };
}
