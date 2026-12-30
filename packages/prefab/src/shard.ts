import { MASTER_SHARD } from './cave_exit';
import { CAVES_SHARD } from './cave_entrance';
import { TheWorld } from './TheWorld';

/** TheShard:GetShardId(): the save's id of the running world. */
export function GetShardId(): string {
  return TheWorld.HasTag('cave') ? CAVES_SHARD : MASTER_SHARD;
}
