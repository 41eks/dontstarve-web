import type { ItemEntity } from '@dontstarve-web/inventory';
import { HEALING_MEDLARGE, Healer, type HealTarget } from '../../componets/src/healer';
import { addComponent } from './components';
import { hauntLaunchItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';

/** bandage.lua: the honey poultice; its art, small float and STACK_SIZE_SMALLITEM come from the ground item import. */
export const BANDAGE_ID = 'bandage' as const;

/** bandage.lua fn master components beyond the inventory item own: healer with HEALING_MEDLARGE. */
export function configureBandageEntity(inst: ItemEntity): void {
  if (inst.components.healer) {
    return;
  }
  addComponent(inst, 'healer', Healer<ItemEntity, HealTarget, object>).SetHealthAmount(HEALING_MEDLARGE);
}

/** bandage.lua fn: the ground item, with MakeHauntableLaunch. */
export function bandagePrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  return hauntLaunchItemPrefab(BANDAGE_ID, world);
}
