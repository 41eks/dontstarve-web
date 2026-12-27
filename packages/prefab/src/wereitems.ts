import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import { Bait } from '../../componets/src/bait';
import { bindBurnableItem } from './burnableItems';
import { addComponent } from './components';
import { groundItemPrefab, type ItemPrefabDefinition } from './groundItems';
import type { ItemPrefabWorld } from './groundPrefab';
import { MakeHauntableLaunchAndPerish } from './standardcomponents';

const WERE_MODES = ['beaver', 'moose', 'goose'] as const;
type WereMode = (typeof WERE_MODES)[number];
export const WEREITEM_IDS = ['wereitem_beaver', 'wereitem_moose', 'wereitem_goose'] as const;

/** An item that turns who eats it: wereeater.lua reads its were_mode. */
export class WereItemInstance extends ItemEntity {
  were_mode!: WereMode;
}
for (const id of WEREITEM_IDS) {
  registerItemEntityClass(id, (...args) => new WereItemInstance(...args));
}

/**
 * Lua 18-79: `local function MakeWereItem`. food.ts and tradable.ts add its edible and tradable. Not ported:
 * GetHealthFn and GetSanityFn's cursemaster (Lua 10-16), a skill's tag.
 */
function MakeWereItem(were_mode: WereMode, world: ItemPrefabWorld): ItemPrefabDefinition {
  const definition = groundItemPrefab(`wereitem_${were_mode}`, world, {
    // Lua 69-70: MakeSmallBurnable(inst) and MakeSmallPropagator(inst)
    configure: inst => bindBurnableItem(inst, world),
  });
  return {
    ...definition,
    fn: (position, sprites) => {
      const inst = definition.fn(position, sprites) as WereItemInstance;
      // Lua 32-34
      inst.addTag('monstermeat');
      inst.addTag('wereitem');
      inst.addTag('unsafefood');
      // Lua 60
      addComponent(inst, 'bait', Bait);
      // Lua 71
      MakeHauntableLaunchAndPerish(inst);
      // Lua 73
      inst.were_mode = were_mode;
      return inst;
    },
  };
}

/** Lua 81-84. */
export function wereItemPrefabs(world: ItemPrefabWorld): Record<(typeof WEREITEM_IDS)[number], ItemPrefabDefinition> {
  return {
    wereitem_beaver: MakeWereItem('beaver', world),
    wereitem_moose: MakeWereItem('moose', world),
    wereitem_goose: MakeWereItem('goose', world),
  };
}
