import type { InventoryStore } from '@dontstarve-web/inventory';
import { deserializeSave, type SaveCatalog } from './deserialize';
import type { SaveDocument, SavedPlayer } from './types';
import type { TurfTileSave } from '@dontstarve-web/prefab/turfMap';
import type { EntityPersistData, EntitySaveRecord, SavedTransform } from '@dontstarve-web/prefab/saveRecord';

export interface RuntimeSaveState {
  entities: Record<string, EntitySaveRecord[]>;
  playerTransform: SavedTransform;
  /** The player's inventory.lua OnSave and buffered builds: InventoryStore.exportSaved(). */
  inventory: ReturnType<InventoryStore['exportSaved']>;
  elapsedSeconds: number;
  /** The player is stored in a separate session file, outside the world's persistent entities. */
  playerData?: EntityPersistData;
  playerStats?: SavedPlayer['stats'];
  tiles?: TurfTileSave[];
  worldtemperature?: SaveDocument['world']['systems']['worldtemperature'];
  weather?: SaveDocument['world']['systems']['weather'];
  nightmareclock?: SaveDocument['world']['systems']['nightmareclock'];
  farming_manager?: SaveDocument['world']['systems']['farming_manager'];
  klaussackloot?: SaveDocument['world']['systems']['klaussackloot'];
  deerherding?: SaveDocument['world']['systems']['deerherding'];
  deerherdspawner?: SaveDocument['world']['systems']['deerherdspawner'];
  worldsettingstimer?: SaveDocument['world']['systems']['worldsettingstimer'];
  moon?: SaveDocument['world']['systems']['moon'];
}

/** The player's part of the runtime state. */
export type PlayerSaveState = Pick<RuntimeSaveState, 'playerTransform' | 'inventory' | 'playerStats' | 'playerData'>;

/** Restore the session's flat stats as component records after master_postinit sets the character's maximum health. */
export function playerPersistData(player: SavedPlayer, maxhealth: number): EntityPersistData {
  const { age, stats, bundler, ghost, wortox, woodie, positionalwarp, skinner } = player;
  const data: EntityPersistData = { ...wortox, ...woodie };
  if (age) {
    data.age = age;
  }
  if (stats) {
    data.health = { health: stats.health, maxhealth, penalty: stats.penalty ?? 0 };
    data.hunger = { hunger: stats.hunger };
    data.sanity = { current: stats.sanity, sane: stats.sanitySane ?? true, mode: stats.sanityMode ?? 0 };
    if (stats.moisture !== undefined) {
      data.moisture = { moisture: stats.moisture };
    }
    if (stats.temperature !== undefined) {
      data.temperature = {
        current: stats.temperature,
        ...(stats.belly ? { bellytemperaturedelta: stats.belly.delta, bellytime: stats.belly.time } : {}),
      };
    }
    if (stats.debuffable) {
      data.debuffable = stats.debuffable;
    }
  }
  if (positionalwarp) {
    data.positionalwarp = positionalwarp;
  }
  if (bundler) {
    data.bundler = bundler;
  }
  if (skinner) {
    data.skinner = skinner;
  }
  if (ghost) {
    data.is_ghost = true;
  }
  return data;
}

/** woodie.lua onsave and his own components' records, when there is something to save. */
function woodieRecord(data: EntityPersistData | undefined): Pick<SavedPlayer, 'woodie'> {
  const { isbeaver, ismoose, isgoose, fullmoontriggered, wereness, wereeater } = data ?? {};
  const woodie = {
    ...(isbeaver ? { isbeaver } : {}),
    ...(ismoose ? { ismoose } : {}),
    ...(isgoose ? { isgoose } : {}),
    ...(fullmoontriggered ? { fullmoontriggered } : {}),
    ...(wereness ? { wereness: { ...wereness } } : {}),
    ...(wereeater ? { wereeater: { ...wereeater } } : {}),
  };
  return Object.keys(woodie).length > 0 ? { woodie } : {};
}

/** The player's save record: the loaded record's identity with the current position, stats, inventory and builds. */
export function savePlayer(base: SavedPlayer, state: PlayerSaveState): SavedPlayer {
  // is_ghost follows the current state: a player loaded as a ghost and since revived saves alive.
  const identity = structuredClone(base);
  delete identity.ghost;
  const data = state.playerData;
  if (data) {
    delete identity.wortox;
    delete identity.woodie;
    delete identity.positionalwarp;
    delete identity.bundler;
    delete identity.skinner;
  }
  return {
    ...identity,
    transform: structuredClone(state.playerTransform),
    ...(data?.age ? { age: { ...data.age } } : {}),
    ...(state.playerStats === undefined ? {} : { stats: { ...state.playerStats } }),
    ...(data?.is_ghost ? { ghost: true as const } : {}),
    ...(data?.freehops !== undefined && data.soulhopcost !== undefined
      ? { wortox: { freehops: data.freehops, soulhopcost: data.soulhopcost } }
      : {}),
    ...woodieRecord(data),
    ...(data?.positionalwarp === undefined ? {} : { positionalwarp: structuredClone(data.positionalwarp) }),
    ...(data?.bundler === undefined ? {} : { bundler: structuredClone(data.bundler) }),
    ...(data?.skinner === undefined ? {} : { skinner: structuredClone(data.skinner) }),
    inventory: structuredClone(state.inventory.inventory),
    builder: { bufferedBuilds: state.inventory.bufferedBuilds.map(build => ({ ...build })) },
  };
}

/** Captures current domain state; the loaded document supplies only world/session metadata. */
export function serializeSave(
  template: SaveDocument,
  state: RuntimeSaveState,
  catalog: SaveCatalog,
  parentId = template.snapshot.id,
  savedAt = new Date().toISOString(),
): string {
  const validated = captureSave(template, state, catalog, savePlayer(template.players.local, state), parentId, savedAt);
  return `${JSON.stringify(validated, null, 2)}\n`;
}

export function captureSave(
  template: SaveDocument,
  state: RuntimeSaveState,
  catalog: SaveCatalog,
  player: SavedPlayer,
  parentId: string,
  savedAt = new Date().toISOString(),
): SaveDocument {
  const nextId = Number(parentId) + 1;
  if (!Number.isSafeInteger(nextId) || nextId > 9_999_999_999) {
    throw new Error('Snapshot 编号已用尽');
  }
  const entities = structuredClone(state.entities);
  const document: SaveDocument = {
    ...structuredClone(template),
    snapshot: { id: String(nextId).padStart(10, '0'), parentId, savedAt, reason: 'manual' },
    world: {
      ...structuredClone(template.world),
      elapsedSeconds: state.elapsedSeconds,
      entities,
      systems: {
        ...structuredClone(template.world.systems),
        ...(state.worldtemperature === undefined ? {} : { worldtemperature: { ...state.worldtemperature } }),
        ...(state.weather === undefined ? {} : { weather: { ...state.weather } }),
        ...(state.nightmareclock === undefined ? {} : { nightmareclock: structuredClone(state.nightmareclock) }),
        ...(state.farming_manager === undefined ? {} : { farming_manager: structuredClone(state.farming_manager) }),
        ...(state.klaussackloot === undefined ? {} : { klaussackloot: structuredClone(state.klaussackloot) }),
        ...(state.deerherding === undefined ? {} : { deerherding: structuredClone(state.deerherding) }),
        ...(state.deerherdspawner === undefined ? {} : { deerherdspawner: structuredClone(state.deerherdspawner) }),
        // The template's timer must not survive one that has finished since.
        worldsettingstimer: structuredClone(state.worldsettingstimer),
        ...(state.moon === undefined ? {} : { moon: { ...state.moon } }),
      },
      map: {
        ...structuredClone(template.world.map),
        ...(state.tiles === undefined ? {} : { tiles: structuredClone(state.tiles) }),
      },
    },
    players: { local: player },
  };
  // Ensure every download can be read by the same startup deserializer.
  return deserializeSave(JSON.stringify(document), catalog);
}
