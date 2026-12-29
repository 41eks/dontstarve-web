import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { testEnts } from '../../../tests/fixtures/entsFixture';
import { TurfMap, WORLD_TILES } from '../src/turfMap';

// One grass tile at cell (0, 0) in the ocean; cells are 12 units, and rows run against DST's y.
const map = new TurfMap(240, [{ col: 0, row: 0, tileId: WORLD_TILES.GRASS }], WORLD_TILES.OCEAN_COASTAL);
map.BindSim(testEnts().prefabs);
const at = (col: number, row: number, x: number, z: number) => new Vector3((col + x) * 12, 0, (row + z) * 12);

it('counts the land tile and the quarter of an ocean tile beside it as visual ground, as Map:IsVisualGroundAtPoint', () => {
  expect(map.IsVisualGroundAtPoint(...at(0, 0, 0.5, 0.5).toArray())).toBe(true);
  // The ocean tile right of the land: its first quarter is overhang.
  expect(map.IsVisualGroundAtPoint(...at(1, 0, 0.2, 0.5).toArray())).toBe(true);
  expect(map.IsVisualGroundAtPoint(...at(1, 0, 0.3, 0.5).toArray())).toBe(false);
  // Below it (row + 1 is DST's y - 1): the quarter at DST y's top, which is the row's low z.
  expect(map.IsVisualGroundAtPoint(...at(0, 1, 0.5, 0.2).toArray())).toBe(true);
  expect(map.IsVisualGroundAtPoint(...at(0, 1, 0.5, 0.3).toArray())).toBe(false);
  // Diagonal to it, only a band across the corner that touches the land.
  expect(map.IsVisualGroundAtPoint(...at(1, 1, 0.1, 0.1).toArray())).toBe(true);
  expect(map.IsVisualGroundAtPoint(...at(1, 1, 0.1, 0.2).toArray())).toBe(false);
  expect(map.IsVisualGroundAtPoint(...at(1, 1, 0.9, 0.9).toArray())).toBe(false);
  // Open water away from any land.
  expect(map.IsVisualGroundAtPoint(...at(3, 3, 0.5, 0.5).toArray())).toBe(false);
});

it('leaves the overhang out of Map:IsOceanAtPoint but not out of the ocean tile test', () => {
  const overhang = at(1, 0, 0.1, 0.5),
    water = at(1, 0, 0.6, 0.5);
  expect(map.IsOceanTileAtPoint(overhang.x, 0, overhang.z)).toBe(true);
  expect(map.IsOceanAtPoint(overhang.x, 0, overhang.z)).toBe(false);
  expect(map.IsOceanAtPoint(water.x, 0, water.z)).toBe(true);
  expect(map.IsOceanAtPoint(...at(0, 0, 0.5, 0.5).toArray())).toBe(false);
});

it('passes over the overhang as Map:IsPassableAtPoint does, while the land tile test stays per tile', () => {
  const overhang = at(1, 0, 0.1, 0.5),
    water = at(1, 0, 0.6, 0.5);
  expect(map.IsPassableAtPoint(overhang.x, 0, overhang.z)).toBe(true);
  expect(map.IsLandTileAtPoint(overhang.x, 0, overhang.z)).toBe(false);
  expect(map.IsPassableAtPoint(water.x, 0, water.z)).toBe(false);
  expect(map.IsLandTileAtPoint(...at(0, 0, 0.5, 0.5).toArray())).toBe(true);
});
