import { WorldLimits } from '../../componets/src/physicsWorld';
import { isOceanTile } from './groundTileQuads';
import { TILE_SIZE } from './tile';
import type { TurfMap } from './turfMap';

/** The land's overhang into the water tile beside it, as map.lua's IsSurroundedByWater allows for it. */
const LAND_OVERHANG = TILE_SIZE / 4;

/**
 * The world's LAND_OCEAN_LIMITS as a boat meets them: the edge of every tile that is not ocean, with its overhang. The
 * engine's own collider is not in the scripts; this is the shore Map:IsVisualGroundAtPoint draws, its corners rounded.
 */
export function createOceanLimits(turf: Pick<TurfMap, 'getTileAtWorld'>): WorldLimits {
  const isOcean = (col: number, row: number) =>
    isOceanTile(turf.getTileAtWorld({ x: (col + 0.5) * TILE_SIZE, z: (row + 0.5) * TILE_SIZE }));
  return new WorldLimits((x, z, radius) => {
    const reach = radius + LAND_OVERHANG;
    let closest = reach;
    let result: { x: number; z: number } | undefined;
    for (let col = Math.floor((x - reach) / TILE_SIZE); col <= Math.floor((x + reach) / TILE_SIZE); col++) {
      for (let row = Math.floor((z - reach) / TILE_SIZE); row <= Math.floor((z + reach) / TILE_SIZE); row++) {
        if (isOcean(col, row)) {
          continue;
        }
        const dx = x - Math.min(Math.max(x, col * TILE_SIZE), (col + 1) * TILE_SIZE);
        const dz = z - Math.min(Math.max(z, row * TILE_SIZE), (row + 1) * TILE_SIZE);
        const distance = Math.hypot(dx, dz);
        // Over the ground there is no side to be stopped on: walkableplatform breaks the boat.
        if (distance <= LAND_OVERHANG) {
          return undefined;
        }
        if (distance < closest) {
          closest = distance;
          const edge = 1 - LAND_OVERHANG / distance;
          result = { x: x - dx * edge, z: z - dz * edge };
        }
      }
    }
    return result;
  });
}
