import { TILE_SIZE, dstUnitsToWorld } from '../../animation/src/units';
import { DEGREES } from '../../behaviours/src/simutil';
import type { ReadonlyVector3 } from '../../animation/src/transformRoot';
import { IsSurroundedByWater } from '../../prefab/src/deployMap';
import type { PrefabInstance } from '../../prefab/src/prefabInstance';
import { WORLD_TILES, isLandTile, type TurfMap } from '../../prefab/src/turfMap';
import { LuaMath } from '../../prefab/src/util';
import type { WaveShimmerId } from '../../prefab/src/wave_shimmer';
import type { WaveShoreInstance } from '../../prefab/src/wave_shore';
import { Vector3 } from 'three';

/** TheWorld.Map as the waves read it. */
export type WaveMap = Pick<TurfMap, 'getTileAtWorld' | 'tileCoordsAtPoint' | 'tileIdAtCell' | 'isOceanAtWorld'>;

/** The globals wavemanager.lua reads. */
export interface WaveWorld {
  /** TheWorld.Map */
  readonly Map: WaveMap;
  /** ThePlayer; undefined while there is none. */
  ThePlayer(): { getPosition(): ReadonlyVector3 } | undefined;
  readonly TheCamera: {
    /** FollowCamera:GetDistance(), in DST units. */
    GetDistance(): number;
  };
  /** SpawnPrefab and Transform:SetPosition. One whose tile sleeps is removed by its OnEntitySleep before this returns. */
  SpawnPrefab(prefab: WaveShimmerId, position: ReadonlyVector3): PrefabInstance;
  SpawnPrefab(prefab: 'wave_shore', position: ReadonlyVector3): WaveShoreInstance;
}

type TrySpawn = (self: WaveManager, map: WaveMap, x: number, y: number, z: number) => void;
interface Shimmer {
  readonly per_sec: number;
  spawn_rate: number;
  readonly tryspawn: TrySpawn;
}

/** Lua's `%`, whose result has the divisor's sign. */
const mod = (value: number, size: number): number => ((value % size) + size) % size;

/** emitters.lua 101-103 */
const UnitRand = (): number => LuaMath.random() * 2 - 1;

/** Lua 50-57 */
const offs_2: readonly (readonly [number, number])[] = [
  ...([-2, -1, 0, 1, 2] as const).map(offx => [offx, -2] as const),
  ...([-1, 0, 1] as const).flatMap(offy => [[-2, offy] as const, [2, offy] as const]),
  ...([-2, -1, 0, 1, 2] as const).map(offx => [offx, 2] as const),
];

/** Lua 1-76: false where the point is too close to land, true on open water, else a shore wave's rotation in degrees. */
export function GetWaveBearing(map: WaveMap, ex: number, _ey: number, ez: number): number | boolean {
  // Lua 2-7
  let radius = dstUnitsToWorld(3.5);
  const tx = mod(ex, TILE_SIZE),
    tz = mod(ez, TILE_SIZE);
  const left = tx - radius < 0;
  const right = tx + radius > TILE_SIZE;
  const up = tz - radius < 0;
  const down = tz + radius > TILE_SIZE;

  // Lua 10-15
  const offs_1: readonly (readonly [number, number, boolean])[] = [
    [-1, -1, left && up],
    [0, -1, up],
    [1, -1, right && up],
    [-1, 0, left],
    [1, 0, right],
    [-1, 1, left && down],
    [0, 1, down],
    [1, 1, right && down],
  ];

  // Lua 17-19: the grid's cells are signed here, so halfw and halfh are already taken off.
  const [x, y] = map.tileCoordsAtPoint({ x: ex, z: ez });
  // Lua 20-22
  let xtotal = 0,
    ztotal = 0,
    n = 0;
  let is_nearby_land_tile = false;

  // Lua 24-39
  for (const [offx, offy, blocked] of offs_1) {
    const ground = map.tileIdAtCell(x + offx, y + offy);
    if (isLandTile(ground)) {
      if (blocked) {
        return false;
      } else {
        is_nearby_land_tile = true;
      }
      xtotal = xtotal + (x + offx) * TILE_SIZE;
      ztotal = ztotal + (y + offy) * TILE_SIZE;
      n = n + 1;
    }
  }

  // Lua 41-48
  radius = dstUnitsToWorld(4.5);
  let minoffx = 0,
    maxoffx = 0,
    minoffy = 0,
    maxoffy = 0;
  if (!is_nearby_land_tile) {
    minoffx = Math.floor((tx - radius) / TILE_SIZE);
    maxoffx = Math.floor((tx + radius) / TILE_SIZE);
    minoffy = Math.floor((tz - radius) / TILE_SIZE);
    maxoffy = Math.floor((tz + radius) / TILE_SIZE);
  }

  // Lua 50-71
  for (const [offx, offy] of offs_2) {
    const ground = map.tileIdAtCell(x + offx, y + offy);
    if (isLandTile(ground)) {
      if (!is_nearby_land_tile) {
        is_nearby_land_tile = offx >= minoffx && offx <= maxoffx && offy >= minoffy && offy <= maxoffy;
      }
      xtotal = xtotal + (x + offx) * TILE_SIZE;
      ztotal = ztotal + (y + offy) * TILE_SIZE;
      n = n + 1;
    }
  }

  // Lua 73-75
  if (n === 0) {
    return true;
  }
  if (!is_nearby_land_tile) {
    return false;
  }
  return -Math.atan2(ztotal / n - ez, xtotal / n - ex) / DEGREES - 90;
}

/** Lua 78-90 */
function TrySpawnWavesOrShore(self: WaveManager, map: WaveMap, x: number, y: number, z: number): void {
  const bearing = GetWaveBearing(map, x, y, z);
  if (bearing === false) {
    return;
  }

  if (bearing === true) {
    // Lua 83
    self.world.SpawnPrefab('wave_shimmer', new Vector3(x, y, z));
  } else {
    // Lua 85-86
    const wave = self.world.SpawnPrefab('wave_shore', new Vector3(x, y, z));
    // The engine sleeps a new entity after this returns; here one in a sleeping tile is already gone.
    if (!wave.isValid()) {
      return;
    }
    // Lua 87-88
    wave.setRotation(bearing);
    wave.SetAnim();
  }
}

/** Lua 92-97 */
function TrySpawnWaveShimmerMedium(self: WaveManager, map: WaveMap, x: number, y: number, z: number): void {
  if (IsSurroundedByWater(map, x, z, 4)) {
    self.world.SpawnPrefab('wave_shimmer_med', new Vector3(x, y, z));
  }
}

/** Lua 99-104 */
function TrySpawnWaveShimmerDeep(self: WaveManager, map: WaveMap, x: number, y: number, z: number): void {
  if (IsSurroundedByWater(map, x, z, 5)) {
    self.world.SpawnPrefab('wave_shimmer_deep', new Vector3(x, y, z));
  }
}

const cameraPercent = (world: WaveWorld): number =>
  (Math.min(Math.max(world.TheCamera.GetDistance(), 30), 100) - 30) / 70;

/** Lua 130-134, in DST units. */
function calcShimmerRadius(world: WaveWorld): number {
  const percent = cameraPercent(world);
  const radius = (75 - 30) * percent + 30;
  return radius;
}

/** Lua 136-140 */
function calcPerSecMult(world: WaveWorld): number {
  const percent = cameraPercent(world);
  const mult = (1.5 - 1) * percent + 1; // 1x to 1.5x
  return mult;
}

/** Lua 142-154 */
function canSpawn(self: WaveManager, map: WaveMap, x: number, y: number, z: number, g: number): boolean {
  if (map.getTileAtWorld({ x, z }) !== g) {
    return false;
  }

  for (const [inst, dist] of self.blockers) {
    if (inst.GetDistanceSqToPoint({ x, y, z }) < dist * dist) {
      return false;
    }
  }
  return true;
}

/** Lua 106-128: components/wavemanager.lua, the forest world's: the shimmers and shore waves around the player. */
export class WaveManager {
  readonly inst: PrefabInstance;
  readonly world: WaveWorld;
  readonly shimmer: ReadonlyMap<number, Shimmer>;
  shimmer_per_sec_mod: number;
  /** [inst] = dist, in world units. */
  readonly blockers: Map<PrefabInstance, number>;

  constructor(inst: PrefabInstance, world: WaveWorld) {
    // Lua 107
    this.inst = inst;
    this.world = world;

    // Lua 109-118
    this.shimmer = new Map<number, Shimmer>([
      [WORLD_TILES.OCEAN_COASTAL_SHORE, { per_sec: 80, spawn_rate: 0, tryspawn: TrySpawnWavesOrShore }],
      [WORLD_TILES.OCEAN_COASTAL, { per_sec: 80, spawn_rate: 0, tryspawn: TrySpawnWavesOrShore }],
      [WORLD_TILES.OCEAN_BRINEPOOL, { per_sec: 80, spawn_rate: 0, tryspawn: TrySpawnWavesOrShore }],
      [WORLD_TILES.OCEAN_SWELL, { per_sec: 80, spawn_rate: 0, tryspawn: TrySpawnWaveShimmerMedium }],
      [WORLD_TILES.OCEAN_ROUGH, { per_sec: 80, spawn_rate: 0, tryspawn: TrySpawnWaveShimmerDeep }],
      [WORLD_TILES.OCEAN_HAZARDOUS, { per_sec: 80, spawn_rate: 0, tryspawn: TrySpawnWaveShimmerDeep }],
      [WORLD_TILES.OCEAN_WATERLOG, { per_sec: 80, spawn_rate: 0, tryspawn: TrySpawnWavesOrShore }],
    ]);

    // Not ported (Lua 120-121): ripple_per_sec = 10 and ripple_idle_time = 5; nothing reads them.

    // Lua 123
    this.shimmer_per_sec_mod = 1;

    // Lua 125
    this.blockers = new Map();

    // Lua 127
    this.inst.StartUpdatingComponent(this);
  }

  /** Lua 156-158. `dist` is in world units. */
  RegisterBlocker(inst: PrefabInstance, dist: number): void {
    this.blockers.set(inst, dist);
  }

  /** Lua 160-162 */
  UnregisterBlocker(inst: PrefabInstance): void {
    this.blockers.delete(inst);
  }

  /** Lua 164-196 */
  OnUpdate(dt: number): void {
    // Lua 165
    const ThePlayer = this.world.ThePlayer();
    if (ThePlayer === undefined) {
      return;
    }

    // Lua 167-168: the world always has its Map.
    const map = this.world.Map;

    // Lua 170-173
    const { x: px, y: py, z: pz } = ThePlayer.getPosition();
    const mult = calcPerSecMult(this.world);

    const radius = dstUnitsToWorld(calcShimmerRadius(this.world));
    // Lua 174-191
    for (const [g, shimmer] of this.shimmer) {
      shimmer.spawn_rate = shimmer.spawn_rate + shimmer.per_sec * this.shimmer_per_sec_mod * mult * dt;
      while (shimmer.spawn_rate > 1) {
        const dx = radius * UnitRand(),
          dz = radius * UnitRand();
        const x = px + dx,
          y = py,
          z = pz + dz;

        // Lua 180-186: every entry has a tryspawn; none has the checkfn and spawnfn of the other branch.
        if (canSpawn(this, map, x, y, z, g)) {
          shimmer.tryspawn(this, map, x, y, z);
        }

        shimmer.spawn_rate = shimmer.spawn_rate - 1;
      }
    }

    // Lua 193-195
    if (this.shimmer_per_sec_mod <= 0) {
      this.inst.StopUpdatingComponent(this);
    }
  }

  // Not ported (Lua 198-200): only the debug view reads it.
  // GetDebugString(): string {
  //   // Lua 199: return "Shimmer: " .. tostring(calcShimmerRadius()) .. ", Mult: " .. tostring(calcPerSecMult)
  // }
}
