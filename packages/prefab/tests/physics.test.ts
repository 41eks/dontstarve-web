import { worldMap } from '../../../tests/fixtures/worldMap';
import { TheWorld } from '../src/TheWorld';
import { Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import type { LootLaunch } from '../../componets/src/inventoryphysics';
import { Launch2, LaunchAt, TryTeleportToLaunchPos, type LaunchedInst } from '../src/physics';

afterEach(() => {
  vi.restoreAllMocks();
});

function item(position = new Vector3(), world?: LaunchedInst['worldServices']) {
  const launches: LootLaunch[] = [];
  const inst = {
    isRemoved: false,
    inlimbo: false,
    getPosition: () => position.clone(),
    setPosition: (x: number, _y: number, z: number) => position.set(x, 0, z),
    components: { inventoryphysics: { Launch: (launch: LootLaunch) => launches.push(launch) } },
    worldServices: world,
  };
  return { inst, launches, position };
}

it('Launch2 starts the flight at startradius around the launcher along force_angle, and returns the angle', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  const { inst, launches, position } = item();
  const launcher = { getPosition: () => new Vector3(10, 0, 0) };

  const angle = Launch2(inst, launcher, 1, 2, 0.2, 1.5, 4, 90);

  expect(angle).toBeCloseTo(Math.PI / 2);
  expect(position.x).toBeCloseTo(10);
  expect(position.z).toBeCloseTo(dstUnitsToWorld(1.5));
  // speed = basespeed + random() * speedmult; the vertical speed is the one given.
  expect(launches).toHaveLength(1);
  expect(launches[0]!.angle).toBeCloseTo(Math.PI / 2);
  expect(launches[0]).toMatchObject({ height: 0.2, speed: { min: 2, range: 0 }, ySpeed: { min: 4, range: 0 } });
});

it('LaunchAt throws toward the target, and a negative speedmult throws away from it', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5); // no random angle offset
  const toward = item();
  const target = { getPosition: () => new Vector3(0, 0, 5) };
  LaunchAt(toward.inst, toward.inst, target, 1, 1);
  expect(toward.launches[0]!.angle).toBeCloseTo(Math.PI / 2);
  expect(toward.launches[0]).toMatchObject({ height: 1, speed: { min: 2, range: 0 }, ySpeed: { min: 7, range: 0 } });

  const away = item();
  LaunchAt(away.inst, away.inst, target, -1.8, 0.5, undefined, 65);
  expect(away.launches[0]!.angle).toBeCloseTo(-Math.PI / 2);
});

it('does nothing for an inst without an active body, and does not teleport into the cave void', () => {
  const launcher = { getPosition: () => new Vector3(1, 0, 0) };
  const held = item();
  held.inst.inlimbo = true;
  LaunchAt(held.inst, launcher, undefined);
  expect(Launch2({ ...held.inst, components: {} }, launcher, 1, 1, 0.2, 0)).toBe(0);
  expect(held.launches).toHaveLength(0);

  TheWorld.Reset(['cave']);
  worldMap({ IsLandTileAtPoint: () => false });
  const cave = item();
  expect(TryTeleportToLaunchPos(cave.inst, 5, 1, 5)).toBe(false);
  expect(cave.position.x).toBe(0);
  // The flight still starts, from where the body is.
  Launch2(cave.inst, launcher, 1, 0, 0.2, 3);
  expect(cave.position.x).toBe(0);
  expect(cave.launches[0]).toMatchObject({ height: 0 });
});
