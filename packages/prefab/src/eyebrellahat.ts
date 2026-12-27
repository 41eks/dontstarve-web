import type { ItemEntity } from '@dontstarve-web/inventory';
import { Insulator } from '../../componets/src/insulator';
import { WaterProofer } from '../../componets/src/waterproofer';
import { addComponent } from './components';
import {
  EYEBRELLAHAT_CONFIG,
  type eyebrella_onequip as EyebrellaOnEquip,
  type eyebrella_onunequip as EyebrellaOnUnequip,
  type eyebrella_custom_init as EyebrellaCustomInit,
  type eyebrella_perish as EyebrellaPerish,
} from './generated/eyebrellahat.schema';
import { MakeHauntableLaunch } from './standardcomponents';

export const EYEBRELLAHAT_ID = 'eyebrellahat';

/** hats.lua 1291-1297. */
export const eyebrella_onequip: EyebrellaOnEquip = (_inst, owner) => {
  // Lua 1292: fns.opentop_onequip(inst, owner) runs first: hats.ts WornHat.onequip draws the hat and starts its fuel.
  // Lua 1294-1296
  if (owner.DynamicShadow) {
    owner.DynamicShadow.SetSize(2.2, 1.4);
  }
};

/** hats.lua 1299-1305. */
export const eyebrella_onunequip: EyebrellaOnUnequip = (_inst, owner) => {
  // Lua 1300: _onunequip(inst, owner) runs first: hats.ts WornHat.onunequip clears the art and stops the fuel.
  // Lua 1302-1304
  if (owner.DynamicShadow) {
    owner.DynamicShadow.SetSize(1.3, 0.6);
  }
};

/** hats.lua 1307-1326: fueled:SetDepletedFn(eyebrella_perish). */
export const eyebrella_perish: EyebrellaPerish = inst => {
  // Lua 1308: local equippable = inst.components.equippable
  const equippable = inst.components.equippable;
  // Lua 1309: equippable ~= nil and equippable:IsEquipped()
  if (equippable?.IsEquipped()) {
    // Lua 1310: local owner = inst.components.inventoryitem ~= nil and inst.components.inventoryitem.owner or nil
    const owner = inst.components.inventoryitem.owner;
    // Lua 1311: owner ~= nil
    if (owner) {
      // Lua 1312-1314
      if (owner.DynamicShadow) {
        owner.DynamicShadow.SetSize(1.3, 0.6);
      }
      // Lua 1315-1319: local data = { prefab = inst.prefab, equipslot = equippable.equipslot }
      const data = { prefab: inst.prefab, equipslot: equippable.equipslot };
      // Lua 1320: inst:Remove()--generic_perish(inst)
      inst.remove();
      // Lua 1321: owner:PushEvent("umbrellaranout", data)
      owner.PushEvent(EYEBRELLAHAT_CONFIG.perishEvent, data);
      // Lua 1322: return
      return;
    }
  }
  // Lua 1325: inst:Remove()--generic_perish(inst)
  inst.remove();
};

/** hats.lua 1328-1334. */
export const eyebrella_custom_init: EyebrellaCustomInit = inst => {
  // Lua 1329: inst:AddTag("open_top_hat")
  inst.addTag('open_top_hat');
  // Lua 1330: inst:AddTag("umbrella")
  inst.addTag('umbrella');
  // Lua 1333: inst:AddTag("waterproofer")
  inst.addTag('waterproofer');
};

/**
 * hats.lua fns.eyebrella (Lua 1336-1364) with simple()'s hat tag and MakeHauntableLaunch. simple()'s art, floater
 * (Lua 1339-1340) and equippable are hats.ts's, which calls this after it adds the equippable. The inventory configures
 * an inst again on equip and commit, so components are added once.
 */
export function configureEyebrellaHatEntity(inst: ItemEntity): void {
  // simple() Lua 200: inst:AddTag("hat")
  inst.addTag('hat');
  // Lua 1337: local inst = simple(eyebrella_custom_init)
  eyebrella_custom_init(inst);
  // simple() Lua 231: MakeHauntableLaunch(inst)
  if (!inst.components.hauntable) {
    const { chance, speed, cooldown, value } = EYEBRELLAHAT_CONFIG.haunt;
    MakeHauntableLaunch(inst, chance, speed, cooldown, value);
  }
  if (inst.components.fueled) {
    return;
  }
  // Lua 1346: inst:AddComponent("fueled")
  const fueled = inst.AddFueled();
  // Lua 1347: inst.components.fueled.fueltype = FUELTYPE.USAGE
  fueled.fueltype = EYEBRELLAHAT_CONFIG.fueled.fuelType;
  // Lua 1348: inst.components.fueled:InitializeFuelLevel(TUNING.EYEBRELLA_PERISHTIME)
  fueled.InitializeFuelLevel(EYEBRELLAHAT_CONFIG.fueled.maxFuel);
  // Lua 1349: inst.components.fueled:SetDepletedFn(eyebrella_perish)
  fueled.SetDepletedFn(eyebrella_perish);
  // Lua 1351-1352: equippable:SetOnEquip(eyebrella_onequip) / SetOnUnequip(eyebrella_onunequip), as hats.ts's WornHat.
  // Lua 1354: inst:AddComponent("waterproofer")
  const waterproofer = addComponent(inst, 'waterproofer', WaterProofer);
  // Lua 1355: inst.components.waterproofer:SetEffectiveness(TUNING.WATERPROOFNESS_ABSOLUTE)
  waterproofer.SetEffectiveness(EYEBRELLAHAT_CONFIG.waterproofer.effectiveness);
  // Lua 1357: inst:AddComponent("insulator")
  const insulator = addComponent(inst, 'insulator', Insulator);
  // Lua 1358: inst.components.insulator:SetInsulation(TUNING.INSULATION_LARGE)
  insulator.SetInsulation(EYEBRELLAHAT_CONFIG.insulator.insulation);
  // Lua 1359: inst.components.insulator:SetSummer()
  insulator.SetSummer();
  // Lua 1361: inst.components.equippable.insulated = true
  inst.components.equippable!.insulated = EYEBRELLAHAT_CONFIG.insulated;
}
