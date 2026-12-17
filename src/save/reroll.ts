import { gzipSync, gunzipSync, strFromU8, strToU8 } from 'fflate';
import { CHARACTERS, type CharacterId } from '@dontstarve-web/prefab/characters';
import { captureSave, type RuntimeSaveState } from './serialize';
import type { SaveDocument, SavedPlayer } from './types';
import { deserializeSave } from './deserialize';
import { SAVE_CATALOG } from './catalog';

// The local client owns a single player for the lifetime of a scene. Carry the world across its restart.
type RerollStorage = Pick<Storage, 'setItem' | 'getItem' | 'removeItem'>;
const key = 'dontstarve-web:reroll';
export function storeReroll(
  storage: RerollStorage,
  template: SaveDocument,
  state: RuntimeSaveState,
  parentId: string,
  prefab: CharacterId,
) {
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
}
