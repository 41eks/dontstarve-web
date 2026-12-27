import type { SavedPlayer } from './types';

/** player.migration: the shard the player left, and the portal it went through or the point it is bound for. */
export interface PlayerMigration {
  readonly worldid: string;
  readonly portalid?: number;
  readonly dest_x?: number;
  readonly dest_y?: number;
  readonly dest_z?: number;
}

const WORLD_PARAM = 'migrationWorld';
const PORTAL_PARAM = 'migrationPortal';
const DEST_PARAM = 'migrationDest';

/** The reloaded page's query carries player.migration to the destination shard. */
export function withMigration(search: string, migration: PlayerMigration | undefined): string {
  const params = new URLSearchParams(search);
  params.delete(WORLD_PARAM);
  params.delete(PORTAL_PARAM);
  params.delete(DEST_PARAM);
  if (migration) {
    params.set(WORLD_PARAM, migration.worldid);
    if (migration.portalid !== undefined) {
      params.set(PORTAL_PARAM, String(migration.portalid));
    } else {
      params.set(DEST_PARAM, [migration.dest_x, migration.dest_y, migration.dest_z].join(','));
    }
  }
  const query = params.toString();
  return query ? `?${query}` : '';
}

export function readMigration(search: string): PlayerMigration | undefined {
  const params = new URLSearchParams(search);
  const worldid = params.get(WORLD_PARAM),
    portal = params.get(PORTAL_PARAM);
  if (worldid === null) {
    return undefined;
  }
  if (portal !== null) {
    return /^[0-9]+$/.test(portal) ? { worldid, portalid: Number(portal) } : undefined;
  }
  const dest = params
    .get(DEST_PARAM)
    ?.split(',')
    .map(value => (value.trim() === '' ? NaN : Number(value)));
  if (dest?.length !== 3 || !dest.every(Number.isFinite)) {
    return undefined;
  }
  return { worldid, dest_x: dest[0], dest_y: dest[1], dest_z: dest[2] };
}

/** The record a migrating player hands to the destination shard, held in the tab's session storage across the reload. */
interface MigratedPlayer extends PlayerMigration {
  readonly player: SavedPlayer;
}

const PLAYER_KEY = 'dontstarve-web:migrated-player';

/**
 * ms_playerdespawnandmigrate's SerializeUserSession: the player's save record goes with it to the destination shard,
 * which TheNet hands it back to on arrival. Only the latest migration is kept.
 */
export function storeMigratedPlayer(storage: Storage, migration: PlayerMigration, player: SavedPlayer): void {
  const record: MigratedPlayer = { ...migration, player };
  storage.setItem(PLAYER_KEY, JSON.stringify(record));
}

/**
 * The player record stored by the migration the page's query names, removed as it is taken. A record from another
 * migration is dropped, and the destination's own Session player stands.
 */
export function takeMigratedPlayer(storage: Storage, migration: PlayerMigration): unknown {
  const text = storage.getItem(PLAYER_KEY);
  storage.removeItem(PLAYER_KEY);
  if (text === null) {
    return undefined;
  }
  let record: unknown;
  try {
    record = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (
    !record ||
    typeof record !== 'object' ||
    (['worldid', 'portalid', 'dest_x', 'dest_y', 'dest_z'] as const).some(
      key => (record as Partial<MigratedPlayer>)[key] !== migration[key],
    )
  ) {
    return undefined;
  }
  return (record as Partial<MigratedPlayer>).player;
}

/**
 * The arriving player: the migrated record joins this shard (its shardId) and keeps the shard's saved position until
 * the portal places it. deserializeSave validates the result like any Session player.
 */
export function arrivingPlayer(migrated: unknown, sessionPlayer: unknown): unknown {
  if (!migrated || typeof migrated !== 'object' || !sessionPlayer || typeof sessionPlayer !== 'object') {
    return sessionPlayer;
  }
  const { shardId, transform } = sessionPlayer as Partial<SavedPlayer>;
  const player: Partial<SavedPlayer> = { ...migrated, shardId, transform };
  // positionalwarp.lua 174: a player with inst.migration drops its history, whose points are the other shard's.
  delete player.positionalwarp;
  return player;
}
