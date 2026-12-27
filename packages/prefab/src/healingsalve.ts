import type { ItemEntity } from '@dontstarve-web/inventory';
import { HEALING_MED, Healer, type HealTarget, type OnHealFn } from '../../componets/src/healer';
import { AddDebuff } from './debuffs';
import { HEALINGSALVE_ACIDBUFF_ID, HEALINGSALVE_FUMAROLEBUFF_ID } from './healingsalve_buffs';
import { PrefabInstance } from './prefabInstance';
import { addComponent } from './components';
import { hauntLaunchItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';

/**
 * healingsalve.lua MakeHealingSalve("healingsalve"): the spider gland salve. Its art (spider_gland_salve), small float
 * and STACK_SIZE_SMALLITEM come from the ground item import, as do the acid and fumarole salves' own banks and builds.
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

export const HEALINGSALVE_ACID_ID = 'healingsalve_acid' as const;
export const HEALINGSALVE_FUMAROLE_ID = 'healingsalve_fumarole' as const;

/** acid_OnHealFn / fumarole_OnHealFn: the target gets the salve's buff. A target outside the prefab entities has none. */
function buffOnHeal(buff: string): OnHealFn<ItemEntity, HealTarget, object> {
  return (_inst, target) => {
    if (target instanceof PrefabInstance) {
      AddDebuff(target, buff, buff);
    }
  };
}
const acid_OnHealFn = buffOnHeal(HEALINGSALVE_ACIDBUFF_ID);
const fumarole_OnHealFn = buffOnHeal(HEALINGSALVE_FUMAROLEBUFF_ID);

/**
 * MakeHealingSalve("healingsalve_acid" / "healingsalve_fumarole"): the healerbuffs tag (common_postinit), so a target
 * that cannot heal is still offered HEAL for the buff, and the master_postinit onheal that adds it.
 */
function configureBuffSalveEntity(inst: ItemEntity, onheal: OnHealFn<ItemEntity, HealTarget, object>): void {
  if (inst.components.healer) {
    return;
  }
  inst.addTag('healerbuffs');
  configureHealingSalveEntity(inst);
  inst.components.healer!.SetOnHealFn(onheal);
}

export function configureHealingSalveAcidEntity(inst: ItemEntity): void {
  configureBuffSalveEntity(inst, acid_OnHealFn);
}

export function configureHealingSalveFumaroleEntity(inst: ItemEntity): void {
  configureBuffSalveEntity(inst, fumarole_OnHealFn);
}

export function healingsalveAcidPrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  return hauntLaunchItemPrefab(HEALINGSALVE_ACID_ID, world);
}

export function healingsalveFumarolePrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  return hauntLaunchItemPrefab(HEALINGSALVE_FUMAROLE_ID, world);
}
