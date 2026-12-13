import type { ItemEntity } from '@dontstarve-web/inventory';
import { HEALING_MED, Healer, type HealTarget } from '../../componets/src/healer';
import { addComponent } from './components';
import { hauntLaunchItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';

/**
 * healingsalve.lua MakeHealingSalve("healingsalve"): the spider gland salve. Its art (spider_gland_salve), small float
 * and STACK_SIZE_SMALLITEM come from the ground item import. The acid and fumarole salves and their buffs are not
 * ported.
 */
export const HEALINGSALVE_ID = 'healingsalve' as const;

/** MakeHealingSalve fn master components beyond the inventory item own: healer with HEALING_MED. */
export function configureHealingSalveEntity(inst: ItemEntity): void {
  if (inst.components.healer) {
    return;
  }
  addComponent(inst, 'healer', Healer<ItemEntity, HealTarget, object>).SetHealthAmount(HEALING_MED);
}

export function healingsalvePrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  return hauntLaunchItemPrefab(HEALINGSALVE_ID, world);
}
