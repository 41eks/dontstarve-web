import type { ItemEntity } from '@dontstarve-web/inventory';
import { Fuel } from '../../componets/src/fuel';
import { addComponent } from './components';
import { MED_LARGE_FUEL } from './foodTuning';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';

export const NITRE_ID = 'nitre';

/**
 * prefabs/nitre.lua `fn`. The ground art catalog holds its bank, build, clip, pickup sound, tags, sinking, edible and
 * bait (molebait.ts); the item spec and tradable.ts add stackable, inspectable, inventoryitem and tradable.
 */
function fn(inst: ItemEntity): void {
  // Lua 47-49
  const fuel = addComponent(inst, 'fuel', Fuel);
  fuel.fuelvalue = MED_LARGE_FUEL;
  fuel.fueltype = 'CHEMICAL';
  // Not ported (Lua 34): edible.secondaryfoodtype = FOODTYPE.NITRE, which only the acid bats eat.
  // Not ported (Lua 58): the snowmandecor component; there are no snowmen.
  //   inst:AddComponent("snowmandecor")
}

export function nitrePrefabs(world: ItemPrefabWorld): Record<typeof NITRE_ID, ItemPrefabDefinition> {
  return { [NITRE_ID]: constructedItemPrefab(NITRE_ID, world, fn) };
}
