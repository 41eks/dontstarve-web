import { setAllPlayers } from '../../../tests/fixtures/mockAllPlayers';
import { Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { dstUnitsToWorld } from '../../animation/src/units';
import { Hounded, WORM_SPAWN, type HoundedWorld } from '../src/hounded';
import { mockSpawnPrefab } from '../../../tests/fixtures/mockSpawnPrefab';

afterEach(() => vi.restoreAllMocks());

function setup(options: Partial<HoundedWorld> = {}, ageInDays = 100) {
  const FadeIn = vi.fn();
  const FacePoint = vi.fn();
  const spawnPrefab = vi.fn(() => ({ FacePoint, components: { spawnfader: { FadeIn } } }) as never);
  mockSpawnPrefab(spawnPrefab);
  setAllPlayers({ components: { age: { GetAgeInDays: () => ageInDays } } });
  const hounded = new Hounded({
    has_ocean: true,
    getSeason: () => 'autumn',
    isAboveGroundAtPoint: () => true,
    isPointNearHole: () => false,
    ...options,
  });
  return { hounded, spawnPrefab, FadeIn, FacePoint };
}

it('summons a hound 30 units away, a seasonal one half of the time for old players, facing the point and fading in', () => {
  const pt = new Vector3(10, 0, -4);
  const random = vi.spyOn(Math, 'random').mockReturnValue(0.49);
  for (const [season, prefab] of [
    ['winter', 'icehound'],
    ['spring', 'icehound'],
    ['summer', 'firehound'],
    ['autumn', 'firehound'],
  ] as const) {
    const { hounded, spawnPrefab, FadeIn, FacePoint } = setup({ getSeason: () => season });
    expect(hounded.SummonSpawn(pt)).toBeDefined();
    const [spawned, at] = spawnPrefab.mock.calls[0] as unknown as [string, Vector3];
    expect(spawned).toBe(prefab);
    expect(at.distanceTo(pt)).toBeCloseTo(dstUnitsToWorld(30));
    expect(FacePoint).toHaveBeenCalledWith(pt);
    expect(FadeIn).toHaveBeenCalledOnce();
  }
  // Summer raises the chance to .75; a new player's is 0.
  random.mockReturnValue(0.7);
  const summer = setup({ getSeason: () => 'summer' });
  summer.hounded.SummonSpawn(pt);
  expect(summer.spawnPrefab).toHaveBeenCalledWith('firehound', expect.anything());
  random.mockReturnValue(0);
  const young = setup({}, 0);
  young.hounded.SummonSpawn(pt);
  expect(young.spawnPrefab).toHaveBeenCalledWith('hound', expect.anything());
});

it('summons nothing beside a hole or for a prefab that is not ported', () => {
  const pt = new Vector3();
  const hole = setup({ isPointNearHole: () => true });
  expect(hole.hounded.SummonSpawn(pt)).toBeUndefined();
  expect(hole.spawnPrefab).not.toHaveBeenCalled();
  const cave = setup({ has_ocean: false });
  const spawnPrefab = vi.fn(() => undefined);
  mockSpawnPrefab(spawnPrefab);
  cave.hounded.SetSpawnData(WORM_SPAWN);
  expect(cave.hounded.SummonSpawn(pt)).toBeUndefined();
  expect(spawnPrefab).toHaveBeenCalledWith('worm', expect.anything());
});
