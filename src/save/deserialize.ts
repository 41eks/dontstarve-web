import { readAge, readBufferedBuilds } from './rerollData';
import { CARRAT_CONFIG } from '../../packages/prefab/src/generated/carrat.schema';
import { BEDAZZLE_BUFF_ID, SPIDER_SUMMONED_BUFF_ID } from '../../packages/prefab/src/spider_buffs';
import { SPIDER_CONFIG } from '../../packages/prefab/src/generated/spider.schema';
import { FOSSIL_PIECE_CONFIG } from '@dontstarve-web/prefab/fossil_piece';
import type { InventoryItemSpec, InventoryRecipeDefinition, InventorySkinSpec } from '@dontstarve-web/inventory';
import type { SaveDocument, SavedPlayer } from './types';
import type { BuildingContainerDefinition } from '@dontstarve-web/prefab/containers';
import { WORLD_TILES, isOceanTile } from '@dontstarve-web/prefab/turfMap';
import type { TopologySave } from '@dontstarve-web/prefab/topology';
import { GROUND_TILE_DEFINITIONS } from '@dontstarve-web/prefab/groundTiles';
import { BLUEPRINT_ID } from '@dontstarve-web/prefab/blueprint';
import { SKETCH_ID } from '@dontstarve-web/prefab/sketch';
import { SKETCH_CONFIG } from '../../packages/prefab/src/generated/sketch.schema';
import { GROUND_ART_DEFINITIONS, GROUND_ART_VARIANTS } from '@dontstarve-web/prefab/groundItems';
import { TILE_SIZE } from '@dontstarve-web/prefab/tile';
import {
  ITEM_PREFAB_IDS,
  PREFAB_DEFINITIONS,
  prefabSaveParsers,
  prefabSaveSkins,
  worldSettingsTimers,
  type PrefabDefinition,
} from '../prefabDefinitions';
import { LORDFRUITFLY_TIMERNAME } from '../../packages/componets/src/farming_manager';
import { componentParser, type EntitySaveContext } from './prefabComponents';
import { TILLWEEDSALVE_BUFF_DURATION, TILLWEEDSALVE_BUFF_ID } from '../../packages/prefab/src/tillweedsalve_buff';
import { FOOD_BUFF_PREFABS, FOOD_DEBUFF_NAMES } from '../../packages/prefab/src/foodbuffs';
import { HEALINGSALVE_ACIDBUFF_ID, HEALINGSALVE_FUMAROLEBUFF_ID } from '../../packages/prefab/src/healingsalve_buffs';

/** tillweedsalve_buff's timer.lua OnSave: its regenover timer, started for BUFF_DURATION. */
const TILLWEEDSALVE_BUFF_COMPONENTS = componentParser({
  keys: ['timer'],
  timers: { regenover: TILLWEEDSALVE_BUFF_DURATION },
});
import { PHONOGRAPH_PLAY_TIME } from '@dontstarve-web/prefab/phonograph';
import { BUNDLE_CONTAINER_ID, BUNDLE_CONTAINER_SLOTS, BUNDLE_ID, BUNDLEWRAP_ID } from '@dontstarve-web/prefab/bundle';
import { isIrreplaceable } from '@dontstarve-web/prefab/containers';
import type { BundlerSave } from '../../packages/componets/src/bundler';
import type { PositionalWarpSaveData } from '../../packages/componets/src/positionalwarp';
import type { SkinnerSave } from '../../packages/componets/src/skinner';
import type { ClothingType } from '../../packages/componets/src/clothing';
import { ROPEBRIDGE_HEALTH, type RopeBridgeTileSave } from '../../packages/componets/src/ropebridgemanager';
import { array, choice, fail, integer, number, object, snapshotId, string, timestamp } from './validation';
import type {
  EntityPersistData,
  EntitySaveRecord,
  HeldEntityRecord,
  PlayerInventorySave,
  SavedTransform,
  SlotItemsSave,
} from '@dontstarve-web/prefab/saveRecord';

/** The item component records an item's GetPersistData may hold; its spec says which it has. */
const ITEM_RECORDS = [
  'stackable',
  'finiteuses',
  'fueled',
  'perishable',
  'armor',
  'temperature',
  'highTemp',
  'lowTemp',
  'inventoryitemmoisture',
  'container',
  'unwrappable',
  'inventory',
  'health',
  'knownlocations',
  'needs_home_time',
  'groundVariant',
  'fossiltype',
  'named',
  'recipetouse',
  'sketchitem',
  'is_rare',
] as const;
/** inventory.lua's EQUIPSLOTS names, by the equip kind of the item each takes. */
const EQUIP_SLOTS: Readonly<Record<string, string>> = { hands: 'hand', body: 'body', head: 'head' };

/** TILE_SCALE: a rope bridge's direction is one tile's offset in DST units. */
const ROPE_BRIDGE_DIRECTION_LIMIT = 4;

export interface SaveCatalog {
  /** Defaults to the application's shared definitions; custom runtimes supply their own. */
  prefabs?: readonly PrefabDefinition[];
  items: Readonly<Record<string, InventoryItemSpec>>;
  skins: Readonly<Record<string, InventorySkinSpec>>;
  recipes: Readonly<Record<string, InventoryRecipeDefinition>>;
  recipeSkins: Readonly<Record<string, readonly string[]>>;
  buildings: Readonly<
    Record<
      string,
      {
        archive: string;
        skinArchives?: Readonly<Record<string, string>>;
        /** The parts of the container definition the save parser reads. */
        container?: Pick<BuildingContainerDefinition, 'slotCount' | 'singleItems'>;
      }
    >
  >;
  walls: readonly string[];
}

export const MAX_SAVE_BYTES = 32 * 1024 * 1024;

function ghostFlag(value: unknown): true {
  if (value !== true) {
    fail('players.local.ghost', 'expected true');
  }
  return true;
}

/** Parses and validates all data before any resources or runtime entities are created. */
/** TheWorld.topology: node centres, NODE_TYPEs and tags, and the run-length nodeidtilemap. */
function deserializeTopology(value: unknown, size: number): TopologySave {
  const topology = object(value, 'world.map.topology', ['nodes', 'nodeIdGrid']);
  const nodes = array(topology.nodes, 'world.map.topology.nodes', 100_000).map((entry, i) => {
    const path = `world.map.topology.nodes[${i}]`;
    const node = object(entry, path, ['x', 'z', 'type', 'tags']);
    return {
      x: number(node.x, `${path}.x`, -size, size),
      z: number(node.z, `${path}.z`, -size, size),
      type: integer(node.type, `${path}.type`, 0, 7),
      ...(node.tags === undefined
        ? {}
        : {
            tags: array(node.tags, `${path}.tags`, 64).map((tag, j) =>
              typeof tag === 'number' ? integer(tag, `${path}.tags[${j}]`) : string(tag, `${path}.tags[${j}]`),
            ),
          }),
    };
  });
  if (topology.nodeIdGrid === undefined) {
    return { nodes };
  }
  const path = 'world.map.topology.nodeIdGrid';
  const grid = object(topology.nodeIdGrid, path, ['col', 'row', 'width', 'height', 'runs']);
  const cells = Math.ceil(size / TILE_SIZE) + 1;
  const width = integer(grid.width, `${path}.width`, 0, cells),
    height = integer(grid.height, `${path}.height`, 0, cells);
  const runs = array(grid.runs, `${path}.runs`, 2 * width * height).map((run, i) =>
    integer(run, `${path}.runs[${i}]`, 0, i % 2 === 0 ? 65_535 : width * height),
  );
  let total = 0;
  for (let i = 1; i < runs.length; i += 2) {
    total += runs[i];
  }
  if (runs.length % 2 !== 0 || total !== width * height) {
    fail(`${path}.runs`, 'runs must be [nodeId, count] pairs covering the grid');
  }
  return {
    nodes,
    nodeIdGrid: {
      col: integer(grid.col, `${path}.col`, -cells, cells),
      row: integer(grid.row, `${path}.row`, -cells, cells),
      width,
      height,
      runs,
    },
  };
}

/** spider_buffs.lua's buffs save nothing of their own: OnAttached starts each one's decay again. */
const noComponents = (value: unknown, path: string): EntityPersistData => {
  object(value, path, []);
  return {};
};
const SPIDER_BUFF_COMPONENTS = { [BEDAZZLE_BUFF_ID]: noComponents, [SPIDER_SUMMONED_BUFF_ID]: noComponents };

export function deserializeSave(text: string, catalog: SaveCatalog, sessionPlayer?: unknown): SaveDocument {
  if (text.length > MAX_SAVE_BYTES || new TextEncoder().encode(text).byteLength > MAX_SAVE_BYTES) {
    fail('$', 'file is too large');
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    fail('$', 'invalid JSON');
  }
  if (sessionPlayer !== undefined) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      fail('$', 'expected a save object');
    }
    data = { ...data, players: { local: sessionPlayer } };
  }
  let nodes = 0;
  const visit = (value: unknown, depth: number) => {
    // Full forest snapshots include over 168,000 land/ocean tiles plus their entities.
    if (++nodes > 2_000_000 || depth > 32) {
      fail('$', 'data exceeds nesting or size limits');
    }
    if (typeof value === 'number' && !Number.isFinite(value)) {
      fail('$', 'nonfinite number');
    }
    if (typeof value === 'string' && value.length > 256) {
      fail('$', 'string is too long');
    }
    if (value && typeof value === 'object') {
      Object.values(value).forEach(child => visit(child, depth + 1));
    }
  };
  visit(data, 0);
  const root = object(data, '$', ['format', 'schemaVersion', 'gameVersion', 'session', 'snapshot', 'world', 'players']);
  if (root.format !== 'three-roaming-save') {
    fail('format', 'unrecognized format');
  }
  if (root.schemaVersion !== 1) {
    fail('schemaVersion', 'only version 1 is supported');
  }
  const session = object(root.session, 'session', ['id', 'createdAt', 'playerFile']);
  const playerFile = session.playerFile === undefined ? undefined : string(session.playerFile, 'session.playerFile');
  if (
    playerFile !== undefined &&
    !/^(?:Master|Caves)\/save\/session\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/[0-9]{10}\.json$/.test(playerFile)
  ) {
    fail('session.playerFile', 'invalid Session player path');
  }
  const snapshot = object(root.snapshot, 'snapshot', ['id', 'parentId', 'savedAt', 'reason']);
  const id = snapshotId(snapshot.id, 'snapshot.id');
  const parentId = snapshot.parentId === null ? null : snapshotId(snapshot.parentId, 'snapshot.parentId');
  if (parentId !== null && parentId >= id) {
    fail('snapshot.parentId', 'must refer to an earlier snapshot');
  }
  const world = object(root.world, 'world', [
    'shardId',
    'prefab',
    'seed',
    'elapsedSeconds',
    'systems',
    'map',
    'entities',
  ]);
  const shardId = string(world.shardId, 'world.shardId');
  const map = object(world.map, 'world.map', ['kind', 'generator', 'tiles', 'defaultTileId', 'topology']);
  const generator = object(map.generator, 'world.map.generator', ['id', 'seed', 'options']);
  const options = object(generator.options, 'world.map.generator.options', [
    'size',
    'moonTreeCount',
    'moonTreeExclusionRadiusSquared',
  ]);
  const size = number(options.size, 'world.map.generator.options.size', 1, 10_000);
  const tileKeys = new Set<string>();
  const groundTiles = Object.values(GROUND_TILE_DEFINITIONS).map(definition => definition.tileId);
  const supportedTiles = [...groundTiles, WORLD_TILES.IMPASSABLE, WORLD_TILES.FAKE_GROUND];
  const defaultTileId =
    map.defaultTileId === undefined
      ? undefined
      : choice(map.defaultTileId, 'world.map.defaultTileId', [WORLD_TILES.DECIDUOUS, WORLD_TILES.IMPASSABLE]);
  if (world.prefab === 'cave' && defaultTileId !== WORLD_TILES.IMPASSABLE) {
    fail('world.map.defaultTileId', 'cave maps require an impassable background');
  }
  const topology = map.topology === undefined ? undefined : deserializeTopology(map.topology, size);
  const tiles =
    map.tiles === undefined
      ? undefined
      : array(map.tiles, 'world.map.tiles', (Math.ceil(size / TILE_SIZE) + 1) ** 2).map((value, i) => {
          const path = `world.map.tiles[${i}]`;
          const tile = object(value, path, ['col', 'row', 'tileId', 'underTileId', 'ropeBridge']);
          const min = Math.floor(-size / 2 / TILE_SIZE),
            max = Math.ceil(size / 2 / TILE_SIZE) - 1;
          const col = integer(tile.col, `${path}.col`, min, max);
          const row = integer(tile.row, `${path}.row`, min, max);
          const tileId = choice(tile.tileId, `${path}.tileId`, supportedTiles);
          const underTileId =
            tile.underTileId === undefined
              ? undefined
              : choice(
                  tile.underTileId,
                  `${path}.underTileId`,
                  groundTiles.filter(id => id !== WORLD_TILES.FARMING_SOIL && id !== WORLD_TILES.MONKEY_DOCK),
                );
          if (
            underTileId !== undefined &&
            tileId !== WORLD_TILES.FARMING_SOIL &&
            tileId !== WORLD_TILES.MONKEY_DOCK &&
            tileId !== WORLD_TILES.OCEAN_ICE &&
            tileId !== WORLD_TILES.RIFT_MOON
          ) {
            fail(
              `${path}.underTileId`,
              'only farming soil, docks, ice floes and lunar rift ground have an underlying tile',
            );
          }
          if (tileId === WORLD_TILES.MONKEY_DOCK && (underTileId === undefined || !isOceanTile(underTileId))) {
            fail(`${path}.underTileId`, 'a dock covers an ocean tile');
          }
          if (tileId === WORLD_TILES.FARMING_SOIL && underTileId !== undefined && isOceanTile(underTileId)) {
            fail(`${path}.underTileId`, 'farming soil cannot cover ocean');
          }
          // rift_terraformer.lua only turns land into RIFT_MOON, recording the replaced tile with undertile.
          if (tileId === WORLD_TILES.RIFT_MOON && underTileId !== undefined && isOceanTile(underTileId)) {
            fail(`${path}.underTileId`, 'lunar rift ground cannot cover ocean');
          }
          let ropeBridge: RopeBridgeTileSave | undefined;
          if (tile.ropeBridge !== undefined) {
            const at = `${path}.ropeBridge`;
            if (tileId !== WORLD_TILES.ROPE_BRIDGE) {
              fail(at, 'only rope bridge tiles carry bridge data');
            }
            const bridge = object(tile.ropeBridge, at, ['health', 'direction', 'iconOffset']);
            const direction = object(bridge.direction, `${at}.direction`, ['x', 'z']);
            const limit = ROPE_BRIDGE_DIRECTION_LIMIT;
            ropeBridge = {
              health: number(bridge.health, `${at}.health`, 0, ROPEBRIDGE_HEALTH),
              direction: {
                x: number(direction.x, `${at}.direction.x`, -limit, limit),
                z: number(direction.z, `${at}.direction.z`, -limit, limit),
              },
              ...(bridge.iconOffset === undefined
                ? {}
                : { iconOffset: integer(bridge.iconOffset, `${at}.iconOffset`, 0, 255) }),
            };
          }
          const key = `${col},${row}`;
          if (tileKeys.has(key)) {
            fail(path, 'duplicate terrain tile');
          }
          tileKeys.add(key);
          return {
            col,
            row,
            tileId,
            ...(underTileId === undefined ? {} : { underTileId }),
            ...(ropeBridge ? { ropeBridge } : {}),
          };
        });

  const transform = (value: unknown, path: string, grounded: boolean): SavedTransform => {
    const o = object(value, path, ['position', 'rotationY']);
    const p = array(o.position, `${path}.position`, 3);
    if (p.length !== 3) {
      fail(`${path}.position`, 'expected three coordinates');
    }
    const position: [number, number, number] = [
      number(p[0], `${path}.position[0]`, -size / 2, size / 2),
      number(p[1], `${path}.position[1]`, 0, grounded ? 0 : 1000),
      number(p[2], `${path}.position[2]`, -size / 2, size / 2),
    ];
    return { position, rotationY: number(o.rotationY, `${path}.rotationY`, -Number.MAX_VALUE) };
  };
  const definitions = catalog.prefabs ?? Object.values(PREFAB_DEFINITIONS);
  const parsers = prefabSaveParsers(definitions),
    prefabSkins = prefabSaveSkins(definitions);
  const itemRecords = new Set<string>(ITEM_PREFAB_IDS);
  const ids = new Set<string>();
  /** A record's ID, unique among the save's entities and the items they hold. */
  const entityId = (value: unknown, path: string): string => {
    const id = string(value, path);
    if (!/^[a-zA-Z0-9_:.-]+$/.test(id) || ids.has(id)) {
      fail(path, 'invalid or duplicate entity ID');
    }
    ids.add(id);
    return id;
  };
  /** An item's record.skinname: one of its own skins, or of its ground art for an item lying in the world. */
  const itemSkin = (value: unknown, path: string, prefab: string, ground: boolean): string => {
    const skinId = string(value, path);
    const skin = Object.hasOwn(catalog.skins, skinId) ? catalog.skins[skinId] : undefined;
    const art = Object.hasOwn(GROUND_ART_DEFINITIONS, prefab) ? GROUND_ART_DEFINITIONS[prefab] : undefined;
    if (
      (!skin || (skin.itemId !== undefined && skin.itemId !== prefab)) &&
      !(ground && art && Object.hasOwn(art.skinArchives, skinId))
    ) {
      fail(path, `invalid skin for ${prefab}`);
    }
    return skinId;
  };
  /** GetSaveRecord of an item a container or inventory holds; `refuse` names why its holder cannot hold that prefab. */
  const held = (value: unknown, path: string, refuse?: (prefab: string) => string | undefined): HeldEntityRecord => {
    const o = object(value, path, ['id', 'prefab', 'skinname', 'components']);
    const id = entityId(o.id, `${path}.id`);
    const prefab = string(o.prefab, `${path}.prefab`);
    if (!Object.hasOwn(catalog.items, prefab) || !parsers.has(prefab)) {
      fail(`${path}.prefab`, `unknown item ${prefab}`);
    }
    const reason = refuse?.(prefab);
    if (reason) {
      fail(`${path}.prefab`, reason);
    }
    const skinname = o.skinname === undefined ? undefined : itemSkin(o.skinname, `${path}.skinname`, prefab, false);
    const components = parsers.get(prefab)!(o.components, `${path}.components`, context(prefab));
    return { id, prefab, ...(skinname === undefined ? {} : { skinname }), components };
  };
  /**
   * bundler.lua OnSave of the player: the bundlewrap it started from, the bundle it makes and that bundle's skin, and
   * bundle_container's GetSaveRecord while it holds items. Its slots refuse what containers.lua's itemtestfn does.
   */
  /** woodie.lua onsave, wereness.lua OnSave and wereeater.lua OnSave of the player. */
  const woodie = (value: unknown): NonNullable<SavedPlayer['woodie']> => {
    const path = 'players.local.woodie';
    const flags = ['isbeaver', 'ismoose', 'isgoose', 'fullmoontriggered'] as const;
    const o = object(value, path, [...flags, 'wereness', 'wereeater']);
    const data: NonNullable<SavedPlayer['woodie']> = {};
    for (const key of flags) {
      if (o[key] !== undefined) {
        if (o[key] !== true) {
          fail(`${path}.${key}`, 'expected true');
        }
        data[key] = true;
      }
    }
    if (o.wereness !== undefined) {
      const saved = object(o.wereness, `${path}.wereness`, ['current', 'mode']);
      data.wereness = {
        current: number(saved.current, `${path}.wereness.current`, 0, 100),
        ...(saved.mode === undefined
          ? {}
          : { mode: choice(saved.mode, `${path}.wereness.mode`, ['beaver', 'moose', 'goose', 'fullmoon']) }),
      };
    }
    if (o.wereeater !== undefined) {
      const saved = object(o.wereeater, `${path}.wereeater`, ['monster_count', 'task_left']);
      data.wereeater = {
        monster_count: integer(saved.monster_count, `${path}.wereeater.monster_count`, 0, Number.MAX_SAFE_INTEGER),
        task_left: number(saved.task_left, `${path}.wereeater.task_left`, 0),
      };
    }
    return data;
  };
  /** positionalwarp.lua OnSave of the player: a ring buffer of 60 points, read from `cur` back over `back` of them. */
  const positionalwarp = (value: unknown): PositionalWarpSaveData => {
    const path = 'players.local.positionalwarp';
    const data = object(value, path, ['history_x', 'history_y', 'history_z', 'cur', 'back']);
    const axis = (key: 'history_x' | 'history_y' | 'history_z') =>
      array(data[key], `${path}.${key}`, 60).map((v, i) => number(v, `${path}.${key}[${i}]`, -Number.MAX_SAFE_INTEGER));
    return {
      history_x: axis('history_x'),
      history_y: axis('history_y'),
      history_z: axis('history_z'),
      cur: integer(data.cur, `${path}.cur`, 0, 59),
      back: integer(data.back, `${path}.back`, 0, 60),
    };
  };
  const skinner = (value: unknown, path: string): SkinnerSave => {
    const o = object(value, path, ['skin_name', 'clothing', 'skin_mode']);
    const clothing = object(o.clothing, `${path}.clothing`, ['body', 'hand', 'legs', 'feet']);
    // "" is a bare slot.
    const worn = (type: ClothingType) =>
      clothing[type] === '' ? '' : string(clothing[type], `${path}.clothing.${type}`);
    return {
      skin_name: string(o.skin_name, `${path}.skin_name`),
      clothing: { body: worn('body'), hand: worn('hand'), legs: worn('legs'), feet: worn('feet') },
      skin_mode: string(o.skin_mode, `${path}.skin_mode`),
    };
  };
  const bundler = (value: unknown, path: string): BundlerSave => {
    const o = object(value, path, ['item', 'wrapped', 'wrappedskinname', 'wrappedskin_id', 'bundling']);
    const optional = <T>(key: keyof typeof o, parse: (v: unknown, p: string) => T) =>
      o[key] === undefined ? {} : { [key]: parse(o[key], `${path}.${key}`) };
    let bundling: BundlerSave['bundling'];
    if (o.bundling !== undefined) {
      const record = object(o.bundling, `${path}.bundling`, ['prefab', 'data']);
      choice(record.prefab, `${path}.bundling.prefab`, [BUNDLE_CONTAINER_ID]);
      const data = object(record.data, `${path}.bundling.data`, ['container']);
      const container = slotItems(data.container, `${path}.bundling.data.container`, BUNDLE_CONTAINER_SLOTS, child =>
        child === BUNDLE_ID || catalog.items[child].containerSlots !== undefined || isIrreplaceable(child)
          ? 'bundle_container cannot hold it'
          : undefined,
      );
      if (!Object.keys(container.items).length) {
        fail(`${path}.bundling.data.container.items`, 'expected bundled items');
      }
      bundling = { prefab: BUNDLE_CONTAINER_ID, data: { container } };
    }
    if (o.item === undefined && bundling === undefined) {
      fail(path, 'expected item or bundling');
    }
    return {
      ...optional('item', (v, p) => choice(v, p, [BUNDLEWRAP_ID])),
      ...optional('wrapped', (v, p) => choice(v, p, [BUNDLE_ID])),
      ...optional('wrappedskinname', (v, p) => itemSkin(v, p, BUNDLE_ID, false)),
      ...optional('wrappedskin_id', string),
      ...(bundling === undefined ? {} : { bundling }),
    };
  };
  /** container.lua / inventory.lua OnSave's items: held records under one-based slots, each stack within `maxStack`. */
  const slotItems = (
    value: unknown,
    path: string,
    slotCount: number,
    refuse?: (prefab: string) => string | undefined,
    maxStack = Infinity,
  ): SlotItemsSave => {
    const o = object(value, path, ['items']);
    const saved = object(
      o.items,
      `${path}.items`,
      Array.from({ length: slotCount }, (_, i) => String(i + 1)),
    );
    return {
      items: Object.fromEntries(
        Object.entries(saved).map(([slot, record]) => {
          const item = held(record, `${path}.items.${slot}`, refuse);
          if ((item.components.stackable?.stack ?? 1) > maxStack) {
            fail(`${path}.items.${slot}.components.stackable.stack`, `expected at most ${maxStack}`);
          }
          return [slot, item];
        }),
      ),
    };
  };
  const inContainer = (prefab: string) =>
    catalog.items[prefab].canGoInContainer === false ? 'item cannot go in a container' : undefined;
  /**
   * debuffable.lua OnSave: each held buff GetSaveRecord, by its debuff name (its prefab, but for FOOD_DEBUFF_NAMES), with
   * the buffs the entity can hold.
   */
  const debuffableRecord = (
    value: unknown,
    path: string,
    buffs: Readonly<Record<string, (value: unknown, path: string) => EntityPersistData>>,
  ): NonNullable<EntityPersistData['debuffable']> => {
    const debuffs = object(object(value, path, ['debuffs']).debuffs, `${path}.debuffs`, Object.keys(buffs));
    return {
      debuffs: Object.fromEntries(
        Object.entries(debuffs).map(([name, record]) => {
          const p = `${path}.debuffs.${name}`,
            r = object(record, p, ['id', 'prefab', 'components']);
          const prefab = (FOOD_DEBUFF_NAMES as Readonly<Record<string, string>>)[name] ?? name;
          if (r.prefab !== prefab) {
            fail(`${p}.prefab`, `expected ${prefab}`);
          }
          return [
            name,
            {
              id: entityId(r.id, `${p}.id`),
              prefab,
              components: buffs[name]!(r.components ?? {}, `${p}.components`),
            },
          ];
        }),
      ),
    };
  };
  /** An item's GetPersistData: its components' records, bounded by what its spec says the item has. */
  const item = (
    value: unknown,
    path: string,
    prefab: string,
    extra: readonly (keyof EntityPersistData)[] = [],
  ): EntityPersistData => {
    const ground = path.startsWith('world.entities.');
    const art = Object.hasOwn(GROUND_ART_DEFINITIONS, prefab) ? GROUND_ART_DEFINITIONS[prefab] : undefined;
    // An item record in the world may be ground art alone, which no inventory holds.
    const spec: InventoryItemSpec | undefined = Object.hasOwn(catalog.items, prefab)
      ? catalog.items[prefab]
      : ground && art
        ? { name: art.name, icon: art.icon ?? '', maxStack: Number.MAX_SAFE_INTEGER }
        : undefined;
    if (!spec) {
      fail(path, `unknown item ${prefab}`);
    }
    const carrat = spec.creatureState === CARRAT_CONFIG.prefab;
    const spider = spec.creatureState === SPIDER_CONFIG.prefab;
    const o = object(value, path, [
      ...ITEM_RECORDS,
      ...(carrat ? ['color', 'is_burrowed', 'beefalo_carrat', 'has_trained'] : []),
      ...(carrat || spider ? ['eater'] : []),
      ...(spider ? ['debuffable'] : []),
      ...extra,
      ...(spec.savesSubmersible ? ['submersible'] : []),
      ...(spec.savesCharge ? ['rechargeable'] : []),
      ...(spec.savesShadowFuel ? ['winonaBatteryLow'] : []),
      ...(spec.savesRecallMark ? ['recallmark'] : []),
      ...(spec.savesPossessedAxe ? ['possessedaxe'] : []),
      ...(spec.savesWeight ? ['weighable'] : []),
      ...(spec.savesHarvest ? ['from_plant', 'harvested_on_day'] : []),
    ]);
    const has = (key: string, available: unknown): boolean => {
      if (o[key] === undefined) {
        return false;
      }
      if (!available) {
        fail(`${path}.${key}`, `${prefab} has no ${key}`);
      }
      return true;
    };
    const data: EntityPersistData = {};
    if (o.submersible !== undefined) {
      const saved = object(o.submersible, `${path}.submersible`, ['force_no_repositioning']);
      if (typeof saved.force_no_repositioning !== 'boolean') {
        fail(`${path}.submersible.force_no_repositioning`, 'expected boolean');
      }
      data.submersible = { force_no_repositioning: saved.force_no_repositioning };
    }
    if (o.winonaBatteryLow !== undefined) {
      const p = `${path}.winonaBatteryLow`,
        saved = object(o.winonaBatteryLow, p, ['nightmare', 'horror']);
      data.winonaBatteryLow = {};
      for (const key of ['nightmare', 'horror'] as const) {
        if (saved[key] !== undefined) {
          data.winonaBatteryLow[key] = number(saved[key], `${p}.${key}`, 0, spec.maxFuel);
        }
      }
    }
    if (o.rechargeable !== undefined) {
      const p = `${path}.rechargeable`,
        saved = object(o.rechargeable, p, ['chargetime', 'charge']);
      data.rechargeable = {
        ...(saved.chargetime === undefined
          ? {}
          : { chargetime: number(saved.chargetime, `${p}.chargetime`, 0, Number.MAX_VALUE) }),
        ...(saved.charge === undefined ? {} : { charge: number(saved.charge, `${p}.charge`, 0, 180) }),
      };
    }
    if (o.recallmark !== undefined) {
      const p = `${path}.recallmark`,
        saved = object(o.recallmark, p, ['recall_x', 'recall_y', 'recall_z', 'recall_worldid']);
      data.recallmark = {};
      for (const key of ['recall_x', 'recall_y', 'recall_z'] as const) {
        if (saved[key] !== undefined) {
          data.recallmark[key] = number(saved[key], `${p}.${key}`, -Number.MAX_SAFE_INTEGER);
        }
      }
      if (saved.recall_worldid !== undefined) {
        data.recallmark.recall_worldid = string(saved.recall_worldid, `${p}.recall_worldid`);
      }
    }
    if (o.possessedaxe !== undefined) {
      const p = `${path}.possessedaxe`,
        saved = object(o.possessedaxe, p, ['prefab', 'uses', 'userid', 'waittimeremaining']);
      data.possessedaxe = {
        ...(saved.prefab === undefined
          ? {}
          : { prefab: choice(saved.prefab, `${p}.prefab`, ['goldenaxe', 'moonglassaxe']) }),
        ...(saved.uses === undefined ? {} : { uses: number(saved.uses, `${p}.uses`, 0) }),
        ...(saved.userid === undefined ? {} : { userid: string(saved.userid, `${p}.userid`) }),
        ...(saved.waittimeremaining === undefined
          ? {}
          : { waittimeremaining: number(saved.waittimeremaining, `${p}.waittimeremaining`, -1) }),
      };
    }
    if (o.weighable !== undefined) {
      const p = `${path}.weighable`;
      const saved = object(o.weighable, p, ['weight', 'owner_userid', 'owner_name', 'prefab_override_owner']);
      data.weighable = {
        ...(saved.weight === undefined ? {} : { weight: number(saved.weight, `${p}.weight`, 0, Number.MAX_VALUE) }),
      };
      for (const key of ['owner_userid', 'owner_name', 'prefab_override_owner'] as const) {
        if (saved[key] !== undefined) {
          data.weighable[key] = string(saved[key], `${p}.${key}`);
        }
      }
    }
    if (o.from_plant !== undefined) {
      if (typeof o.from_plant !== 'boolean') {
        fail(`${path}.from_plant`, 'expected boolean');
      }
      data.from_plant = o.from_plant;
    }
    if (o.harvested_on_day !== undefined) {
      data.harvested_on_day = integer(o.harvested_on_day, `${path}.harvested_on_day`, 1, Number.MAX_SAFE_INTEGER);
    }
    if (o.stackable !== undefined) {
      const saved = object(o.stackable, `${path}.stackable`, ['stack']);
      // stackable.lua OnLoad keeps a stack above its maxsize, up to MAXUINT.
      data.stackable = { stack: integer(saved.stack, `${path}.stackable.stack`, 2, 4294967295) };
    }
    if (has('finiteuses', spec.maxUses !== undefined)) {
      const step = spec.useStep ?? 1;
      // An item kept when its uses run out (wateringcan.lua) saves 0 uses.
      const uses = number(
        object(o.finiteuses, `${path}.finiteuses`, ['uses']).uses,
        `${path}.finiteuses.uses`,
        spec.keepsDepleted ? 0 : step,
        spec.maxUses!,
      );
      // A fractional step (pickaxe_lunarplant's 25 / 11 per mine) is saved with float noise, as the store allows.
      if (Math.abs(uses / step - Math.round(uses / step)) >= 1e-9) {
        fail(`${path}.finiteuses.uses`, 'invalid durability increment');
      }
      data.finiteuses = { uses };
    }
    if (has('fueled', spec.maxFuel !== undefined)) {
      data.fueled = {
        fuel: number(object(o.fueled, `${path}.fueled`, ['fuel']).fuel, `${path}.fueled.fuel`, 0, spec.maxFuel!),
      };
    }
    if (has('perishable', spec.perishTime !== undefined)) {
      const saved = object(o.perishable, `${path}.perishable`, ['time', 'paused']);
      if (saved.paused !== undefined && saved.paused !== true) {
        fail(`${path}.perishable.paused`, 'expected true');
      }
      data.perishable = {
        time: number(saved.time, `${path}.perishable.time`, 0, spec.perishTime!),
        ...(saved.paused ? { paused: true as const } : {}),
      };
    }
    if (has('armor', spec.maxArmor !== undefined)) {
      // armor.lua OnSave omits a full condition; a broken armor is removed rather than saved.
      data.armor = {
        condition: number(
          object(o.armor, `${path}.armor`, ['condition']).condition,
          `${path}.armor.condition`,
          Number.MIN_VALUE,
          spec.maxArmor!,
        ),
      };
    }
    if (has('temperature', spec.savesTemperature)) {
      data.temperature = {
        current: number(
          object(o.temperature, `${path}.temperature`, ['current']).current,
          `${path}.temperature.current`,
          -20,
          90,
        ),
      };
    }
    if (has('highTemp', spec.savesTemperature)) {
      data.highTemp = integer(o.highTemp, `${path}.highTemp`, -20, 90);
    }
    if (has('lowTemp', spec.savesTemperature)) {
      data.lowTemp = integer(o.lowTemp, `${path}.lowTemp`, -20, 90);
    }
    if (data.highTemp !== undefined && data.lowTemp !== undefined) {
      fail(path, 'a heat rock saves one temperature extreme');
    }
    if (o.inventoryitemmoisture !== undefined) {
      const saved = object(o.inventoryitemmoisture, `${path}.inventoryitemmoisture`, ['moisture', 'wet']);
      if (saved.wet !== undefined && saved.wet !== true) {
        fail(`${path}.inventoryitemmoisture.wet`, 'expected true');
      }
      data.inventoryitemmoisture = {
        ...(saved.moisture === undefined
          ? {}
          : { moisture: number(saved.moisture, `${path}.inventoryitemmoisture.moisture`, 0, 100) }),
        ...(saved.wet ? { wet: true as const } : {}),
      };
    }
    if (has('container', spec.containerSlots !== undefined)) {
      data.container = slotItems(o.container, `${path}.container`, spec.containerSlots!, child =>
        catalog.items[child].containerSlots !== undefined ? 'a container cannot hold another' : inContainer(child),
      );
    }
    if (has('unwrappable', spec.wrapsItems)) {
      // unwrappable.lua OnSave of a bundle: bundle_container's four slots refuse a bundle and any container item.
      const saved = object(o.unwrappable, `${path}.unwrappable`, ['items', 'origin']);
      const items = array(saved.items, `${path}.unwrappable.items`, spec.wrapsItems!).map((child, i) =>
        held(child, `${path}.unwrappable.items[${i}]`, child =>
          child === prefab || catalog.items[child].containerSlots !== undefined ? 'a bundle cannot wrap it' : undefined,
        ),
      );
      // unwrappable.lua OnLoad ignores an empty list, and OnSave only writes what WrapItems stored.
      if (!items.length) {
        fail(`${path}.unwrappable.items`, 'expected wrapped items');
      }
      data.unwrappable = {
        items,
        ...(saved.origin === undefined ? {} : { origin: string(saved.origin, `${path}.unwrappable.origin`) }),
      };
    }
    if (spider && o.inventory !== undefined) {
      // spider.lua's inventory: inventory.lua OnSave's items and the hat ShouldAcceptItem lets it wear.
      const p = `${path}.inventory`;
      const inventory = object(o.inventory, p, ['items', 'equip']);
      data.inventory = slotItems({ items: inventory.items }, p, 15);
      if (inventory.equip !== undefined) {
        const equip = object(inventory.equip, `${p}.equip`, ['head']);
        const head = held(equip.head, `${p}.equip.head`, child =>
          catalog.items[child].equippable === 'head' ? undefined : 'expected head equipment',
        );
        if (head.components.stackable) {
          fail(`${p}.equip.head`, 'expected one hat');
        }
        data.inventory.equip = { head };
      }
    } else if (has('inventory', spec.holds ?? spec.creatureState === 'mole')) {
      const holds = spec.holds;
      data.inventory = holds
        ? slotItems(
            o.inventory,
            `${path}.inventory`,
            holds.slots,
            child => (child === holds.itemId ? undefined : `expected ${holds.itemId}`),
            1,
          )
        : slotItems(o.inventory, `${path}.inventory`, 3);
    }
    if (o.debuffable !== undefined) {
      data.debuffable = debuffableRecord(o.debuffable, `${path}.debuffable`, SPIDER_BUFF_COMPONENTS);
    }
    if (o.eater !== undefined) {
      const eater = object(o.eater, path + '.eater', ['time_since_eat']);
      data.eater = {
        time_since_eat: number(eater.time_since_eat, path + '.eater.time_since_eat', 0, Number.MAX_VALUE),
      };
    }
    if (carrat) {
      if (o.color !== undefined) {
        data.color = choice(o.color, `${path}.color`, CARRAT_CONFIG.colours);
      }
      for (const key of ['is_burrowed', 'has_trained'] as const) {
        const value = o[key];
        if (value !== undefined) {
          if (typeof value !== 'boolean') {
            fail(`${path}.${key}`, 'expected boolean');
          }
          data[key] = value;
        }
      }
      if (o.beefalo_carrat !== undefined) {
        if (o.beefalo_carrat !== true) {
          fail(`${path}.beefalo_carrat`, 'expected true');
        }
        data.beefalo_carrat = true;
      }
    }
    if (has('health', spec.creatureState)) {
      const saved = object(o.health, `${path}.health`, ['health', 'maxhealth', 'penalty']);
      // health.lua OnSave; this port's Health always writes its maximum.
      const maxhealth = number(saved.maxhealth, `${path}.health.maxhealth`, Number.MIN_VALUE);
      data.health = {
        health: number(saved.health, `${path}.health.health`, 0, maxhealth),
        maxhealth,
        ...(saved.penalty === undefined ? {} : { penalty: number(saved.penalty, `${path}.health.penalty`, 0, 1) }),
      };
    }
    if (has('knownlocations', spec.creatureState)) {
      const saved = object(o.knownlocations, `${path}.knownlocations`, ['locations']);
      data.knownlocations = {
        locations: array(saved.locations, `${path}.knownlocations.locations`, 16).map((entry, i) => {
          const p = `${path}.knownlocations.locations[${i}]`,
            location = object(entry, p, ['name', 'x', 'y', 'z']);
          return {
            name: string(location.name, `${p}.name`),
            x: number(location.x, `${p}.x`, -Number.MAX_SAFE_INTEGER),
            y: number(location.y, `${p}.y`, -Number.MAX_SAFE_INTEGER),
            z: number(location.z, `${p}.z`, -Number.MAX_SAFE_INTEGER),
          };
        }),
      };
    }
    if (has('needs_home_time', spec.creatureState === 'mole')) {
      data.needs_home_time = number(o.needs_home_time, `${path}.needs_home_time`, 0);
    }
    if (o.groundVariant !== undefined) {
      data.groundVariant = choice(
        o.groundVariant,
        `${path}.groundVariant`,
        Object.keys(GROUND_ART_VARIANTS[prefab] ?? {}),
      );
    }
    if (has('fossiltype', prefab === FOSSIL_PIECE_CONFIG.prefab)) {
      const fossiltype = FOSSIL_PIECE_CONFIG.types.find(type => type === o.fossiltype);
      if (fossiltype === undefined) {
        fail(`${path}.fossiltype`, `expected one of ${FOSSIL_PIECE_CONFIG.types.join(', ')}`);
      }
      data.fossiltype = fossiltype;
    }
    if (has('sketchitem', prefab === SKETCH_ID)) {
      data.sketchitem = choice(
        o.sketchitem,
        `${path}.sketchitem`,
        SKETCH_CONFIG.sketches.map(({ item }) => item),
      );
    }
    if (has('named', prefab === BLUEPRINT_ID || prefab === SKETCH_ID)) {
      const named = object(o.named, `${path}.named`, ['name']);
      data.named = { name: string(named.name, `${path}.named.name`) };
    }
    if (has('recipetouse', prefab === BLUEPRINT_ID)) {
      data.recipetouse = string(o.recipetouse, `${path}.recipetouse`);
    }
    if (has('is_rare', prefab === BLUEPRINT_ID)) {
      if (o.is_rare !== true) {
        fail(`${path}.is_rare`, 'expected true');
      }
      data.is_rare = true;
    }
    if (o.torch !== undefined) {
      if (object(o.torch, `${path}.torch`, ['lit']).lit !== true) {
        fail(`${path}.torch.lit`, 'expected true');
      }
      data.torch = { lit: true };
    }
    if (o.machine !== undefined) {
      const machine = object(o.machine, `${path}.machine`, ['ison']);
      if (typeof machine.ison !== 'boolean') {
        fail(`${path}.machine.ison`, 'expected boolean');
      }
      data.machine = { ison: machine.ison };
    }
    if (o.phonograph !== undefined) {
      if (!Object.keys(data.inventory?.items ?? {}).length) {
        fail(`${path}.phonograph`, 'playing machine requires a record');
      }
      data.phonograph = {
        remainingSeconds: number(
          object(o.phonograph, `${path}.phonograph`, ['remainingSeconds']).remainingSeconds,
          `${path}.phonograph.remainingSeconds`,
          Number.MIN_VALUE,
          PHONOGRAPH_PLAY_TIME,
        ),
      };
    }
    return data;
  };
  const context = (prefab: string): EntitySaveContext => ({ prefab, catalog, held, slotItems, item, transform });
  const groups = object(world.entities, 'world.entities', [...parsers.keys()]);
  const entities = Object.fromEntries(
    Object.entries(groups).map(([prefab, values]) => {
      const path = `world.entities.${prefab}`;
      const records = array(values, path, Number.MAX_SAFE_INTEGER).map((value, i): EntitySaveRecord => {
        const recordPath = `${path}[${i}]`;
        const o = object(value, recordPath, ['id', 'transform', 'components', 'skinname']);
        const id = entityId(o.id, `${recordPath}.id`);
        // GetSaveRecord's skinname, whatever the entity: an item's is one of its skins, another's one its prefab declares.
        const isItem = itemRecords.has(prefab);
        const skinname =
          o.skinname === undefined
            ? undefined
            : isItem
              ? itemSkin(o.skinname, `${recordPath}.skinname`, prefab, true)
              : choice(o.skinname, `${recordPath}.skinname`, prefabSkins.get(prefab) ?? []);
        const components = parsers.get(prefab)!(o.components, `${recordPath}.components`, context(prefab));
        // An item is saved where it lies; others stand on the ground.
        return {
          id,
          transform: transform(o.transform, `${recordPath}.transform`, !isItem),
          components,
          ...(skinname === undefined ? {} : { skinname }),
        };
      });
      return [prefab, records];
    }),
  );

  const players = object(root.players, 'players', ['local']);
  const player = object(players.local, 'players.local', [
    'prefab',
    'shardId',
    'transform',
    'stats',
    'ghost',
    'age',
    'wortox',
    'woodie',
    'positionalwarp',
    'inventory',
    'builder',
    'bundler',
    'skinner',
  ]);
  if (player.shardId !== shardId) {
    fail('players.local.shardId', 'player must belong to this shard');
  }
  // inventory.lua OnSave of the player: items by slot, equip by EQUIPSLOTS name, and the cursor's activeitem.
  const savedInventory = object(player.inventory, 'players.local.inventory', ['items', 'equip', 'activeitem']);
  const equipped = object(savedInventory.equip ?? {}, 'players.local.inventory.equip', Object.keys(EQUIP_SLOTS));
  const inventory: PlayerInventorySave = {
    items: slotItems({ items: savedInventory.items ?? {} }, 'players.local.inventory', 15).items,
    equip: Object.fromEntries(
      Object.entries(equipped).map(([equipslot, record]) => [
        equipslot,
        held(record, `players.local.inventory.equip.${equipslot}`, prefab =>
          catalog.items[prefab].equippable === EQUIP_SLOTS[equipslot]
            ? undefined
            : `item cannot be equipped in ${equipslot}`,
        ),
      ]),
    ),
    ...(savedInventory.activeitem === undefined
      ? {}
      : { activeitem: held(savedInventory.activeitem, 'players.local.inventory.activeitem') }),
  };
  const builder = object(player.builder ?? { bufferedBuilds: [] }, 'players.local.builder', ['bufferedBuilds']);
  const bufferedBuilds = readBufferedBuilds(builder.bufferedBuilds, 'players.local.builder.bufferedBuilds', catalog);
  /** healingsalve.lua buff_OnSave: the seconds left on a salve buff's expiry task. */
  const salveBuffComponents = (value: unknown, path: string) => {
    const o = object(value, path, ['remaining']);
    return o.remaining === undefined ? {} : { remaining: number(o.remaining, `${path}.remaining`) };
  };
  /** temperature.lua's food in the belly: 40 degrees a second either way, for the seconds left. */
  const bellyRecord = (value: unknown, path: string) => {
    const o = object(value, path, ['delta', 'time']);
    return { delta: number(o.delta, `${path}.delta`, -40, 40), time: number(o.time, `${path}.time`) };
  };
  /** foodbuffs.lua's timer, by its record: the seconds left. */
  const foodBuffComponents = (value: unknown, path: string) => {
    const o = object(value, path, ['timer']);
    const timers = object(object(o.timer, `${path}.timer`, ['timers']).timers, `${path}.timer.timers`, ['buffover']);
    const p = `${path}.timer.timers.buffover`,
      buffover = object(timers.buffover, p, ['timeleft', 'paused', 'initial_time']);
    if (typeof buffover.paused !== 'boolean') {
      fail(`${p}.paused`, 'expected boolean');
    }
    return {
      timer: {
        timers: {
          buffover: {
            timeleft: number(buffover.timeleft, `${p}.timeleft`),
            paused: buffover.paused,
            initial_time: number(buffover.initial_time, `${p}.initial_time`),
          },
        },
      },
    };
  };
  /** Each ported buff the player can hold, by its debuff name, and its save record's persist data. */
  const buffComponents: Readonly<Record<string, (value: unknown, path: string) => EntityPersistData>> = {
    [TILLWEEDSALVE_BUFF_ID]: (value, path) =>
      TILLWEEDSALVE_BUFF_COMPONENTS(value, path, context(TILLWEEDSALVE_BUFF_ID)),
    [HEALINGSALVE_ACIDBUFF_ID]: salveBuffComponents,
    [HEALINGSALVE_FUMAROLEBUFF_ID]: salveBuffComponents,
    ...Object.fromEntries(
      [...Object.keys(FOOD_BUFF_PREFABS), ...Object.keys(FOOD_DEBUFF_NAMES)].map(name => [name, foodBuffComponents]),
    ),
  };
  let stats: SaveDocument['players']['local']['stats'];
  if (player.stats !== undefined) {
    const o = object(player.stats, 'players.local.stats', [
      'health',
      'hunger',
      'sanity',
      'moisture',
      'temperature',
      'belly',
      'penalty',
      'sanitySane',
      'sanityMode',
      'debuffable',
    ]);
    if (o.sanitySane !== undefined && typeof o.sanitySane !== 'boolean') {
      fail('players.local.stats.sanitySane', 'expected boolean');
    }
    stats = {
      health: number(o.health, 'players.local.stats.health'),
      hunger: number(o.hunger, 'players.local.stats.hunger'),
      sanity: number(o.sanity, 'players.local.stats.sanity'),
      ...(o.moisture === undefined ? {} : { moisture: number(o.moisture, 'players.local.stats.moisture') }),
      ...(o.temperature === undefined
        ? {}
        : { temperature: number(o.temperature, 'players.local.stats.temperature', -20, 90) }),
      ...(o.belly === undefined ? {} : { belly: bellyRecord(o.belly, 'players.local.stats.belly') }),
      ...(o.penalty === undefined ? {} : { penalty: number(o.penalty, 'players.local.stats.penalty') }),
      ...(o.sanitySane === undefined ? {} : { sanitySane: o.sanitySane }),
      ...(o.sanityMode === undefined
        ? {}
        : { sanityMode: choice(o.sanityMode, 'players.local.stats.sanityMode', [0, 1]) }),
      ...(o.debuffable === undefined
        ? {}
        : { debuffable: debuffableRecord(o.debuffable, 'players.local.stats.debuffable', buffComponents) }),
    };
  }
  const systemsData = object(world.systems, 'world.systems', [
    'clock',
    'season',
    'worldtemperature',
    'weather',
    'nightmareclock',
    'farming_manager',
    'klaussackloot',
    'deerherding',
    'deerherdspawner',
    'worldsettingstimer',
    'moon',
    'random',
  ]);
  const systems: SaveDocument['world']['systems'] = {};
  if (systemsData.clock !== undefined) {
    const o = object(systemsData.clock, 'world.systems.clock', ['day', 'phase', 'phaseProgress']);
    systems.clock = {
      day: integer(o.day, 'world.systems.clock.day', 1),
      phase: choice(o.phase, 'world.systems.clock.phase', ['day', 'dusk', 'night', 'full_moon']),
      phaseProgress: number(o.phaseProgress, 'world.systems.clock.phaseProgress', 0, 1),
    };
  }
  if (systemsData.season !== undefined) {
    const o = object(systemsData.season, 'world.systems.season', ['name', 'daysRemaining']);
    systems.season = {
      name: choice(o.name, 'world.systems.season.name', ['autumn', 'winter', 'spring', 'summer']),
      daysRemaining: number(o.daysRemaining, 'world.systems.season.daysRemaining'),
    };
  }
  if (systemsData.worldtemperature !== undefined) {
    const path = 'world.systems.worldtemperature';
    const o = object(systemsData.worldtemperature, path, [
      'daylight',
      'season',
      'seasontemperature',
      'phasetemperature',
      'noisetime',
    ]);
    if (o.daylight !== undefined && typeof o.daylight !== 'boolean') {
      fail(`${path}.daylight`, 'expected a boolean');
    }
    systems.worldtemperature = {
      ...(o.daylight === undefined ? {} : { daylight: o.daylight }),
      season: choice(o.season, `${path}.season`, ['autumn', 'winter', 'spring', 'summer']),
      seasontemperature: number(o.seasontemperature, `${path}.seasontemperature`, -Number.MAX_SAFE_INTEGER),
      phasetemperature: number(o.phasetemperature, `${path}.phasetemperature`, -Number.MAX_SAFE_INTEGER),
      noisetime: number(o.noisetime, `${path}.noisetime`),
    };
  }
  if (systemsData.weather !== undefined) {
    const path = 'world.systems.weather';
    const o = object(systemsData.weather, path, [
      'moisture',
      'moisturefloor',
      'moistureceil',
      'preciptype',
      'peakprecipitationrate',
      'snowlevel',
      'wetness',
      'wet',
      'lightningmode',
      'minlightningdelay',
      'maxlightningdelay',
      'nextlightningtime',
    ]);
    systems.weather = {
      moisture: number(o.moisture, `${path}.moisture`),
      moisturefloor: number(o.moisturefloor, `${path}.moisturefloor`),
      moistureceil: number(o.moistureceil, `${path}.moistureceil`),
      preciptype: choice(o.preciptype, `${path}.preciptype`, ['none', 'rain', 'snow']),
      peakprecipitationrate: number(o.peakprecipitationrate, `${path}.peakprecipitationrate`, 0, 1),
      ...(o.snowlevel === undefined ? {} : { snowlevel: number(o.snowlevel, `${path}.snowlevel`, 0, 1) }),
      ...(o.wetness === undefined ? {} : { wetness: number(o.wetness, `${path}.wetness`, 0, 100) }),
      ...(o.wet === undefined ? {} : { wet: o.wet === true ? true : fail(`${path}.wet`, 'expected true') }),
      ...(o.lightningmode === undefined
        ? {}
        : {
            lightningmode: choice(o.lightningmode, `${path}.lightningmode`, ['rain', 'snow', 'any', 'always', 'never']),
          }),
      ...(o.minlightningdelay === undefined
        ? {}
        : { minlightningdelay: number(o.minlightningdelay, `${path}.minlightningdelay`) }),
      ...(o.maxlightningdelay === undefined
        ? {}
        : { maxlightningdelay: number(o.maxlightningdelay, `${path}.maxlightningdelay`) }),
      ...(o.nextlightningtime === undefined
        ? {}
        : { nextlightningtime: number(o.nextlightningtime, `${path}.nextlightningtime`) }),
    };
  }
  if (systemsData.farming_manager !== undefined) {
    const path = 'world.systems.farming_manager';
    const o = object(systemsData.farming_manager, path, ['nutrientgrid', 'moisturegrid', 'lordfruitfly_queued_spawn']);
    const queued = o.lordfruitfly_queued_spawn;
    if (queued !== undefined && typeof queued !== 'boolean') {
      fail(`${path}.lordfruitfly_queued_spawn`, 'expected a boolean');
    }
    const min = Math.floor(-size / 2 / TILE_SIZE),
      max = Math.ceil(size / 2 / TILE_SIZE) - 1;
    const grid = (value: unknown, at: string, data: (value: unknown, at: string) => number) => {
      const cells = new Set<string>();
      return array(value, at, (max - min + 1) ** 2).map((item, i): [number, number, number] => {
        const entry = `${at}[${i}]`;
        const cell = array(item, entry, 3);
        if (cell.length !== 3) {
          fail(entry, 'expected a tile column, row and value');
        }
        const col = integer(cell[0], `${entry}[0]`, min, max),
          row = integer(cell[1], `${entry}[1]`, min, max);
        if (cells.has(`${col},${row}`)) {
          fail(entry, 'duplicate tile');
        }
        cells.add(`${col},${row}`);
        return [col, row, data(cell[2], `${entry}[2]`)];
      });
    };
    systems.farming_manager = {
      // EncodeNutrients: three bytes, each up to 100.
      nutrientgrid: grid(o.nutrientgrid, `${path}.nutrientgrid`, (value, at) => {
        const nutrients = integer(value, at, 0, 0xffffff);
        if ([16, 8, 0].some(shift => ((nutrients >> shift) & 0xff) > 100)) {
          fail(at, 'a nutrient is at most 100');
        }
        return nutrients;
      }),
      moisturegrid: grid(o.moisturegrid, `${path}.moisturegrid`, (value, at) => number(value, at, 0, 100)),
      ...(queued === undefined ? {} : { lordfruitfly_queued_spawn: queued }),
    };
  }
  if (systemsData.worldsettingstimer !== undefined) {
    systems.worldsettingstimer = worldSettingsTimers(
      systemsData.worldsettingstimer,
      'world.systems.worldsettingstimer',
      [LORDFRUITFLY_TIMERNAME],
    );
  }
  if (systemsData.klaussackloot !== undefined) {
    const path = 'world.systems.klaussackloot';
    const { loot } = object(systemsData.klaussackloot, path, ['loot']);
    systems.klaussackloot = {
      loot: array(loot, `${path}.loot`, 8).map((bundle, i) =>
        array(bundle, `${path}.loot[${i}]`, 8).map((prefab, j) => string(prefab, `${path}.loot[${i}][${j}]`)),
      ),
    };
  }
  if (systemsData.deerherding !== undefined) {
    const path = 'world.systems.deerherding';
    const o = object(systemsData.deerherding, path, ['herdhomelocation', 'herdlocation', 'grazetimer', 'isgrazing']);
    const location = (value: unknown, at: string) => {
      const { x, z } = object(value, at, ['x', 'z']);
      return { x: number(x, `${at}.x`, -Number.MAX_VALUE), z: number(z, `${at}.z`, -Number.MAX_VALUE) };
    };
    if (typeof o.isgrazing !== 'boolean') {
      fail(`${path}.isgrazing`, 'expected a boolean');
    }
    systems.deerherding = {
      ...(o.herdhomelocation === undefined
        ? {}
        : { herdhomelocation: location(o.herdhomelocation, `${path}.herdhomelocation`) }),
      herdlocation: location(o.herdlocation, `${path}.herdlocation`),
      grazetimer: number(o.grazetimer, `${path}.grazetimer`),
      isgrazing: o.isgrazing,
    };
  }
  if (systemsData.deerherdspawner !== undefined) {
    const path = 'world.systems.deerherdspawner';
    const o = object(systemsData.deerherdspawner, path, [
      '_timetospawn',
      '_prevherdsummonday',
      '_timetomigrate',
      '_activedeer',
    ]);
    systems.deerherdspawner = {
      ...(o._timetospawn === undefined ? {} : { _timetospawn: number(o._timetospawn, `${path}._timetospawn`) }),
      _prevherdsummonday: integer(o._prevherdsummonday, `${path}._prevherdsummonday`, -200),
      ...(o._timetomigrate === undefined ? {} : { _timetomigrate: number(o._timetomigrate, `${path}._timetomigrate`) }),
      ...(o._activedeer === undefined
        ? {}
        : {
            _activedeer: array(o._activedeer, `${path}._activedeer`).map((id, i) =>
              string(id, `${path}._activedeer[${i}]`),
            ),
          }),
    };
  }
  if (systemsData.nightmareclock !== undefined) {
    const path = 'world.systems.nightmareclock';
    const phases = ['calm', 'warn', 'wild', 'dawn'] as const;
    const o = object(systemsData.nightmareclock, path, [
      'lengths',
      'phase',
      'totaltimeinphase',
      'remainingtimeinphase',
      'lockedphase',
    ]);
    const lengths = object(o.lengths, `${path}.lengths`, phases);
    systems.nightmareclock = {
      // net_smallbyte, in segs.
      lengths: {
        calm: integer(lengths.calm, `${path}.lengths.calm`, 0, 63),
        warn: integer(lengths.warn, `${path}.lengths.warn`, 0, 63),
        wild: integer(lengths.wild, `${path}.lengths.wild`, 0, 63),
        dawn: integer(lengths.dawn, `${path}.lengths.dawn`, 0, 63),
      },
      phase: choice(o.phase, `${path}.phase`, phases),
      totaltimeinphase: number(o.totaltimeinphase, `${path}.totaltimeinphase`),
      remainingtimeinphase: number(o.remainingtimeinphase, `${path}.remainingtimeinphase`),
      ...(o.lockedphase === undefined ? {} : { lockedphase: choice(o.lockedphase, `${path}.lockedphase`, phases) }),
    };
  }
  if (systemsData.moon !== undefined) {
    const o = object(systemsData.moon, 'world.systems.moon', ['mooomphasecycle']);
    systems.moon = { mooomphasecycle: integer(o.mooomphasecycle, 'world.systems.moon.mooomphasecycle', 1, 20) };
  }
  if (systemsData.random !== undefined) {
    const o = object(systemsData.random, 'world.systems.random', ['algorithm', 'state']);
    const state = array(o.state, 'world.systems.random.state', 4).map((value, i) =>
      integer(value, `world.systems.random.state[${i}]`, 0, 0xffffffff),
    );
    if (state.length !== 4 || state.every(value => value === 0)) {
      fail('world.systems.random.state', 'expected four nonzero-state uint32 words');
    }
    systems.random = { algorithm: choice(o.algorithm, 'world.systems.random.algorithm', ['xoshiro128ss']), state };
  }
  return {
    format: 'three-roaming-save',
    schemaVersion: 1,
    gameVersion: string(root.gameVersion, 'gameVersion'),
    session: {
      id: string(session.id, 'session.id'),
      createdAt: timestamp(session.createdAt, 'session.createdAt'),
      ...(playerFile === undefined ? {} : { playerFile }),
    },
    snapshot: {
      id,
      parentId,
      savedAt: timestamp(snapshot.savedAt, 'snapshot.savedAt'),
      reason: choice(snapshot.reason, 'snapshot.reason', ['initial', 'manual', 'autosave']),
    },
    world: {
      shardId,
      prefab: choice(world.prefab, 'world.prefab', ['forest', 'cave']),
      ...(world.seed === undefined ? {} : { seed: string(world.seed, 'world.seed') }),
      elapsedSeconds: number(world.elapsedSeconds, 'world.elapsedSeconds'),
      systems,
      map: {
        kind: choice(map.kind, 'world.map.kind', ['generated']),
        ...(defaultTileId === undefined ? {} : { defaultTileId }),
        ...(tiles === undefined ? {} : { tiles }),
        ...(topology === undefined ? {} : { topology }),
        generator: {
          id: string(generator.id, 'world.map.generator.id'),
          ...(generator.seed === undefined ? {} : { seed: string(generator.seed, 'world.map.generator.seed') }),
          options: {
            size,
            moonTreeCount: integer(options.moonTreeCount, 'world.map.generator.options.moonTreeCount'),
            moonTreeExclusionRadiusSquared: number(
              options.moonTreeExclusionRadiusSquared,
              'world.map.generator.options.moonTreeExclusionRadiusSquared',
              0,
              (size * size) / 2,
            ),
          },
        },
      },
      entities,
    },
    players: {
      local: {
        prefab: choice(player.prefab, 'players.local.prefab', ['wilson', 'wortox', 'wanda', 'woodie']),
        ...(player.age === undefined ? {} : { age: readAge(player.age, 'players.local.age') }),
        shardId,
        transform: transform(player.transform, 'players.local.transform', false),
        ...(stats === undefined ? {} : { stats }),
        ...(player.ghost === undefined ? {} : { ghost: ghostFlag(player.ghost) }),
        ...(player.wortox === undefined
          ? {}
          : {
              wortox: (() => {
                const saved = object(player.wortox, 'players.local.wortox', ['freehops', 'soulhopcost']);
                return {
                  freehops: integer(saved.freehops, 'players.local.wortox.freehops', 0, 7),
                  soulhopcost: number(saved.soulhopcost, 'players.local.wortox.soulhopcost', 0),
                };
              })(),
            }),
        ...(player.woodie === undefined ? {} : { woodie: woodie(player.woodie) }),
        ...(player.positionalwarp === undefined ? {} : { positionalwarp: positionalwarp(player.positionalwarp) }),
        ...(player.bundler === undefined ? {} : { bundler: bundler(player.bundler, 'players.local.bundler') }),
        ...(player.skinner === undefined ? {} : { skinner: skinner(player.skinner, 'players.local.skinner') }),
        inventory,
        builder: { bufferedBuilds },
      },
    },
  };
}
