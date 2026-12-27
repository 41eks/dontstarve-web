import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { EntityEventData } from '../../componets/src/entityEvents';
import { LootDropper } from '../../componets/src/lootdropper';
import { Weapon } from '../../componets/src/weapon';
import { addComponent } from './components';
import { handEquipmentVisual, type EquipmentVisualFactory, type HeldEquipFunctions } from './equipmentVisual';
import { groundItemPrefab, type ItemPrefabDefinition } from './groundItems';
import { instLootSpawner, type ItemPrefabWorld } from './groundPrefab';
import type { HandEquipmentContext } from './handEquipment';
import type { PlayerInstance } from './player_common';
import { spawnPocketWatchWeaponFx } from './pocketwatch_weapon_fx';
import { PrefabInstance } from './prefabInstance';
import { PlaySound } from './sound';
import { MakeHauntableLaunch } from './standardcomponents';

export const POCKETWATCH_WEAPON_ID = 'pocketwatch_weapon' as const;

/** tuning.lua: wilson_attack is 34. */
const TUNING = {
  POCKETWATCH_SHADOW_DAMAGE: 34 * 2.4,
  POCKETWATCH_DEPLETED_DAMAGE: 34 * 0.8,
  WHIP_RANGE: 2,
  TINY_FUEL: 30 * 0.25,
  LARGE_FUEL: 30 * 6,
} as const;
/** Lua 170: InitializeFuelLevel(4 * TUNING.LARGE_FUEL). */
export const POCKETWATCH_WEAPON_FUEL = 4 * TUNING.LARGE_FUEL;

const ADD_FUEL_SOUND = 'dontstarve/common/nightmareAddFuel';

export class PocketWatchWeaponInstance extends ItemEntity {
  _vfx_fx_inst?: PrefabInstance;
}
registerItemEntityClass(POCKETWATCH_WEAPON_ID, (...args) => new PocketWatchWeaponInstance(...args));

function weaponEntity(entity: ItemEntity): PocketWatchWeaponInstance {
  if (!(entity instanceof PocketWatchWeaponInstance)) {
    throw new Error(`Expected ${POCKETWATCH_WEAPON_ID}`);
  }
  return entity;
}

/** Lua 12-34: `local function TryStartFx`. */
function TryStartFx(inst: PocketWatchWeaponInstance, holder?: PrefabInstance): void {
  // Lua 13-15
  const owner =
    holder ?? (inst.components.equippable?.IsEquipped() ? inst.components.inventoryitem.owner : undefined) ?? undefined;
  // Lua 17-19
  if (!(owner instanceof PrefabInstance)) {
    return;
  }
  // Lua 21
  if (!inst.components.fueled!.IsEmpty()) {
    // Lua 22-25
    if (inst._vfx_fx_inst !== undefined && inst._vfx_fx_inst.entityParent !== owner) {
      inst._vfx_fx_inst.remove();
      inst._vfx_fx_inst = undefined;
    }
    // Lua 27-32
    inst._vfx_fx_inst ??= spawnPocketWatchWeaponFx(owner);
  }
}

/** Lua 36-41: `local function StopFx`. */
function StopFx(inst: PocketWatchWeaponInstance): void {
  // Lua 37-40
  inst._vfx_fx_inst?.remove();
  inst._vfx_fx_inst = undefined;
}

/** Lua 44-57: `local function onequip` / `onunequip`, whose swap_object and arm layers are pocketWatchWeaponVisual's. */
export function createPocketWatchWeaponLifecycle(
  entity: ItemEntity,
  context: Pick<HandEquipmentContext, 'lightParent'>,
): HeldEquipFunctions {
  const inst = weaponEntity(entity);
  return {
    onequip: () => {
      const owner = context.lightParent;
      // Lua 59-61: `local function onequiptomodel`: a mannequin shows no particles.
      if (owner?.hasTag('equipmentmodel')) {
        StopFx(inst);
      } else {
        // Lua 49
        TryStartFx(inst, owner);
      }
    },
    // Lua 56
    onunequip: () => StopFx(inst),
  };
}

/** Lua 45-47, 53-54. */
export const pocketWatchWeaponVisual: EquipmentVisualFactory = item =>
  handEquipmentVisual(item, undefined, 'pocketwatch_weapon', 'swap_object');

/** The item sounds where its holder is, as an inst parented to it does. */
function PlayItemSound(inst: PocketWatchWeaponInstance, path: Parameters<typeof PlaySound>[0]): void {
  PlaySound(path, (inst.components.inventoryitem.GetGrandOwner() ?? inst).getPosition());
}

/** Lua 63-75: `local function onattack`. */
function onattack(inst: PocketWatchWeaponInstance, attacker: object | undefined): void {
  const fueled = inst.components.fueled!;
  // Lua 64
  if (!fueled.IsEmpty()) {
    // Lua 65
    fueled.DoDelta(-TUNING.TINY_FUEL);
    // Lua 67: an older Wanda's hit sounds through her wanda_attack_pocketwatch_*_fx.
    const age_state = (attacker as Partial<PlayerInstance> | undefined)?.age_state;
    if (age_state === undefined || age_state === 'young') {
      // Lua 68
      PlayItemSound(inst, 'wanda2/characters/wanda/watch/weapon/shadow_attack');
    }
  } else {
    // Lua 73
    PlayItemSound(inst, 'wanda2/characters/wanda/watch/weapon/attack');
  }
}

/** Lua 77-80: `local function GetStatus`. */
function GetStatus(inst: PocketWatchWeaponInstance, viewer: { hasTag(tag: string): boolean } | undefined) {
  // Lua 78-79
  return viewer?.hasTag('pocketwatchcaster') && inst.components.fueled!.IsEmpty() ? 'DEPLETED' : undefined;
}

/** Lua 82-96: `local function OnFuelChanged`. */
function OnFuelChanged(inst: PocketWatchWeaponInstance, data: EntityEventData['percentusedchange']): void {
  const weapon = inst.components.weapon!;
  // Lua 84
  if (data.percent > 0) {
    // Lua 85
    if (!inst.hasTag('shadow_item')) {
      // Lua 86-88
      inst.addTag('shadow_item');
      weapon.SetDamage(TUNING.POCKETWATCH_SHADOW_DAMAGE);
      TryStartFx(inst);
    }
  } else {
    // Lua 91-93
    inst.removeTag('shadow_item');
    weapon.SetDamage(TUNING.POCKETWATCH_DEPLETED_DAMAGE);
    StopFx(inst);
  }
}

/** Lua 98-119: `local function CLIENT_PlayFuelSound` / `SERVER_PlayFuelSound`. */
function PlayFuelSound(inst: PocketWatchWeaponInstance): void {
  const { owner } = inst.components.inventoryitem;
  // Lua 108-109, 111
  if (owner === null || inst.components.equippable!.IsEquipped()) {
    PlayItemSound(inst, ADD_FUEL_SOUND);
  } else {
    // Lua 98-104: in an open inventory, TheFocalPoint's emitter.
    PlaySound(ADD_FUEL_SOUND);
  }
}

/** Lua 121-187: `local function fn`; its equippable is handEquipment.ts's, configured before this. */
export function configurePocketWatchWeaponEntity(entity: ItemEntity): void {
  const inst = weaponEntity(entity);
  if (inst.components.fueled) {
    return;
  }
  // Lua 131
  inst.addTag('pocketwatch');
  // Lua 154
  addComponent(inst, 'lootdropper', LootDropper, instLootSpawner(inst));
  // Lua 163
  inst.components.equippable!.restrictedtag = 'pocketwatchcaster';
  // Lua 165-168
  const weapon = addComponent(inst, 'weapon', Weapon);
  weapon.SetDamage(TUNING.POCKETWATCH_SHADOW_DAMAGE);
  weapon.SetRange(dstUnitsToWorld(TUNING.WHIP_RANGE));
  weapon.SetOnAttack((_inst, attacker) => onattack(inst, attacker));
  // Lua 170-174
  const fueled = inst.AddFueled();
  fueled.fueltype = 'NIGHTMARE';
  fueled.InitializeFuelLevel(POCKETWATCH_WEAPON_FUEL);
  fueled.accepting = true;
  fueled.SetTakeFuelFn(() => PlayFuelSound(inst));
  // Lua 176
  inst.ListenForEvent('percentusedchange', (_inst, data) =>
    OnFuelChanged(inst, data as EntityEventData['percentusedchange']),
  );
  // Lua 178-180
  inst.DoTaskInTime(0, () => OnFuelChanged(inst, { percent: fueled.GetPercent() }));
  inst.onRemove(() => StopFx(inst));
}

/** Prefab("pocketwatch_weapon", fn, assets, prefabs) on the ground item its catalog entry makes (Lua 122-138, 153, 156). */
export function pocketWatchWeaponPrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  const definition = groundItemPrefab(POCKETWATCH_WEAPON_ID, world);
  return {
    ...definition,
    fn: (position, sprites) => {
      const inst = weaponEntity(definition.fn(position, sprites));
      // Lua 157
      inst.components.inspectable!.getstatus = (_inst, viewer) =>
        GetStatus(inst, viewer as { hasTag(tag: string): boolean } | undefined);
      // Lua 182
      MakeHauntableLaunch(inst);
      return inst;
    },
  };
}
