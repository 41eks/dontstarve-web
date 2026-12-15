import { expect, it } from 'vitest';
import { Transform } from '../../prefab/src/transform';
import { LootFling } from '../src/inventoryphysics';

const transform = (x = 0, z = 0) => {
  const result = new Transform();
  result.setPosition(x, 0, z);
  return result;
};

const LAUNCH = { angle: -Math.PI, height: 0, speed: { min: 1, range: 0 }, ySpeed: { min: 8, range: 0 } };

it('flies from the entity transform, which a teleport moves mid-flight', () => {
  const entityTransform = transform(10, 20);
  const fling = new LootFling(entityTransform, { ...LAUNCH, angle: -Math.PI / 2 }, 3);
  expect(fling.velocity.x).toBeCloseTo(0);
  expect(fling.velocity.z).toBeCloseTo(-3);
  expect(fling.velocity.y).toBeCloseTo(24);
  fling.update(0.1);
  expect(fling.height).toBeGreaterThan(0);
  expect(fling.position.z).toBeCloseTo(19.7);
  expect(fling.position.y).toBe(0);
  // A teleport changes the integration origin; no private trajectory position
  // can overwrite the entity on the next step.
  entityTransform.setPosition(50, 0, 60);
  fling.update(0.1);
  expect(entityTransform.position.x).toBeCloseTo(50);
  expect(entityTransform.position.z).toBeCloseTo(59.7);
});

it('returns to the ground, rebounds and settles independently of frame subdivision', () => {
  const fine = new LootFling(transform(), LAUNCH, 3);
  const coarse = new LootFling(transform(), LAUNCH, 3);
  for (let i = 0; i < 300; i++) {
    fine.update(1 / 60);
    expect(fine.height).toBeGreaterThanOrEqual(0);
    expect(fine.position.y).toBe(0);
  }
  coarse.update(5);
  expect(fine.settled).toBe(true);
  expect(coarse.settled).toBe(true);
  expect(fine.position.x).toBeCloseTo(coarse.position.x);
  expect(fine.position.z).toBeCloseTo(coarse.position.z);
  expect(fine.height).toBe(0);
  expect(fine.velocity.length()).toBe(0);
  const landing = fine.position.clone();
  fine.update(100);
  expect(fine.position).toEqual(landing);

  const bouncing = new LootFling(transform(), LAUNCH, 3);
  bouncing.update(0.54); // first impact at 2 * 24 / 90 seconds
  expect(bouncing.height).toBeGreaterThan(0);
  expect(bouncing.velocity.y).toBeGreaterThan(0);
});
