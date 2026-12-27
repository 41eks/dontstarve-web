import type { Vector3 } from 'three';

interface Positioned {
  getPosition(): Vector3;
}

/** components/oasis.lua: the oasis boundary and the falloff outside it, in world units. */
export class Oasis {
  radius = 1;

  private readonly inst: Positioned;
  constructor(inst: Positioned) {
    this.inst = inst;
  }

  IsEntityInOasis(ent: Positioned): boolean {
    return ent.getPosition().distanceToSquared(this.inst.getPosition()) < this.radius * this.radius;
  }

  GetProximityLevel(ent: Positioned, range: number): number {
    const distanceSquared = ent.getPosition().distanceToSquared(this.inst.getPosition());
    if (distanceSquared <= this.radius * this.radius) {
      return 1;
    }
    const maxRadius = this.radius + range;
    if (range <= 0 || distanceSquared >= maxRadius * maxRadius) {
      return 0;
    }
    return 1 - (Math.sqrt(distanceSquared) - this.radius) / range;
  }
}
