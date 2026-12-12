import * as CANNON from 'cannon-es';
import { createEffect, createRenderEffect, watchSignal } from '../../signals/src';
import { WORLD_SCALE } from '../../prefab/src/tile';
import { getRegisteredPhysicsBodies, PhysicsWorld, type BodyTransform } from './physicsWorld';
import { COLLISION, type PhysicsJson, type PhysicsState } from './physicsState';

/** Cannon collision group of the world's ground body; declared bodies use their source collision group. */
export const GROUND_COLLISION_GROUP = 2;

/** Keeps one entity's Cannon body in step with its declared `PhysicsState`. */
export interface PhysicsBinding {
  /** The entity's body while it has physics. Its identity survives shape, mass and mask changes. */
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
    ...getRegisteredPhysicsBodies(world)
      .map(body => body.material)
      .filter((other): other is CANNON.Material => other !== null),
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

/**
 * Subscribes to `physics` and owns the body: created on the first declaration, reshaped in place, registered while
 * active (outside the ticking area too with SetDontRemoveOnSleep) and moved at once on Teleport. A static body
 * leaves the world while its mask is clear and blocks characters while the mask includes CHARACTERS, which is the
 * `collisionResponse` pathfinders and placement read; tile sleep stays with `PhysicsWorld`. A moving body follows
 * Physics:SetMotorVel before each step and is damped after it as Physics:SetDamping; owners without the motor still
 * drive velocity themselves, and the owner follows the body's position each frame.
 * `ground` is the entity's ground origin, read when the body is placed.
 */
export function bindPhysics(
  world: CANNON.World,
  physics: PhysicsState,
  ground: () => { x: number; y: number; z: number },
  transform?: BodyTransform,
  followPosition?: (x: number, z: number) => void,
): PhysicsBinding {
  const cleanups: (() => void)[] = [];
  const json = watchSignal(physics.json, stop => cleanups.push(stop));
  const moved = watchSignal(physics.moved, stop => cleanups.push(stop));
  let body: CANNON.Body | undefined;
  let declared: PhysicsJson | undefined;
  /** The dontRemoveOnSleep the body is registered with; undefined while it is out of the world. */
  let registered: boolean | undefined;

  const collide = (event: { body: CANNON.Body }) => physics.OnCollide(event.body);
  // Physics:SetMotorVel drives the body along the entity's current heading (forward is cos, -sin) and up before each
  // step; Physics:Stop clears the horizontal velocity once and leaves the body to collisions, damping and gravity.
  const beforeStep = () => {
    if (!body) {
      return;
    }
    if (physics.takeStop()) {
      body.velocity.x = 0;
      body.velocity.z = 0;
    }
    const [speed, up] = physics.GetMotorVel();
    if (speed !== 0 && transform) {
      const heading = (transform.rotation * Math.PI) / 180;
      body.velocity.x = Math.cos(heading) * speed;
      body.velocity.z = -Math.sin(heading) * speed;
    }
    if (up !== 0) {
      body.velocity.y = up;
    }
  };
  const afterStep = () => {
    if (!body || !declared) {
      return;
    }
    // A running motor sets the velocity before each step, so damping only slows a body moving without one.
    if (physics.GetMotorSpeed() === 0) {
      const factor = Math.exp(-declared.damping * world.dt);
      body.velocity.x *= factor;
      body.velocity.z *= factor;
    }
    followPosition?.(body.position.x, body.position.z);
  };
  const unregister = () => {
    if (!body || registered === undefined) {
      return;
    }
    world.removeBody(body);
    world.removeEventListener('preStep', beforeStep);
    world.removeEventListener('postStep', afterStep);
    registered = undefined;
  };
  const register = (dontRemoveOnSleep: boolean) => {
    if (!body || registered === dontRemoveOnSleep) {
      return;
    }
    unregister();
    if (world instanceof PhysicsWorld) {
      world.addBody(body, { dontRemoveOnSleep, transform });
    } else {
      world.addBody(body);
    }
    registered = dontRemoveOnSleep;
    if (body.type === CANNON.Body.DYNAMIC) {
      world.addEventListener('preStep', beforeStep);
      world.addEventListener('postStep', afterStep);
    }
  };
  const place = () => {
    if (!body || !declared) {
      return;
    }
    const { x, y, z } = ground();
    const lift = declared.mass > 0 ? declared.capsule.radius : declared.capsule.height / 2;
    body.position.set(x, y + lift * WORLD_SCALE, z);
    body.previousPosition.copy(body.position);
    body.interpolatedPosition.copy(body.position);
    body.aabbNeedsUpdate = true;
    if (registered !== undefined && world instanceof PhysicsWorld) {
      world.syncBody(body);
    }
  };
  const apply = (next: PhysicsJson | undefined) => {
    if (!next) {
      unregister();
      body?.removeEventListener('collide', collide);
      body = declared = undefined;
      return;
    }
    const previous = declared;
    declared = next;
    const moving = next.mass > 0;
    if (!body) {
      body = new CANNON.Body({ linearDamping: 0 });
      body.addEventListener('collide', collide);
    }
    const kind = moving ? CANNON.Body.DYNAMIC : CANNON.Body.STATIC;
    // PhysicsWorld gates static and moving bodies differently, so a body changing kind registers again.
    if (body.type !== kind) {
      unregister();
    }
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
    body.collisionFilterMask = collisionBits(next.mask);
    if (next.active && (moving || next.mask !== 0)) {
      register(next.dontRemoveOnSleep);
    } else {
      unregister();
    }
    if (registered !== undefined && body.material) {
      contactRegisteredMaterials(world, body.material);
    }
  };

  createEffect(() => apply(json.get()));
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
      unregister();
      body?.removeEventListener('collide', collide);
      body = declared = undefined;
    },
  };
}
