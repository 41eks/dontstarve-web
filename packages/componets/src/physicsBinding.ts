import * as CANNON from 'cannon-es';
import { createEffect, createRenderEffect, watchSignal, type ReadonlySignal } from '../../signals/src';
import { WORLD_SCALE } from '../../prefab/src/tile';
import { BEFORE_SOLVE, PhysicsWorld, type BodyTransform } from './physicsWorld';
import { COLLISION, type CollisionContact, type PhysicsJson, type PhysicsState } from './physicsState';

/** Cannon collision group of the world's ground body; declared bodies use their source collision group. */
export const GROUND_COLLISION_GROUP = 2;

/** Keeps one entity's Cannon body in step with its declared `PhysicsState`. */
export interface PhysicsBinding {
  /**
   * The entity's body while it takes part in the simulation. Its identity survives shape, mass and mask changes; each
   * time the body enters the world again (on wake, on SetActive(true)) it is a new body placed at the entity.
   */
  readonly body: CANNON.Body | undefined;
  /** Permanent removal: the body leaves the world and the subscriptions end. */
  dispose(): void;
}

/** MakeCharacterPhysics(inst, mass, .5): SetCapsule(.5, 1), so its highest sphere is centred 1.5 above the ground. */
const CHARACTER_RADIUS = 0.5;
const CHARACTER_TOP = 1.5;

/**
 * How far from its centre a static capsule stops a character. The engine's SetCapsule centres the shape at
 * radius + height / 2, so it rests on the ground and its lower sphere is centred `radius` up. A sphere centred above
 * the character's highest one is met below its widest ring: the centres are then radius + CHARACTER_RADIUS apart, and
 * radius - CHARACTER_TOP of that is vertical. Moving bodies here are circles on the ground, so the static shape takes
 * this radius. Taller movers (giants) would be stopped slightly further out in the source.
 */
function groundRadius({ radius, cylinder }: PhysicsJson['capsule']): number {
  return cylinder || radius <= CHARACTER_TOP
    ? radius
    : Math.sqrt((radius + CHARACTER_RADIUS) ** 2 - (radius - CHARACTER_TOP) ** 2) - CHARACTER_RADIUS;
}

/**
 * The declared capsule as Cannon shapes. A static capsule stands on its ground origin with end caps that let
 * planners read the footprint; a moving one is a circle on the ground plane, so it is one sphere. A static triangle
 * mesh stands on the same origin, and its faces block spheres from either side.
 */
function shapeBody(body: CANNON.Body, { capsule, mass, triangleMesh }: PhysicsJson): void {
  while (body.shapes.length) {
    body.removeShape(body.shapes[0]);
  }
  if (triangleMesh && mass === 0) {
    const vertices = triangleMesh.map(coordinate => coordinate * WORLD_SCALE);
    body.addShape(
      new CANNON.Trimesh(
        vertices,
        Array.from({ length: vertices.length / 3 }, (_, index) => index),
      ),
    );
    return;
  }
  // A moving cylinder is the same sphere with its middle at half the cylinder's height, held at that height, so that it
  // meets what stands on the ground sideways and as wide as it is.
  body.linearFactor.set(1, mass > 0 && capsule.cylinder ? 0 : 1, 1);
  if (mass > 0) {
    body.addShape(new CANNON.Sphere(capsule.radius * WORLD_SCALE));
    return;
  }
  const radius = groundRadius(capsule) * WORLD_SCALE;
  const length = capsule.height * WORLD_SCALE;
  body.addShape(new CANNON.Cylinder(radius, radius, length, 8));
  body.addShape(new CANNON.Sphere(radius), new CANNON.Vec3(0, -length / 2, 0));
  body.addShape(new CANNON.Sphere(radius), new CANNON.Vec3(0, length / 2, 0));
}

/** One material per declared friction and restitution pair, shared by bodies in the same world. */
const physicsMaterials = new WeakMap<CANNON.World, Map<string, CANNON.Material>>();
function physicsMaterial(world: CANNON.World, friction?: number, restitution?: number): CANNON.Material {
  let materials = physicsMaterials.get(world);
  if (!materials) {
    physicsMaterials.set(world, (materials = new Map()));
  }
  const key = `${friction}:${restitution}`;
  let material = materials.get(key);
  if (!material) {
    materials.set(key, (material = new CANNON.Material({ friction, restitution })));
  }
  return material;
}
function contactRegisteredMaterials(world: CANNON.World, material: CANNON.Material): void {
  const others = new Set([
    world.defaultMaterial,
    ...world.bodies.map(body => body.material).filter((other): other is CANNON.Material => other !== null),
  ]);
  for (const other of others) {
    if (!world.getContactMaterial(material, other)) {
      world.addContactMaterial(
        new CANNON.ContactMaterial(material, other, {
          friction: material.friction < 0 ? world.defaultContactMaterial.friction : material.friction,
          restitution: Math.max(0, material.restitution, other.restitution),
        }),
      );
    }
  }
}

/** Translate the source ground bit to the host plane's group; all other source groups retain their bits. */
function collisionBits(bits: number): number {
  return (bits & ~COLLISION.GROUND) | (bits & COLLISION.GROUND ? GROUND_COLLISION_GROUP : 0);
}

/** The contact as the callback of `self`, its body A, is given it. */
function collisionContact(contact: CANNON.ContactEquation, self: CANNON.Body): CollisionContact {
  const { bi, bj, ri, rj, ni } = contact;
  const onI = bi.position.vadd(ri);
  const onJ = bj.position.vadd(rj);
  // ni points from bi to bj.
  return bi === self
    ? { world_position_on_a: onI, world_position_on_b: onJ, world_normal_on_b: ni.negate() }
    : { world_position_on_a: onJ, world_position_on_b: onI, world_normal_on_b: ni.clone() };
}

/** The entity each bound body belongs to, which a collision callback is given as Lua's `other`. */
const bodyOwners = new WeakMap<CANNON.Body, object>();

/**
 * Subscribes to `physics` and owns the body. The body is in the world while the declaration is active, is a moving
 * body or has a collision mask, and the entity is awake (`status` is `active`) or keeps physics on sleep
 * (SetDontRemoveOnSleep), as the engine removes a sleeping entity's physics. Leaving the world drops the body; entering
 * it builds a new one at the entity's ground origin with no velocity, so a woken entity starts from its Transform. A
 * declaration changing while the body is in the world reshapes it in place; Teleport moves it at once. A static body
 * blocks characters while the mask includes CHARACTERS, which is the `collisionResponse` pathfinders and placement
 * read. A moving body follows Physics:SetMotorVel, written before each step's contacts are solved so that they can
 * stop it (which needs a `PhysicsWorld`), and is damped after the step as Physics:SetDamping; owners without the motor
 * still drive velocity themselves, and the owner follows the body's position, and the height of its underside, each
 * frame. `ground` is the entity's ground origin, read when the body is placed. A collision callback runs on every step
 * two bodies touch, with the other body's `owner`, or undefined for a body no entity owns, such as the ground, and with
 * where they touch. A moving cylinder is also stopped by the world's `limits`, which are its callback's `other` then.
 */
export function bindPhysics(
  world: CANNON.World,
  physics: PhysicsState,
  ground: () => { x: number; y: number; z: number },
  transform?: BodyTransform,
  followPosition?: (x: number, z: number, y: number) => void,
  owner?: object,
  status?: ReadonlySignal<string>,
): PhysicsBinding {
  const cleanups: (() => void)[] = [];
  const json = watchSignal(physics.json, stop => cleanups.push(stop));
  const moved = watchSignal(physics.moved, stop => cleanups.push(stop));
  const entityStatus = status && watchSignal(status, stop => cleanups.push(stop));
  /** Present only while it is in the world. */
  let body: CANNON.Body | undefined;
  /** The declaration the body has, while there is one. */
  let declared: PhysicsJson | undefined;

  /** The body's velocity before this step's contacts were solved. */
  const incoming = new CANNON.Vec3();

  const collide = (event: { body: CANNON.Body; contact: CANNON.ContactEquation; target: CANNON.Body }) =>
    physics.OnCollide(bodyOwners.get(event.body), collisionContact(event.contact, event.target));
  // Cannon only dispatches `collide` when two bodies start touching; the engine calls back for as long as they do.
  const collideWhileTouching = () => {
    if (!body || !physics.HasCollisionCallback()) {
      return;
    }
    const touching = new Map<CANNON.Body, CollisionContact>();
    for (const contact of world.contacts) {
      const { bi, bj } = contact;
      if ((bi === body || bj === body) && world.collisionMatrixPrevious.get(bi, bj)) {
        touching.set(bi === body ? bj : bi, collisionContact(contact, body));
      }
    }
    // The solver has stopped the body against what it touches; the callback reads the velocity it came in with.
    const { velocity } = body;
    physics.setBodyVelocity(() => incoming);
    for (const [other, contact] of touching) {
      physics.OnCollide(bodyOwners.get(other), contact);
    }
    // A callback that removed the entity has taken its body away.
    if (body) {
      physics.setBodyVelocity(() => velocity);
    }
  };
  /** Moves a moving cylinder that has crossed the world's limits back onto the water, and returns where it touched them. */
  const stopAtLimits = (): CollisionContact | undefined => {
    if (
      !body ||
      !declared?.capsule.cylinder ||
      !(declared.mask & COLLISION.LAND_OCEAN_LIMITS) ||
      !(world instanceof PhysicsWorld) ||
      !world.limits
    ) {
      return undefined;
    }
    const { position } = body;
    const radius = declared.capsule.radius * WORLD_SCALE;
    let first: CollisionContact | undefined;
    // Out of one side of a corner it may still cross the other.
    for (let i = 0; i < 2; i++) {
      const point = world.limits.nearest(position.x, position.z, radius);
      const distance = point ? Math.hypot(position.x - point.x, position.z - point.z) : 0;
      if (!point || distance === 0) {
        break;
      }
      const normal = new CANNON.Vec3((position.x - point.x) / distance, 0, (position.z - point.z) / distance);
      first ??= {
        world_position_on_a: position.vsub(normal.scale(radius)),
        world_position_on_b: new CANNON.Vec3(point.x, position.y, point.z),
        world_normal_on_b: normal,
      };
      position.x = point.x + normal.x * radius;
      position.z = point.z + normal.z * radius;
    }
    return first;
  };
  // Physics:SetMotorVel, or a SetMotorVelOverride over it, drives the body along the entity's current heading (forward
  // is cos, -sin; right is sin, cos) and up before each step, times the entity's scale (rocky.lua and fruitfly.lua
  // divide their speeds by it for an accurate one); Physics:Stop clears the horizontal velocity once and leaves the body
  // to collisions, damping and gravity.
  const beforeStep = () => {
    if (!body) {
      return;
    }
    if (physics.takeStop()) {
      body.velocity.x = 0;
      body.velocity.z = 0;
    }
    const [speed, up, right] = physics.drivingMotorVel();
    if ((speed !== 0 || right !== 0 || physics.hasMotorVelOverride) && transform) {
      const forward = speed * transform.scale.x;
      const sideways = right * transform.scale.z;
      const heading = (transform.rotation * Math.PI) / 180;
      body.velocity.x = Math.cos(heading) * forward + Math.sin(heading) * sideways;
      body.velocity.z = Math.cos(heading) * sideways - Math.sin(heading) * forward;
    }
    if (up !== 0) {
      body.velocity.y = up * (transform?.scale.y ?? 1);
    }
    incoming.copy(body.velocity);
  };
  const afterStep = () => {
    if (!body || !declared) {
      return;
    }
    // A running motor sets the velocity before each step, so damping only slows a body moving without one.
    const [speed, , right] = physics.drivingMotorVel();
    if (speed === 0 && right === 0 && !physics.hasMotorVelOverride) {
      const factor = Math.exp(-declared.damping * world.dt);
      body.velocity.x *= factor;
      body.velocity.z *= factor;
    }
    const limit = stopAtLimits();
    followPosition?.(body.position.x, body.position.z, body.position.y - declared.capsule.radius * WORLD_SCALE);
    collideWhileTouching();
    if (limit && world instanceof PhysicsWorld) {
      physics.OnCollide(world.limits, limit);
    }
  };
  /** The body leaves the world and is let go; the next one is built fresh. */
  const drop = () => {
    if (!body) {
      return;
    }
    world.removeBody(body);
    world.removeEventListener(BEFORE_SOLVE, beforeStep);
    world.removeEventListener('postStep', afterStep);
    body.removeEventListener('collide', collide);
    physics.setBodyVelocity(undefined);
    physics.setBodyShift(undefined);
    body = declared = undefined;
  };
  const build = (moving: boolean) => {
    const next = new CANNON.Body({ linearDamping: 0, type: moving ? CANNON.Body.DYNAMIC : CANNON.Body.STATIC });
    next.addEventListener('collide', collide);
    const { velocity } = next;
    physics.setBodyVelocity(() => velocity);
    if (moving) {
      physics.setBodyShift((x, y, z) => {
        const offset = new CANNON.Vec3(x, y, z);
        for (const point of [next.position, next.previousPosition, next.interpolatedPosition]) {
          point.vadd(offset, point);
        }
        next.aabbNeedsUpdate = true;
      });
    }
    if (owner) {
      bodyOwners.set(next, owner);
    }
    return next;
  };
  const place = () => {
    if (!body || !declared) {
      return;
    }
    const { x, y, z } = ground();
    const { radius, height, cylinder } = declared.capsule;
    const lift = declared.mass > 0 && !cylinder ? radius : height / 2;
    body.position.set(x, y + lift * WORLD_SCALE, z);
    body.previousPosition.copy(body.position);
    body.interpolatedPosition.copy(body.position);
    body.aabbNeedsUpdate = true;
    if (world instanceof PhysicsWorld) {
      world.syncBody(body);
    }
  };
  const apply = (next: PhysicsJson | undefined, awake: boolean) => {
    if (!next || !next.active || (next.mass <= 0 && next.mask === 0) || !(awake || next.dontRemoveOnSleep)) {
      drop();
      return;
    }
    const moving = next.mass > 0;
    const kind = moving ? CANNON.Body.DYNAMIC : CANNON.Body.STATIC;
    // Moving and static bodies are stepped differently, so a body changing kind is built again.
    if (body && body.type !== kind) {
      drop();
    }
    const entering = !body;
    body ??= build(moving);
    const previous = declared;
    declared = next;
    if (
      !previous ||
      previous.capsule !== next.capsule ||
      previous.triangleMesh !== next.triangleMesh ||
      previous.mass !== next.mass
    ) {
      body.type = kind;
      body.mass = next.mass;
      body.fixedRotation = moving;
      shapeBody(body, next);
      body.updateMassProperties();
      if (
        !previous ||
        previous.mass > 0 !== moving ||
        previous.capsule.radius !== next.capsule.radius ||
        (!moving && previous.capsule.height !== next.capsule.height)
      ) {
        place();
      }
    }
    body.material =
      next.friction === undefined && next.restitution === undefined
        ? null
        : physicsMaterial(world, next.friction, next.restitution);
    body.collisionResponse = moving || (next.mask & COLLISION.CHARACTERS) !== 0;
    body.collisionFilterGroup = collisionBits(next.group);
    // A moving cylinder is held at its height, so it needs no ground under it.
    body.collisionFilterMask = collisionBits(
      moving && next.capsule.cylinder ? next.mask & ~COLLISION.GROUND : next.mask,
    );
    if (body.material) {
      contactRegisteredMaterials(world, body.material);
    }
    if (entering) {
      world.addBody(body);
      if (moving) {
        world.addEventListener(BEFORE_SOLVE, beforeStep);
        world.addEventListener('postStep', afterStep);
      }
    }
  };

  createEffect(() => apply(json.get(), !entityStatus || entityStatus.get() === 'active'));
  // Physics:Teleport moves the body before the next step, like the transform write it follows.
  createRenderEffect(() => {
    moved.get();
    place();
  });
  let disposed = false;
  return {
    get body() {
      return body;
    },
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      cleanups.splice(0).forEach(stop => stop());
      drop();
    },
  };
}
