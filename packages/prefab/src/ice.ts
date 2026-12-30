import type { ItemEntity } from '@dontstarve-web/inventory';
import { WaterSource } from '../../componets/src/watersource';
import { addComponent } from './components';
import { TheWorld } from './TheWorld';

export const ICE_ID = 'ice';
/** tuning.lua ICE_MELT_GROUND_MOISTURE_AMOUNT. */
const ICE_MELT_GROUND_MOISTURE_AMOUNT = 25;

/** inv_rocks_ice.lua onuseaswatersource: one ice of the stack, or the inst itself, is used up. */
function onuseaswatersource(inst: ItemEntity): void {
  inst.components.stackable.Consume();
}

/**
 * inv_rocks_ice.lua: tags, watersource and onperish. A held stack is removed whole; a world stack no longer persists or
 * can be picked up, plays `melt` and is removed on its animover.
 * Not ported: DoDeltaMoistureToEntity on the owner.
 */
export function configureIceEntity(entity: ItemEntity): void {
  for (const tag of ['frozen', 'molebait']) {
    entity.addTag(tag);
  }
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
