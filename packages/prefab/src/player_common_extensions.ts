import { STARTING_TEMP } from '../../componets/src/temperatureoverrider';
import { WilsonStateGraph } from '../../stategraphs/src/SGwilson';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { EntityEventData } from '../../componets/src/entityEvents';
import { addComponent, removeComponent } from './components';
import * as THREE from 'three';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import type { PrefabInstance } from './prefabInstance';
import type { AttunableTarget } from '../../componets/src/attunable';
import { RESURRECTIONSTATUE_CONFIG } from './generated/resurrectionstatue.schema';
import { DefaultKnockoutTest, Grogginess, type GrogginessInst } from '../../componets/src/grogginess';
import { SkeletonInstance } from './skeleton';
import { MakeCharacterPhysics, MakeTinyGhostPhysics, WORLD_SCALE } from './standardcomponents';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { isGhostValidAction } from '../../stategraphs/src/actions';
import { AddSlipperyFeet, cancelEmote, type PlayerInstance, type PlayerWithInventory } from './player_common';
import { ItemEntity } from '@dontstarve-web/inventory';
import { GetShardId } from './shard';
import { SpawnPrefab } from './SpawnPrefab';

/** Lua 12-14: `local function ShouldKnockout`. */
export function ShouldKnockout(inst: GrogginessInst): boolean {
  return DefaultKnockoutTest(inst) && !inst.sg!.hasStateTag('yawn');
}

/** Lua 22-38: `local function ConfigurePlayerLocomotor`. */
export function ConfigurePlayerLocomotor(inst: PlayerInstance): void {
  const locomotor = inst.components.locomotor!;
  // Not ported (Lua 23-24): the local player has no pathfinder or slow multiplier.
  //   inst.components.locomotor:SetSlowMultiplier(0.6)
  //   inst.components.locomotor.pathcaps = { player = true, ignorecreep = true }
  // Lua 25-26
  locomotor.walkspeed = dstUnitsToWorld(4);
  locomotor.runspeed = dstUnitsToWorld(6);
  // Not ported (Lua 27-28): road and creep speed bonuses.
  //   inst.components.locomotor.fasteronroad = true
  //   inst.components.locomotor:SetFasterOnCreep(inst:HasTag("spiderwhisperer"))
  // Lua 29-30
  locomotor.SetTriggersCreep(!inst.hasTag('spiderwhisperer'));
  locomotor.SetAllowPlatformHopping(true);
  // The scene locomotor performs the hops; bindPlayerLocomotor sets Lua 31-32 on it.
  inst.locomotor?.SetAllowPlatformHopping(true);
  // Not ported (Lua 33-37): directional events and extra character configuration.
  //   inst.components.locomotor.pusheventwithdirection = true
  //   if inst.ExtraConfigurePlayerLocomotor ~= nil then
  //   inst.ExtraConfigurePlayerLocomotor(inst)
  //   end
}

/** Lua 40-49: `local function ConfigureGhostLocomotor`. */
function ConfigureGhostLocomotor(inst: PlayerInstance): void {
  const locomotor = inst.components.locomotor!;
  // Not ported (Lua 41-42): the local player has no pathfinder or slow multiplier.
  //   inst.components.locomotor:SetSlowMultiplier(0.6)
  //   inst.components.locomotor.pathcaps = { player = true, ignorecreep = true }
  // Lua 43-44
  locomotor.walkspeed = dstUnitsToWorld(4);
  locomotor.runspeed = dstUnitsToWorld(6);
  // Not ported (Lua 45): road speed bonus.
  //   inst.components.locomotor.fasteronroad = false
  // Lua 46-47. A hop would end in the living character's collision mask.
  locomotor.SetTriggersCreep(false);
  locomotor.SetAllowPlatformHopping(false);
  inst.locomotor?.SetAllowPlatformHopping(false);
  // Not ported (Lua 48): directional events.
  //   inst.components.locomotor.pusheventwithdirection = true
}

/** Lua 192-265: `local function OnPlayerDeath`. */
export function OnPlayerDeath(inst: PlayerInstance, data: EntityEventData['death']): void {
  // Lua 193-196
  if (inst.hasTag('playerghost')) {
    return;
  }
  // Not ported (Lua 198-200): console achievements.
  //   if IsConsole() then
  //   TheGameService:NotifyProgress("dayssurvived",inst.components.age:GetAgeInDays(), inst.userid)
  //   end
  // Lua 202
  inst.ClearBufferedAction();
  // Not ported (Lua 204-225): revivable corpses, character-specific saves and inventory windows.
  //   if inst.components.revivablecorpse then
  //   inst.components.inventory:Hide()
  //   else
  //   if inst.components.skilltreeupdater:IsActivated("winona_charlie_2") then
  //   local rose = inst.components.inventory:FindItem(IsCharlieRose)
  //   if rose then
  //   if rose.components.stackable then
  //   rose.components.stackable:Get():Remove()
  //   else
  //   rose:Remove()
  //   end
  //   inst.charlie_vinesave = true
  //   end
  //   elseif inst.components.skilltreeupdater:IsActivated("wx78_ghostrevive_2") then
  //   if inst.components.upgrademoduleowner and inst.components.upgrademoduleowner:IsChargeMaxed() then
  //   inst.wx78_backupbody_save = true
  //   end
  //   end
  //   if inst.charlie_vinesave then
  //   inst.components.inventory:Hide()
  //   else
  //   inst.components.inventory:Close()
  // Lua 226
  inst.components.age?.PauseAging();
  // Not ported (Lua 229-231): multiplayer popups and client identity.
  //   inst:PushEvent("ms_closepopups")
  //   inst.deathclientobj = TheNet:GetClientTableForUser(inst.userid)
  // Lua 232
  inst.deathcause = data?.cause ?? 'unknown';
  // Lua 233-234
  inst.last_death_position = inst.getPosition().clone();
  inst.last_death_shardid = GetShardId();
  // Not ported (Lua 235-264): player killer and announcement metadata.
  //   if data == nil or data.afflicter == nil then
  //   inst.deathpkname = nil
  //   elseif data.afflicter.overridepkname ~= nil then
  //   inst.deathpkname = data.afflicter.overridepkname
  //   inst.deathbypet = data.afflicter.overridepkpet
  //   else
  //   local killer = data.afflicter.components.follower ~= nil and data.afflicter.components.follower:GetLeader() or nil
  //   if killer ~= nil and
  //   killer.components.petleash ~= nil and
  //   killer.components.petleash:IsPet(data.afflicter) then
  //   inst.deathbypet = true
  //   else
  //   killer = data.afflicter
  //   end
  //   inst.deathpkname = killer:HasTag("player") and killer:GetDisplayName() or nil
  //   end
  //   if not (inst.ghostenabled or inst.components.revivablecorpse or inst.charlie_vinesave) then
  //   if inst.deathcause ~= "file_load" then
  //   inst.player_classified:AddMorgueRecord()
  //   local announcement_string = GetNewDeathAnnouncementString(inst, inst.deathcause, inst.deathpkname, inst.deathbypet)
  //   if announcement_string ~= "" then
  //   TheNet:AnnounceDeath(announcement_string, inst.entity)
  //   end
  //   end
  //   DeleteUserSession(inst)
  //   end
}

/** player_common_extensions.lua GhostActionFilter: pushed when dying, popped by CommonActualRez. */
const GhostActionFilter = isGhostValidAction;

/** playeractionpicker.lua ACTION_FILTER_PRIORITIES.ghost */
const GHOST_ACTION_FILTER_PRIORITY = 99;

/** tuning.lua GHOST_LIGHT_OVERRIDE / RESURRECT_HEALTH. */
export const GHOST_LIGHT_OVERRIDE = 0.5;
export const RESURRECT_HEALTH = 50;

/** inst:Hide() / inst:Show(). */
function setHidden(inst: PlayerInstance, hidden: boolean): void {
  inst.sprite.setVisible(!hidden);
}

/** inst.Physics:Teleport(x, y, z): the transform moves, the body follows at once and stops. */
export function Teleport(inst: PlayerInstance, position: ReadonlyVector3): void {
  inst.setPosition(position.x, inst.position.y, position.z);
  inst.physics.Teleport();
  inst.physicsBody?.velocity.set(0, inst.physicsBody.velocity.y, 0);
}

/** The prefab's own build, which the player draws until its skinner sets the skin. */
/**
 * player_classified.lua fns.SetGhostMode: isghostmode:set(isghostmode). Its OnGhostModeDirty gives the player's
 * playervision SetGhostVision; the HUD follows the ghostMode signal.
 */
function SetGhostMode(inst: PlayerInstance, isghostmode: boolean): void {
  inst.ghostMode.set(isghostmode);
  inst.components.playervision?.SetGhostVision(isghostmode);
}

export function PlayerBuild(inst: PlayerInstance): string {
  return `dynamic/${inst.prefab}.zip`;
}

/** AnimState:SetBank("ghost") + skinner ghost_skin + SetStateGraph("SGwilsonghost"); `loading` is inst.loading_ghost. */
export function makeGhost(inst: PlayerInstance, loading = false): void {
  if (inst.sg.isGhost) {
    return;
  }
  cancelEmote(inst);
  inst.AnimState.SetBank('ghost');
  inst.components.skinner!.SetSkinMode(inst.overrideghostskinmode ?? 'ghost_skin');
  inst.SetStateGraph(inst => new WilsonStateGraph(inst, 'appear', loading));
}

/** DoActualRez: the living bank and skin, SetStateGraph("SGwilson") and the source's rebirth state. */
export function makeAlive(
  inst: PlayerInstance,
  state: 'portal_rez' | 'amulet_rebirth' | 'rebirth' | 'rewindtime_rebirth' | 'wakeup' = 'portal_rez',
  source?: RezSource,
): void {
  if (!inst.sg.isGhost) {
    return;
  }
  // player_common.lua ApplySkinOverrides
  if (inst.CustomSetSkinMode) {
    inst.CustomSetSkinMode(inst.overrideskinmode ?? 'normal_skin');
  } else {
    inst.AnimState.SetBank('wilson');
    inst.components.skinner!.SetSkinMode(inst.overrideskinmode ?? 'normal_skin', 'wilson');
  }
  inst.SetStateGraph(inst => new WilsonStateGraph(inst, state, false, source));
}

/** player_common_extensions.lua SpawnDeathProduct: skeleton_player at the death point, described with the character, name and cause. */
function SpawnDeathProduct(inst: PlayerInstance, position: THREE.Vector3): void {
  if (inst.skeleton_prefab === undefined) {
    return;
  }
  const skel = SpawnPrefab(inst.skeleton_prefab, position);
  if (skel instanceof SkeletonInstance) {
    skel.SetSkeletonDescription(inst.prefab, inst.transform.model.name, inst.deathcause);
  }
}

/**
 * player_common_extensions.lua OnMakePlayerGhost, ghost branch of the makeplayerghost event: leave a skeleton, play die_fx,
 * switch to the ghost bank, light and stategraph, run CommonPlayerDeath and enter ghost mode. `loading` resumes a saved
 * ghost: no skeleton or die_fx, no appear animation, and the saved stats are kept.
 * Not ported: death announcement, morgue record, user session, the playercorpse branch, and components the player lacks
 * here (burnable, freezable, propagator, sheltered, frostybreather).
 */
export function OnMakePlayerGhost(inst: PlayerInstance, data?: { skeleton?: boolean; loading?: boolean }): void {
  if (inst.hasTag('playerghost')) {
    return;
  }
  const position = new THREE.Vector3(inst.position.x, 0, inst.position.z);
  const loading = data?.loading === true;
  if (data?.skeleton) {
    SpawnDeathProduct(inst, position);
  }
  if (!loading) {
    SpawnPrefab('die_fx', position);
  }

  makeGhost(inst, loading);
  inst.sprite.setLightOverride(GHOST_LIGHT_OVERRIDE);
  setGhostLight(inst, true);
  // Lua 717
  inst.DynamicShadow?.Enable(false);

  // CommonPlayerDeath, Lua 641-651
  removeComponent(inst, 'grogginess');
  removeComponent(inst, 'slipperyfeet');
  // Lua 644
  inst.components.moisture?.ForceDry(true, inst);
  inst.components.debuffable?.Enable(false);
  inst.components.age?.PauseAging();
  const { health, hunger, sanity } = inst.stats;
  health.SetInvincible(true);
  health.canheal = false;
  if (!loading) {
    sanity.SetPercent(0.5);
    hunger.SetPercent(2 / 3);
  }
  hunger.Pause();
  // Lua 667-669
  inst.components.temperature?.SetTemp(STARTING_TEMP);
  sanity.ignore = true;

  // Lua 721 is MakeGhostPhysics(inst, 1, .5), whose mask keeps CHARACTERS and GIANTS. By project decision a player ghost
  // passes through creatures too, instead of pushing rabbits along.
  MakeTinyGhostPhysics(inst, 1, 0.5);
  inst.components.playeractionpicker?.PushActionFilter(GhostActionFilter, GHOST_ACTION_FILTER_PRIORITY);
  inst.addTag('playerghost');
  if (!loading) {
    health.SetCurrentHealth(RESURRECT_HEALTH * (inst.resurrect_multiplier ?? 1));
  }
  // The death state disabled the controller; a ghost can move and act.
  inst.controllerEnabled = true;
  SetGhostMode(inst, true);
  ConfigureGhostLocomotor(inst);
  inst.PushEvent('ms_becameghost', undefined);
}

// Light:SetIntensity(.6) SetRadius(.5) SetFalloff(.6) SetColour(180/255, 195/255, 225/255)
const GHOST_LIGHT = {
  radius: 0.5 * WORLD_SCALE,
  intensity: 0.6,
  falloff: 0.6,
  colour: [180 / 255, 195 / 255, 225 / 255],
} as const;

/** inst.Light:Enable(enabled) for the ghost's light. */
export function setGhostLight(inst: PrefabInstance, enabled: boolean): void {
  inst.light.set(enabled ? GHOST_LIGHT : null);
}

/** tuning.lua PORTAL_HEALTH_PENALTY */
export const PORTAL_HEALTH_PENALTY = 0.25;

/** What a resurrector (the multiplayer portal, a haunted amulet or a meat effigy) offers the ghost. */
export interface RezSource {
  /** The resurrector's prefab, which OnRespawnFromGhost and DoActualRez branch on. */
  readonly prefab?: string;
  isValid(): boolean;
  /** inst:IsInLimbo: a held amulet is no rez source until it is back on the ground. */
  readonly inlimbo?: boolean;
  /** source:GetSkinBuild() */
  readonly skinId?: string;
  readonly components?: {
    readonly attunable?: Pick<AttunableTarget, 'GetAttunableTag'>;
    readonly inventoryitem?: object;
  };
  /** The source's ground position. */
  readonly position: ReadonlyVector3;
  hasTag(tag: string): boolean;
  PushEvent(name: string, data?: unknown): void;
}

/** player_common_extensions.lua revert: OnRespawnFromGhost's changes undone when the source has gone. */
function revertRespawn(inst: PlayerInstance): void {
  inst.ShowHUD(true);
  inst.controllerEnabled = true;
  inst.remoterezsource = false;
}

/** Revert DoMoveToRezSource as well, back to the haunting ghost. */
function revertMove(inst: PlayerInstance): void {
  revertRespawn(inst);
  setHidden(inst, false);
  setGhostLight(inst, true);
  inst.sg.goToState('haunt');
}

/**
 * player_common_extensions.lua OnRespawnFromGhost (event `respawnfromghost`), for the multiplayer_portal source:
 * lock the controls and HUD, then after 9 frames move to the portal (DoMoveToRezSource) and, 51 frames later through
 * DoRezDelay's .35 second checks, resurrect (DoActualRez). The `amulet` source takes the same path and ends in the
 * amulet_rebirth state, a `resurrectionstatue` in rebirth. From the remoteresurrect state the ghost leaves at once and
 * waits 24 frames there. A second chance watch takes the ghost back to where it died (DoMoveToRezPosition). Other
 * resurrectors (stones, gravestones, wx78 backup body, telltale heart) are not ported and are ignored.
 */
export function OnRespawnFromGhost(inst: PlayerInstance, data?: { source?: RezSource; from_haunt?: boolean }): void {
  const source = data?.source;
  if (
    !inst.hasTag('playerghost') ||
    !source ||
    !(
      source.prefab === 'amulet' ||
      source.prefab === 'pocketwatch_revive' ||
      source.prefab === 'pocketwatch_revive_reviver' ||
      source.prefab === RESURRECTIONSTATUE_CONFIG.prefab ||
      source.hasTag('multiplayer_portal')
    )
  ) {
    return;
  }
  inst.addTag('reviving');
  inst.ShowHUD(false);
  inst.controllerEnabled = false;
  inst.sg.addStateTag('busy');
  // Lua 581-582
  if (inst.sg.stateName === 'remoteresurrect') {
    inst.DoTaskInTime(0, () => DoMoveToRezSource(inst, source, 24 * FRAMES));
  } else if (source.prefab === 'pocketwatch_revive') {
    // Lua 596-602
    const delay = (inst.skeleton_prefab === undefined ? 15 : 60) * FRAMES;
    if (!data.from_haunt) {
      inst.sg.goToState('start_rewindtime_revive');
      inst.DoTaskInTime(24 * FRAMES, () => DoMoveToRezPosition(inst, source, delay));
    } else {
      inst.ScreenFade?.(false, 1);
      inst.DoTaskInTime(9 * FRAMES, () => DoMoveToRezPosition(inst, source, delay, true));
    }
  } else if (source.prefab === 'pocketwatch_revive_reviver') {
    // Lua 604
    inst.DoTaskInTime(0, () => DoActualRez(inst, undefined, source));
  } else {
    inst.DoTaskInTime(9 * FRAMES, () => DoMoveToRezSource(inst, source, 51 * FRAMES));
  }
  // Not ported (Lua 607-613): inst.rezsource, the name in the resurrection announcement.
  // Lua 615-620
  const tag = source.components?.attunable?.GetAttunableTag();
  inst.remoterezsource = tag === 'remoteresurrector' || tag === 'gravestoneresurrector';
}

function DoMoveToRezSource(inst: PlayerInstance, source: RezSource, delay: number): void {
  if (!source.isValid() || source.inlimbo) {
    revertRespawn(inst);
    // Revert "remoteresurrect" state
    if (inst.sg.stateName === 'remoteresurrect') {
      inst.sg.goToState('haunt');
    }
    return;
  }
  setHidden(inst, true);
  setGhostLight(inst, false);
  Teleport(inst, source.position);
  // Not ported: the camera has no per-player distance. inst:SetCameraDistance(24)
  if (inst.sg.stateName === 'remoteresurrect') {
    inst.SnapCamera?.();
  }
  if (inst.sg.statemem.faded) {
    inst.sg.statemem.faded = false;
    inst.ScreenFade?.(true, 1);
  }
  DoRezDelay(inst, source, delay);
}

/** Lua 520-551: `local function DoMoveToRezPosition`. */
function DoMoveToRezPosition(inst: PlayerInstance, item: RezSource, delay: number, fade_in?: boolean): void {
  // Lua 521-522
  setHidden(inst, true);
  setGhostLight(inst, false);
  // Lua 523-524. A ghost loaded from a save has not died in this session.
  if (inst.last_death_position !== undefined && inst.last_death_shardid === GetShardId()) {
    // Lua 525-526. Not ported: inst:SetCameraDistance(24)
    Teleport(inst, inst.last_death_position);
    inst.SnapCamera?.();
    // Lua 529-532
    if (inst.sg.statemem.faded || fade_in) {
      inst.sg.statemem.faded = false;
      inst.ScreenFade?.(true, 1);
    }
    // Lua 534
    inst.DoTaskInTime(delay, () => DoActualRez(inst, undefined, item));
  } else {
    // Not ported (Lua 535-540): a death on the other shard. The position lasts only for the session that recorded it.
    // Lua 542, 545
    if (fade_in) {
      inst.ScreenFade?.(true, 1);
    }
    inst.DoTaskInTime(0, () => DoActualRez(inst, undefined, item));
  }
}

function DoRezDelay(inst: PlayerInstance, source: RezSource, delay: number): void {
  if (!source.isValid() || source.inlimbo) {
    revertMove(inst);
  } else if (delay <= 0) {
    DoActualRez(inst, source);
  } else {
    inst.DoTaskInTime(Math.min(delay, 0.35), () => DoRezDelay(inst, source, delay - 0.35));
  }
}

/**
 * inventory.lua Equip(item) into an occupied slot: the worn item goes back into the inventory (dropped when it cannot),
 * then the source is worn.
 */
function EquipRezSource(inst: PlayerInstance, item: ItemEntity | undefined): boolean {
  const inventory = inst.components.inventory,
    slot = item?.components.equippable?.equipslot;
  if (!inventory || !item || !slot) {
    return false;
  }
  const worn = inventory.Unequip(slot);
  if (worn && !inventory.GiveItem(worn)) {
    inventory.DropItem(worn, true);
  }
  return inventory.Equip(item);
}

/**
 * DoActualRez, then CommonActualRez: die_fx at the source, the living bank and skin, `activateresurrection` on the
 * source, then the amulet (equipped, amulet_rebirth), the effigy (rebirth) or the portal (PORTAL_HEALTH_PENALTY, `rez_player`, portal_rez).
 * Not ported: the player_classified map explorer, burnable/freezable/sheltered/debuffable and the rez announcement.
 */
function DoActualRez(inst: PlayerInstance, source: RezSource | undefined, item?: RezSource): void {
  const { x, z } = (source ?? inst).position;
  const position = new THREE.Vector3(x, 0, z);
  const amulet = source?.prefab === 'amulet';
  const effigy = source?.prefab === RESURRECTIONSTATUE_CONFIG.prefab;
  // The amulet is worn before the state that consumes it; one that cannot be worn leaves the ghost haunting.
  if (amulet && !EquipRezSource(inst, source instanceof ItemEntity ? source : undefined)) {
    revertMove(inst);
    return;
  }
  SpawnPrefab('die_fx', position);
  setHidden(inst, false);
  Teleport(inst, position);
  SetGhostMode(inst, false);
  // Lua 360
  inst.DynamicShadow?.Enable(true);
  inst.sprite.setLightOverride(0);
  // Lua 347, 399
  (source ?? item)?.PushEvent('activateresurrection', inst.transform.model);
  if (source && !amulet && !effigy) {
    inst.stats.health.DeltaPenalty(PORTAL_HEALTH_PENALTY);
    source.PushEvent('rez_player');
  }
  setGhostLight(inst, false);
  MakeCharacterPhysics(inst, 75, 0.5);
  if (source) {
    makeAlive(inst, amulet ? 'amulet_rebirth' : effigy ? 'rebirth' : 'portal_rez', source);
  } else {
    // Lua 401-409. Not ported: the telltale heart's reviver_rebirth, and wereplayer.
    makeAlive(inst, inst.hasTag('wereplayer') ? 'wakeup' : 'rewindtime_rebirth');
    SpawnPrefab('pocketwatch_ground_fx', position);
  }

  // CommonActualRez
  inst.components.playeractionpicker?.PopActionFilter(GhostActionFilter);
  // Lua 274-279
  inst.components.age?.ResumeAging();
  inst.stats.health.canheal = true;
  inst.stats.hunger.Resume();
  // Lua 281-283: nil param will resume temp
  inst.components.temperature?.SetTemp();
  // Lua 294-296
  const grogginess = addComponent(inst, 'grogginess', Grogginess);
  grogginess.SetResistance(3);
  grogginess.SetKnockOutTest(ShouldKnockout);
  // Lua 298-309
  AddSlipperyFeet(inst);
  // Lua 300
  inst.components.moisture?.ForceDry(false, inst);
  inst.components.debuffable?.Enable(true);
  inst.stats.sanity.ignore = false;
  ConfigurePlayerLocomotor(inst);
  inst.remoterezsource = false;
  // Lua 320-321
  inst.last_death_position = undefined;
  inst.last_death_shardid = undefined;
  inst.removeTag('playerghost');
  inst.removeTag('reviving');
  inst.PushEvent('ms_respawnedfromghost', undefined);
}

declare module '../../componets/src/entityEvents' {
  interface EntityEventData {
    /** SGwilson death / player_common OnLoad: the player becomes a ghost, with a skeleton or while loading a ghost save. */
    makeplayerghost: { readonly skeleton?: boolean; readonly loading?: boolean } | undefined;
    /** hauntable / resurrectors: the ghost comes back to life from `source`. */
    respawnfromghost: { readonly source?: RezSource; readonly from_haunt?: boolean } | undefined;
  }
}

// Lua 859-886. Both selectable survivors have inventory slots.
export function GivePlayerStartingItems(
  inst: PlayerWithInventory,
  items?: readonly string[],
  starting_item_skins?: Readonly<Record<string, string>>,
) {
  const inventory = inst.components.inventory;
  if (items?.length && inventory.GetNumSlots() > 0) {
    for (const v of items) {
      const skinId = starting_item_skins?.[v];
      inventory.GiveItem(inventory.entities.create({ itemId: v, count: 1, skinId }));
    }
  }
}

/** Lua 1298-1308: `local function SetupBaseSymbolVisibility`. */
export function SetupBaseSymbolVisibility(inst: PrefabInstance): void {
  // Lua 1299: inst.AnimState:Hide("ARM_carry")
  inst.AnimState.Hide('ARM_carry');
  // Lua 1300: inst.AnimState:Hide("HAT")
  inst.AnimState.Hide('HAT');
  // Lua 1301: inst.AnimState:Hide("HAIR_HAT")
  inst.AnimState.Hide('HAIR_HAT');
  // Lua 1302: inst.AnimState:Show("HAIR_NOHAT")
  inst.AnimState.Show('HAIR_NOHAT');
  // Lua 1303: inst.AnimState:Show("HAIR")
  inst.AnimState.Show('HAIR');
  // Lua 1304: inst.AnimState:Show("HEAD")
  inst.AnimState.Show('HEAD');
  // Lua 1305: inst.AnimState:Hide("HEAD_HAT")
  inst.AnimState.Hide('HEAD_HAT');
  // Lua 1306: inst.AnimState:Hide("HEAD_HAT_NOHELM")
  inst.AnimState.Hide('HEAD_HAT_NOHELM');
  // Lua 1307: inst.AnimState:Hide("HEAD_HAT_HELM")
  inst.AnimState.Hide('HEAD_HAT_HELM');
}

/** Lua 1310-1333: `local function SetupOverrideBuilds`. */
export function SetupOverrideBuilds(inst: PrefabInstance): void {
  // Not ported (Lua 1312-1313): builds outside the supported player animations.
  //   inst.AnimState:AddOverrideBuild("player_hit_darkness")
  //   inst.AnimState:AddOverrideBuild("player_receive_gift")
  // Lua 1314
  inst.AnimState.AddOverrideBuild('player_actions_uniqueitem');
  // Not ported (Lua 1315-1315): additional unique items.
  //   inst.AnimState:AddOverrideBuild("player_actions_uniqueitem_2")
  // Lua 1316
  inst.AnimState.AddOverrideBuild('player_wrap_bundle');
  // Not ported (Lua 1317-1321): additional combat animations.
  //   inst.AnimState:AddOverrideBuild("player_lunge")
  //   inst.AnimState:AddOverrideBuild("player_attack_leap")
  //   inst.AnimState:AddOverrideBuild("player_superjump")
  //   inst.AnimState:AddOverrideBuild("player_multithrust")
  //   inst.AnimState:AddOverrideBuild("player_parryblock")
  // Lua 1322
  inst.AnimState.AddOverrideBuild('player_emote_extra');
  // Not ported (Lua 1323-1328): boat actions and ocean fishing.
  //   inst.AnimState:AddOverrideBuild("player_boat_plank")
  //   inst.AnimState:AddOverrideBuild("player_boat_net")
  //   inst.AnimState:AddOverrideBuild("player_boat_sink")
  //   inst.AnimState:AddOverrideBuild("player_oar")
  //   inst.AnimState:AddOverrideBuild("player_actions_fishing_ocean_new")
  // Lua 1329
  inst.AnimState.AddOverrideBuild('player_actions_farming');
  // Lua 1330
  inst.AnimState.AddOverrideBuild('player_actions_cowbell');
  // Not ported (Lua 1331): shadow thrall.
  //   inst.AnimState:AddOverrideBuild("player_shadow_thrall_parasite")
}
