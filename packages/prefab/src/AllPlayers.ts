import type { PrefabInstance } from './prefabInstance';

/**
 * The Lua's global AllPlayers (main.lua 335): every player in the world, in the order they joined. player_common.lua's
 * fn adds a player as it is made and its OnRemoveEntity takes it out; nothing else writes it. This game has one player,
 * who is also the Lua's ThePlayer: `AllPlayers[0]`, undefined while there is none.
 */
export const AllPlayers: PrefabInstance[] = [];
