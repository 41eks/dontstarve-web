import { Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { dstUnitsToWorld, TILE_SIZE } from '@dontstarve-web/animation/units';
import { scheduler } from '@dontstarve-web/signals';
import { worldMap } from '../../../tests/fixtures/worldMap';
import { FindRandomPointOnShoreFromOcean } from '../../prefab/src/ocean_util';
import { TheWorld } from '../../prefab/src/TheWorld';
import { WORLD_TILES } from '../../prefab/src/turfMap';
import { Drownable, type DrownableInst } from '../src/drownable';

/** Sea west of x = 0, the void beyond z = 10 tiles there, land east of it. */
function coast() {
  const tile = (x: number, z: number) =>
    x >= 0 ? WORLD_TILES.GRASS : z >= 10 * TILE_SIZE ? WORLD_TILES.IMPASSABLE : WORLD_TILES.OCEAN_ROUGH;
  worldMap({ GetTileAtPoint: (x, _y, z) => tile(x, z), IsVisualGroundAtPoint: x => x >= 0 });
}

function faller(x: number, z = 0) {
  const at = new Vector3(x, 0, z);
  const events: string[] = [];
  const state = { platform: undefined as object | undefined, invincible: false };
  const inst = {
    components: { health: { IsInvincible: () => state.invincible }, inventoryitem: { AddMoisture: vi.fn() } },
    physics: { Teleport: vi.fn() },
    getPosition: () => at,
    setPosition: (...to: [number, number, number]) => void at.set(...to),
    hasTag: () => false,
    GetCurrentPlatform: () => state.platform,
    DoTaskInTime: (time: number, fn: () => void) => scheduler.schedule(time, fn),
    PushEvent: (event: string) => void events.push(event),
  } satisfies DrownableInst;
  return { inst, at, events, state, drownable: new Drownable(inst) };
}

describe('drownable', () => {
  it('falls into the sea or the void, once it is set up', () => {
    coast();
    const wet = faller(-50);
    expect(wet.drownable.CheckDrownable()).toBe(false);
    scheduler.advance(1 / 30);
    expect(wet.drownable.CheckDrownable()).toBe(true);
    const lost = faller(-50, 11 * TILE_SIZE);
    const dry = faller(50);
    scheduler.advance(1 / 30);
    expect(lost.drownable.CheckDrownable()).toBe(true);
    expect(dry.drownable.CheckDrownable()).toBe(false);
    expect([wet.events, lost.events, dry.events]).toEqual([['onsink'], ['onfallinvoid'], []]);
  });

  it('is safe on a platform, out of the map and while invincible', () => {
    coast();
    const { drownable, state, at } = faller(-50);
    scheduler.advance(1 / 30);
    state.platform = {};
    expect(drownable.GetFallingReason()).toBeUndefined();
    state.platform = undefined;
    state.invincible = true;
    expect(drownable.GetFallingReason()).toBeUndefined();
    state.invincible = false;
    expect(drownable.GetFallingReason()).toBe('ocean');
    at.x = -10000;
    expect(drownable.GetFallingReason()).toBeUndefined();
  });

  it('is washed to the shore it is given 4 s later, and wet for it', () => {
    coast();
    const { drownable, inst, at, events } = faller(-50);
    const shore = new Vector3(60, 0, 0);
    drownable.OnFallInOcean(shore);
    drownable.WashAshore();
    // drownable.lua 121-129: 2 to 7.5 units away.
    expect(at.distanceTo(shore)).toBeGreaterThanOrEqual(dstUnitsToWorld(2) - 1e-6);
    expect(at.distanceTo(shore)).toBeLessThanOrEqual(dstUnitsToWorld(7.5) + 1e-6);
    expect(inst.physics.Teleport).toHaveBeenCalledOnce();
    scheduler.advance(3.9);
    expect(events).toEqual([]);
    scheduler.advance(0.2);
    expect(events).toEqual(['on_washed_ashore']);
    drownable.TakeDrowningDamage();
    expect(inst.components.inventoryitem.AddMoisture).toHaveBeenCalledWith(100);
  });
});

describe('FindRandomPointOnShoreFromOcean', () => {
  const node = (x: number, z: number, type = 0) => ({ x, z, type });

  it('finds the first land on the way to a room, and only in that room', () => {
    coast();
    // The land is all the third node's: the way to the blank one is not tried, and the second's ends in another room.
    TheWorld.BindTopology({
      nodes: [node(40, 0, 1), node(60, 0), node(200, 0)],
      GetNodeIdAtPoint: ({ x }) => (x >= 0 ? 3 : 0),
    });
    const x = -5 * TILE_SIZE;
    const shore = FindRandomPointOnShoreFromOcean(x, 0, 1)!;
    expect(TheWorld.Map.IsLandTileAtPoint(shore.x, 0, shore.z)).toBe(true);
    expect(shore.x).toBe(TILE_SIZE / 2);
  });

  it('takes a spawn point without any shore, and nothing without those', () => {
    coast();
    expect(FindRandomPointOnShoreFromOcean(-50, 0, 0)).toBeUndefined();
    TheWorld.AddComponent('playerspawner', { GetAnySpawnPoint: () => [7, 0, 8] });
    expect(FindRandomPointOnShoreFromOcean(-50, 0, 0)).toEqual(new Vector3(7, 0, 8));
  });
});
