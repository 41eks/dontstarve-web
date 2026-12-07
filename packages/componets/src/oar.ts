/** The force and maximum speed configured by components/oar.lua's owning prefab. */
export class Oar {
  force: number;
  max_velocity: number;

  constructor(_inst: object, force: number, maxVelocity: number) {
    this.force = force;
    this.max_velocity = maxVelocity;
  }
}
