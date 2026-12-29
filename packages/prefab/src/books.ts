import { addComponent } from './components';
import * as THREE from 'three';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import {
  WorldContentKey,
  type GetWatchWorldContent,
  type ReadonlySignal,
  type WorldMoonPhase,
} from '@dontstarve-web/signals';
import type { InventoryItemSpec, ItemEntity } from '@dontstarve-web/inventory';
import type { BookDef } from '@dontstarve-web/stategraphs';
import { Book, type BookFxWorld, type BookReaderInst, type BookResult } from '../../componets/src/book';
import { scheduler } from '../../componets/src/gameTimeScheduler';
import { configureBurnableItemEntity } from './burnableItems';
import type { PrefabInstance } from './prefabInstance';
import { do_book_horticulture_spell, trygrowth } from './book_horticulture_spell';
import { BOOK_HORTICULTURE_CONFIG } from './generated/book_horticulture.schema';
import catalog from './groundItems.json' with { type: 'json' };
import { TILE_SIZE } from './tile';
import { itemSkinBuild } from './itemSkinBuild';
import { TheSim } from './TheSim';

export const BOOK_SILVICULTURE_ID = 'book_silviculture';
export const BOOK_RAIN_ID = 'book_rain';
export const BOOK_MOON_ID = 'book_moon';
export const BOOK_HORTICULTURE_ID = BOOK_HORTICULTURE_CONFIG.prefab;
export type BookId =
  | typeof BOOK_SILVICULTURE_ID
  | typeof BOOK_HORTICULTURE_ID
  | typeof BOOK_RAIN_ID
  | typeof BOOK_MOON_ID;

/** Services books.lua reaches through TheSim, TheWorld and inst:DoTaskInTime. */
export interface BookWorld extends BookFxWorld<BookReader> {
  readonly root: THREE.Object3D;
  readonly getWatchWorldContent: GetWatchWorldContent;
  /** TheWorld.state.precipitation and the `ms_forceprecipitation` event. */
  readonly weather: {
    readonly preciptype: ReadonlySignal<string>;
    ForcePrecipitation(enable: boolean): void;
  };
  readonly farming_manager: Pick<
    import('../../componets/src/farming_manager').FarmingManager,
    'AddSoilMoistureAtPoint'
  >;
  /** TheWorld.state.moonphase and the `ms_setmoonphase` event. */
  readonly moon: {
    SetMoonPhase(phase: WorldMoonPhase): void;
  };
  /** SpawnPrefab, for the spell a read leaves in the world. */
  spawnPrefab(prefab: string, position: THREE.Vector3): PrefabInstance;
}
export type BookReader = BookReaderInst & { getPosition(): THREE.Vector3 };
export type BookComponent = Book<ItemEntity, BookReader, BookWorld>;

// TUNING.BOOK_USES_LARGE, TUNING.SANITY_LARGE.
/** TUNING.BOOKSTATION_RESTORE_AMOUNT: the fraction of the maximum a bookstation restores per period. */
export const BOOKSTATION_RESTORE_AMOUNT = 0.01;
/** Whole uses and restored amounts (integer maximum * 1%) are all multiples of this, whatever the book's maximum. */
export const BOOK_USE_STEP = 0.01;
const BOOK_USES_SMALL = 3;
const BOOK_USES_LARGE = 5;
const SANITY_LARGE = 33;
const SANITY_HUGE = 50;
const SILVICULTURE_RANGE = 30 * (TILE_SIZE / 4);
const SILVICULTURE_ONEOF_TAGS = ['leif', 'silviculture', 'tree', 'winter_tree'];
const SILVICULTURE_CANT_TAGS = [
  'magicgrowth',
  'player',
  'FX',
  'pickable',
  'stump',
  'withered',
  'barren',
  'INLIMBO',
  'ancienttree',
];

interface BookDefinition extends BookDef {
  readonly uses: number;
  readonly read_sanity: number;
  fn(inst: ItemEntity, reader: BookReader, world: BookWorld): BookResult;
}

const BOOK_DEFS: Readonly<Record<BookId, BookDefinition>> = {
  book_silviculture: {
    uses: BOOK_USES_LARGE,
    read_sanity: -SANITY_LARGE,
    fx_under_prefab: 'fx_roots_under_book',
    layer_sound: { frame: 17, sound: 'wickerbottom_rework/book_spells/silviculture' },
    fn(_inst, reader) {
      const { x, y, z } = reader.getPosition();
      const ents = TheSim.FindEntities(
        x,
        y,
        z,
        SILVICULTURE_RANGE,
        [],
        SILVICULTURE_CANT_TAGS,
        SILVICULTURE_ONEOF_TAGS,
      ).filter(
        v =>
          // Lua 529-530. Not ported: `or v.components.harvestable ~= nil`, the component does not exist.
          v.components.pickable !== undefined ||
          v.components.crop !== undefined ||
          v.components.growable !== undefined ||
          v.hasTag('leif'),
      );
      if (ents.length === 0) {
        return [false, 'NOSILVICULTURE'];
      }
      trygrowth(ents.splice(Math.floor(Math.random() * ents.length), 1)[0]);
      if (ents.length > 0) {
        const timevar = 1 - 1 / (ents.length + 1);
        for (const v of ents) {
          scheduler.schedule(timevar * Math.random(), () => trygrowth(v));
        }
      }
      return [true];
    },
  },
  // Not ported: perusefn (Lua 483-489), as for every book.
  book_horticulture: {
    uses: BOOK_HORTICULTURE_CONFIG.uses,
    read_sanity: BOOK_HORTICULTURE_CONFIG.readSanity,
    fx_under_prefab: BOOK_HORTICULTURE_CONFIG.fx.prefab,
    // Lua 478-481
    fn: (_inst, reader, world) => do_book_horticulture_spell(reader, world, BOOK_HORTICULTURE_CONFIG.spell.maxTargets),
  },
  book_rain: {
    uses: BOOK_USES_LARGE,
    read_sanity: -SANITY_LARGE,
    fx: 'fx_book_rain',
    fn(_inst, reader, world) {
      world.weather.ForcePrecipitation(world.weather.preciptype.value === 'none');
      const { x, z } = reader.getPosition();
      // TILE_SCALE is 4 DST units, a tile, and the loops step one unit: a farming soil tile is wetted once for each of
      // the 9 x 9 points on it, which fills it. A point off farming soil has no moisture to add to.
      for (let i = -4; i <= 4; i++) {
        for (let j = -4; j <= 4; j++) {
          world.farming_manager.AddSoilMoistureAtPoint(
            new THREE.Vector3(x + dstUnitsToWorld(i), 0, z + dstUnitsToWorld(j)),
            100,
          );
        }
      }
      return [true];
    },
  },
  book_moon: {
    uses: BOOK_USES_SMALL,
    read_sanity: -SANITY_HUGE,
    fx: 'fx_book_moon',
    // The cave refusal (NOMOONINCAVES) needs a cave world; the project only has the forest.
    // ANNOUNCE_BOOK_MOON_DAYTIME needs the ANNOUNCE strings, which are not imported.
    fn(_inst, _reader, world) {
      const cleanups: (() => void)[] = [];
      try {
        const moon = world.getWatchWorldContent(WorldContentKey.Moon, stop => cleanups.push(stop));
        if (moon.value.phase === 'full') {
          return [false, 'ALREADYFULLMOON'];
        }
        world.moon.SetMoonPhase('full');
        return [true];
      } finally {
        cleanups.forEach(stop => stop());
      }
    },
  },
};

/** Items with the `bookcabinet_item` tag: books.lua MakeBook and papyrus.lua (cookbook.lua is not ported). */
export function isBookCabinetItem(itemId: string): boolean {
  return isBook(itemId) || itemId === 'papyrus';
}
export function isBook(itemId: string): itemId is BookId {
  return Object.hasOwn(BOOK_DEFS, itemId);
}
export function getBookDef(itemId: BookId): BookDef {
  return BOOK_DEFS[itemId];
}

/** books.lua MakeBook: tags, book, finiteuses and MakeSmallBurnable on the inventory inst. */
export function configureBookEntity(entity: ItemEntity): void {
  if (!isBook(entity.prefab)) {
    return;
  }
  const def = BOOK_DEFS[entity.prefab];
  entity.addTag('book');
  entity.addTag('bookcabinet_item');
  // The inst fields SGwilson's book state reads: def, swap_build, swap_prefix and GetSkinBuild().
  entity.def = def;
  entity.swap_build = 'swap_books';
  entity.swap_prefix = entity.prefab;
  entity.GetSkinBuild = () => itemSkinBuild(entity);
  entity.components.finiteuses.setMaxUses(def.uses);
  const book = addComponent(entity, 'book', Book<ItemEntity, BookReader, BookWorld>);
  book.SetOnRead(def.fn);
  book.SetReadSanity(def.read_sanity);
  book.SetFx(def.fx);
  configureBurnableItemEntity(entity);
}

export function getBookComponent(entity: ItemEntity): BookComponent | undefined {
  return entity.getComponent<BookComponent>('book');
}

export const BOOK_ITEM_SPECS: Readonly<Record<BookId, InventoryItemSpec>> = {
  book_silviculture: {
    name: catalog.items.book_silviculture.name,
    icon: catalog.items.book_silviculture.icon,
    atlas: catalog.items.book_silviculture.atlas,
    maxStack: 1,
    maxUses: BOOK_USES_LARGE,
    useStep: BOOK_USE_STEP,
    configureEntity: configureBookEntity,
  },
  book_horticulture: {
    name: catalog.items.book_horticulture.name,
    icon: catalog.items.book_horticulture.icon,
    atlas: catalog.items.book_horticulture.atlas,
    maxStack: 1,
    maxUses: BOOK_HORTICULTURE_CONFIG.uses,
    useStep: BOOK_USE_STEP,
    configureEntity: configureBookEntity,
  },
  book_moon: {
    name: catalog.items.book_moon.name,
    icon: catalog.items.book_moon.icon,
    atlas: catalog.items.book_moon.atlas,
    maxStack: 1,
    maxUses: BOOK_USES_SMALL,
    useStep: BOOK_USE_STEP,
    configureEntity: configureBookEntity,
  },
  book_rain: {
    name: catalog.items.book_rain.name,
    icon: catalog.items.book_rain.icon,
    atlas: catalog.items.book_rain.atlas,
    maxStack: 1,
    maxUses: BOOK_USES_LARGE,
    useStep: BOOK_USE_STEP,
    configureEntity: configureBookEntity,
  },
};
