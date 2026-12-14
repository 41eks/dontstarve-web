import type { EntityTask } from './prefabInstance';
import { addComponent } from './components';
import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import type { EquipmentOwner } from '@dontstarve-web/signals';
import { Equippable } from '../../componets/src/equippable';
import { Hauntable, HAUNT_INSTANT_REZ } from '../../componets/src/hauntable';
import { ShadowLevel } from '../../componets/src/shadowlevel';
import { skinArchive, wornOwner, type EquipmentVisualOwner } from './equipmentVisual';
import catalog from './groundItems.json' with { type: 'json' };

/**
 * prefabs/amulet.lua: the red amulet, prefab `amulet` (`red`). Not ported: the blue, purple, green and orange amulets
 * (`blue`, `purple`, `green`, `orange` and their callbacks). The ground half of `commonfn` (the entity, physics, art
 * and floatable) is the ground item catalog's.
 */
export const AMULET_ID = 'amulet';

/** tuning.lua values amulet.lua reads. */
export const REDAMULET_USES = 20;
export const REDAMULET_CONVERSION = 5;
export const REDAMULET_CONVERSION_TIME = 30;
/** DAPPERNESS_SMALL = 100 / (day_time * 10). */
const DAPPERNESS_SMALL = 100 / (300 * 10);
const AMULET_SHADOW_LEVEL = 1;

/** amulet.lua's inst: the fields its callbacks set on it. */
export class AmuletEntity extends ItemEntity {
  /** inst.task: the red amulet's healowner task while it is worn. */
  task?: EntityTask;
}
registerItemEntityClass(AMULET_ID, (...item) => new AmuletEntity(...item));

/** The amulet's own inst, which the inventory constructs for every amulet. */
function amuletEntity(entity: ItemEntity): AmuletEntity {
  if (!(entity instanceof AmuletEntity)) {
    throw new Error(`${entity.prefab} is not an amulet entity`);
  }
  return entity;
}

/** Lua 11-18: `local function healowner`. */
export function healowner(inst: AmuletEntity, owner: EquipmentOwner): void {
  const components = owner.components;
  if (
    // Lua 12-13: (health and health:IsHurt() and not oldager) and (hunger and hunger.current > 5)
    components?.health !== undefined &&
    components.health.IsHurt() &&
    components.oldager === undefined &&
    components.hunger !== undefined &&
    components.hunger.current > 5
  ) {
    // Lua 14
    components.health.DoDelta(REDAMULET_CONVERSION, false, 'redamulet');
    // Lua 15
    components.hunger.DoDelta(-REDAMULET_CONVERSION);
    // Lua 16: finiteuses:Use, which an item's finiteuses names use.
    inst.components.finiteuses.use(1);
  }
}

/** Lua 20-30: `local function onequip_red`. */
export function onequip_red(inst: AmuletEntity, owner: EquipmentOwner): void {
  // owner.AnimState: the inst's slot of the owner's sprite, which a holder that draws nothing does not have.
  const art = wornOwner(owner);
  // Lua 21
  const skin_build = inst.GetSkinBuild?.();
  if (skin_build !== undefined) {
    // Lua 23
    owner.PushEvent('equipskinneditem', inst.skinId);
    // Lua 24
    art?.AnimState.OverrideItemSkinSymbol('swap_body', skin_build, 'swap_body', inst.id, 'torso_amulets');
  } else {
    // Lua 26
    art?.AnimState.OverrideSymbol('swap_body', 'torso_amulets', 'redamulet');
  }

  // Lua 29. The task runs on the world's scheduler, which an inst not yet bound to a world does not have.
  if (inst.worldServices?.scheduler) {
    inst.task = inst.DoPeriodicTask(REDAMULET_CONVERSION_TIME, inst => healowner(inst, owner));
  }
}

/** Lua 32-46: `local function onunequip_red`. */
export function onunequip_red(inst: AmuletEntity, owner: EquipmentOwner): void {
  const art = wornOwner(owner);
  // Lua 33
  if (owner.sg === undefined || owner.sg.stateName !== 'amulet_rebirth') {
    // Lua 34
    art?.AnimState.ClearOverrideSymbol('swap_body');
  } else if (art !== undefined) {
    keepSwapBodyThroughRebirth(art);
  }

  // Lua 37
  const skin_build = inst.GetSkinBuild?.();
  if (skin_build !== undefined) {
    // Lua 39
    owner.PushEvent('unequipskinneditem', inst.skinId);
  }

  // Lua 42
  if (inst.task !== undefined) {
    // Lua 43
    inst.task.Cancel();
    // Lua 44
    inst.task = undefined;
  }
}

/**
 * Lua 33-35 keeps swap_body while the owner is in amulet_rebirth, whose onexit clears it (SGwilson). Here the override
 * is on the inst's own slot of the owner's sprite, which the unequip closes and SGwilson's clear does not reach: the
 * slot is retained, and its swap_body cleared, until the owner leaves amulet_rebirth.
 */
function keepSwapBodyThroughRebirth(art: EquipmentVisualOwner): void {
  const release = art.Retain();
  const stop = art.ListenForEvent?.('newstate', (_inst, data) => {
    if ((data as { statename?: string } | undefined)?.statename === 'amulet_rebirth') {
      return;
    }
    stop?.();
    art.AnimState.ClearOverrideSymbol('swap_body');
    release();
  });
  if (!stop) {
    art.AnimState.ClearOverrideSymbol('swap_body');
    release();
  }
}

// Not ported (Lua 48-53): equippable has no EquipToModel; no ported caller equips to a model.
// /** Lua 48-53: `local function onequiptomodel_red`. */
// export function onequiptomodel_red(inst: unknown, owner: unknown, from_ground: unknown): void {
//   void [inst, owner, from_ground];
//   if (
//     // Lua 49: inst.task ~= nil
//     // JS draft: (inst.task !== undefined)
//     TODO<unknown>(49) !== undefined
//   ) {
//     // Lua 50: inst.task:Cancel()
//     // JS draft: inst.task.Cancel();
//     TODO<void>(50);
//     // Lua 51: inst.task = nil
//     // JS draft: inst.task = undefined;
//     TODO<void>(51);
//   }
// }

/**
 * Lua 363-422: `local function commonfn`, on the inst the inventory constructs. Lua 364-376 (the entity, physics, bank,
 * build and animation) and 396-398 (MakeInventoryFloatable for amulets that do not sink) are the ground item
 * catalog's, and the master half returns at 402-404 only on a client. `anim` names the ground animation alone.
 */
export function commonfn(
  inst: AmuletEntity,
  tag: string | undefined,
  should_sink: boolean,
  can_refuel: boolean,
): AmuletEntity {
  // Not ported (Lua 376): scrapbook_anim; there is no scrapbook.
  //   inst.scrapbook_anim = anim
  // Lua 379
  inst.addTag('shadowlevel');
  // Lua 381
  if (tag !== undefined) {
    // Lua 382
    inst.addTag(tag);
  }
  // Not ported (Lua 385): foleysound; no ported locomotion plays an equipped item's foley.
  //   inst.foleysound = "dontstarve/movement/foley/jewlery"
  // Lua 387
  if (can_refuel) {
    // Not ported (Lua 388-393): playfuelsound, the refuellable amulets' net_event for their clients.
    //   inst.playfuelsound = net_event(inst.GUID, "amulet.playfuelsound")
  }

  // Lua 406: inspectable and 413: inventoryitem are every item's.
  // Lua 408
  const equippable = addComponent(inst, 'equippable', Equippable<ItemEntity>, 'body');
  // Lua 409
  equippable.equipslot = 'body';
  // Lua 410
  equippable.dapperness = DAPPERNESS_SMALL;
  // Lua 411
  equippable.is_magic_dapperness = true;

  // Lua 414
  if (should_sink) {
    // Lua 415
    inst.components.inventoryitem.SetSinks(true);
  }

  // Lua 418-419
  addComponent(inst, 'shadowlevel', ShadowLevel).SetDefaultLevel(AMULET_SHADOW_LEVEL);

  // Lua 421
  return inst;
}

/**
 * Lua 424-450: `local function red`, on the inst the inventory constructs. The inventory configures an inst again once
 * it is bound to a world; addComponent then returns the component an earlier run added.
 */
export function red(entity: ItemEntity): AmuletEntity {
  // Lua 425
  const inst = commonfn(amuletEntity(entity), 'resurrector', true, false);
  // AnimState:GetSkinBuild: the skin's build, which onequip_red and onunequip_red read.
  inst.GetSkinBuild = () =>
    skinArchive('amulet', catalog.items.amulet.skinArchives as Readonly<Record<string, string>>, inst.skinId);

  // Not ported (Lua 427): scrapbook_specialinfo; there is no scrapbook.
  //   inst.scrapbook_specialinfo = "REDAMULET"

  // Lua 437
  inst.components.equippable!.SetOnEquip(onequip_red);
  // Lua 438
  inst.components.equippable!.SetOnUnequip(onunequip_red);
  // Not ported (Lua 439): onequiptomodel_red, above.
  //   inst.components.equippable:SetOnEquipToModel(onequiptomodel_red)

  // Lua 441: every item has finiteuses.
  // Lua 442
  inst.components.finiteuses.setOnFinished(inst => inst.remove());
  // Lua 443
  inst.components.finiteuses.setMaxUses(REDAMULET_USES);
  // Not ported (Lua 444): an item's finiteuses starts full and has restored its saved uses before the prefab
  // configures it; setting them here would undo the load, which finiteuses.lua OnLoad applies after fn.
  //   inst.components.finiteuses:SetUses(TUNING.REDAMULET_USES)

  // Lua 446-447: hauntable's cooldown runs on the world's scheduler, so an inst gets it once bound to a world.
  const scheduler = inst.components.perishable.scheduler;
  if (scheduler && !inst.components.hauntable) {
    addComponent(inst, 'hauntable', Hauntable, scheduler).SetHauntValue(HAUNT_INSTANT_REZ);
  }

  // Lua 449
  return inst;
}

/** The inventory's configureEntity for `amulet`: amulet.lua `red`. */
export function configureAmuletEntity(entity: ItemEntity): void {
  red(entity);
}
