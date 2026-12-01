import type { ItemEntity } from '@dontstarve-web/inventory';
import { WaterSource } from '../../componets/src/watersource';
import { addComponent } from './components';

export const ICE_ID = 'ice';

/** inv_rocks_ice.lua onuseaswatersource: one ice of the stack, or the inst itself, is used up. */
function onuseaswatersource(inst: ItemEntity): void {
  inst.components.stackable.Consume();
}

/**
 * inv_rocks_ice.lua: tags, watersource and onperish. A held stack is removed whole; a world stack no longer persists or
 * can be picked up, plays `melt` and is removed on its animover.
 * Not ported: DoDeltaMoistureToEntity on the owner and the farming_manager soil moisture, which need wetness/farming systems.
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
    entity.persists = false;
    entity.components.inventoryitem.canbepickedup = false;
    entity.sprite.playOnce('melt', () => entity.remove());
  };
}
