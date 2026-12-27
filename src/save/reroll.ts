import { gzipSync, gunzipSync, strFromU8, strToU8 } from 'fflate';
import { CHARACTERS, type CharacterId } from '@dontstarve-web/prefab/characters';
import { captureSave, type RuntimeSaveState } from './serialize';
import type { SaveDocument, SavedPlayer } from './types';
import { deserializeSave } from './deserialize';
import { SAVE_CATALOG } from './catalog';

/**
 * mainfunctions.lua OnUserPickedCharacter's SendSpawnRequestToServer: the character the lobby picked, and the base skin
 * and clothing it spawns in.
 */
export interface SpawnRequest {
  readonly char: CharacterId;
  readonly skin_base?: string;
  readonly clothing_body?: string;
  readonly clothing_hand?: string;
  readonly clothing_legs?: string;
  readonly clothing_feet?: string;
}

// The local client owns a single player for the lifetime of a scene. Carry the world across its restart.
type RerollStorage = Pick<Storage, 'setItem' | 'getItem' | 'removeItem'>;
const key = 'dontstarve-web:reroll';
const requestKey = 'dontstarve-web:reroll-spawn';
export function storeReroll(
  storage: RerollStorage,
  template: SaveDocument,
  state: RuntimeSaveState,
  parentId: string,
  request: SpawnRequest,
) {
  const prefab = request.char;
  const spawn = Object.values(state.entities)
    .flat()
    .find(record => record.components.players?.local);
  if (!spawn) {
    throw new Error('没有找到换角记录');
  }
  const player: SavedPlayer = {
    prefab,
    shardId: template.world.shardId,
    transform: spawn.transform,
    stats: { ...CHARACTERS[prefab].stats },
    inventory: { items: {}, equip: {} },
    builder: { bufferedBuilds: [] },
  };
  const save = captureSave(template, state, SAVE_CATALOG, player, parentId);
  const bytes = gzipSync(strToU8(JSON.stringify(save)), { level: 1 });
  storage.setItem(key, btoa(strFromU8(bytes, true)));
  storage.setItem(requestKey, JSON.stringify(request));
}

/** The spawn request a reroll carries; the save comes from readReroll. */
export function readRerollSpawnRequest(storage: RerollStorage): SpawnRequest | undefined {
  const request = storage.getItem(requestKey);
  return request ? (JSON.parse(request) as SpawnRequest) : undefined;
}

export function readReroll(storage: RerollStorage): SaveDocument | undefined {
  const encoded = storage.getItem(key);
  if (!encoded) {
    return;
  }
  return deserializeSave(strFromU8(gunzipSync(strToU8(atob(encoded), true))), SAVE_CATALOG);
}

export function finishReroll(storage: RerollStorage) {
  storage.removeItem(key);
  storage.removeItem(requestKey);
}
