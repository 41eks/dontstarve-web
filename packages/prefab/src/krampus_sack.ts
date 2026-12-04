import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import type { EquipmentOwner } from '@dontstarve-web/signals';
import { Equippable } from '../../componets/src/equippable';
import { WaterProofer } from '../../componets/src/waterproofer';
import { addComponent } from './components';
import { skinArchive, wornOwner } from './equipmentVisual';
import { GROUND_ITEM_DEFINITIONS } from './groundItems';
import { MakeHauntableLaunchAndDropFirstItem } from './standardcomponents';

export const KRAMPUS_SACK_ID = 'krampus_sack';
/** containers.lua adds two slots for each y from 0 to 6. */
export const KRAMPUS_SACK_SLOT_COUNT = 14;

class KrampusSackEntity extends ItemEntity {}
registerItemEntityClass(KRAMPUS_SACK_ID, (...item) => new KrampusSackEntity(...item, KRAMPUS_SACK_SLOT_COUNT));

function onequip(inst: ItemEntity, owner: EquipmentOwner): void {
  const skin = skinArchive(inst.prefab, GROUND_ITEM_DEFINITIONS[KRAMPUS_SACK_ID].skinArchives, inst.skinId);
  if (skin) {
    owner.PushEvent('equipskinneditem', inst.skinId);
  }
  const art = wornOwner(owner)?.AnimState;
  for (const symbol of ['backpack', 'swap_body']) {
    if (skin) {
      art?.OverrideItemSkinSymbol(symbol, skin, symbol, inst.id, 'swap_krampus_sack');
    } else {
      art?.OverrideSymbol(symbol, 'swap_krampus_sack', symbol);
    }
  }
}

function onunequip(inst: ItemEntity, owner: EquipmentOwner): void {
  if (inst.skinId) {
    owner.PushEvent('unequipskinneditem', inst.skinId);
  }
  const art = wornOwner(owner)?.AnimState;
  art?.ClearOverrideSymbol('swap_body');
  art?.ClearOverrideSymbol('backpack');
}

/** krampus_sack.lua fn. The inventory opens and closes the worn overflow container. */
export function configureKrampusSackEntity(inst: ItemEntity): void {
  inst.AddMiniMapEntity().SetIcon('krampus_sack.png');
  inst.addTag('backpack');
  inst.addTag('waterproofer');
  inst.components.inventoryitem.cangoincontainer = false;
  const equippable = addComponent(inst, 'equippable', Equippable<ItemEntity>, 'body');
  equippable.SetOnEquip(onequip);
  equippable.SetOnUnequip(onunequip);
  addComponent(inst, 'waterproofer', WaterProofer).SetEffectiveness(0);
  const scheduler = inst.worldServices?.scheduler;
  if (scheduler) {
    MakeHauntableLaunchAndDropFirstItem(inst, scheduler);
  }
}
