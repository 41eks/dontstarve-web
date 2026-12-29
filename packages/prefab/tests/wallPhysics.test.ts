import { actionEntities } from '../src/actionEntity';
import { createSignal } from '@dontstarve-web/signals';
import { PhysicsWorld } from '../../componets/src/physicsWorld';
import { DisposeTileStates, GetTileStateAtPoint } from '../../componets/src/tileManager';
import { useTestTileMap } from '../../../tests/fixtures/tileMapFixture';
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Pathfinder } from '../src/pathfinder';
import { wallsFixture } from '../../../tests/fixtures/wallsFixture';
import { WALL_PHYSICS_RADIUS } from '../src/walls';
import type { WorldContext } from '../src/worldContext';
import { workTargets } from '../../../tests/fixtures/workTargets';

useTestTileMap();

vi.mock('../src/sound', () => ({
  PreloadSounds: vi.fn(async () => {}),
  PlaySound: vi.fn(() => ({ stop() {}, isPlaying: () => true })),
}));
beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('fetch', async (url: string) => {
    const file = String(url).split('dst/data/')[1];
    return new Response(await readFile(new URL(`../../../public/dst/data/${file}`, import.meta.url)));
  });
});
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function setup(physics: CANNON.World = new CANNON.World(), tickingarea?: WorldContext['tickingarea']) {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 12, 40);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const pathfinder = new Pathfinder({ IsLandTileAtPoint: () => true, IsOceanTileAtPoint: () => false });
  const world = {
    physics,
    tickingarea,
    pathfinder,
    scene: new THREE.Scene(),
    camera,
    cameraFacing: createSignal(8),
    cameraHeading: createSignal(45),
    ground: new THREE.Group(),
    player: new THREE.Group(),
    renderer: { domElement: new EventTarget() },
    createCursorLabel: () => ({ show() {}, hide() {}, update() {} }),
  } as unknown as WorldContext;
  return { physics, pathfinder, placement: wallsFixture(world) };
}

/** The placed walls' health, in placement order (their combat entities, in registration order). */
const healthOf = (_placement: ReturnType<typeof wallsFixture>, index: number) =>
  [...actionEntities()].filter(entity => entity.components.combat)[index].components.health!;
const wallBodies = (physics: CANNON.World) => physics.bodies.filter(body => body.type === CANNON.Body.STATIC);

it('blocks with a static obstacle at the foot point only while the wall has health', async () => {
  const { physics, placement, pathfinder } = setup();
  const pathBlocked = () => !pathfinder.IsClear({ x: 0, y: 0, z: -6 }, { x: 6, y: 0, z: -6 });
  try {
    await placement.spawnFromSave('wall_stone', {
      id: 'wall',
      transform: { position: [3, 0, -6], rotationY: 0 },
      components: { health: { current: 100, maximum: 400 } },
    });
    await new Promise(resolve => setTimeout(resolve, 0));
    const [body] = wallBodies(physics);
    // walls.lua MakeObstaclePhysics(inst, .5) on the ground origin
    expect(body.position.x).toBe(3);
    expect(body.position.z).toBe(-6);
    expect(body.shapes.some(shape => shape instanceof CANNON.Sphere && shape.radius === WALL_PHYSICS_RADIUS)).toBe(
      true,
    );
    expect(pathBlocked()).toBe(true);

    healthOf(placement, 0).DoDelta(-100); // to zero: clearobstacle
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(wallBodies(physics)).toHaveLength(0);
    expect(pathBlocked()).toBe(false);
    healthOf(placement, 0).DoDelta(-1); // already broken stays clear
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(wallBodies(physics)).toHaveLength(0);
    healthOf(placement, 0).DoDelta(50); // repaired: makeobstacle again, a new body at the foot point
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(wallBodies(physics).map(next => next.position.toArray())).toEqual([body.position.toArray()]);
    expect(pathBlocked()).toBe(true);
  } finally {
    placement.dispose();
  }
  expect(wallBodies(physics)).toHaveLength(0);
  expect(pathBlocked()).toBe(false);
});

it('restores a saved broken wall without an obstacle and releases the obstacle when hammered out', async () => {
  const { physics, placement } = setup();
  try {
    await placement.spawnFromSave('wall_stone', {
      id: 'broken',
      transform: { position: [3, 0, -6], rotationY: 0 },
      components: { health: { current: 0, maximum: 400 } },
    });
    await placement.spawnFromSave('wall_stone', {
      id: 'live',
      transform: { position: [7, 0, -6], rotationY: 0 },
      components: { health: { current: 200, maximum: 400 } },
    });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(wallBodies(physics).map(body => body.position.x)).toEqual([7]);
    workTargets('HAMMER')
      .find(target => target.id === 'live')!
      .work();
    workTargets('HAMMER')
      .find(target => target.id === 'live')!
      .work();
    workTargets('HAMMER')
      .find(target => target.id === 'live')!
      .work();
    expect(wallBodies(physics)).toHaveLength(0);
  } finally {
    placement.dispose();
  }
});

it('keeps a wall colliding outside the ticking area (SetDontRemoveOnSleep) while health decides SetActive', async () => {
  const position = createSignal<THREE.Vector3 | undefined>(new THREE.Vector3());
  const physics = new PhysicsWorld();
  const { placement } = setup(physics, GetTileStateAtPoint(position));
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));
  try {
    // A pen far from the player still holds what it encloses.
    await placement.spawnFromSave('wall_stone', {
      id: 'dormant-wall',
      transform: { position: [240, 0, 0], rotationY: 0 },
      components: { health: { current: 100, maximum: 400 } },
    });
    await settle();
    const [body] = physics.bodies;
    expect(body).toBeDefined();
    const wall = [...actionEntities()].find(entity => entity.components.combat)!;
    expect(wall.status.value).toBe('asleep');
    healthOf(placement, 0).DoDelta(-100);
    position.set(new THREE.Vector3(240, 0, 0));
    await settle();
    expect(physics.bodies).toEqual([]);
    healthOf(placement, 0).DoDelta(50);
    position.set(new THREE.Vector3());
    await settle();
    // SetActive(true) brings in a new body at the wall.
    expect(physics.bodies).toHaveLength(1);
    expect(physics.bodies[0]).not.toBe(body);
    expect(physics.bodies[0].position.x).toBe(body.position.x);
    placement.dispose();
    position.set(new THREE.Vector3(240, 0, 0));
    await settle();
    expect(physics.bodies).toEqual([]);
  } finally {
    placement.dispose();
    physics.dispose();
    DisposeTileStates(position);
  }
});
