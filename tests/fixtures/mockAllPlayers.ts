import { AllPlayers } from '../../packages/prefab/src/AllPlayers';
import type { PrefabInstance } from '../../packages/prefab/src/prefabInstance';

/** Has `inst` in AllPlayers until it is removed, as player_common.lua has each player. */
export function addPlayer<Inst>(inst: Inst): Inst {
  const player = inst as PrefabInstance;
  if (!AllPlayers.includes(player)) {
    AllPlayers.push(player);
    player.onRemove(() => {
      const index = AllPlayers.indexOf(player);
      if (index >= 0) {
        AllPlayers.splice(index, 1);
      }
    });
  }
  return inst;
}

/** Makes AllPlayers exactly `players`, which need only what the code under test reads of a player. */
export function setAllPlayers(...players: readonly object[]): void {
  AllPlayers.splice(0, AllPlayers.length, ...(players as readonly PrefabInstance[]));
}
