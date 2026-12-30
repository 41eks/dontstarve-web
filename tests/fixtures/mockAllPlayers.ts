import { vi } from 'vitest';
import { TheSim } from '../../packages/prefab/src/TheSim';
import type { PrefabInstance } from '../../packages/prefab/src/prefabInstance';

/**
 * Has simutil.ts find only `players`, for a Lua recording whose AllPlayers is not its entities tagged "player": their
 * query is the one for that tag alone. Every other query still finds what the world holds. vi.restoreAllMocks() ends it.
 */
export function mockAllPlayers(players: readonly PrefabInstance[]): void {
  const FindEntities = TheSim.FindEntities.bind(TheSim);
  vi.spyOn(TheSim, 'FindEntities').mockImplementation(((...args: Parameters<typeof FindEntities>) => {
    const found = FindEntities(...args);
    const [, , , , musttags, canttags, mustoneoftags] = args;
    return musttags?.length === 1 && musttags[0] === 'player' && !canttags && !mustoneoftags
      ? found.filter(v => players.includes(v))
      : found;
  }) as typeof TheSim.FindEntities);
}
