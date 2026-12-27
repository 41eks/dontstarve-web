import { expect, it } from 'vitest';
import { FACING, fourFacingFromRotation, travelFacingFromRotation } from '../src/facing';

it('shows an eight-faced walker on the side a four-faced one shows', () => {
  for (const heading of [0, 45, 135, 270]) {
    for (const angle of [0, 90, 180, 270]) {
      expect(travelFacingFromRotation(angle - heading, heading)).toBe(fourFacingFromRotation(angle - heading, heading));
    }
  }
  expect(travelFacingFromRotation(45, 0)).toBe(FACING.DOWNRIGHT);
  expect(travelFacingFromRotation(225, 0)).toBe(FACING.UPLEFT);
});
