import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createMemo, createSignal, scheduler } from '@dontstarve-web/signals';
import { COLLISION } from '../../packages/componets/src/physicsState';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { WalkablePlatformManager } from '../../packages/componets/src/walkableplatform';
import { type BoatInstance, boatPrefabs, BOAT_ID } from '../../packages/prefab/src/boat';
import { WALLS_CONFIG } from '../../packages/prefab/src/generated/walls.schema';
import { CanDeployRecipeAtPoint } from '../../packages/prefab/src/mapEntities';
import { prefabInstance } from '../../packages/prefab/src/prefabInstance';
import { WORLD_SCALE } from '../../packages/prefab/src/tile';
import { TurfMap, WORLD_TILES, type TurfTileSave } from '../../packages/prefab/src/turfMap';
import type { WorldContext } from '../../packages/prefab/src/worldContext';
import { wallsFixture } from '../fixtures/wallsFixture';
import { bindTestWorld } from '../fixtures/worldContentFixture';
import { TheWorld } from '../../packages/prefab/src/TheWorld';

let unbindTiles: () => void;
beforeEach(() => {
  unbindTiles = BindTileMapSize(8192);
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
});
afterEach(() => {
  unbindTiles();
  vi.unstubAllGlobals();
});

/** A boat on open ocean at x 90, with land west of x 0, in the world the building fixture spawns into. */
function deck() {
  const world = {
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(),
    cameraFacing: createSignal(8),
    cameraHeading: createSignal(45),
    ground: new THREE.Group(),
    player: new THREE.Group(),
    renderer: { domElement: new EventTarget() },
    tickingarea: () => createMemo(() => true),
    createCursorLabel: () => ({ show() {}, hide() {}, update() {} }),
  } as unknown as WorldContext;
  const buildings = wallsFixture(world);
  const content = bindTestWorld();
  const { prefabs } = buildings;
  // Land west of x = 0, ocean from col 0 east.
  const tiles: TurfTileSave[] = Array.from({ length: 400 }, (_, i) => ({
    col: Math.floor(i / 20),
    row: (i % 20) - 10,
    tileId: WORLD_TILES.OCEAN_COASTAL,
  }));
  const turf = new TurfMap(240, tiles);
  TheWorld.BindMap(turf);
  const platforms = TheWorld.AddComponent('walkableplatformmanager', new WalkablePlatformManager());
  prefabs.register(boatPrefabs({ spawnGroundItem: () => undefined }));
  const center = 90;
  return {
    buildings,
    prefabs,
    turf,
    platforms,
    center,
    boat: prefabs.spawn(BOAT_ID, new THREE.Vector3(center, 0, 0)) as BoatInstance,
    /** A wall `x` DST units east of the boat's centre. */
    wall: async (id: string, x: number) =>
      prefabInstance(
        await buildings.spawnFromSave('wall_wood', {
          id,
          transform: { position: [center + x * WORLD_SCALE, 0, 0], rotationY: 0 },
          components: { health: { current: 100, maximum: WALLS_CONFIG.walls.wall_wood.maxhealth } },
        }),
      )!,
    dispose() {
      content.unbind();
      buildings.dispose();
    },
  };
}

it('builds on a boat deck inside its no-build border, and the sinking boat destroys what was built on it', async () => {
  const context = deck();
  const { turf, center, boat } = context;
  try {
    const at = (x: number, z = 0) => new THREE.Vector3(x, 0, z);
    const canBuild = (x: number, z = 0) => CanDeployRecipeAtPoint(turf, at(x, z));

    // On the deck; the boat itself (walkableplatform) does not block the spot.
    expect(canBuild(center)).toBe(true);
    // TUNING.BOAT.NO_BUILD_BORDER_RADIUS narrows the platform search from 4 to 3.8 DST units.
    expect(canBuild(center + 3.7 * WORLD_SCALE)).toBe(true);
    expect(canBuild(center + 3.9 * WORLD_SCALE)).toBe(false);
    // Open ocean, and the land's overhang (walkable, but ignore_land_overhang for builds), are no place to build.
    expect(canBuild(center + 6 * WORLD_SCALE)).toBe(false);
    expect(turf.IsPassableAtPoint(1.5, 0, 0)).toBe(true);
    expect(canBuild(1.5)).toBe(false);
    expect(canBuild(-12)).toBe(true);

    // A wall built on the deck blocks another build within its spacing.
    const wall = await context.wall('deck-wall', 2);
    expect(canBuild(center + 2.5 * WORLD_SCALE)).toBe(false);
    expect(canBuild(center - 2 * WORLD_SCALE)).toBe(true);

    // walkableplatform OnRemoveEntity: DestroyObjectsOnPlatform hammers the wall (DestroyEntity).
    boat.remove();
    expect(wall.isRemoved).toBe(true);
  } finally {
    context.dispose();
  }
});

it('carries a building on the deck when the boat moves and turns, and saves it where it was carried', async () => {
  const context = deck();
  const { prefabs, platforms, center, boat } = context;
  try {
    const wall = await context.wall('deck-wall', 2);
    const ashore = await context.wall('far-wall', 8);
    expect(wall.GetCurrentPlatform()).toBeUndefined();
    platforms.PostUpdate();
    expect(wall.GetCurrentPlatform()).toBe(boat);
    expect(ashore.GetCurrentPlatform()).toBeUndefined();
    expect([...boat.components.walkableplatform.GetEntitiesOnPlatform()]).toEqual([wall]);
    expect(boat.components.boatphysics.halting).toBe(false);

    // The wall keeps its place on the deck and its collider goes with it; what is off the boat stays.
    const teleports = wall.physics.moved.value;
    boat.setPosition(center + 10, 0, 5);
    expect(wall.position.toArray()).toEqual([center + 10 + 2 * WORLD_SCALE, 0, 5]);
    expect(wall.physics.moved.value).toBe(teleports + 1);
    expect(ashore.position.x).toBe(center + 8 * WORLD_SCALE);
    // TheSim finds it at its new position.
    expect(prefabs.FindEntities(wall.position.x, wall.position.y, wall.position.z, 0.1, ['wall'])).toEqual([wall]);

    // A quarter turn carries it around the boat's centre and turns it as much.
    boat.setRotation(90);
    expect(wall.position.x).toBeCloseTo(center + 10);
    expect(wall.position.z).toBeCloseTo(5 - 2 * WORLD_SCALE);
    expect(wall.rotation).toBeCloseTo(90);
    // Transform:LoadRotation turns the followers in place.
    const { x, z } = wall.position;
    boat.LoadRotation(0);
    expect(wall.rotation).toBeCloseTo(0);
    expect(wall.position).toMatchObject({ x, z });
    const { record } = prefabs.exportRecords().find(entry => entry.record.id === 'deck-wall')!;
    expect(record.transform.position).toEqual([x, 0, z]);

    // Still aboard on the next update; once it is off the deck it stays behind.
    platforms.PostUpdate();
    expect(wall.GetCurrentPlatform()).toBe(boat);
    wall.setPosition(center + 60, 0, 5);
    platforms.PostUpdate();
    expect(wall.GetCurrentPlatform()).toBeUndefined();
    boat.setPosition(center, 0, 0);
    expect(wall.position.toArray()).toEqual([center + 60, 0, 5]);
  } finally {
    context.dispose();
  }
});

it('halts for an obstacle across its rim without carrying it, and lets go of what is aboard when it sinks', async () => {
  const context = deck();
  const { platforms, boat } = context;
  try {
    // Bodies half a unit wide: at 3.8 one crosses the rim, at 2 it is inside. A wall's own mask has no OBSTACLES, so a
    // wall on the rim is carried.
    const across = await context.wall('rim-wall', 3.8);
    platforms.PostUpdate();
    expect(across.GetCurrentPlatform()).toBe(boat);
    across.physics.SetCollisionMask(COLLISION.OBSTACLES);
    const aboard = await context.wall('deck-wall', 2);
    platforms.PostUpdate();
    expect(across.GetCurrentPlatform()).toBeUndefined();
    expect(aboard.GetCurrentPlatform()).toBe(boat);
    expect(boat.components.boatphysics.halting).toBe(true);

    const onsink = vi.fn();
    aboard.ListenForEvent('onsink', (_inst, data) => onsink(data));
    boat.remove();
    expect(onsink).toHaveBeenCalledExactlyOnceWith({ boat });
    expect(aboard.GetCurrentPlatform()).toBeUndefined();
    platforms.PostUpdate();
  } finally {
    context.dispose();
  }
});

it('breaks a boat that is over land', () => {
  const context = deck();
  const { platforms, boat } = context;
  try {
    platforms.PostUpdate();
    expect(boat.components.health.IsDead()).toBe(false);
    boat.setPosition(-30, 0, 0);
    platforms.PostUpdate();
    expect(boat.components.boatphysics.halting).toBe(true);
    expect(boat.components.health.IsDead()).toBe(true);
    scheduler.advance(1 / 30);
    expect(boat.sg.stateName).toBe('ready_to_snap');
  } finally {
    context.dispose();
  }
});
