import { readFile } from 'node:fs/promises';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { dstUnitsToWorld, TILE_SIZE } from '../../animation/src/units';
import { Update } from '../../prefab/src/update';
import { SANITY_MODE_INSANITY, SANITY_MODE_LUNACY } from '../../componets/src/sanity';
import { DisposeSounds } from '../src/sound';
import { FindVisualNodeAtPoint, WorldTopology, type TopologySave } from '../src/topology';
import { FindRandomPointOnShoreFromOcean } from '../src/ocean_util';
import { TheWorld } from '../src/TheWorld';
import { isLandTile, isOceanTile, TurfMap, type TurfTileSave } from '../src/turfMap';
import { createPlayer, playerInst } from '../../../tests/fixtures/playerVisual';

let map: TurfMap;
let topology: WorldTopology;

beforeAll(async () => {
  // The bundled forest: its lunar island is the topology's lunacyarea nodes.
  const save = JSON.parse(
    await readFile(new URL('../../../public/saves/Cluster_1/Master.json', import.meta.url), 'utf8'),
  ) as {
    world: {
      map: {
        generator: { options: { size: number } };
        tiles: TurfTileSave[];
        defaultTileId: number;
        topology: TopologySave;
      };
    };
  };
  const { generator, tiles, defaultTileId } = save.world.map;
  map = new TurfMap(generator.options.size, tiles, defaultTileId);
  topology = new WorldTopology(save.world.map.topology);
});

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const relative = String(url).slice(String(url).indexOf('dst/data/') + 9);
      return new Response(await readFile(new URL(`../../../public/dst/data/${relative}`, import.meta.url)));
    }),
  );
});
afterEach(() => {
  DisposeSounds();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('maps each topology node centre back to its node through the imported nodeidtilemap', () => {
  topology.nodes.forEach((node, index) => {
    expect(topology.GetNodeIdAtPoint(node)).toBe(index + 1);
  });
  expect(topology.nodes.filter(node => node.tags?.includes('lunacyarea')).length).toBeGreaterThan(0);
});

it('weighs the lunar island 1 and the mainland 0, as the chance of a corpse mutating there', () => {
  TheWorld.BindTopology(topology);
  const at = (lunacy: boolean) => {
    const { x, z } = topology.nodes.find(
      node =>
        !!node.tags?.includes('lunacyarea') === lunacy && FindVisualNodeAtPoint(map, topology, node).node === node,
    )!;
    return map.GetLunacyAreaModifier(x, 0, z);
  };
  expect([at(true), at(false)]).toEqual([1, 0]);
});

it('turns the player lunacy on the lunar island and back to insanity on the mainland, via areaaware', async () => {
  const lunar = topology.nodes.find(node => node.tags?.includes('lunacyarea'))!;
  const mainland = topology.nodes.find(
    node => !node.tags?.includes('lunacyarea') && FindVisualNodeAtPoint(map, topology, node).node === node,
  )!;
  const player = playerInst(
    await createPlayer('/dst/data/anim', {
      areaaware: {
        FindVisualNodeAtPoint: point => FindVisualNodeAtPoint(map, topology, point),
      },
    }),
  );
  const sanity = player.components.sanity;
  sanity.SetCurrent(100);
  const changes: unknown[] = [];
  player.ListenForEvent('changearea', (_inst, area) => changes.push(area?.tags));

  player.setPosition(mainland.x, 0, mainland.z);
  Update(1 / 30);
  expect(sanity.GetSanityMode()).toBe(SANITY_MODE_INSANITY);

  player.setPosition(lunar.x, 0, lunar.z);
  Update(1 / 30);
  expect(player.components.areaaware!.CurrentlyInTag('lunacyarea')).toBe(true);
  expect(sanity.GetSanityMode()).toBe(SANITY_MODE_LUNACY);

  // Within SetUpdateDist(.45) of the last check, the area is not re-tested.
  const pushed = changes.length;
  player.setPosition(lunar.x + dstUnitsToWorld(0.4), 0, lunar.z);
  Update(1 / 30);
  expect(changes.length).toBe(pushed);

  player.setPosition(mainland.x, 0, mainland.z);
  Update(1 / 30);
  expect(sanity.GetSanityMode()).toBe(SANITY_MODE_INSANITY);
  player.remove();
});

// ocean_util.lua 107-157: whatever goes under in the bundled forest's sea comes ashore in one of its rooms.
it('finds a shore from all over the sea', () => {
  TheWorld.BindMap(map);
  TheWorld.BindTopology(topology);
  const { min, max } = map.cellRange();
  const step = Math.ceil((max - min) / 16);
  let sea = 0;
  for (let col = min; col < max; col += step) {
    for (let row = min; row < max; row += step) {
      const [x, , z] = map.GetTileCenterPoint((col + 0.5) * TILE_SIZE, 0, (row + 0.5) * TILE_SIZE);
      if (!isOceanTile(map.GetTileAtPoint(x, 0, z))) {
        continue;
      }
      sea += 1;
      const shore = FindRandomPointOnShoreFromOcean(x, 0, z)!;
      expect(shore, `${x}, ${z}`).toBeDefined();
      expect(isLandTile(map.GetTileAtPoint(shore.x, 0, shore.z))).toBe(true);
      expect(topology.GetNodeIdAtPoint(shore)).toBeGreaterThan(0);
    }
  }
  expect(sea).toBeGreaterThan(20);
});
