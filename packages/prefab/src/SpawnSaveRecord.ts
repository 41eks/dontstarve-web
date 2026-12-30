import type { PrefabInstance } from './prefabInstance';
import type { HeldEntityRecord } from './saveRecord';
import { TheSim } from './TheSim';

/** What a GetSaveRecord writes: an entity saved apart from what holds it also has its position. */
export interface SaveRecord extends HeldEntityRecord {
  readonly x?: number;
  readonly z?: number;
}

/**
 * The Lua's global SpawnSaveRecord(saved) of mainfunctions.lua: SpawnPrefab with the record's skin, Transform:SetPosition
 * and SetPersistData, in the running world. Undefined for a prefab that is not registered, as Lua's is nil.
 */
export function SpawnSaveRecord(saved: SaveRecord): PrefabInstance | undefined {
  return TheSim.SpawnSaveRecord(saved);
}
