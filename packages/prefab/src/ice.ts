import type { ItemEntity } from '@dontstarve-web/inventory';
import { Edible } from '../../componets/src/edible';
import { WaterSource } from '../../componets/src/watersource';
import { addComponent } from './components';
import { TheWorld } from './TheWorld';

export const ICE_ID = 'ice';
/** tuning.lua ICE_MELT_GROUND_MOISTURE_AMOUNT. */
const ICE_MELT_GROUND_MOISTURE_AMOUNT = 25;
/** tuning.lua HEALING_TINY and CALORIES_TINY (calories_per_day / 8). */
const HEALING_TINY = 1;
const CALORIES_TINY = 75 / 8;

/** inv_rocks_ice.lua onuseaswatersource: one ice of the stack, or the inst itself, is used up. */
function onuseaswatersource(inst: ItemEntity): void {
  inst.components.stackable.Consume();
}

/**
 * inv_rocks_ice.lua: tags, edible, watersource and onperish. A held stack is removed whole; a world stack no longer persists or
 * can be picked up, plays `melt` and is removed on its animover.
 * Not ported: DoDeltaMoistureToEntity on the owner.
 */
export function configureIceEntity(entity: ItemEntity): void {
  for (const tag of ['frozen', 'molebait']) {
    entity.addTag(tag);
  }
  // Lua 82-87
  const edible = addComponent(entity, 'edible', Edible);
  edible.foodtype = 'GENERIC';
  edible.healthvalue = HEALING_TINY / 2;
  edible.hungervalue = CALORIES_TINY / 4;
  edible.degrades_with_spoilage = false;
  // Not ported (Lua 87-88): the food's temperature; edible.lua's temperaturedelta and temperatureduration are not ported.
  //   inst.components.edible.temperaturedelta = TUNING.COLD_FOOD_BONUS_TEMP
  //   inst.components.edible.temperatureduration = TUNING.FOOD_TEMP_BRIEF * 1.5
  const watersource = addComponent(entity, 'watersource', WaterSource<ItemEntity>);
  watersource.onusefn = onuseaswatersource;
  watersource.override_fill_uses = 1;
  entity.components.perishable.perishfn = () => {
    if (entity.components.inventoryitem.owner) {
      entity.remove();
      return;
    }
    TheWorld.components.farming_manager?.AddSoilMoistureAtPoint(
      entity.getPosition(),
      entity.components.stackable.stacksize * ICE_MELT_GROUND_MOISTURE_AMOUNT,
    );
    entity.persists = false;
    entity.components.inventoryitem.canbepickedup = false;
    entity.sprite.playOnce('melt', () => entity.remove());
  };
}
