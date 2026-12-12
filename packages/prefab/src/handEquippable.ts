import type { ItemEntity, ItemRuntimeComponent } from '@dontstarve-web/inventory';
import type { EquipmentOwner } from '@dontstarve-web/signals';
import { Equippable } from '../../componets/src/equippable';
import { addComponent } from './components';

/** The hand item's runtime equip art and lifecycle, which handEquipment.ts attaches as `handequipment`. */
interface HandEquipmentRuntime extends ItemRuntimeComponent {
  onequip(owner: EquipmentOwner): void;
  onunequip(): void;
}

function onequip(inst: ItemEntity, owner: EquipmentOwner): void {
  inst.getComponent<HandEquipmentRuntime>('handequipment')?.onequip(owner);
}

function onunequip(inst: ItemEntity): void {
  inst.getComponent<HandEquipmentRuntime>('handequipment')?.onunequip();
}

/**
 * inst:AddComponent("equippable") of a hand item, with SetOnEquip / SetOnUnequip running its `handequipment`. A prefab
 * that removes and re-adds its equippable (pickaxe_lunarplant.lua SetupComponents) calls it again.
 */
export function AddHandEquippable(inst: ItemEntity, walkspeedmult?: number): Equippable<ItemEntity> {
  const equippable = addComponent(inst, 'equippable', Equippable<ItemEntity>, 'hand');
  if (walkspeedmult !== undefined) {
    equippable.walkspeedmult = walkspeedmult;
  }
  equippable.SetOnEquip(onequip);
  equippable.SetOnUnequip(onunequip);
  return equippable;
}
