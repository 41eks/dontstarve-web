import { ItemEntity, registerItemEntityClass } from '@dontstarve-web/inventory';
import { Bait } from '../../componets/src/bait';
import { Edible } from '../../componets/src/edible';
import { bindBurnableItem } from './burnableItems';
import { addComponent } from './components';
import {
  WEREITEM_GOOSE_CONFIG as CONFIG,
  type GetHealthFn as GetHealth,
  type GetSanityFn as GetSanity,
} from './generated/wereitem_goose.schema';
import { groundItemPrefab, recordedFloatEffects, type ItemPrefabDefinition } from './groundItems';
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

/** Lua 11-13. `eater` is undefined when the item is only asked about. */
const GetHealthFn: GetHealth = (_inst, eater) => {
  // Lua 12: return eater ~= nil and eater:HasTag("cursemaster") and 0 or -TUNING.HEALING_MED
  return eater?.hasTag('cursemaster') ? CONFIG.edible.cursemaster.health : CONFIG.edible.health;
};

/** Lua 15-17. */
const GetSanityFn: GetSanity = (_inst, eater) => {
  // Lua 16: return eater ~= nil and eater:HasTag("cursemaster") and 0 or -TUNING.SANITY_MED
  return eater?.hasTag('cursemaster') ? CONFIG.edible.cursemaster.sanity : CONFIG.edible.sanity;
};

/** Lua 38-39: the goose's own floater; import-ground-items.py records Lua 41's for the other two. */
const gooseFloating = { floater: CONFIG.floater, effects: recordedFloatEffects(CONFIG.floater.effects) };

/**
 * Lua 19-79: `local function MakeWereItem`. The three idols share fn, so what they share is read from the goose's schema.
 * tradable.ts, the item spec and the inventory item add tradable, stackable, inspectable and inventoryitem.
 */
function MakeWereItem(were_mode: WereMode, world: ItemPrefabWorld): ItemPrefabDefinition {
  const definition = groundItemPrefab(`wereitem_${were_mode}`, world, {
    // Lua 69-70: MakeSmallBurnable(inst) and MakeSmallPropagator(inst)
    configure: inst => bindBurnableItem(inst, world),
    ...(were_mode === CONFIG.wereMode ? { floating: gooseFloating } : {}),
  });
  return {
    ...definition,
    fn: (position, sprites) => {
      const inst = definition.fn(position, sprites) as WereItemInstance;
      // Not ported (Lua 32, 57-58): scrapbook_anim, scrapbook_healthvalue and scrapbook_sanityvalue; there is no scrapbook.
      // Lua 34-36
      for (const tag of CONFIG.tags) {
        inst.addTag(tag);
      }
      // Lua 50-55. healthvalue and sanityvalue keep their defaults: only the two functions give the penalties.
      const edible = addComponent(inst, 'edible', Edible);
      // Not ported (Lua 51): ismeat, which no Lua reads (oceanfish.lua:518).
      edible.foodtype = CONFIG.edible.foodtype;
      edible.hungervalue = CONFIG.edible.hunger;
      edible.SetGetHealthFn(GetHealthFn);
      edible.SetGetSanityFn(GetSanityFn);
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
