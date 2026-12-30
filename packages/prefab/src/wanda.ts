import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { Vector3 } from 'three';
import type { CombatActor, CombatInst, CombatWeapon } from '../../componets/src/combat';
import type { EntityEventData } from '../../componets/src/entityEvents';
import { OldAger } from '../../componets/src/oldager';
import { PositionalWarp } from '../../componets/src/positionalwarp';
import type { SanityEquippable, SanityInst } from '../../componets/src/sanity';
import { StaffSanity } from '../../componets/src/staffsanity';
import { GetString } from '../../componets/src/stringutil';
import { FRAMES } from '../../stategraphs/src/stategraph';
import { addComponent } from './components';
import { WANDA_CONFIG } from './generated/wanda.schema';
import { MakePlayerCharacter, type PlayerInstance } from './player_common';
import type { PrefabInstance } from './prefabInstance';
import type { WorldFxPrefab } from './world_fx';
import { SpawnPrefab } from './SpawnPrefab';

const { tuning: TUNING, ages: AGES } = WANDA_CONFIG;

/** Lua 35-38: TUNING.GAMEMODE_STARTING_ITEMS.DEFAULT.WANDA. */
export const WANDA_STARTING_INVENTORY = WANDA_CONFIG.startingInventory;
export const WANDA_STATS = {
  health: WANDA_CONFIG.health.max,
  hunger: WANDA_CONFIG.hunger,
  sanity: WANDA_CONFIG.sanity,
} as const;

/** Lua 42-49: `local function PlayAgingFx`. */
function PlayAgingFx(inst: PlayerInstance, fx_name: WorldFxPrefab): void {
  // Not ported (Lua 43-45): the _mount effects; no rider is ported.
  //   if inst.components.rider ~= nil and inst.components.rider:IsRiding() then
  //     fx_name = fx_name .. "_mount"
  //   end
  // Lua 47-48
  const fx = SpawnPrefab(fx_name);
  if (fx) {
    fx.entityParent = inst;
  }
}

/** Lua 51-67: `local function UpdateSkinMode`. */
function UpdateSkinMode(inst: PlayerInstance, mode: string, delay?: boolean): void {
  // Lua 52-55
  if (inst.updateskinmodetask !== undefined) {
    inst.updateskinmodetask.Cancel();
    inst.updateskinmodetask = undefined;
  }
  // Lua 57
  if (delay) {
    // Lua 58-60
    if (inst.queued_skinmode !== undefined) {
      inst.components.skinner!.SetSkinMode(inst.queued_skinmode, 'wilson');
    }
    // Lua 61-62
    inst.queued_skinmode = mode;
    inst.updateskinmodetask = inst.DoTaskInTime(FRAMES * 15, () => UpdateSkinMode(inst, mode));
  } else {
    // Lua 64-65
    inst.components.skinner!.SetSkinMode(mode, 'wilson');
    inst.queued_skinmode = undefined;
  }
}

/** Lua 69-96: `local function becomeold`. */
function becomeold(inst: PlayerInstance, silent?: boolean): void {
  // Lua 70-72
  if (inst.age_state === 'old') {
    return;
  }
  // Lua 74
  inst.overrideskinmode = AGES.old.skinMode;
  // Lua 75-77
  if (!inst.sg.hasStateTag('ghostbuild')) {
    UpdateSkinMode(inst, AGES.old.skinMode, !silent);
  }
  // Lua 79
  if (!silent) {
    // Lua 80
    inst.sg.bufferEvent('becomeolder_wanda');
    // Lua 81
    inst.components.talker?.Say(GetString(inst, 'ANNOUNCE_WANDA_NORMALTOOLD')!);
    // Lua 82
    inst.SoundEmitter.PlaySound('wanda2/characters/wanda/older_transition');
    // Lua 83
    PlayAgingFx(inst, 'oldager_become_older_fx');
  }
  // Lua 86. The distance counts the points of the history.
  inst.components.positionalwarp!.SetWarpBackDist(AGES.old.warpBackDist);
  // Lua 88
  inst.talksoundoverride = AGES.old.talkSound;
  // Not ported (Lua 89): commented out in Lua.
  //   --inst.hurtsoundoverride = "dontstarve/characters/wolfgang/hurt_small"
  // Lua 90
  inst.age_state = 'old';
  // Lua 92
  inst.addTag('slowbuilder');
  // Lua 93
  if (inst.components.inventory) {
    inst.components.inventory.noheavylifting = true;
  }
  // Lua 94
  inst.components.workmultiplier!.AddMultiplier('HAMMER', AGES.old.hammerEffectiveness, inst);
  // Lua 95
  inst.components.staffsanity!.SetMultiplier(AGES.old.staffSanity);
}

/** Lua 98-133: `local function becomenormal`. */
function becomenormal(inst: PlayerInstance, silent?: boolean): void {
  // Lua 99-101
  if (inst.age_state === 'normal') {
    return;
  }
  // Lua 103
  inst.overrideskinmode = AGES.normal.skinMode;
  // Lua 104-106
  if (!inst.sg.hasStateTag('ghostbuild')) {
    UpdateSkinMode(inst, AGES.normal.skinMode, !silent);
  }
  // Lua 108
  if (!silent) {
    if (inst.age_state === 'young') {
      // Lua 110-113
      inst.components.talker?.Say(GetString(inst, 'ANNOUNCE_WANDA_YOUNGTONORMAL')!);
      inst.sg.bufferEvent('becomeolder_wanda');
      inst.SoundEmitter.PlaySound('wanda2/characters/wanda/older_transition');
      PlayAgingFx(inst, 'oldager_become_older_fx');
    } else if (inst.age_state === 'old') {
      // Lua 115-119
      inst.components.talker?.Say(GetString(inst, 'ANNOUNCE_WANDA_OLDTONORMAL')!);
      inst.sg.bufferEvent('becomeyounger_wanda');
      inst.SoundEmitter.PlaySound('wanda2/characters/wanda/younger_transition');
      PlayAgingFx(inst, 'oldager_become_younger_front_fx');
      PlayAgingFx(inst, 'oldager_become_younger_back_fx');
    }
  }
  // Lua 123
  inst.components.positionalwarp!.SetWarpBackDist(AGES.normal.warpBackDist);
  // Lua 125-127
  inst.talksoundoverride = undefined;
  inst.hurtsoundoverride = undefined;
  inst.age_state = 'normal';
  // Lua 129
  inst.removeTag('slowbuilder');
  // Lua 130
  if (inst.components.inventory) {
    inst.components.inventory.noheavylifting = false;
  }
  // Lua 131
  inst.components.workmultiplier!.RemoveMultiplier('HAMMER', inst);
  // Lua 132
  inst.components.staffsanity!.SetMultiplier(AGES.normal.staffSanity);
}

/** Lua 135-163: `local function becomeyoung`. */
function becomeyoung(inst: PlayerInstance, silent?: boolean): void {
  // Lua 136-138
  if (inst.age_state === 'young') {
    return;
  }
  // Lua 140
  inst.overrideskinmode = AGES.young.skinMode;
  // Lua 141-143
  if (!inst.sg.hasStateTag('ghostbuild')) {
    UpdateSkinMode(inst, AGES.young.skinMode, !silent);
  }
  // Lua 145-151
  if (!silent) {
    inst.components.talker?.Say(GetString(inst, 'ANNOUNCE_WANDA_NORMALTOYOUNG')!);
    inst.sg.bufferEvent('becomeyounger_wanda');
    inst.SoundEmitter.PlaySound('wanda2/characters/wanda/younger_transition');
    PlayAgingFx(inst, 'oldager_become_younger_front_fx');
    PlayAgingFx(inst, 'oldager_become_younger_back_fx');
  }
  // Lua 153
  inst.components.positionalwarp!.SetWarpBackDist(AGES.young.warpBackDist);
  // Lua 155
  inst.talksoundoverride = AGES.young.talkSound;
  // Lua 157
  inst.age_state = 'young';
  // Lua 159
  inst.removeTag('slowbuilder');
  // Lua 160
  if (inst.components.inventory) {
    inst.components.inventory.noheavylifting = false;
  }
  // Lua 161
  inst.components.workmultiplier!.RemoveMultiplier('HAMMER', inst);
  // Lua 162
  inst.components.staffsanity!.SetMultiplier(AGES.young.staffSanity);
}

/** Lua 166-199: `local function onhealthchange`. */
function onhealthchange(inst: PlayerInstance, _data?: EntityEventData['healthdelta'], forcesilent?: boolean): void {
  // Lua 167-171
  if (inst.sg.hasStateTag('nomorph') || inst.hasTag('playerghost') || inst.components.health.IsDead()) {
    return;
  }
  // Lua 173-174
  const silent = inst.sg.hasStateTag('silentmorph') || !inst.IsVisible() || forcesilent;
  const health = inst.components.health.GetPercent();
  if (inst.age_state === 'old') {
    // Lua 177-183
    if (health > TUNING.WANDA_AGE_THRESHOLD_OLD) {
      if (silent && health >= TUNING.WANDA_AGE_THRESHOLD_YOUNG) {
        becomeyoung(inst, true);
      } else {
        becomenormal(inst, silent);
      }
    }
  } else if (inst.age_state === 'young') {
    // Lua 185-191
    if (health < TUNING.WANDA_AGE_THRESHOLD_YOUNG) {
      if (silent && health <= TUNING.WANDA_AGE_THRESHOLD_OLD) {
        becomeold(inst, true);
      } else {
        becomenormal(inst, silent);
      }
    }
  } else if (health <= TUNING.WANDA_AGE_THRESHOLD_OLD) {
    // Lua 193
    becomeold(inst, silent);
  } else if (health >= TUNING.WANDA_AGE_THRESHOLD_YOUNG) {
    // Lua 195
    becomeyoung(inst, silent);
  } else {
    // Lua 197
    becomenormal(inst, silent);
  }
}

/** Lua 201-213: `local function GetEquippableDapperness`. */
function GetEquippableDapperness(owner: SanityInst, equippable: SanityEquippable): number {
  const { age_state, components } = owner as PlayerInstance;
  // Lua 202
  const dapperness = equippable.GetDapperness(owner, components.sanity.no_moisture_penalty);
  // Lua 203-210
  if ((equippable.inst as unknown as PrefabInstance).hasTag('shadow_item')) {
    return dapperness * AGES[age_state ?? 'young'].shadowDapperness;
  }
  // Lua 212
  return dapperness;
}

/** Lua 217-224: `local function onnewstate`. */
function onnewstate(inst: PlayerInstance): void {
  // Lua 218. A nil _wasnomorph differs from false, as in Lua.
  if (inst._wasnomorph !== inst.sg.hasStateTag('nomorph')) {
    // Lua 219
    inst._wasnomorph = !inst._wasnomorph;
    // Lua 220-222
    if (!inst._wasnomorph) {
      onhealthchange(inst);
    }
  }
}

/** Lua 226-246: `local function onbecamehuman`. */
function onbecamehuman(inst: PlayerInstance, _data?: unknown, isloading?: boolean): void {
  // Not ported (Lua 227): no player corpse reads it.
  //   inst.sg.mem.nocorpse = true
  // Lua 228-229
  inst.age_state = undefined;
  onhealthchange(inst, undefined, true);

  // Lua 231-232
  inst.ListenForEvent('healthdelta', onhealthchange);
  inst.ListenForEvent('newstate', onnewstate);

  // Lua 234-235
  inst.components.health.canheal = false;
  inst._no_healing = true;

  // Lua 237-244
  const { positionalwarp } = inst.components;
  if (positionalwarp !== undefined) {
    if (!isloading) {
      positionalwarp.Reset();
    }
    if (inst.components.inventory?.HasItemWithTag('pocketwatch_warp', 1)) {
      positionalwarp.EnableMarker(true);
    }
  }
}

/** Lua 248-261: `local function onbecameghost`. */
function onbecameghost(inst: PlayerInstance): void {
  // Lua 249-251
  inst._wasnomorph = undefined;
  inst.talksoundoverride = undefined;
  inst.hurtsoundoverride = undefined;

  // Lua 253
  inst.age_state = 'old';

  // Lua 255-256
  inst.RemoveEventCallback('healthdelta', onhealthchange);
  inst.RemoveEventCallback('newstate', onnewstate);

  // Lua 258-260
  inst.components.positionalwarp?.EnableMarker(false);
}

/** Lua 265-267: `local function redirect_to_oldager`. */
const redirect_to_oldager: NonNullable<PlayerInstance['components']['health']['redirect']> = (inst, ...args) =>
  (inst as unknown as PlayerInstance).components.oldager?.OnTakeDamage(...args) ?? false;

/** Lua 271-285: `local function CustomCombatDamage`. */
function CustomCombatDamage(
  inst: CombatActor,
  _target: CombatInst,
  weapon: CombatWeapon | undefined,
  _multiplier: number | undefined,
  mount: object | undefined,
): number {
  if (mount === undefined) {
    const age = AGES[(inst as unknown as PlayerInstance).age_state ?? 'young'];
    // Lua 273-281
    return weapon?.hasTag('shadow_item') ? age.shadowDamage : age.regularDamage;
  }
  // Lua 284
  return 1;
}

/** Lua 287-302: `local function ShadowWeaponFx`. */
function ShadowWeaponFx(
  attacker: CombatActor,
  victim: CombatActor,
  _damage: number | undefined,
  _stimuli: string | undefined,
  weapon: CombatWeapon | undefined,
): void {
  const inst = attacker as unknown as PlayerInstance;
  const target = victim as unknown as PrefabInstance;
  // Lua 288
  if (weapon !== undefined && target.isValid() && weapon.hasTag('shadow_item')) {
    // Lua 289-291
    const [shadowweapon, pocketwatch] = AGES[inst.age_state ?? 'young'].attackFx;
    const fx_prefab = weapon.hasTag('pocketwatch') ? pocketwatch : shadowweapon;
    // Lua 293
    if (fx_prefab !== undefined) {
      // Lua 296-299
      const { x, z } = target.getPosition();
      const radius = target.getPhysicsRadius(dstUnitsToWorld(0.5));
      const angle = ((inst.worldHeading - 90) * Math.PI) / 180;
      SpawnPrefab(fx_prefab, new Vector3(x + Math.sin(angle) * radius, 0, z + Math.cos(angle) * radius));
    }
  }
}

/** Lua 305-313: `local function OnGetItem`. */
function OnGetItem(_inst: PlayerInstance, data: Pick<EntityEventData['itemget'], 'item'>): void {
  const { item } = data;
  if (item?.hasTag('pocketwatch')) {
    // Lua 309: drop the revive watch so she can haunt it
    item.components.inventoryitem.keepondeath = item.prefab !== 'pocketwatch_revive';
    // Lua 310
    item.components.inventoryitem.keepondrown = true;
    // Lua 311: pocket watches in her inventory are attached to her outfit (see art)
    item.addTag('nosteal');
  }
}

/** Lua 315-322: `local function OnLoseItem`. */
function OnLoseItem(
  _inst: PlayerInstance,
  data: Partial<EntityEventData['itemlose'] & EntityEventData['unequip']>,
): void {
  // Lua 316
  const item = data.prev_item ?? data.item;
  if (item?.isValid() && item.hasTag('pocketwatch')) {
    // Lua 318-320
    item.components.inventoryitem.keepondeath = false;
    item.components.inventoryitem.keepondrown = false;
    item.removeTag('nosteal');
  }
}

/** Lua 324-326: `local function on_show_warp_marker`. */
function on_show_warp_marker(inst: PlayerInstance): void {
  inst.components.positionalwarp!.EnableMarker(true);
}

/** Lua 328-330: `local function on_hide_warp_marker`. */
function on_hide_warp_marker(inst: PlayerInstance): void {
  inst.components.positionalwarp!.EnableMarker(false);
}

/** Lua 332-337: `local function DelayedWarpBackTalker`. */
function DelayedWarpBackTalker(inst: PlayerInstance): void {
  // Lua 333-336: if the player starts moving right away then we can skip this
  if (inst.sg === undefined || inst.sg.hasStateTag('idle')) {
    inst.components.talker?.Say(GetString(inst, 'ANNOUNCE_POCKETWATCH_RECALL')!);
  }
}

/** Lua 339-348: `local function OnWarpBack`. */
function OnWarpBack(inst: PlayerInstance, data: EntityEventData['onwarpback']): void {
  const { positionalwarp } = inst.components;
  if (positionalwarp !== undefined) {
    if (data?.reset_warp) {
      // Lua 342-343
      positionalwarp.Reset();
      inst.DoTaskInTime(15 * FRAMES, DelayedWarpBackTalker);
    } else {
      // Lua 345
      positionalwarp.GetHistoryPosition(true);
    }
  }
}

/** Lua 352-363: `local function onload`. */
function onload(inst: PlayerInstance): void {
  // Lua 353-354
  inst.ListenForEvent('ms_respawnedfromghost', onbecamehuman);
  inst.ListenForEvent('ms_becameghost', onbecameghost);

  // Lua 356-362. Not ported (Lua 358-359): the corpse; no revivable corpse is ported.
  if (inst.hasTag('playerghost')) {
    onbecameghost(inst);
  } else {
    onbecamehuman(inst, undefined, true);
  }
}

/** Lua 365-367: `local function OnNewSpawn`. */
function OnNewSpawn(inst: PlayerInstance): void {
  onload(inst);
}

/** Lua 371-390: `local function common_postinit`. */
function common_postinit(inst: PlayerInstance): void {
  // Lua 372-374
  inst.addTag('clockmaker');
  inst.addTag('pocketwatchcaster');
  inst.addTag('health_as_oldage');
  // Lua 376-378
  inst.AnimState.AddOverrideBuild('player_idles_wanda');
  inst.AnimState.AddOverrideBuild('wanda_basics');
  inst.AnimState.AddOverrideBuild('wanda_attack');
  // Not ported (Lua 380-388): the Forge and Gorge modes. The HUD makes a WandaAgeBadge for health_as_oldage.
  //   if TheNet:GetServerGameMode() == "lavaarena" then
  //   elseif TheNet:GetServerGameMode() == "quagmire" then
  //     inst:AddTag("quagmire_shopper")
  //   else
  //     if not TheNet:IsDedicated() then
  //       inst.CreateHealthBadge = WandaAgeBadge
  //     end
  //   end
}

/** Lua 392-444: `local function master_postinit`. */
function master_postinit(inst: PlayerInstance): void {
  const { health, hunger, sanity, combat } = inst.components;
  // Lua 393
  inst.starting_inventory = WANDA_STARTING_INVENTORY;

  // Lua 395-396
  inst.customidleanim = WANDA_CONFIG.idleAnimation;
  inst.talker_path_override = 'wanda2/characters/';

  // Lua 398-400
  const oldager = addComponent(inst, 'oldager', OldAger);
  for (const cause of WANDA_CONFIG.healingCauses) {
    oldager.AddValidHealingCause(cause);
  }

  // Lua 402-403
  addComponent(inst, 'positionalwarp', PositionalWarp);
  inst.DoTaskInTime(0, inst => inst.components.positionalwarp!.SetMarker('pocketwatch_warp_marker'));

  // Lua 405
  addComponent(inst, 'staffsanity', StaffSanity);

  // Lua 407-408
  inst._no_healing = true;
  inst.deathanimoverride = WANDA_CONFIG.deathAnimation;

  // Not ported (Lua 410): foodaffinity, which no player has yet.
  //   inst.components.foodaffinity:AddPrefabAffinity("taffy", TUNING.AFFINITY_15_CALORIES_MED)

  // Lua 412-417
  health.SetMaxHealth(WANDA_CONFIG.health.max);
  health.SetPercent(WANDA_CONFIG.health.startPercent, true);
  health.redirect = redirect_to_oldager;
  health.canheal = false;
  health.disable_penalty = true;
  inst.resurrect_multiplier = TUNING.OLDAGE_HEALTH_SCALE;

  // Lua 419-420
  inst.ListenForEvent('show_warp_marker', on_show_warp_marker);
  inst.ListenForEvent('hide_warp_marker', on_hide_warp_marker);

  // Lua 422-425
  inst.ListenForEvent('itemget', OnGetItem);
  inst.ListenForEvent('equip', OnGetItem);
  inst.ListenForEvent('itemlose', OnLoseItem);
  inst.ListenForEvent('unequip', OnLoseItem);

  // Lua 427
  inst.ListenForEvent('onwarpback', OnWarpBack);

  // Lua 429-431
  hunger.SetMax(WANDA_CONFIG.hunger);
  sanity.SetMax(WANDA_CONFIG.sanity);
  sanity.get_equippable_dappernessfn = GetEquippableDapperness;

  // Lua 433-434
  combat!.customdamagemultfn = CustomCombatDamage;
  combat!.onhitotherfn = ShadowWeaponFx;

  // Lua 436
  inst.skeleton_prefab = undefined;

  // Lua 440-441. Not ported (Lua 442): ms_playerseamlessswaped; there is no seamless swap.
  //   inst:ListenForEvent("ms_playerseamlessswaped", OnNewSpawn)
  inst.OnLoad = onload;
  inst.OnNewSpawn = OnNewSpawn;
}

/** Lua 446. Its ANIM assets are Lua 6-18, less the mount's. */
export const wanda = MakePlayerCharacter(
  'wanda',
  undefined,
  ['wanda_basics.zip', 'wanda_attack.zip', 'wanda_casting.zip', 'wanda_casting2.zip', 'player_idles_wanda.zip'],
  common_postinit,
  master_postinit,
);

declare module '../../componets/src/entityEvents' {
  interface EntityEventData {
    /** pocketwatch.lua warp_showmarker / warp_hidemarker: a backstep watch entered or left her inventory. */
    show_warp_marker: undefined;
    hide_warp_marker: undefined;
    /** SGwilson.lua pocketwatch_warpback_pst: she warped; reset_warp when it was a backtrek watch. */
    onwarpback: { readonly reset_warp?: boolean } | undefined;
  }
}
