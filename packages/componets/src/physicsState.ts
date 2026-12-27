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

type Point = { readonly x: number; readonly y: number; readonly z: number };
/**
 * Where a collision callback's two bodies touch, in world units: A is the callback's own body, B is `other`, and the
 * unit normal on B points towards A.
 */
export interface CollisionContact {
  readonly world_position_on_a: Point;
  readonly world_position_on_b: Point;
  readonly world_normal_on_b: Point;
}
type CollisionCallback = (other: unknown, contact: CollisionContact) => void;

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
  /** Physics:SetDontRemoveOnSleep: the body keeps colliding while its entity is asleep. */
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
  private collisionCallback?: CollisionCallback;
  /**
   * Physics:SetMotorVel's (forward, up, right) velocity in world units, in the entity's own frame. Per-step engine state
   * read by the binding and by hosts that move themselves, so not a signal.
   */
  private readonly motor: [x: number, y: number, z: number] = [0, 0, 0];
  private motorOverride?: [x: number, y: number, z: number];
  /** The bound body's velocity; without a body the entity has none. */
  private bodyVelocity?: () => { readonly x: number; readonly y: number; readonly z: number };
  private stopPending = false;
  /** Moves the bound moving body by an offset, in world units. */
  private shiftBody?: (x: number, y: number, z: number) => void;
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
    // boatphysics.lua sets its mass every frame; an unchanged declaration must not reshape the body.
    if (this.state.value?.mass !== mass) {
      this.write({ mass });
    }
  }
  SetFriction(friction: number): void {
    this.write({ friction });
  }
  SetRestitution(restitution: number): void {
    this.write({ restitution });
  }
  /** Physics:SetCollisionCallback(fn); nil clears it. */
  SetCollisionCallback(callback: CollisionCallback | undefined): void {
    this.collisionCallback = callback;
  }
  HasCollisionCallback(): boolean {
    return this.collisionCallback !== undefined;
  }
  OnCollide(other: unknown, contact: CollisionContact): void {
    this.collisionCallback?.(other, contact);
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
  /** Physics:GetCollisionMask: the mask's bits, 0 without physics. */
  GetCollisionMask(): number {
    return this.state.value?.mask ?? 0;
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
   * A platform carried the entity, whose transform it has already moved by this offset. A moving body is shifted as
   * much, which keeps the step it has taken since its entity last followed it; any other body is teleported.
   */
  Carry(x: number, y: number, z: number): void {
    if (this.shiftBody) {
      this.shiftBody(x, y, z);
    } else {
      this.Teleport();
    }
  }
  /** The binding's moving body, which Carry shifts; undefined when the body goes or is static. */
  setBodyShift(shift: ((x: number, y: number, z: number) => void) | undefined): void {
    this.shiftBody = shift;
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
  /**
   * Physics:SetMotorVelOverride(x, y, z): a velocity in the entity's frame that drives the body in place of the motor
   * until ClearMotorVelOverride. SetMotorVel and Stop change the motor underneath and leave the override.
   */
  SetMotorVelOverride(x: number, y = 0, z = 0): void {
    this.motorOverride = [x, y, z];
  }
  /** Physics:ClearMotorVelOverride: the motor drives the body again. */
  ClearMotorVelOverride(): void {
    this.motorOverride = undefined;
  }
  /** An override holds the body at its velocity even when that is zero. */
  get hasMotorVelOverride(): boolean {
    return this.motorOverride !== undefined;
  }
  /** The binding's read of the velocity that drives the body: the override, else the motor. */
  drivingMotorVel(): readonly [x: number, y: number, z: number] {
    return this.motorOverride ?? this.motor;
  }
  /** Physics:GetMotorVel. */
  GetMotorVel(): readonly [x: number, y: number, z: number] {
    return this.motor;
  }
  /** Physics:GetMotorSpeed: the forward motor speed, negative while it backs away. */
  GetMotorSpeed(): number {
    return this.GetMotorVel()[0];
  }
  /** Physics:GetVelocity: the body's velocity in world units, zero without a body. */
  GetVelocity(): readonly [x: number, y: number, z: number] {
    const velocity = this.bodyVelocity?.();
    return velocity ? [velocity.x, velocity.y, velocity.z] : [0, 0, 0];
  }
  /** The binding's body, which GetVelocity reads; undefined when the body goes. */
  setBodyVelocity(velocity: (() => { readonly x: number; readonly y: number; readonly z: number }) | undefined): void {
    this.bodyVelocity = velocity;
  }
  /** The binding's read of a pending Stop, which it consumes. */
  takeStop(): boolean {
    const pending = this.stopPending;
    this.stopPending = false;
    return pending;
  }
}
