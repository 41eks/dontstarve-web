import { expect, it } from 'vitest';
import { SpriteState } from '@dontstarve-web/display';
import { PrefabInstance } from '../src/prefabInstance';
import { TILE_SIZE } from '../src/tile';
import { TurfMap, WORLD_TILES } from '../src/turfMap';
import { PlayFootstep, type FootstepInst } from '../src/worldtiledefs';
import { TheWorld } from '../src/TheWorld';

function walker(map: TurfMap, x: number, z: number, oncreep = false) {
  const inst = new PrefabInstance('walker', new SpriteState({ name: 'idle' }));
  TheWorld.BindMap(map);
  inst.BindWorld({ groundCreep: { OnCreep: () => oncreep } });
  inst.setPosition(x, 0, z);
  const played: [string, number | null | undefined][] = [];
  inst.AddSoundEmitter().PlaySound = (path, _name, volume) => void played.push([path, volume]);
  return { inst, played };
}

it("plays the tile's walk or run sound, sized by the inst's tags", () => {
  const map = new TurfMap(96, [], WORLD_TILES.GRASS);
  const { inst, played } = walker(map, 1, 1);

  PlayFootstep(inst);
  inst.addTag('smallcreature');
  const running: FootstepInst = {
    ...inst,
    hasTag: tag => inst.hasTag(tag),
    GetCurrentPlatform: () => inst.GetCurrentPlatform(),
    GetCurrentTileType: () => inst.GetCurrentTileType(),
    getPosition: () => inst.getPosition(),
    SoundEmitter: inst.SoundEmitter,
    sg: { hasStateTag: tag => tag === 'running' },
  };
  PlayFootstep(running, 0.5);

  expect(played).toEqual([
    ['dontstarve/movement/walk_grass', 1],
    ['dontstarve/movement/run_grass_small', 0.5],
  ]);
});

it('takes the higher tile beside a non-land one the inst stands near the edge of, and the web over the tile', () => {
  // Impassable everywhere but the cell east of the origin, which is grass.
  const map = new TurfMap(96, [{ col: 1, row: 0, tileId: WORLD_TILES.GRASS }], WORLD_TILES.IMPASSABLE);
  const nearEdge = walker(map, TILE_SIZE * 0.9, TILE_SIZE * 0.5);
  expect(nearEdge.inst.GetCurrentTileType()[0]).toBe(WORLD_TILES.GRASS);
  expect(walker(map, TILE_SIZE * 0.5, TILE_SIZE * 0.5).inst.GetCurrentTileType()[0]).toBe(WORLD_TILES.IMPASSABLE);

  const web = walker(new TurfMap(96, [], WORLD_TILES.GRASS), 1, 1, true);
  PlayFootstep(web.inst);
  web.inst.addTag('gelblobbed');
  PlayFootstep(web.inst);
  expect(web.played.map(([path]) => path)).toEqual(['dontstarve/movement/run_web', 'dontstarve/movement/walk_goop']);
});
