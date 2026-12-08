import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createMemo, createSignal } from '@dontstarve-web/signals';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { boatPrefabs, BOAT_ID } from '../../packages/prefab/src/boat';
import { WALLS_CONFIG } from '../../packages/prefab/src/generated/walls.schema';
import { CanDeployRecipeAtPoint } from '../../packages/prefab/src/mapEntities';
import { prefabInstance } from '../../packages/prefab/src/prefabInstance';
import { WORLD_SCALE } from '../../packages/prefab/src/tile';
import { TurfMap, WORLD_TILES, type TurfTileSave } from '../../packages/prefab/src/turfMap';
import type { WorldContext } from '../../packages/prefab/src/worldContext';
import { wallsFixture } from '../fixtures/wallsFixture';
import { bindTestWorld } from '../fixtures/worldContentFixture';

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

it('builds on a boat deck inside its no-build border, and the sinking boat destroys what was built on it', async () => {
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
  const content = bindTestWorld(buildings.scheduler);
  const { prefabs } = buildings;
  try {
    prefabs.register(boatPrefabs({ scheduler: buildings.scheduler, spawnGroundItem: () => undefined }));
    // Land west of x = 0, ocean from col 0 east.
    const tiles: TurfTileSave[] = Array.from({ length: 400 }, (_, i) => ({
      col: Math.floor(i / 20),
      row: (i % 20) - 10,
      tileId: WORLD_TILES.OCEAN_COASTAL,
    }));
    const turf = new TurfMap(240, tiles);
    const at = (x: number, z = 0) => new THREE.Vector3(x, 0, z);
    const canBuild = (x: number, z = 0) => CanDeployRecipeAtPoint(prefabs, turf, at(x, z));

    const center = 90;
    const boat = prefabs.spawn(BOAT_ID, at(center))!;
    // On the deck; the boat itself (walkableplatform) does not block the spot.
    expect(canBuild(center)).toBe(true);
    // TUNING.BOAT.NO_BUILD_BORDER_RADIUS narrows the platform search from 4 to 3.8 DST units.
    expect(canBuild(center + 3.7 * WORLD_SCALE)).toBe(true);
    expect(canBuild(center + 3.9 * WORLD_SCALE)).toBe(false);
    // Open ocean, and the land's overhang (walkable, but ignore_land_overhang for builds), are no place to build.
    expect(canBuild(center + 6 * WORLD_SCALE)).toBe(false);
    expect(turf.isPassableAtPoint({ x: 1.5, z: 0 })).toBe(true);
    expect(canBuild(1.5)).toBe(false);
    expect(canBuild(-12)).toBe(true);

    // A wall built on the deck blocks another build within its spacing.
    const wall = prefabInstance(
      await buildings.spawnFromSave('wall_wood', {
        id: 'deck-wall',
        transform: { position: [center + 2 * WORLD_SCALE, 0, 0], rotationY: 0 },
        components: { health: { current: 100, maximum: WALLS_CONFIG.walls.wall_wood.maxhealth } },
      }),
    )!;
    expect(canBuild(center + 2.5 * WORLD_SCALE)).toBe(false);
    expect(canBuild(center - 2 * WORLD_SCALE)).toBe(true);

    // walkableplatform OnRemoveEntity: DestroyObjectsOnPlatform hammers the wall (DestroyEntity).
    boat.remove();
    expect(wall.isRemoved).toBe(true);
  } finally {
    content.unbind();
    buildings.dispose();
  }
});
