import { setAllPlayers } from '../../../tests/fixtures/mockAllPlayers';
import { mockSpawnPrefab } from '../../../tests/fixtures/mockSpawnPrefab';
import { beforeEach, expect, it, vi } from 'vitest';
import { Vector3 } from 'three';
import { SpriteState } from '../../display/src';
import { addComponent } from '../../prefab/src/components';
import { PrefabInstance } from '../../prefab/src/prefabInstance';
import { TILE_SIZE } from '../../prefab/src/tile';
import { WORLD_TILES, isOceanTile } from '../../prefab/src/turfMap';
import { Update } from '../../prefab/src/update';
import { LuaMath } from '../../prefab/src/util';
import { GetWaveBearing, WaveManager, type WaveMap } from '../src/wavemanager';

/** Land for x < 0 and `ocean` for x >= 0, INVALID beyond 10 tiles. */
function mapOf(ocean: number): WaveMap {
  const GetTile = (col: number, row: number) =>
    col < -10 || col >= 10 || row < -10 || row >= 10 ? WORLD_TILES.INVALID : col < 0 ? WORLD_TILES.GRASS : ocean;
  const GetTileCoordsAtPoint = (x: number, _y: number, z: number): [number, number] => [
    Math.floor(x / TILE_SIZE),
    Math.floor(z / TILE_SIZE),
  ];
  const GetTileAtPoint = (x: number, y: number, z: number) => GetTile(...GetTileCoordsAtPoint(x, y, z));
  return {
    GetTile,
    GetTileCoordsAtPoint,
    GetTileAtPoint,
    IsOceanTileAtPoint: (x, y, z) => isOceanTile(GetTileAtPoint(x, y, z)),
  };
}

const entity = (prefab: string) => new PrefabInstance(prefab, new SpriteState({ name: '', none: true }));

function create(ocean: number, player?: Vector3) {
  const spawned: { prefab: string; x: number; z: number; rotation?: number; SetAnim: ReturnType<typeof vi.fn> }[] = [];
  const SpawnPrefab = (prefab: string, { x, z }: { x: number; z: number }) => {
    const wave = Object.assign(entity(prefab), { SetAnim: vi.fn() });
    spawned.push({
      prefab,
      x,
      z,
      get rotation() {
        return wave.rotation;
      },
      SetAnim: wave.SetAnim,
    });
    return wave;
  };
  mockSpawnPrefab(SpawnPrefab);
  const world = entity('forest') as PrefabInstance & { components: { wavemanager: WaveManager } };
  setAllPlayers(...(player ? [{ getPosition: () => player }] : []));
  const manager = addComponent(world, 'wavemanager', WaveManager, {
    Map: mapOf(ocean),
    TheCamera: { GetDistance: () => 30 },
  });
  return { world, manager, spawned };
}

beforeEach(() => {
  let seed = 1;
  vi.spyOn(LuaMath, 'random').mockImplementation(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
  return () => vi.restoreAllMocks();
});

it('classifies ocean points as too close to land, open water or a shore wave bearing', () => {
  const map = mapOf(WORLD_TILES.OCEAN_COASTAL);
  expect(GetWaveBearing(map, 6, 0, 6)).toBe(false);
  // Land lies towards -x: the wave's rotation is -180 - 90 there, up to the asymmetry of the tile corners.
  expect(GetWaveBearing(map, 11, 0, 6)).toBeTypeOf('number');
  expect(GetWaveBearing(map, 60, 0, 6)).toBe(true);
});

it('spawns shimmers and shore waves on the ocean through the world update, at 80 tries a second', () => {
  const { world, manager, spawned } = create(WORLD_TILES.OCEAN_COASTAL, new Vector3(40, 0, 0));
  // An entity that starts updating joins at the end of the next update.
  Update(0.1);
  expect(spawned).toEqual([]);
  for (let i = 0; i < 20; i++) {
    Update(0.1);
  }
  expect(new Set(spawned.map(({ prefab }) => prefab))).toEqual(new Set(['wave_shimmer', 'wave_shore']));
  expect(spawned.every(({ x }) => x >= 0)).toBe(true);
  // Two draws a try, for each of the seven ocean tiles.
  expect(vi.mocked(LuaMath.random).mock.calls.length / 14).toBeGreaterThanOrEqual(159);
  expect(vi.mocked(LuaMath.random).mock.calls.length / 14).toBeLessThanOrEqual(160);
  for (const { prefab, SetAnim } of spawned) {
    expect(SetAnim).toHaveBeenCalledTimes(prefab === 'wave_shore' ? 1 : 0);
  }

  // A blocker over everything stops the spawning; a zero rate stops the updates.
  const count = spawned.length;
  const blocker = entity('oceanwhirlbigportal');
  manager.RegisterBlocker(blocker, 1000);
  Update(1);
  expect(spawned).toHaveLength(count);
  manager.UnregisterBlocker(blocker);
  manager.shimmer_per_sec_mod = 0;
  Update(1);
  expect(world.updatecomponents).toBeUndefined();
});

it('spawns the deeper shimmers away from land only, and nothing without a player', () => {
  for (const [tile, prefab, clearance] of [
    [WORLD_TILES.OCEAN_SWELL, 'wave_shimmer_med', 15],
    [WORLD_TILES.OCEAN_ROUGH, 'wave_shimmer_deep', 18],
  ] as const) {
    const { manager, spawned } = create(tile, new Vector3(30, 0, 0));
    manager.OnUpdate(2);
    expect(spawned.length).toBeGreaterThan(0);
    // IsSurroundedByWater: its radius plus 1 for the overhang, in world units.
    expect(spawned.every(wave => wave.prefab === prefab && wave.x >= clearance)).toBe(true);
  }
  const { manager, spawned } = create(WORLD_TILES.OCEAN_COASTAL);
  manager.OnUpdate(1);
  expect(spawned).toEqual([]);
});
