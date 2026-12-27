import * as CANNON from 'cannon-es';
import { expect, it } from 'vitest';
import { PhysicsWorld } from '../src/physicsWorld';

const obstacle = (x: number) =>
  new CANNON.Body({ mass: 0, shape: new CANNON.Sphere(1), position: new CANNON.Vec3(x, 0, 0) });

it('retains collision-start history by body ID when removing a body reindexes ongoing contacts', () => {
  const world = new PhysicsWorld();
  const far = obstacle(100),
    near = obstacle(0);
  const player = new CANNON.Body({ mass: 1, shape: new CANNON.Sphere(1), position: new CANNON.Vec3(1.5, 0, 0) });
  let collisions = 0;
  player.addEventListener('collide', () => collisions++);
  try {
    world.addBody(far);
    world.addBody(near);
    world.addBody(player);
    world.step(1 / 60);
    expect(collisions).toBe(1);
    world.removeBody(far);
    player.position.set(1.5, 0, 0);
    player.velocity.setZero();
    player.aabbNeedsUpdate = true;
    world.step(1 / 60);
    expect(world.contacts.some(contact => contact.bi === near || contact.bj === near)).toBe(true);
    expect(collisions).toBe(1);
  } finally {
    world.dispose();
  }
});
