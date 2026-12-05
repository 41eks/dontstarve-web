import { readFile } from 'node:fs/promises';
import { PrefabDisplayGroup } from '@dontstarve-web/display';
import { createMemo, GameTimeScheduler } from '@dontstarve-web/signals';
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ComponentUpdates } from '../../packages/componets/src/componentUpdates';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { boatPrefabs, BoatInstance, BOAT_ID } from '../../packages/prefab/src/boat';
import { fixedCamera } from '../../packages/prefab/src/followcamera';
import { Locomotor } from '../../packages/prefab/src/locomotor';
import { ConfigurePlayerLocomotor, startMovement } from '../../packages/prefab/src/player_common';
import { PrefabEntityManager, type PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { TurfMap, WORLD_TILES, type TurfTileSave } from '../../packages/prefab/src/turfMap';
import { IsPassableAtPoint, PlayerCollisionAllows } from '../../packages/prefab/src/walkablePlatformMap';
import { WORLD_SCALE } from '../../packages/prefab/src/tile';
import { updateMovement } from '../../src/updatePlayerMovement';
import { advancePlayer, createPlayerPrefab } from '../fixtures/playerVisual';

vi.mock('../../src/InputManager', () => ({
  input: { isPressed: () => false, isManualMovement: { get: () => false }, isActionInterrupting: { get: () => false } },
}));

let unbindTiles: () => void;
beforeEach(() => {
  unbindTiles = BindTileMapSize(8192);
});
afterEach(() => {
  unbindTiles();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('hops the player from the shore onto a boat, walks its deck inside the rim, and hops back to land', async () => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../public${url}`, import.meta.url))),
  );
  const scheduler = new GameTimeScheduler();
  const componentUpdates = new ComponentUpdates();
  const displays = new PrefabDisplayGroup(new THREE.Scene());
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', {
    tickingarea: () => createMemo(() => true),
    scheduler,
  });
  prefabs.register(boatPrefabs({ scheduler, spawnGroundItem: () => undefined }));
  // Land west of x = 0, ocean from col 0 east.
  const tiles: TurfTileSave[] = Array.from({ length: 200 }, (_, i) => ({
    col: Math.floor(i / 20),
    row: (i % 20) - 10,
    tileId: WORLD_TILES.OCEAN_COASTAL,
  }));
  const turf = new TurfMap(240, tiles);
  const isGround = (x: number, z: number) => turf.isPassableAtPoint({ x, z });
  // The land's overhang reaches about a DST unit into col 0; the rim is about another DST unit off it, within a hop,
  // which passes over its first landing point.
  const boat = prefabs.spawn(BOAT_ID, new THREE.Vector3(19.5, 0, 0));
  expect(boat).toBeInstanceOf(BoatInstance);

  const { model, instance, body } = await createPlayerPrefab('/dst/data/anim', new CANNON.World(), {
    scheduler,
    componentUpdates,
  });
  try {
    // The fixture tracks the player in its own Ents; it queries the boat's world here.
    instance.BindSim(prefabs);
    const radius = (body.shapes[0] as CANNON.Sphere).radius;
    body.canJump = true;
    body.position.set(-12, radius, 0);
    // The scene's locomotor (src/scene.ts), configured as ConfigurePlayerLocomotor does.
    const locomotor = new Locomotor(body, {
      footprintRadius: radius,
      isPassable: (x, z) => {
        const platform = instance.GetCurrentPlatform();
        return PlayerCollisionAllows(instance.TheSim, platform, x, z) && (platform !== undefined || isGround(x, z));
      },
      isDestinationPassable: (x, z) => IsPassableAtPoint(instance.TheSim, isGround, x, z),
    });
    instance.locomotor = locomotor;
    ConfigurePlayerLocomotor(instance, locomotor, {
      IsVisualGroundAtPoint: (x, z) => turf.isVisualGroundAtPoint({ x, z }),
    });
    const move = updateMovement(fixedCamera(45), model, body, locomotor);
    const states = new Set<string>();
    const sounds: string[] = [];
    const play = instance.SoundEmitter.PlaySound.bind(instance.SoundEmitter);
    vi.spyOn(instance.SoundEmitter, 'PlaySound').mockImplementation((path, ...rest) => {
      sounds.push(path);
      return play(path, ...rest);
    });
    const frame = (dt = 1 / 30) => {
      move(16, dt);
      body.position.x += body.velocity.x * dt;
      body.position.z += body.velocity.z * dt;
      componentUpdates.update(dt);
      scheduler.advance(dt);
      startMovement(instance, Math.hypot(body.velocity.x, body.velocity.z) > 0.01 ? 'walk' : 'idle');
      advancePlayer(instance, dt);
      states.add(instance.sg.stateName);
    };
    const walkTo = (x: number, frames: number) => {
      expect(locomotor.goToPoint(new THREE.Vector3(x, 0, 0))).toBe(true);
      for (let i = 0; i < frames && locomotor.WantsToMoveForward(); i++) {
        frame();
      }
    };

    // The deck is a destination though it is over the ocean: Map:IsPassableAtPoint counts the platform.
    expect(isGround(19.5, 0)).toBe(false);
    walkTo(19.5, 240);
    expect([...states]).toEqual(expect.arrayContaining(['hop_pre', 'hop_loop', 'hop_pst']));
    expect(instance.GetCurrentPlatform()).toBe(boat);
    expect(instance.hasTag('ignorewalkableplatforms')).toBe(false);
    expect(locomotor.hopping).toBe(false);
    // The walk resumed after landing and reached the boat's centre.
    expect(instance.position.x).toBeCloseTo(19.5, 0);
    expect(sounds).toEqual(
      expect.arrayContaining(['turnoftides/common/together/boat/jump', 'turnoftides/common/together/boat/jump_on']),
    );

    // On the deck the player collision keeps the player inside the rim: walking along it never leaves the boat.
    states.clear();
    walkTo(19.5, 30);
    expect(locomotor.goToPoint(new THREE.Vector3(19.5, 0, 30))).toBe(false);
    for (let i = 0; i < 60; i++) {
      // Keep pushing south along the deck, as a held key would.
      locomotor.RunInDirection(new THREE.Vector3(0, 0, 1));
      frame();
    }
    locomotor.StopRunningInDirection();
    expect(instance.GetCurrentPlatform()).toBe(boat);
    expect(instance.position.distanceTo(boat.position)).toBeLessThanOrEqual((4 + 0.1) * WORLD_SCALE);

    // Walking back to land hops off at the rim facing the shore and lands on the ground.
    states.clear();
    walkTo(-12, 300);
    expect([...states]).toEqual(expect.arrayContaining(['hop_pre', 'hop_loop', 'hop_pst']));
    expect(instance.GetCurrentPlatform()).toBeUndefined();
    expect(isGround(instance.position.x, instance.position.z)).toBe(true);
    expect(instance.position.x).toBeCloseTo(-12, 0);
  } finally {
    prefabs.dispose();
    displays.dispose();
    scheduler.dispose();
    componentUpdates.dispose();
  }
});
