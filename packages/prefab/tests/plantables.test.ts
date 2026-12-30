import { mockSpawnPrefab } from '../../../tests/fixtures/mockSpawnPrefab';
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import { testItem } from '../../../tests/fixtures/testInventory';
import type { DeployMap, Deployer } from '../../componets/src/deployable';
import { configurePlantableEntity } from '../src/plantables';

/** A map that plants anywhere, spawning a plant with pickable; and a deployer with a SoundEmitter. */
function world() {
  const OnTransplant = vi.fn();
  const SpawnPrefab = vi.fn(() => ({ components: { pickable: { OnTransplant } }, PushEvent: vi.fn() }));
  mockSpawnPrefab(SpawnPrefab);
  const map = { canDeployPlant: () => true, itemPlanted: vi.fn() } as unknown as DeployMap;
  const PlaySound = vi.fn();
  const deployer: Deployer = { position: new THREE.Vector3(), SoundEmitter: { PlaySound }, PushEvent: vi.fn() };
  return { map, deployer, SpawnPrefab, OnTransplant, PlaySound };
}

it('plants one dug_sapling_moon off a stack: plant spawned and transplanted, the planting sound on the deployer', () => {
  const item = testItem({ itemId: 'dug_sapling_moon', count: 3 });
  configurePlantableEntity(item);
  // plantables.lua fn: deployedplant, LARGE_FUEL, the dug_sapling inspect name and DEPLOYSPACING.MEDIUM.
  expect(item.hasTag('deployedplant')).toBe(true);
  expect(item.components.fuel?.fuelvalue).toBe(180);
  expect(item.components.inspectable?.nameoverride).toBe('dug_sapling');
  expect(item.components.deployable).toMatchObject({
    mode: 'PLANT',
    spacing: dstUnitsToWorld(1),
    placer: { bank: 'sapling_moon', build: 'sapling_moon', animation: 'idle' },
  });

  const { map, deployer, SpawnPrefab, OnTransplant, PlaySound } = world();
  const point = new THREE.Vector3(4, 0, 2);
  expect(item.components.deployable!.Deploy(point, deployer, map)).toBe(true);
  expect(SpawnPrefab).toHaveBeenCalledWith('sapling_moon', point);
  expect(OnTransplant).toHaveBeenCalledOnce();
  expect(PlaySound).toHaveBeenCalledWith('dontstarve/common/plant');
  // stackable:Get():Remove() takes one; the rest of the stack stays.
  expect(item.components.stackable.stacksize).toBe(2);
  expect(item.isRemoved).toBe(false);
});

it('plants the last dug_berrybush at default spacing, removing it, and keeps it when the plant cannot spawn', () => {
  const item = testItem({ itemId: 'dug_berrybush', count: 1 });
  configurePlantableEntity(item);
  expect(item.components.deployable!.spacing).toBe(dstUnitsToWorld(2));
  expect(item.components.inspectable?.nameoverride).toBe('dug_berrybush');

  const failed = world();
  failed.SpawnPrefab.mockReturnValueOnce(undefined as never);
  expect(item.components.deployable!.Deploy(new THREE.Vector3(), failed.deployer, failed.map)).toBe(false);
  expect([item.isRemoved, failed.PlaySound.mock.calls.length]).toEqual([false, 0]);

  const { map, deployer } = world();
  expect(item.components.deployable!.Deploy(new THREE.Vector3(), deployer, map)).toBe(true);
  expect(item.isRemoved).toBe(true);
});
