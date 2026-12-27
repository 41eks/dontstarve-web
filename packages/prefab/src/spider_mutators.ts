import type { ItemEntity } from '@dontstarve-web/inventory';
import { addComponent } from './components';
import { MUTATOR_WATER_CONFIG as CONFIG } from './generated/mutator_water.schema';
import { groundItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { bindBurnableItem, configureBurnableItemEntity } from './burnableItems';
import { MakeHauntableLaunch } from './standardcomponents';
import { Edible } from '../../componets/src/edible';
import { Fuel } from '../../componets/src/fuel';
import { SpiderMutator } from '../../componets/src/spidermutator';

export const MUTATOR_WATER_ID = CONFIG.prefab;
export const MUTATOR_WATER_CONFIG = CONFIG;

/**
 * prefabs/spider_mutators.lua MakeMutatorFn (28-79) for mutator_water, the only target ported. The ground item import
 * makes Lua 29-48's entity: the spider_water_mutator bank and build (extra_data), PlayAnimation(mutator_target)
 * (`water`), MakeInventoryPhysics, MakeInventoryFloatable and the spidermutator / monstermeat tags; inspectable,
 * inventoryitem and stackable (STACK_SIZE_MEDITEM) are the inventory item's own. This is the master part (Lua 56-75),
 * which the inventory metadata runs on each inst; MakeHauntableLaunch (Lua 70) is the prefab's, so it runs after the
 * fuel here. Not ported: scrapbook_anim and scrapbook_deps (no scrapbook).
 */
export function configureMutatorWaterEntity(inst: ItemEntity): void {
  for (const tag of CONFIG.tags) {
    inst.addTag(tag);
  }
  if (inst.components.spidermutator) {
    return;
  }
  // Lua 60-65
  const edible = addComponent(inst, 'edible', Edible);
  edible.foodtype = CONFIG.edible.foodType;
  edible.secondaryfoodtype = CONFIG.edible.secondaryFoodType;
  edible.healthvalue = CONFIG.edible.health;
  edible.hungervalue = CONFIG.edible.hunger;
  edible.sanityvalue = CONFIG.edible.sanity;
  // Lua 67-68
  addComponent(inst, 'spidermutator', SpiderMutator<ItemEntity>).SetMutationTarget(CONFIG.mutationTarget);
  // Lua 72-73
  addComponent(inst, 'fuel', Fuel).fuelvalue = CONFIG.fuel;
  // Lua 75: MakeSmallBurnable(inst, TUNING.SMALL_BURNTIME), its BURNABLE_ITEM_DEFINITIONS entry (no propagator).
  configureBurnableItemEntity(inst);
}

/** prefabs/spider_mutators.lua's mutator_water Prefab: MakeHauntableLaunch (Lua 70) and MakeSmallBurnable (Lua 75). */
export function spiderMutatorPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  return {
    [MUTATOR_WATER_ID]: groundItemPrefab(MUTATOR_WATER_ID, world, {
      configure: inst => {
        MakeHauntableLaunch(inst);
        bindBurnableItem(inst, world, CONFIG.burnable.fxLevel);
      },
    }),
  };
}
