/**
 * Constructor signatures of boat.lua's components that hold no saved state: healthsyncer (the client's health
 * net var), reticule (the steering reticule), boattrail (the wake fx) and boatdrifter (drifting when nobody steers).
 * None of their behaviour is ported.
 */
export class HealthSyncer {
  max_health = 100;
  constructor(_inst: object) {}
}

export class Reticule {
  targetfn?: () => unknown;
  ispassableatallpoints = false;
  constructor(_inst: object) {}
}

export class BoatTrail {
  constructor(_inst: object) {}
}

export class BoatDrifter {
  constructor(_inst: object) {}
}
