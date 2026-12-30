import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { testPlayer } from '../../../tests/fixtures/testPlayer';
import {
  FindClosestPlayer,
  FindClosestPlayerInRange,
  FindPlayersInRange,
  IsAnyPlayerInRange,
  IsAnyPlayerInRangeSq,
} from '../src/simutil';

it('finds the visible players of the world nearest first, strictly in range and by whether they live', () => {
  const origin = new Vector3();
  expect(FindClosestPlayer(origin)).toBeUndefined();
  const far = testPlayer({ position: new Vector3(500, 0, 0) });
  const ghost = testPlayer({ position: new Vector3(3, 0, 0), tags: ['playerghost'] });
  const near = testPlayer({ position: new Vector3(4, 0, 0) });

  expect(FindPlayersInRange(origin, 10)).toEqual([ghost, near]);
  expect(FindPlayersInRange(origin, 10, true)).toEqual([near]);
  expect(FindPlayersInRange(origin, 10, false)).toEqual([ghost]);
  expect(IsAnyPlayerInRange(origin, 4, true)).toBe(false); // The range is exclusive.
  expect(IsAnyPlayerInRangeSq(origin, 16.1, true)).toBe(true);

  near.Hide();
  expect(FindClosestPlayerInRange(origin, 10, true)).toBeUndefined();
  expect(FindClosestPlayer(origin, true)).toBe(far);
  ghost.remove();
  expect(FindClosestPlayer(origin)).toBe(far);
});
