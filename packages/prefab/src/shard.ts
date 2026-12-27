import { MASTER_SHARD } from './cave_exit';
import { CAVES_SHARD } from './cave_entrance';
import type { PrefabInstance } from './prefabInstance';

/** TheShard:GetShardId(): the save's id of the world the entity is in. */
export function GetShardId(inst: PrefabInstance): string {
  return inst.worldServices?.isCave ? CAVES_SHARD : MASTER_SHARD;
}
