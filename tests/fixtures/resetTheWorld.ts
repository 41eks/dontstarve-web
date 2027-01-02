import { beforeEach, vi } from 'vitest';
import { TILE_SIZE } from '../../packages/animation/src/units';
import { bindWorldContent } from '../../packages/signals/src';
import { createTestWorldSources } from './worldSources';
import { AllPlayers } from '../../packages/prefab/src/AllPlayers';
import { TheSim } from '../../packages/prefab/src/TheSim';
import { TheWorld } from '../../packages/prefab/src/TheWorld';
import { resetItemSpawners } from './testItemSpawner';
import type { TurfMap } from '../../packages/prefab/src/turfMap';

/** A tile without a TileInfo: footsteps on it are silent. */
const NO_TILE_INFO = 0;

// Land everywhere. It is not a TurfMap: a setup file that loads turfMap.ts loads the display and animation modules
// before a test can mock them. A method missing here is missing on purpose: a test that needs it binds its own map.
const LAND = {
  size: 8192,
  GetLunacyAreaModifier: () => 0,
  GetTile: () => NO_TILE_INFO,
  GetTileAtPoint: () => NO_TILE_INFO,
  GetTileCoordsAtPoint: (x, _y, z) => [Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE)],
  GetTileCenterPoint: (x, _y, z) => [
    (Math.floor(x / TILE_SIZE) + 0.5) * TILE_SIZE,
    0,
    (Math.floor(z / TILE_SIZE) + 0.5) * TILE_SIZE,
  ],
  IsAboveGroundAtPoint: () => true,
  IsInMapBounds: () => true,
  IsInvalidTileAtPoint: () => false,
  IsLandTileAtPoint: () => true,
  IsOceanAtPoint: () => false,
  IsOceanTileAtPoint: () => false,
  IsPassableAtPoint: () => true,
  IsVisualGroundAtPoint: () => true,
} satisfies Partial<TurfMap> as unknown as TurfMap;

// TheWorld is global, as in the Lua: each test starts in a world of its own. A test of other ground binds its map with
// TheWorld.BindMap or `worldMap`, and one of another season or phase binds its sources with bindWorldContent.
// So is AllPlayers: each test starts without players.
// So is TheSim: each test starts without entities, until it builds a PrefabEntityManager.
const NO_ENTS = { FindEntities: () => [], FindFirstEntityWithTag: () => undefined };
beforeEach(() => {
  if (vi.isMockFunction(TheSim.SpawnPrefab)) {
    vi.mocked(TheSim.SpawnPrefab).mockRestore();
  }
  if (vi.isMockFunction(TheSim.SpawnSaveRecord)) {
    vi.mocked(TheSim.SpawnSaveRecord).mockRestore();
  }
  resetItemSpawners();
  AllPlayers.length = 0;
  TheSim.BindEnts(NO_ENTS);
  TheWorld.Reset();
  bindWorldContent(createTestWorldSources());
  TheWorld.BindMap(LAND);
  TheWorld.BindTopology({ nodes: [], GetNodeIdAtPoint: () => 0 });
});
