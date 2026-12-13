import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import type { EquipmentOwner } from '@dontstarve-web/signals';
import { DamageTypeBonus } from '../../componets/src/damagetypebonus';
import type { FloaterSwapData } from '../../componets/src/floater';
import { PlanarDamage } from '../../componets/src/planardamage';
import { Tool } from '../../componets/src/tool';
import { Weapon } from '../../componets/src/weapon';
import { addComponent, removeComponent } from './components';
import type { EquipmentArtOwner, EquipmentVisualFactory, HeldEquipFunctions } from './equipmentVisual';
import {
  PICKAXE_LUNARPLANT_CONFIG as CONFIG,
  type DisableComponents as LuaDisableComponents,
  type fn as LuaFactory,
  type OnBroken as LuaOnBroken,
  type onequip as OnEquip,
  type OnIsBrokenDirty as LuaOnIsBrokenDirty,
  type OnRepaired as LuaOnRepaired,
  type onunequip as OnUnequip,
  type SetBuffEnabled as LuaSetBuffEnabled,
  type SetBuffOwner as LuaSetBuffOwner,
  type SetIsBroken as LuaSetIsBroken,
  type SetupComponents as LuaSetupComponents,
} from './generated/pickaxe_lunarplant.schema';
import { bindItemWorld, GROUND_ITEM_DEFINITIONS, recordedFloatingArt, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { AddHandEquippable } from './handEquippable';
import { MakeForgeRepairable, MakeHauntableLaunch } from './standardcomponents';

export { PICKAXE_LUNARPLANT_CONFIG } from './generated/pickaxe_lunarplant.schema';

/** EQUIPSLOTS.HEAD as the player's inventory names the slot in its equip / unequip events. */
const EQUIPSLOTS_HEAD = 'HEAD';

/** pickaxe_lunarplant.lua's inst: the fields its callbacks keep on it. */
export class PickaxeLunarplantEntity extends ItemEntity {
  base_damage = CONFIG.weapon.damage;
  _bonusenabled?: true;
  _owner?: EquipmentOwner;
  /** The owner's equip / unequip listeners; calling one is RemoveEventCallback. */
  _onownerequip?: () => void;
  _onownerunequip?: () => void;
  /** net_bool "pickaxe_lunarplant.isbroken"; nothing replicates it here. */
  isbroken = false;
}
registerItemEntityClass(CONFIG.prefab, (...item) => new PickaxeLunarplantEntity(...item));

function pickaxeEntity(entity: ItemEntity): PickaxeLunarplantEntity {
  if (!(entity instanceof PickaxeLunarplantEntity)) {
    throw new Error(`${entity.prefab} is not a pickaxe_lunarplant entity`);
  }
  return entity;
}

const setBuffEnabled = (inst: PickaxeLunarplantEntity, enabled: boolean): void => {
  if (enabled) {
    if (!inst._bonusenabled) {
      inst._bonusenabled = true;
      inst.components.weapon?.SetDamage(inst.base_damage * CONFIG.setBonus.damageMult);
      inst.components.planardamage?.AddBonus(inst, CONFIG.setBonus.planarBonus, CONFIG.setBonus.key);
    }
  } else if (inst._bonusenabled) {
    inst._bonusenabled = undefined;
    inst.components.weapon?.SetDamage(inst.base_damage);
    inst.components.planardamage?.RemoveBonus(inst, CONFIG.setBonus.key);
  }
};
export const SetBuffEnabled: LuaSetBuffEnabled = (inst, enabled) => setBuffEnabled(pickaxeEntity(inst), enabled);

interface OwnerEquipData {
  readonly item?: { readonly prefab?: string };
  readonly eslot?: string;
}

/** The owner's equip and unequip events: the set's head piece enables the bonus, any other head change ends it. */
function SetBuffOwnerOf(inst: PickaxeLunarplantEntity, owner: EquipmentOwner | undefined): void {
  if (inst._owner !== owner) {
    if (inst._owner !== undefined) {
      inst._onownerequip?.();
      inst._onownerunequip?.();
      inst._onownerequip = undefined;
      inst._onownerunequip = undefined;
      setBuffEnabled(inst, false);
    }
    inst._owner = owner;
    if (owner !== undefined) {
      inst._onownerequip = owner.ListenForEvent?.('equip', (_owner, event) => {
        const data = event as OwnerEquipData | undefined;
        if (data !== undefined) {
          if (data.item !== undefined && data.item.prefab === CONFIG.setBonus.hat) {
            setBuffEnabled(inst, true);
          } else if (data.eslot === EQUIPSLOTS_HEAD) {
            setBuffEnabled(inst, false);
          }
        }
      });
      inst._onownerunequip = owner.ListenForEvent?.('unequip', (_owner, event) => {
        const data = event as OwnerEquipData | undefined;
        if (data !== undefined && data.eslot === EQUIPSLOTS_HEAD) {
          setBuffEnabled(inst, false);
        }
      });

      const hat = owner.components?.inventory?.GetEquippedItem('head');
      if (hat?.prefab === CONFIG.setBonus.hat) {
        setBuffEnabled(inst, true);
      }
    }
  }
}
export const SetBuffOwner: LuaSetBuffOwner = (inst, owner) => SetBuffOwnerOf(pickaxeEntity(inst), owner);

/** onequip's art: the held symbol and arm layers. The item has no skins, so the skinned branch never runs. */
const onequip: OnEquip = (_inst, owner) => {
  const { symbol, sourceSymbol, showOnEquip, hideOnEquip } = CONFIG.equip;
  owner.AnimState.OverrideSymbol(symbol, CONFIG.swapArchive, sourceSymbol);
  owner.AnimState.Show(showOnEquip);
  owner.AnimState.Hide(hideOnEquip);
};

const onunequip: OnUnequip = (_inst, owner) => {
  const { hideOnUnequip, showOnUnequip } = CONFIG.equip;
  owner.AnimState.Hide(hideOnUnequip);
  owner.AnimState.Show(showOnUnequip);
};

export const pickaxeLunarplantVisual: EquipmentVisualFactory = inst => {
  let wearer: EquipmentArtOwner | undefined;
  return {
    onequip(owner) {
      wearer = owner;
      onequip(inst, owner);
    },
    onunequip() {
      if (wearer) {
        onunequip(inst, wearer);
        wearer = undefined;
      }
    },
  };
};

/** onequip / onunequip's SetBuffOwner(inst, owner) and SetBuffOwner(inst, nil), with the owner the equip gives. */
export function createPickaxeLunarplantLifecycle(entity: ItemEntity): HeldEquipFunctions {
  const inst = pickaxeEntity(entity);
  return {
    onequip(owner) {
      SetBuffOwnerOf(inst, owner);
    },
    onunequip() {
      SetBuffOwnerOf(inst, undefined);
    },
  };
}

export const SetupComponents: LuaSetupComponents = entity => {
  const inst = pickaxeEntity(entity);
  AddHandEquippable(inst);

  const tool = addComponent(inst, 'tool', Tool);
  tool.SetAction('HAMMER', CONFIG.efficiency.HAMMER);
  tool.SetAction('MINE', CONFIG.efficiency.MINE);
  tool.EnableToughWork(CONFIG.tough);

  const weapon = addComponent(inst, 'weapon', Weapon<ItemEntity>, item => item.components.finiteuses);
  weapon.SetDamage(inst._bonusenabled ? inst.base_damage * CONFIG.setBonus.damageMult : inst.base_damage);
};

export const DisableComponents: LuaDisableComponents = inst => {
  for (const name of CONFIG.broken.removedComponents) {
    removeComponent(inst, name);
  }
};

/** The floater settings and bank swap of SetIsBroken(isbroken), with the item's recorded floating art. */
const floatSwap = (isbroken: boolean) => {
  const { size, verticalOffset, scale, bankSwap } = isbroken ? CONFIG.broken.floater : CONFIG.floater;
  const swap: FloaterSwapData = {
    sym_build: bankSwap.build,
    sym_name: bankSwap.symbol,
    ...('bank' in bankSwap ? { bank: bankSwap.bank, anim: bankSwap.anim } : {}),
    floating: recordedFloatingArt(CONFIG).floating,
  };
  return { size, verticalOffset, scale, floatIndex: bankSwap.floatIndex, swap };
};

export const OnIsBrokenDirty: LuaOnIsBrokenDirty = entity => {
  const inst = pickaxeEntity(entity);
  const floater = inst.components.floater;
  if (floater) {
    const { size, verticalOffset, scale } = floatSwap(inst.isbroken);
    floater.SetSize(size);
    floater.SetVerticalOffset(verticalOffset);
    floater.SetScale(scale);
  }
};

export const SetIsBroken: LuaSetIsBroken = (entity, isbroken) => {
  const inst = pickaxeEntity(entity);
  const { floatIndex, swap } = floatSwap(isbroken);
  inst.components.floater?.SetBankSwapOnFloat(true, floatIndex, swap);
  inst.isbroken = isbroken;
  OnIsBrokenDirty(inst);
};

export const OnBroken: LuaOnBroken = inst => {
  if (inst.components.equippable !== undefined) {
    DisableComponents(inst);
    inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.broken.clip].name);
    SetIsBroken(inst, true);
    inst.addTag(CONFIG.broken.tag);
    inst.components.inspectable?.SetNameOverride(CONFIG.broken.nameoverride);
  }
};

export const OnRepaired: LuaOnRepaired = inst => {
  if (inst.components.equippable === undefined) {
    SetupComponents(inst);
    inst.AnimState.PlayAnimation(CONFIG.clips[CONFIG.idle].name);
    SetIsBroken(inst, false);
    inst.removeTag(CONFIG.broken.tag);
    inst.components.inspectable?.SetNameOverride(undefined);
  }
};

/**
 * fn's MasterSim components after the inventory's own (inventoryitem, inspectable, finiteuses' maximum): runs once per
 * inst, as fn does. The inventory constructs a reloaded or moved inst with its uses already set, in place of
 * finiteuses:OnLoad's SetUses, so an inst that starts with none left breaks here as that SetUses would break it.
 */
export function configurePickaxeLunarplantEntity(entity: ItemEntity): void {
  const inst = pickaxeEntity(entity);
  if (inst.components.forgerepairable) {
    return;
  }
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  const finiteuses = inst.components.finiteuses;
  finiteuses.setConsumption('HAMMER', CONFIG.consumption.HAMMER);
  finiteuses.setConsumption('MINE', CONFIG.consumption.MINE);

  inst.base_damage = CONFIG.weapon.damage;
  addComponent(inst, 'planardamage', PlanarDamage).SetBaseDamage(CONFIG.weapon.planarDamage);
  addComponent(inst, 'damagetypebonus', DamageTypeBonus).AddBonus(CONFIG.weapon.bonusTag, inst, CONFIG.weapon.bonus);

  SetupComponents(inst);

  // lunarplant_tentacle_weapon is not ported: its OnAttack spawns lunarplanttentacle only for an owner with the
  // wormwood_allegiance_lunar_plant_gear_2 skill (no skilltreeupdater here).

  MakeForgeRepairable(inst, CONFIG.repairMaterial, OnBroken, OnRepaired);
  if (finiteuses.GetUses() <= 0) {
    OnBroken(inst);
  }
}

export function pickaxeLunarplantPrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  const assets = GROUND_ITEM_DEFINITIONS[CONFIG.prefab];
  const floatingArt = recordedFloatingArt(CONFIG);
  const fn: LuaFactory = () => {
    const inst = world.newItem(CONFIG.prefab);
    const clip = CONFIG.clips[CONFIG.idle].name;
    inst.sprite.resetPresentation({ name: clip, billboard: true });
    // The floater switches to the floating_item bank of its declared archive.
    inst.AnimState.DeclareAnimationAssets([CONFIG.archive, CONFIG.floating.archive], world.sprites.archives);
    inst.sprite.setAnimState(inst.AnimState.json, world.sprites.archives);
    inst.AnimState.SetBank(CONFIG.bank);
    inst.AnimState.SetBuild(CONFIG.archive);
    inst.AnimState.PlayAnimation(clip, CONFIG.loop);
    for (const tag of CONFIG.tags) {
      inst.addTag(tag);
    }
    bindItemWorld(inst, world, floatingArt);
    SetIsBroken(inst, false);
    return inst;
  };
  return {
    fn,
    assets,
    assetOptions: { instancedAnimations: 'all' },
    skins: CONFIG.skins,
    onSpawned(inst) {
      world.configureItem(inst);
      MakeHauntableLaunch(inst, world.scheduler, CONFIG.haunt);
    },
  };
}
