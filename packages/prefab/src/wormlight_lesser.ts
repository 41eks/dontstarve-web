import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { ItemEntity } from '@dontstarve-web/inventory';
import { addComponent } from './components';
import { WORMLIGHT_LESSER_CONFIG as CONFIG } from './generated/wormlight_lesser.schema';
import { groundItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import type { PrefabLocalLight } from './localLight';
import { Edible } from '../../componets/src/edible';
import { Fuel } from '../../componets/src/fuel';

export const WORMLIGHT_LESSER_ID = CONFIG.prefab;
export const WORMLIGHT_LESSER_CONFIG = CONFIG;

/** wormlight.lua's Light values, with the source radius converted to scene units. */
export const WORMLIGHT_LESSER_LIGHT: PrefabLocalLight = {
  radius: dstUnitsToWorld(CONFIG.light.radius),
  intensity: CONFIG.light.intensity,
  falloff: CONFIG.light.falloff,
  colour: CONFIG.light.colour,
};

/**
 * wormlight.lua item_commonfn masterfn for wormlight_lesser: the tags, the VEGGIE edible and the WORMLIGHT fuel.
 * Not ported: edible.onEaten (it spawns wormlight_light_lesser, whose spell system is unported),
 * tradable's gold value and the empty
 * vasedecoration component.
 */
export function configureWormlightLesserEntity(entity: ItemEntity): void {
  for (const tag of CONFIG.tags) {
    entity.addTag(tag);
  }
  if (!entity.components.edible) {
    const edible = addComponent(entity, 'edible', Edible);
    edible.foodtype = CONFIG.edible.foodtype;
    edible.healthvalue = CONFIG.edible.health;
    edible.hungervalue = CONFIG.edible.hunger;
    edible.sanityvalue = CONFIG.edible.sanity;
  }
  if (!entity.components.fuel) {
    const fuel = addComponent(entity, 'fuel', Fuel);
    fuel.fueltype = CONFIG.fuel.fueltype;
    fuel.fuelvalue = CONFIG.fuel.fuelvalue;
  }
}

/** wormlight.lua's wormlight_lesser Prefab: the glowing lesser wormlight item. */
export function wormlightLesserPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  return {
    [WORMLIGHT_LESSER_ID]: groundItemPrefab(WORMLIGHT_LESSER_ID, world, {
      configure: inst => {
        // Lua 71
        inst.sprite.setAnimState(inst.AnimState.json);
        inst.AnimState.SetBloomEffectHandle();
        inst.light.set(WORMLIGHT_LESSER_LIGHT);
      },
    }),
  };
}
