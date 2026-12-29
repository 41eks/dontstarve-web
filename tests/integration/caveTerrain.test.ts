import { readFile } from 'node:fs/promises';
import { Vector3 } from 'three';
import * as CANNON from 'cannon-es';
import { afterEach, expect, it, vi } from 'vitest';
import { TurfMap, WORLD_TILES } from '../../packages/prefab/src/turfMap';
import { Locomotor } from '../../packages/prefab/src/locomotor';
import { Pathfinder } from '../../packages/prefab/src/pathfinder';
import { deserializeSave } from '../../src/save/deserialize';
import { serializeSave } from '../../src/save/serialize';
import { savedInventoryOf } from '../../src/save/inventoryState';
import { SAVE_CATALOG } from '../../src/save/catalog';
import { TILE_SIZE } from '../../packages/prefab/src/tile';
import { importedSave } from '../fixtures/importedSave';
import { drawGround, layerGeometry } from '../fixtures/groundDisplayFixture';
import { testEnts } from '../fixtures/entsFixture';

afterEach(() => vi.unstubAllGlobals());

it('draws cave land only and blocks keyboard velocity and paths across void or fake ground', async () => {
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  const map = new TurfMap(
    96,
    [
      { col: 0, row: 0, tileId: WORLD_TILES.FUNGUS },
      { col: 1, row: 0, tileId: WORLD_TILES.FAKE_GROUND },
      { col: 2, row: 0, tileId: WORLD_TILES.ARCHIVE },
    ],
    WORLD_TILES.IMPASSABLE,
  );
  map.BindSim(testEnts().prefabs);
  try {
    const display = await drawGround(map);
    for (const name of ['FUNGUS', 'ARCHIVE']) {
      // One full land cell plus the eight source atlas skirts blending into neighbouring void cells.
      expect(layerGeometry(display, name).getIndex()!.count).toBe(9 * 6);
      expect(map.tileLayerQuads().get(WORLD_TILES[name as 'FUNGUS' | 'ARCHIVE'])).toHaveLength(1);
    }
    expect(map.isVoidAtCell(1, 0)).toBe(true);
    expect(map.isVoidAtCell(-1, 0)).toBe(true);
    expect(map.isVoidAtCell(0, 0)).toBe(false);
    expect(map.canTerraform(new Vector3(18, 0, 6))).toBe(false);
    const body = new CANNON.Body({ mass: 1, shape: new CANNON.Sphere(1) });
    // Map:IsPassableAtPoint takes in the land's overhang, a quarter of the void tile beside it (x 12..15).
    body.position.set(13.9, 1, 6);
    const pathfinder = new Pathfinder(map);
    const locomotor = new Locomotor(body, {
      footprintRadius: 1,
      isPassable: (x, z) => map.IsPassableAtPoint(x, 0, z),
      pathfinder,
    });
    locomotor.update(16, 0.1, new Vector3(1, 0, 0));
    expect(body.velocity.x).toBe(0);
    // Across the void there is no path, so the body heads straight for it and stops at the edge.
    expect(locomotor.goToPoint(new Vector3(30, 0, 6))).toBe(true);
    pathfinder.update(Infinity);
    locomotor.update(16, 0.1);
    expect(body.velocity.x).toBe(0);
    expect(locomotor.destination).toBeUndefined();
    expect(locomotor.goToPoint(new Vector3(6, 0, 6))).toBe(true);
    display.dispose();
  } finally {
    map.dispose();
  }
});

it('loads the imported forest with distinct ocean types, ice, underlying dock tiles and retained entity state', async () => {
  const save = importedSave('Master');
  const map = new TurfMap(save.world.map.generator.options.size, save.world.map.tiles, save.world.map.defaultTileId);
  map.BindSim(testEnts().prefabs);
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  try {
    expect(save.world.prefab).toBe('forest');
    expect(save.players.local.shardId).toBe('master');
    expect(map.IsPassableAtPoint(...save.players.local.transform.position)).toBe(true);
    expect(map.cellsOfTile(WORLD_TILES.OCEAN_SWELL)).toHaveLength(34173);
    expect(map.cellsOfTile(WORLD_TILES.OCEAN_ICE)).toHaveLength(21);
    const [col, row] = map.cellsOfTile(WORLD_TILES.OCEAN_ROUGH)[0];
    expect(map.IsOceanTileAtPoint((col + 0.5) * TILE_SIZE, 0, (row + 0.5) * TILE_SIZE)).toBe(true);
    expect(map.IsPassableAtPoint((col + 0.5) * TILE_SIZE, 0, (row + 0.5) * TILE_SIZE)).toBe(false);
    const [iceCol, iceRow] = map.cellsOfTile(WORLD_TILES.OCEAN_ICE)[0];
    expect(map.IsPassableAtPoint((iceCol + 0.5) * TILE_SIZE, 0, (iceRow + 0.5) * TILE_SIZE)).toBe(true);
    expect(
      save.world.map
        .tiles!.filter(tile => tile.tileId === WORLD_TILES.MONKEY_DOCK)
        .every(tile => tile.underTileId !== undefined),
    ).toBe(true);
    expect(save.world.entities.evergreen.some(entity => entity.components.evergreenTimer)).toBe(true);
    expect(save.world.entities.pigking).toHaveLength(1);
    expect(save.world.entities.researchlab2).toHaveLength(1);
    expect(save.world.entities.researchlab3[0].skinname).toBe('researchlab3_nature');
    expect(save.world.entities.flower.length).toBeGreaterThan(0);
    expect(save.world.entities.flower.every(entity => entity.components.flower?.planted === undefined)).toBe(true);
    expect(save.world.entities.fireflies?.length).toBeGreaterThan(0);
    // Imported chest contents stay on the chest records; each chest's container loads them when it spawns.
    const chestSlotCounts = save.world.entities.treasurechest.map(
      chest => Object.keys(chest.components.container?.items ?? {}).length,
    );
    expect(chestSlotCounts).toHaveLength(9);
    expect(chestSlotCounts.every(count => count > 0)).toBe(true);
    const restored = deserializeSave(
      serializeSave(
        save,
        {
          entities: save.world.entities,
          tiles: map.exportTiles(),
          playerTransform: save.players.local.transform,
          inventory: savedInventoryOf(save),
          elapsedSeconds: 10,
        },
        SAVE_CATALOG,
      ),
      SAVE_CATALOG,
    );
    expect(restored.world.map).toEqual(save.world.map);
    expect(restored.world.entities).toEqual(save.world.entities);
  } finally {
    map.dispose();
  }
});
