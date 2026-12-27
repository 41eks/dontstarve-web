import { readFile } from 'node:fs/promises';
import * as CANNON from 'cannon-es';
import { Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { bindPhysics, GROUND_COLLISION_GROUP } from '../src/physicsBinding';
import { PhysicsWorld } from '../src/physicsWorld';
import { COLLISION, PhysicsState } from '../src/physicsState';
import {
  CHARACTER_COLLISION_MASK,
  MakeCharacterPhysics,
  MakeGhostPhysics,
  MakeObstaclePhysics,
  WORLD_SCALE,
} from '../../prefab/src/standardcomponents';
import { createPlayerPrefab, PLAYER_PHYSICS_RADIUS } from '../../../tests/fixtures/playerVisual';
import { prefabInstance } from '../../prefab/src/prefabInstance';
import { createSignal } from '../../signals/src';

vi.mock('../../prefab/src/sound', () => ({
  PreloadSounds: vi.fn(async () => {}),
  PlaySound: vi.fn(() => ({ stop() {} })),
}));
afterEach(() => {
  vi.unstubAllGlobals();
});

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

// oasislake's SetCapsule(6, 2) rests on the ground, so a character meets it below its widest ring, at the shore of the
// lake's art (about 5 units across its radius); a narrow capsule and a cylinder stop it at their own radius.
it.each([
  ['oasislake capsule', 6, false, 4.19],
  ['tree capsule', 1, false, 1],
  ['atrium pillar cylinder', 2.35, true, 2.35],
] as const)('stops a walking character at the ground edge of the %s', (_name, radius, cylinder, edge) => {
  const world = new CANNON.World();
  const obstacle = { physics: new PhysicsState(), addTag: () => {} },
    character = { physics: new PhysicsState() };
  MakeObstaclePhysics(obstacle, radius);
  if (cylinder) {
    obstacle.physics.SetCylinder(radius, 6);
  }
  MakeCharacterPhysics(character, 75, 0.5);
  const fixed = bindPhysics(world, obstacle.physics, () => new Vector3());
  const walker = bindPhysics(world, character.physics, () => new Vector3(9 * WORLD_SCALE, 0, 0));
  const body = walker.body!;
  for (let frame = 0; frame < 240; frame++) {
    body.velocity.set(-6 * WORLD_SCALE, 0, 0);
    body.position.y = 0.5 * WORLD_SCALE;
    body.position.z = 0;
    world.step(1 / 60);
  }
  const reached = body.position.x / WORLD_SCALE - 0.5;
  expect(reached).toBeGreaterThan(edge - 0.2);
  expect(reached).toBeLessThan(edge + 0.1);
  // Physics:GetRadius, which action distances use, stays the declared radius.
  expect(obstacle.physics.GetRadius()).toBe(radius);
  walker.dispose();
  fixed.dispose();
});

it('binds a moving character: frictionless damped sphere, ghost and toggled masks, teleport and release on one body', async () => {
  const world = new CANNON.World();
  const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane(), material: new CANNON.Material('ground') });
  ground.collisionFilterGroup = GROUND_COLLISION_GROUP;
  world.addBody(ground);
  const entity = { physics: new PhysicsState() },
    position = new Vector3(3, 0, -6);
  MakeCharacterPhysics(entity, 75, 0.5);
  const binding = bindPhysics(world, entity.physics, () => position);
  // The body exists as soon as it is bound, standing its radius above the ground origin.
  const body = binding.body!;
  expect(world.bodies).toContain(body);
  expect(body.type).toBe(CANNON.Body.DYNAMIC);
  expect(body.mass).toBe(75);
  expect(body.shapes).toEqual([expect.objectContaining({ radius: 0.5 * WORLD_SCALE })]);
  expect(body.position.toArray()).toEqual([3, 0.5 * WORLD_SCALE, -6]);
  expect(body.collisionFilterMask).toBe(
    (CHARACTER_COLLISION_MASK.reduce((mask, group) => mask | group, 0) & ~COLLISION.GROUND) | GROUND_COLLISION_GROUP,
  );
  // SetFriction(0) against the ground already registered.
  expect(world.getContactMaterial(body.material!, ground.material!)?.friction).toBe(0);

  // SetDamping(5) after each step, horizontal only.
  body.velocity.set(10, 0, 0);
  world.step(1 / 60);
  expect(body.velocity.x).toBeCloseTo(10 * Math.exp(-5 / 60));

  // Physics:Teleport moves the body before the next step.
  position.set(-9, 0, 12);
  entity.physics.Teleport();
  expect([body.position.x, body.position.z]).toEqual([-9, 12]);

  // MakeGhostPhysics excludes obstacles and, where flyers cross barriers, the world's limits (Lua 477-491).
  MakeGhostPhysics(entity, 1, 0.5);
  await settle();
  expect(binding.body).toBe(body);
  expect(body.mass).toBe(1);
  expect(body.collisionFilterMask).toBe(GROUND_COLLISION_GROUP | COLLISION.CHARACTERS | COLLISION.GIANTS);
  expect([body.position.x, body.position.z]).toEqual([-9, 12]);
  MakeCharacterPhysics(entity, 75, 0.5);
  await settle();
  expect(body.collisionFilterMask).toBe(
    (CHARACTER_COLLISION_MASK.reduce((mask, group) => mask | group, 0) & ~COLLISION.GROUND) | GROUND_COLLISION_GROUP,
  );
  // SGwilson ToggleOffPhysics / ToggleOnPhysics.
  entity.physics.SetCollisionMask(COLLISION.GROUND);
  await settle();
  expect(body.collisionFilterMask).toBe(GROUND_COLLISION_GROUP);
  entity.physics.SetCollisionMask(...CHARACTER_COLLISION_MASK);
  await settle();
  expect(body.collisionFilterMask).toBe(
    (CHARACTER_COLLISION_MASK.reduce((mask, group) => mask | group, 0) & ~COLLISION.GROUND) | GROUND_COLLISION_GROUP,
  );

  binding.dispose();
  expect(world.bodies).toEqual([ground]);
  body.velocity.set(10, 0, 0);
  world.step(1 / 60);
  expect(body.velocity.x).toBe(10);
});

it('keeps a body only while its entity is awake, building a new one at the entity on each wake', async () => {
  const world = new PhysicsWorld();
  const status = createSignal<string>('active');
  const entity = { physics: new PhysicsState() },
    position = new Vector3(3, 0, -6);
  MakeCharacterPhysics(entity, 75, 0.5);
  const binding = bindPhysics(
    world,
    entity.physics,
    () => position,
    { rotation: 0, scale: { x: 1, y: 1, z: 1 } },
    undefined,
    undefined,
    status,
  );
  const first = binding.body!;
  entity.physics.SetMotorVel(4);
  world.step(1 / 60);
  expect(first.velocity.x).toBeCloseTo(4);

  // OnEntitySleep: the engine takes the physics away; the entity has no body and no velocity.
  status.set('asleep');
  await settle();
  expect(binding.body).toBeUndefined();
  expect(world.bodies).toEqual([]);
  expect(entity.physics.GetVelocity()).toEqual([0, 0, 0]);

  // Moved while asleep, it wakes where its Transform is, at rest, and the motor it kept drives the new body.
  position.set(40, 0, 25);
  status.set('active');
  await settle();
  const second = binding.body!;
  expect(second).not.toBe(first);
  expect(world.bodies).toEqual([second]);
  expect(second.position.toArray()).toEqual([40, 0.5 * WORLD_SCALE, 25]);
  expect(second.velocity.toArray()).toEqual([0, 0, 0]);
  world.step(1 / 60);
  expect(second.velocity.x).toBeCloseTo(4);
  binding.dispose();
  expect(world.bodies).toEqual([]);
});

it('keeps an obstacle that keeps physics on sleep through its entity sleeping, until SetActive(false)', async () => {
  const world = new PhysicsWorld();
  const status = createSignal<string>('active');
  const wall = { physics: new PhysicsState(), addTag: () => {} };
  // walls.lua 277: MakeObstaclePhysics(inst, .5); inst.Physics:SetDontRemoveOnSleep(true).
  MakeObstaclePhysics(wall, 0.5).SetDontRemoveOnSleep(true);
  const binding = bindPhysics(world, wall.physics, () => new Vector3(), undefined, undefined, undefined, status);
  const body = binding.body!;
  status.set('asleep');
  await settle();
  expect(binding.body).toBe(body);
  expect(world.bodies).toEqual([body]);
  wall.physics.SetActive(false);
  await settle();
  expect(world.bodies).toEqual([]);
  wall.physics.SetActive(true);
  await settle();
  expect(world.bodies).toEqual([binding.body]);
  expect(binding.body).not.toBe(body);
  binding.dispose();
});

it('makes the player instance own its tags, collider and permanent removal', async () => {
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  const world = new CANNON.World();
  const { model, physics, instance: playerInstance, body } = await createPlayerPrefab('/dst/data/anim', world);
  const instance = prefabInstance(model)!;
  expect(instance.prefab).toBe('wortox');
  expect(instance.hasTag('player')).toBe(true);
  expect(prefabInstance(model)!.listTags()).toContain('player');
  // player_common.lua MakeCharacterPhysics(inst, 75, .5) is the instance's collider.
  expect(physics).toBe(instance.physics);
  expect(playerInstance).toBe(instance);
  expect(instance.physicsBody).toBe(body);
  expect(instance.getPhysicsRadius(0)).toBe(PLAYER_PHYSICS_RADIUS * WORLD_SCALE);
  expect(world.bodies).toContain(body);
  instance.remove();
  expect(world.bodies).not.toContain(body);
  expect(instance.status.value).toBe('removed');
  expect(instance.physicsBody).toBeUndefined();
});

it('drives a body by a motor override over its motor, through Stop, until the override is cleared', () => {
  const world = new PhysicsWorld();
  const entity = { physics: new PhysicsState() },
    position = new Vector3();
  MakeCharacterPhysics(entity, 75, 0.5);
  const binding = bindPhysics(world, entity.physics, () => position, { rotation: 90, scale: { x: 1, y: 1, z: 1 } });
  const body = binding.body!;
  // SGspider warrior_attack: SetMotorVelOverride(20, 0, 0) along the heading (forward is cos, -sin).
  entity.physics.SetMotorVel(2);
  entity.physics.SetMotorVelOverride(20);
  world.step(1 / 60);
  expect(body.velocity.z).toBeCloseTo(-20);
  // locomotor:Stop stops the motor underneath; the override still drives the body.
  entity.physics.Stop();
  world.step(1 / 60);
  expect(entity.physics.GetMotorVel()).toEqual([0, 0, 0]);
  expect(body.velocity.z).toBeCloseTo(-20);
  // ClearMotorVelOverride: no motor, so damping slows the body.
  entity.physics.ClearMotorVelOverride();
  world.step(1 / 60);
  expect(body.velocity.z).toBeCloseTo(-20 * Math.exp(-5 / 60));
  binding.dispose();
});

// The rook's charge: 1.5 radius at 16 units a second into an obstacle of radius 1, 8 units ahead.
function charge(z: number) {
  const world = new PhysicsWorld();
  const obstacle = { physics: new PhysicsState(), addTag: () => {} },
    rook = { physics: new PhysicsState() };
  MakeObstaclePhysics(obstacle, 1);
  MakeCharacterPhysics(rook, 50, 1.5);
  const position = new Vector3();
  const fixed = bindPhysics(world, obstacle.physics, () => new Vector3(8 * WORLD_SCALE, 0, z * WORLD_SCALE));
  const moving = bindPhysics(world, rook.physics, () => position, { rotation: 0, scale: { x: 1, y: 1, z: 1 } });
  rook.physics.SetMotorVel(16 * WORLD_SCALE);
  const body = moving.body!;
  return {
    rook,
    fixed,
    x: () => body.position.x / WORLD_SCALE,
    z: () => body.position.z / WORLD_SCALE,
    run(seconds: number) {
      for (let step = 0; step < seconds * 60; step++) {
        world.step(1 / 60);
      }
    },
    dispose() {
      moving.dispose();
      fixed.dispose();
    },
  };
}

it('stops a motor against an obstacle, reporting the speed it came in with, until the obstacle is destroyed', () => {
  const { rook, fixed, x, run, dispose } = charge(0);
  const speeds: number[] = [];
  rook.physics.SetCollisionCallback(() => speeds.push(rook.physics.GetVelocity()[0] / WORLD_SCALE));
  run(2);
  expect(x()).toBeGreaterThan(5);
  expect(x()).toBeLessThan(6);
  // The first contact and every later step of it: each could smash the obstacle (rook.lua oncollide).
  expect(speeds.length).toBeGreaterThan(10);
  speeds.forEach(speed => expect(speed).toBeCloseTo(16));
  const blocked = x();
  fixed.dispose();
  run(1);
  expect(x() - blocked).toBeGreaterThan(15);
  dispose();
});

it('slides a motor around an obstacle it meets off centre', () => {
  const { x, z, run, dispose } = charge(1);
  run(2);
  expect(x()).toBeGreaterThan(12);
  expect(z()).toBeLessThan(-1);
  dispose();
});
