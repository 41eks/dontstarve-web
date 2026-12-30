/**
 * components/aoetargeting.lua: what a spell cast at a point allows of the point. Not ported: the reticule, its targeting
 * and target effects, repeat casts and SetEnabled, as no controller aims a spell yet.
 */
export class AOETargeting {
  alwaysvalid = false;
  allowwater = false;
  allowriding = true;
  /** In world units. */
  deployradius = 0;

  constructor(_inst: object) {}

  SetAlwaysValid(val?: boolean): void {
    this.alwaysvalid = val !== false;
  }

  SetAllowWater(val?: boolean): void {
    this.allowwater = val !== false;
  }

  SetAllowRiding(val?: boolean): void {
    this.allowriding = val !== false;
  }

  SetDeployRadius(radius: number): void {
    this.deployradius = radius;
  }
}
