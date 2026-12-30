import type { ItemEntity } from '@dontstarve-web/inventory';
import { constructedItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeFumaroleToolPristine } from './standardcomponents';

/**
 * The tags the ice box reads of items whose tools are not ported yet: their prefabs' common_postinit, and for the trap its
 * fn. Not ported: MakeFumaroleTool (standardcomponents.lua) and the inventoryitemtemperature it enables.
 */
const FNS: Readonly<Record<string, (inst: ItemEntity) => void>> = {
  // axe.lua 281-283, pickaxe.lua, hammer.lua and shovel.lua: fumarole_common_postinit.
  fumaroleaxe: MakeFumaroleToolPristine,
  fumarolepickaxe: MakeFumaroleToolPristine,
  fumarolehammer: MakeFumaroleToolPristine,
  fumaroleshovel: MakeFumaroleToolPristine,
  // dumbbells.lua 524-527: the heat branch of the dumbbell's fn.
  dumbbell_heat: inst => {
    inst.addTag('HASHEATER');
    inst.addTag('icebox_valid');
    inst.addTag('heatrock');
  },
  // trap_fumarole.lua 576-579: itemfn's tags.
  trap_fumarole: inst => {
    inst.addTag('trap');
    inst.addTag('trap_fumarole');
    inst.addTag('inventoryitemtemperature');
  },
};

export function fumaroleToolPrefabs(world: ItemPrefabWorld): Record<string, ItemPrefabDefinition> {
  return Object.fromEntries(Object.entries(FNS).map(([id, fn]) => [id, constructedItemPrefab(id, world, fn)]));
}
