import type { ItemEntity } from '@dontstarve-web/inventory';
import { Healer, type HealTarget, type OnHealFn } from '../../componets/src/healer';
import { addComponent } from './components';
import { AddDebuff } from './debuffs';
import { hauntLaunchItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { PrefabInstance } from './prefabInstance';
import { TILLWEEDSALVE_BUFF_ID } from './tillweedsalve_buff';

/**
 * tillweedsalve.lua: heals 10 at once and 20 over time through tillweedsalve_buff (tillweedsalve_buff.ts). Its art,
 * float and STACK_SIZE_SMALLITEM come from the ground item import.
 */
export const TILLWEEDSALVE_ID = 'tillweedsalve' as const;

/** OnUse: the target gets the regen buff. A target outside the prefab entities (a test double) has no debuffs. */
const OnUse: OnHealFn<ItemEntity, HealTarget, object> = (_inst, target) => {
  if (target instanceof PrefabInstance) {
    AddDebuff(target, TILLWEEDSALVE_BUFF_ID, TILLWEEDSALVE_BUFF_ID);
  }
};

/** fn: the show_spoilage tag, and the master components beyond the inventory item own: healer 10 with OnUse. */
export function configureTillweedSalveEntity(inst: ItemEntity): void {
  if (inst.components.healer) {
    return;
  }
  inst.addTag('show_spoilage');

  const healer = addComponent(inst, 'healer', Healer<ItemEntity, HealTarget, object>);
  healer.SetHealthAmount(10);
  healer.SetOnHealFn(OnUse);
  // The perishable the source leaves commented out is not added.
}

export function tillweedsalvePrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  return hauntLaunchItemPrefab(TILLWEEDSALVE_ID, world);
}
