/**
 * Constructor signatures of boat.lua's components that hold no saved state: reticule (the steering reticule) and
 * boattrail (the wake fx).
 * None of their behaviour is ported.
 */
export class Reticule {
  targetfn?: () => unknown;
  ispassableatallpoints = false;
  constructor(_inst: object) {}
}

export class BoatTrail {
  constructor(_inst: object) {}
}
