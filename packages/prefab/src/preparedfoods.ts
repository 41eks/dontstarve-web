// Scaffold from prefabs/preparedfoods.lua.
import type { ItemEntity } from '@dontstarve-web/inventory';
import { Bait } from '../../componets/src/bait';
import { Edible } from '../../componets/src/edible';
import type { PreparedFood } from '../../componets/src/preparedfoods';
import { PREPARED_FOODS } from '../../componets/src/spicedfoods';
import { bindBurnableItem } from './burnableItems';
import { addComponent } from './components';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunchAndPerish } from './standardcomponents';

/**
 * Lua 39-162: MakePreparedFood's `local function fn`. The art (Lua 46-67), name (35-37), images (56-57, 133-137) and
 * floater (90-94) are groundItems.ts's; the item spec adds the inventory components and what burns, and tradable.ts
 * the tradable.
 */
function fn(inst: ItemEntity, data: PreparedFood): void {
  // Lua 49-54
  if (data.spice !== undefined) {
    inst.addTag('spicedfood');
  }
  // Lua 73-79
  inst.addTag('preparedfood');
  for (const v of data.tags ?? []) {
    inst.addTag(v);
  }
  // Not ported (Lua 81): wet_prefix, wetgoop's; item names have no wet prefix.
  //   inst.wet_prefix = data.wet_prefix
  // Lua 113-123
  const edible = addComponent(inst, 'edible', Edible);
  edible.healthvalue = data.health;
  edible.hungervalue = data.hunger;
  edible.foodtype = data.foodtype ?? 'GENERIC';
  edible.secondaryfoodtype = data.secondaryfoodtype;
  edible.sanityvalue = data.sanity;
  edible.temperaturedelta = data.temperature ?? 0;
  edible.temperatureduration = data.temperatureduration ?? 0;
  // Not ported (Lua 121): nochill; no food is chilled yet (edible.ts).
  //   inst.components.edible.nochill = data.nochill or nil
  edible.spice = data.spice;
  edible.SetOnEatenFn(data.oneatenfn);
  // Not ported (Lua 124): chargevalue; WX-78's charge is not ported.
  //   inst.components.edible.chargevalue = data.chargevalue or nil -- Wx-78
  // Not ported (Lua 129-131): OnPutInInventory, which teaches the cookbook the beefalo foods' stats.
  //   if data.OnPutInInventory then
  //     inst:ListenForEvent("onputininventory", data.OnPutInInventory)
  //   end
  // Lua 142-147
  if (data.perishtime !== undefined && data.perishtime > 0) {
    inst.components.perishable.SetPerishTime(data.perishtime);
    inst.components.perishable.StartPerishing();
    inst.components.perishable.onperishreplacement = 'spoiled_food';
  }
  // Lua 149-150: MakeSmallBurnable and MakeSmallPropagator are burnableItems.ts's.
  // Lua 151
  MakeHauntableLaunchAndPerish(inst);
  // Lua 154
  addComponent(inst, 'bait', Bait);
}

/** Lua 168-182. */
export function preparedFoodPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  return Object.fromEntries(
    Object.entries(PREPARED_FOODS).map(([name, data]) => [
      name,
      constructedItemPrefab(
        name,
        world,
        inst => fn(inst, data),
        inst => bindBurnableItem(inst, world),
      ),
    ]),
  );
}
