import { Update } from '../../packages/prefab/src/update';
import { readFile } from 'node:fs/promises';
import { scheduler } from '@dontstarve-web/signals';
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { WalkablePlatformManager } from '../../packages/componets/src/walkableplatform';
import { boatPrefabs, BoatInstance, BOAT_ID } from '../../packages/prefab/src/boat';
import { fixedCamera } from '../../packages/prefab/src/followcamera';
import { OnMakePlayerGhost } from '../../packages/prefab/src/player_common_extensions';
import { COLLISION } from '../../packages/componets/src/physicsState';
import { Locomotor } from '../../packages/prefab/src/locomotor';
import { bindPlayerLocomotor, PlayerLimitsAllow, startMovement } from '../../packages/prefab/src/player_common';
import { TurfMap, WORLD_TILES, type TurfTileSave } from '../../packages/prefab/src/turfMap';
import { WORLD_SCALE } from '../../packages/prefab/src/tile';
import { updateMovement } from '../../src/updatePlayerMovement';
import { advancePlayer, createPlayerPrefab, playerEnts } from '../fixtures/playerVisual';
import { TheWorld } from '../../packages/prefab/src/TheWorld';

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
  // Land west of x = 0, ocean from col 0 east.
  const tiles: TurfTileSave[] = Array.from({ length: 200 }, (_, i) => ({
    col: Math.floor(i / 20),
    row: (i % 20) - 10,
    tileId: WORLD_TILES.OCEAN_COASTAL,
  }));
  const turf = new TurfMap(240, tiles);
  TheWorld.BindMap(turf);
  // The land's overhang reaches about a DST unit into col 0; the rim is about another DST unit off it, within a hop,
  // which passes over its first landing point.
  const { model, instance, body } = await createPlayerPrefab('/dst/data/anim', new CANNON.World(), {});
  const prefabs = playerEnts(instance);
  const walkableplatformmanager = TheWorld.AddComponent('walkableplatformmanager', new WalkablePlatformManager());
  prefabs.register(boatPrefabs({ spawnGroundItem: () => undefined }));
  const boat = prefabs.spawn(BOAT_ID, new THREE.Vector3(19.5, 0, 0));
  expect(boat).toBeInstanceOf(BoatInstance);
  try {
    const radius = (body.shapes[0] as CANNON.Sphere).radius;
    body.canJump = true;
    body.position.set(-12, radius, 0);
    // The scene's locomotor (src/scene.ts), configured as bindPlayerLocomotor does.
    const locomotor = new Locomotor(body, {
      footprintRadius: radius,
      isPassable: (x, z) => PlayerLimitsAllow(instance, turf, x, z),
      isDestinationPassable: (x, z) => turf.IsPassableAtPoint(x, 0, z),
    });
    instance.locomotor = locomotor;
    bindPlayerLocomotor(instance, locomotor, {
      IsVisualGroundAtPoint: (x, z) => turf.IsVisualGroundAtPoint(x, 0, z),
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
      Update(dt);
      scheduler.advance(dt);
      startMovement(instance, Math.hypot(body.velocity.x, body.velocity.z) > 0.01 ? 'walk' : 'idle');
      advancePlayer(instance, dt);
      walkableplatformmanager.PostUpdate();
      states.add(instance.sg.stateName);
    };
    const walkTo = (x: number, frames: number) => {
      expect(locomotor.goToPoint(new THREE.Vector3(x, 0, 0))).toBe(true);
      for (let i = 0; i < frames && locomotor.WantsToMoveForward(); i++) {
        frame();
      }
    };

    const platformEvents: string[] = [];
    instance.ListenForEvent('got_on_platform', (_inst, platform) => {
      expect(platform).toBe(boat);
      platformEvents.push('on');
    });
    instance.ListenForEvent('got_off_platform', () => platformEvents.push('off'));

    // The deck is a destination though it is over the ocean: Map:IsPassableAtPoint counts the platform.
    expect(turf.IsPassableAtPoint(19.5, 0, 0)).toBe(true);
    expect(turf.IsPassableAtPoint(19.5, 0, 0, false, true)).toBe(false);
    expect(turf.IsOceanAtPoint(19.5, 0, 0)).toBe(false);
    expect(turf.IsOceanAtPoint(19.5, 0, 0, true)).toBe(true);
    walkTo(19.5, 240);
    expect([...states]).toEqual(expect.arrayContaining(['hop_pre', 'hop_loop', 'hop_pst']));
    expect(instance.GetCurrentPlatform()).toBe(boat);
    expect(platformEvents).toEqual(['on']);
    expect([...(boat as BoatInstance).components.walkableplatform.GetPlayersOnPlatform()]).toEqual([instance]);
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
    expect(platformEvents).toEqual(['on', 'off']);
    expect((boat as BoatInstance).components.walkableplatform.GetPlayersOnPlatform().size).toBe(0);
    expect(turf.IsPassableAtPoint(instance.position.x, 0, instance.position.z)).toBe(true);
    expect(instance.position.x).toBeCloseTo(-12, 0);

    // A ghost floats over the shore and across the boat without hopping, which would give it a living player's mask.
    OnMakePlayerGhost(instance, { loading: true });
    const ghostMask = instance.physics.json.value!.mask;
    expect(ghostMask).toBe(COLLISION.GROUND);
    states.clear();
    for (let i = 0; i < 150; i++) {
      locomotor.RunInDirection(new THREE.Vector3(1, 0, 0));
      frame();
    }
    locomotor.StopRunningInDirection();
    expect(instance.position.x).toBeGreaterThan(boat.position.x + 4 * WORLD_SCALE);
    expect([...states].filter(state => state.startsWith('hop'))).toEqual([]);
    expect(instance.physics.json.value!.mask).toBe(ghostMask);
  } finally {
    prefabs.dispose();
  }
});
