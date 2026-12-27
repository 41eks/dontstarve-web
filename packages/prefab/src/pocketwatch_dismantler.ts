import { PocketWatch_Dismantler } from '../../componets/src/pocketwatch_dismantler';
import { bindBurnableItem } from './burnableItems';
import { addComponent } from './components';
import { groundItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunch } from './standardcomponents';

export const POCKETWATCH_DISMANTLER_ID = 'pocketwatch_dismantler' as const;

/** pocketwatch_dismantler.lua fn, on the ground item its catalog entry makes (Lua 13-37, 41). */
export function pocketWatchDismantlerPrefab(world: ItemPrefabWorld): ItemPrefabDefinition {
  const definition = groundItemPrefab(POCKETWATCH_DISMANTLER_ID, world, {
    // Lua 43-44: MakeSmallBurnable(inst, TUNING.SMALL_BURNTIME) and MakeSmallPropagator(inst).
    configure: inst => bindBurnableItem(inst, world),
  });
  return {
    ...definition,
    fn: (position, sprites) => {
      const inst = definition.fn(position, sprites);
      // Lua 39
      addComponent(inst, 'pocketwatch_dismantler', PocketWatch_Dismantler);
      // Lua 45
      MakeHauntableLaunch(inst);
      return inst;
    },
  };
}
