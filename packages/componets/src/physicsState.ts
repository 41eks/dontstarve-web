import { LazySignal, type ReadonlySignal } from '../../signals/src';

/** constants.lua COLLISION. Groups and masks are recorded as declared; `PhysicsBinding` reads only the bits it documents. */
export const COLLISION = {
  GROUND: 32,
  BOAT_LIMITS: 64,
  LAND_OCEAN_LIMITS: 128,
  LIMITS: 128 + 64,
  WORLD: 128 + 64 + 32,
  ITEMS: 256,
  OBSTACLES: 512,
  CHARACTERS: 1024,
  FLYERS: 2048,
  SANITY: 4096,
  SMALLOBSTACLES: 8192,
  GIANTS: 16384,
} as const;

/** inst.Physics as data. Sizes are in DST units; the binding scales them to the world. */
export interface PhysicsJson {
  /** Physics:SetCapsule(rad, height). */
  readonly capsule: { readonly radius: number; readonly height: number; readonly cylinder?: true };
  /** Physics:SetTriangleMesh: flat x, y, z triangles relative to the ground origin, in place of the capsule. Static bodies only. */
  readonly triangleMesh?: readonly number[];
  /** Physics:SetMass; 0 is static. */
  readonly mass: number;
  /** Physics:SetFriction; undefined keeps the world's default contact. */
  readonly friction?: number;
  /** Physics:SetRestitution; undefined keeps the default contact. */
  readonly restitution?: number;
  /** Physics:SetDamping: horizontal velocity decay per second of a moving body. */
  readonly damping: number;
  readonly group: number;
  /** Physics:SetCollisionMask / ClearCollisionMask (0). */
  readonly mask: number;
  /** Physics:SetActive. */
  readonly active: boolean;
  /** Physics:SetDontRemoveOnSleep: the body keeps colliding while its tile is not ticking. */
  readonly dontRemoveOnSleep: boolean;
}

const DEFAULTS: PhysicsJson = {
  capsule: { radius: 0, height: 0 },
  mass: 0,
  damping: 0,
  group: 0,
  mask: 0,
  active: true,
  dontRemoveOnSleep: false,
};

/**
 * inst.Physics: the entity only declares its collider here. A `PhysicsBinding` subscribes to `json` and keeps
 * the Cannon body; `json` is undefined until the first Make*Physics, as `inst.Physics` is nil in Lua. Neither value
 * holds a signal until a binding subscribes or the first declaration, so an entity without a collider has none.
 */
export class PhysicsState {
  private readonly state = new LazySignal<PhysicsJson | undefined>(undefined);
  private readonly teleports = new LazySignal(0);
  private collisionCallback?: (other: unknown) => void;
  /**
   * Physics:SetMotorVel's (forward, up, right) velocity in world units, in the entity's own frame. Per-step engine state
   * read by the binding and by hosts that move themselves, so not a signal.
   */
  private readonly motor: [x: number, y: number, z: number] = [0, 0, 0];
  private stopPending = false;
  get json(): ReadonlySignal<PhysicsJson | undefined> {
    return this.state;
  }
  /** Counts Physics:Teleport calls; the position itself is the entity's transform, not a signal. */
  get moved(): ReadonlySignal<number> {
    return this.teleports;
  }

  private write(change: Partial<PhysicsJson>): void {
    this.state.set({ ...(this.state.value ?? DEFAULTS), ...change });
  }

  SetCapsule(radius: number, height = 2): void {
    this.write({ capsule: { radius, height } });
  }
  /** Physics:SetSphere(rad): only its radius is read, as the arrive distance of an action at the entity. */
  SetSphere(radius: number): void {
    this.write({ capsule: { radius, height: 0 } });
  }
  /** Physics:SetCylinder(rad, height): as wide at the ground as anywhere, unlike a capsule. */
  SetCylinder(radius: number, height: number): void {
    this.write({ capsule: { radius, height, cylinder: true } });
  }
  SetTriangleMesh(triangleMesh: readonly number[]): void {
    this.write({ triangleMesh });
  }
  SetMass(mass: number): void {
    this.write({ mass });
  }
  SetFriction(friction: number): void {
    this.write({ friction });
  }
  SetRestitution(restitution: number): void {
    this.write({ restitution });
  }
  SetCollisionCallback(callback: (other: unknown) => void): void {
    this.collisionCallback = callback;
  }
  OnCollide(other: unknown): void {
    this.collisionCallback?.(other);
  }
  SetDamping(damping: number): void {
    this.write({ damping });
  }
  SetCollisionGroup(group: number): void {
    this.write({ group });
  }
  SetCollisionMask(...groups: number[]): void {
    this.write({ mask: groups.reduce((mask, group) => mask | group, 0) });
  }
  /** Physics:CollidesWith adds collision bits without replacing the current mask. */
  CollidesWith(group: number): void {
    this.write({ mask: (this.state.value?.mask ?? 0) | group });
  }
  ClearCollidesWith(group: number): void {
    this.write({ mask: (this.state.value?.mask ?? 0) & ~group });
  }
  ClearCollisionMask(): void {
    this.write({ mask: 0 });
  }
  SetActive(active: boolean): void {
    if (this.state.value?.active !== active) {
      this.write({ active });
    }
  }
  IsActive(): boolean {
    return this.state.value?.active ?? false;
  }
  SetDontRemoveOnSleep(dontRemoveOnSleep: boolean): void {
    this.write({ dontRemoveOnSleep });
  }
  GetMass(): number {
    return this.state.value?.mass ?? 0;
  }
  /** Physics:GetRadius, in DST units; undefined without physics. */
  GetRadius(): number | undefined {
    return this.state.value?.capsule.radius;
  }
  /** Physics:Teleport: the caller has already moved the entity's transform; the binding moves the body at once. */
  Teleport(): void {
    this.teleports.set(this.teleports.value + 1);
  }
  /**
   * Physics:SetMotorVel(x, y, z): forward, up and right in the entity's frame, until the motor changes. The binding
   * drives a body forward along the entity's heading before every step; a host without one moves itself by it.
   * A zero motor releases the body, as Stop does.
   */
  SetMotorVel(x: number, y = 0, z = 0): void {
    if (x === 0 && y === 0 && z === 0) {
      this.Stop();
      return;
    }
    this.motor[0] = x;
    this.motor[1] = y;
    this.motor[2] = z;
  }
  /** Physics:Stop: no motor, and a body's horizontal velocity is cleared before the next step. */
  Stop(): void {
    this.motor.fill(0);
    this.stopPending = true;
  }
  /** Physics:GetMotorVel. */
  GetMotorVel(): readonly [x: number, y: number, z: number] {
    return this.motor;
  }
  /** Physics:GetMotorSpeed: the forward motor speed, negative while it backs away. */
  GetMotorSpeed(): number {
    return this.motor[0];
  }
  /** The binding's read of a pending Stop, which it consumes. */
  takeStop(): boolean {
    const pending = this.stopPending;
    this.stopPending = false;
    return pending;
  }
}
