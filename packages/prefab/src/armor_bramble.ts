import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import type { EquipmentOwner } from '@dontstarve-web/signals';
import { Armor } from '../../componets/src/armor';
import { ShouldProcOnAttackedOrBlocked } from '../../componets/src/componentutil';
import type { EventData } from '../../componets/src/entityEvents';
import { Equippable } from '../../componets/src/equippable';
import { Fuel } from '../../componets/src/fuel';
import type { BrambleFxInstance } from './bramblefx';
import { configureBurnableItemEntity } from './burnableItems';
import { addComponent } from './components';
import { skinArchive, wornOwner } from './equipmentVisual';
import { GROUND_ITEM_DEFINITIONS } from './groundItems';
import type { EntityTask, PrefabInstance } from './prefabInstance';
import { SpawnPrefab } from './SpawnPrefab';
import { MakeHauntableLaunch } from './standardcomponents';

export const ARMOR_BRAMBLE_ID = 'armor_bramble';

// tuning.lua: ARMORBRAMBLE = wilson_health * 5 * multiplayer_armor_durability_modifier,
// ARMORBRAMBLE_ABSORPTION = .8 * multiplayer_armor_absorption_modifier, LARGE_FUEL = seg_time * 6.
export const ARMORBRAMBLE = 150 * 5 * 0.7;
export const ARMORBRAMBLE_ABSORPTION = 0.8;
const BEAVER_WOOD_DAMAGE = 34 / 2;
const LARGE_FUEL = 30 * 6;
const WORMWOOD_ARMOR_BRAMBLE_RELEASE_SPIKES_HITCOUNT = 3;

/** armor_bramble.lua's inst: the fields its fn and callbacks set on it. */
export class ArmorBrambleEntity extends ItemEntity {
  _cdtask?: EntityTask;
  _hitcount?: number;
  _onblocked!: (owner: PrefabInstance, data: EventData<'attacked'> | undefined) => void;
  _onattackother!: (owner: PrefabInstance) => void;
  /** The wearer itself, as Lua's onequip gets it; the equippable's callbacks get its view. */
  _wearer?: PrefabInstance;
}
registerItemEntityClass(ARMOR_BRAMBLE_ID, (...item) => new ArmorBrambleEntity(...item));

/** The skill tree of a wearer that has one. */
interface SkilledOwner {
  readonly components: { readonly skilltreeupdater?: { IsActivated(skill: string): boolean } };
}

/** Lua 11-13. */
function OnCooldown(inst: ArmorBrambleEntity): void {
  // Lua 12
  inst._cdtask = undefined;
}

/** Lua 15-28. */
function DoThorns(inst: ArmorBrambleEntity, owner: PrefabInstance): void {
  // Lua 16-17: tiny CD to limit chain reactions
  inst._cdtask = inst.DoTaskInTime(0.3, () => OnCooldown(inst));
  // Lua 19-21
  if (inst._hitcount !== undefined) {
    inst._hitcount = 0;
  }
  // Lua 23
  (SpawnPrefab('bramblefx_armor', owner.getPosition()) as BrambleFxInstance | undefined)?.SetFXOwner(owner);
  // Lua 25-27
  owner.SoundEmitter?.PlaySound('dontstarve/common/together/armor/cactus');
}

/** Lua 30-34. */
function OnBlocked(owner: PrefabInstance, data: EventData<'attacked'> | undefined, inst: ArmorBrambleEntity): void {
  // Lua 31
  if (inst._cdtask === undefined && ShouldProcOnAttackedOrBlocked(inst, owner, data)) {
    // Lua 32
    DoThorns(inst, owner);
  }
}

/** Lua 36-49. */
function OnAttackOther(owner: PrefabInstance, inst: ArmorBrambleEntity): void {
  const { skilltreeupdater } = (owner as unknown as SkilledOwner).components;
  // Lua 37-39
  if (inst._cdtask === undefined && skilltreeupdater?.IsActivated('wormwood_armor_bramble')) {
    // Lua 41
    inst._hitcount = inst._hitcount! + 1;
    // Lua 43-45
    if (inst._hitcount >= WORMWOOD_ARMOR_BRAMBLE_RELEASE_SPIKES_HITCOUNT) {
      DoThorns(inst, owner);
    }
  } else {
    // Lua 47
    inst._hitcount = 0;
  }
}

const skinBuild = (inst: ArmorBrambleEntity) =>
  skinArchive(ARMOR_BRAMBLE_ID, GROUND_ITEM_DEFINITIONS[ARMOR_BRAMBLE_ID].skinArchives, inst.skinId);

/** Lua 51-67. */
function onequip(inst: ArmorBrambleEntity, view: EquipmentOwner): void {
  const owner = inst.components.inventoryitem.owner as unknown as PrefabInstance;
  const AnimState = wornOwner(view)?.AnimState;
  // Lua 52-58
  const skin_build = skinBuild(inst);
  if (skin_build !== undefined) {
    view.PushEvent('equipskinneditem', inst.skinId);
    AnimState?.OverrideItemSkinSymbol('swap_body', skin_build, 'swap_body', inst.id, 'armor_bramble');
  } else {
    AnimState?.OverrideSymbol('swap_body', 'armor_bramble', 'swap_body');
  }
  // Lua 60-64
  inst._wearer = owner;
  inst.ListenForEvent('blocked', inst._onblocked, owner);
  inst.ListenForEvent('attacked', inst._onblocked, owner);
  if (owner.hasTag('plantkin')) {
    inst.ListenForEvent('onattackother', inst._onattackother, owner);
  }
  // Lua 66
  inst._hitcount = 0;
}

/** Lua 69-82. */
function onunequip(inst: ArmorBrambleEntity, view: EquipmentOwner): void {
  // Lua 70
  wornOwner(view)?.AnimState.ClearOverrideSymbol('swap_body');
  // Lua 72-74
  const owner = inst._wearer;
  if (owner !== undefined) {
    inst.RemoveEventCallback('blocked', inst._onblocked, owner);
    inst.RemoveEventCallback('attacked', inst._onblocked, owner);
    inst.RemoveEventCallback('onattackother', inst._onattackother, owner);
    inst._wearer = undefined;
  }
  // Lua 76
  inst._hitcount = undefined;
  // Lua 78-81
  if (skinBuild(inst) !== undefined) {
    view.PushEvent('unequipskinneditem', inst.skinId);
  }
}

/**
 * Lua 84-140: `local function fn`. The art, physics, floater, inspectable and inventoryitem (Lua 85-105, 115-116) are the
 * ground item's.
 */
export function configureArmorBrambleEntity(entity: ItemEntity): void {
  const inst = entity as ArmorBrambleEntity;
  // Lua 93
  inst.addTag('bramble_resistant');
  // The inventory configures an inst again on every commit; components are added once, as AddComponent in fn.
  if (inst.components.armor) {
    return;
  }
  // Not ported (Lua 99-102): the scrapbook, and foleysound; no ported locomotion plays an equipped item's foley.
  //   inst.scrapbook_specialinfo = "ARMORBRAMBLE"
  //   inst.scrapbook_damage = TUNING.ARMORBRAMBLE_DMG
  //   inst.foleysound = "dontstarve/movement/foley/cactus_armor"
  // Lua 118-119
  addComponent(inst, 'fuel', Fuel).fuelvalue = LARGE_FUEL;
  // Lua 121-122
  configureBurnableItemEntity(inst);
  // Lua 124-126
  const armor = addComponent(inst, 'armor', Armor);
  armor.InitCondition(ARMORBRAMBLE, ARMORBRAMBLE_ABSORPTION);
  armor.AddWeakness('beaver', BEAVER_WOOD_DAMAGE);
  // Lua 128-132
  const equippable = addComponent(inst, 'equippable', Equippable<ItemEntity>, 'body');
  equippable.SetOnEquip((_inst, owner) => onequip(inst, owner));
  equippable.SetOnUnequip((_inst, owner) => onunequip(inst, owner));
  // Lua 134
  MakeHauntableLaunch(inst);
  // Lua 136-137
  inst._onblocked = (owner, data) => OnBlocked(owner, data, inst);
  inst._onattackother = owner => OnAttackOther(owner, inst);
}
