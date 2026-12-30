import { Vector3 } from 'three';

/** The position members of an entity made by hand for a component that reads them, at the origin. */
export const nowhere = {
  getPosition: () => new Vector3(),
  GetDistanceSqToInst: () => 0,
};
