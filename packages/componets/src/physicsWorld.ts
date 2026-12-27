import * as CANNON from 'cannon-es';

/** What a moving body's motor reads from its entity's Transform. */
export interface BodyTransform {
  /** Transform:GetRotation in degrees, the heading a Physics:SetMotorVel motor drives along. */
  readonly rotation: number;
  /** Transform:GetScale, which multiplies the motor's velocity in the entity's frame. */
  readonly scale: { readonly x: number; readonly y: number; readonly z: number };
}

/**
 * TheWorld as the `other` of a collision with its limits. The limits have no Cannon body: `nearest` returns the closest
 * point of the shore within `radius` of a point on the water, all in world units.
 */
export class WorldLimits {
  readonly nearest: (x: number, z: number, radius: number) => { readonly x: number; readonly z: number } | undefined;

  constructor(nearest: WorldLimits['nearest']) {
    this.nearest = nearest;
  }
}

/** Cannon types its World fields as the dense implementation. Adapt its native sparse
 * matrix to that numeric interface; contact history remains keyed by stable body IDs
 * when tile sleep/wake changes Cannon's body indices. */
class ContactMatrix extends CANNON.ArrayCollisionMatrix {
  private readonly contacts = new CANNON.ObjectCollisionMatrix();
  override get(first: CANNON.Body, second: CANNON.Body): number {
    return this.contacts.get(first, second) ? 1 : 0;
  }
  override set(first: CANNON.Body, second: CANNON.Body, value: boolean): void {
    this.contacts.set(first, second, value);
  }
  override reset(): void {
    this.contacts.reset();
  }
  override setNumObjects(_count: number): void {
    /* Sparse storage follows contacts, not registered body count. */
  }
}

/** Dispatched by `PhysicsWorld` at the start of each substep. Cannon's own `preStep` comes after its contact solver. */
export const BEFORE_SOLVE = 'beforeSolve';
const beforeSolveEvent = { type: BEFORE_SOLVE };

/**
 * Cannon's world with a step event before its contact solver and contact history kept by body ID. It holds the
 * bodies that take part in the simulation now; an entity's binding adds its body while the entity is awake (or keeps
 * physics on sleep) and takes it away otherwise, so a sleeping entity has no body here.
 */
export class PhysicsWorld extends CANNON.World {
  private disposed = false;
  /** TheWorld's LAND_OCEAN_LIMITS, which stop a moving cylinder (a boat); a walker's locomotor keeps itself ashore. */
  limits?: WorldLimits;

  constructor(options: ConstructorParameters<typeof CANNON.World>[0] = {}) {
    super(options);
    this.broadphase = new CANNON.SAPBroadphase(this);
    this.collisionMatrix = new ContactMatrix();
    this.collisionMatrixPrevious = new ContactMatrix();
  }

  /** Velocities written on `BEFORE_SOLVE` are what this substep's contacts then stop or deflect. */
  override internalStep(dt: number): void {
    // conventions-allow model-events: a step event of the Cannon world, like its preStep; no game event or three.js object.
    this.dispatchEvent(beforeSolveEvent);
    super.internalStep(dt);
  }

  override addBody(body: CANNON.Body): void {
    if (this.disposed) {
      throw new Error('Physics world is disposed');
    }
    if (body.world === this) {
      return;
    }
    body.aabbNeedsUpdate = true;
    super.addBody(body);
    this.broadphase.dirty = true;
  }

  override removeBody(body: CANNON.Body): void {
    if (body.world !== this) {
      return;
    }
    super.removeBody(body);
    this.broadphase.dirty = true;
  }

  /** Static-body owners call after a teleport or relocation, before the next collision/query. */
  syncBody(body: CANNON.Body): void {
    body.aabbNeedsUpdate = true;
    this.broadphase.dirty = true;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    for (const body of [...this.bodies]) {
      this.removeBody(body);
    }
  }
}
