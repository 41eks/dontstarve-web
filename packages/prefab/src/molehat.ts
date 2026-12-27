import type { ItemEntity } from '@dontstarve-web/inventory';
import { MakeHauntableLaunch } from './standardcomponents';
import {
  MOLEHAT_CONFIG,
  type mole_custom_init as MoleCustomInit,
  type mole_onequip as MoleOnEquip,
  type mole_onunequip as MoleOnUnequip,
  type mole_perish as MolePerish,
  type mole_turnoff as MoleTurnOff,
  type mole_turnon as MoleTurnOn,
} from './generated/molehat.schema';

export const MOLEHAT_ID = 'molehat';

/**
 * hats.lua molehat_init_fn: a skin built open-top (molehat_goggles) sets opentop_onequip in place of mole_onequip, so
 * it starts the fuel without the goggles' sound. The unequip stays mole_onunequip.
 */
export function moleSkinReplacesOnEquip(skinId: string | undefined): boolean {
  return MOLEHAT_CONFIG.skins.some(skin => skin.name === skinId && skin.openTop);
}

/** hats.lua 1785-1789. */
export const mole_turnon: MoleTurnOn = owner => {
  // Lua 1786: owner.SoundEmitter
  if (owner.SoundEmitter) {
    // Lua 1787: owner.SoundEmitter:PlaySound("dontstarve_DLC001/common/moggles_on")
    owner.SoundEmitter.PlaySound(MOLEHAT_CONFIG.sounds.on);
  }
};

/** hats.lua 1791-1795. */
export const mole_turnoff: MoleTurnOff = owner => {
  // Lua 1792: owner.SoundEmitter
  if (owner.SoundEmitter) {
    // Lua 1793: owner.SoundEmitter:PlaySound("dontstarve_DLC001/common/moggles_off")
    owner.SoundEmitter.PlaySound(MOLEHAT_CONFIG.sounds.off);
  }
};

/** hats.lua 1797-1800. */
export const mole_onequip: MoleOnEquip = (_inst, owner) => {
  // Lua 1798: _onequip(inst, owner) runs first: hats.ts WornHat.onequip draws the hat and starts its fuel.
  // Lua 1799: mole_turnon(owner)
  mole_turnon(owner);
};

/** hats.lua 1802-1805. */
export const mole_onunequip: MoleOnUnequip = (_inst, owner) => {
  // Lua 1803: _onunequip(inst, owner) runs first: hats.ts WornHat.onunequip clears the art and stops the fuel.
  // Lua 1804: mole_turnoff(owner)
  mole_turnoff(owner);
};

/** hats.lua 1807-1815: fueled:SetDepletedFn(mole_perish). */
export const mole_perish: MolePerish = inst => {
  // Lua 1808: inst.components.equippable ~= nil and inst.components.equippable:IsEquipped()
  if (inst.components.equippable?.IsEquipped()) {
    // Lua 1809: local owner = inst.components.inventoryitem ~= nil and inst.components.inventoryitem.owner or nil
    const owner = inst.components.inventoryitem.owner;
    // Lua 1810: owner ~= nil
    if (owner) {
      // Lua 1811: mole_turnoff(owner)
      mole_turnoff(owner);
    }
  }
  // Lua 1814: inst:Remove()--generic_perish(inst)
  inst.remove();
};

/** hats.lua 1817-1819. */
export const mole_custom_init: MoleCustomInit = inst => {
  // Lua 1818: inst:AddTag("nightvision")
  inst.addTag('nightvision');
};

/**
 * hats.lua fns.mole (Lua 1821-1839) with simple()'s hat tag and MakeHauntableLaunch: the WORMLIGHT fuel that runs while
 * the hat is worn. simple()'s equippable and art are hats.ts's, which calls mole_onequip / mole_onunequip. The
 * inventory configures an inst again on equip and commit, so components are added once.
 */
export function configureMoleHatEntity(inst: ItemEntity): void {
  // simple() Lua 200: inst:AddTag("hat")
  inst.addTag('hat');
  // Lua 1822: local inst = simple(mole_custom_init)
  mole_custom_init(inst);
  // simple() Lua 231: MakeHauntableLaunch(inst)
  if (!inst.components.hauntable) {
    const { chance, speed, cooldown, value } = MOLEHAT_CONFIG.haunt;
    MakeHauntableLaunch(inst, chance, speed, cooldown, value);
  }
  // Lua 1828-1829: equippable:SetOnEquip(mole_onequip) / SetOnUnequip(mole_onunequip), through hats.ts's WornHat.
  if (inst.components.fueled) {
    return;
  }
  // Lua 1831: inst:AddComponent("fueled")
  const fueled = inst.AddFueled();
  // Lua 1832: inst.components.fueled.fueltype = FUELTYPE.WORMLIGHT
  fueled.fueltype = MOLEHAT_CONFIG.fueled.fuelType;
  // Lua 1833: inst.components.fueled:InitializeFuelLevel(TUNING.MOLEHAT_PERISHTIME)
  fueled.InitializeFuelLevel(MOLEHAT_CONFIG.fueled.maxFuel);
  // Lua 1834: inst.components.fueled:SetDepletedFn(mole_perish)
  fueled.SetDepletedFn(mole_perish);
  // Lua 1835: inst.components.fueled:SetFirstPeriod(TUNING.TURNON_FUELED_CONSUMPTION, TUNING.TURNON_FULL_FUELED_CONSUMPTION)
  fueled.SetFirstPeriod(...MOLEHAT_CONFIG.fueled.firstPeriod);
  // Lua 1836: inst.components.fueled.accepting = true
  fueled.accepting = MOLEHAT_CONFIG.fueled.accepting;
}
