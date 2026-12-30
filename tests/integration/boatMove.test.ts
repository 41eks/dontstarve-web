import { readFile } from 'node:fs/promises';
import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createSignal, scheduler } from '@dontstarve-web/signals';
import { PrefabDisplayGroup } from '@dontstarve-web/display';
import { DynamicMusic } from '../../packages/componets/src/dynamicmusic';
import { MAST_MALBATROSS } from '../../packages/componets/src/mast';
import { Oar } from '../../packages/componets/src/oar';
import { PhysicsWorld } from '../../packages/componets/src/physicsWorld';
import { BindTileMapSize } from '../../packages/componets/src/tileManager';
import { WalkablePlatformManager } from '../../packages/componets/src/walkableplatform';
import { BOAT_ID, boatPrefabs, type BoatInstance } from '../../packages/prefab/src/boat';
import { addComponent } from '../../packages/prefab/src/components';
import { focalpoint } from '../../packages/prefab/src/focalpoint';
import { DEFAULT_CAMERA_OFFSET_Y, type FocusCamera } from '../../packages/prefab/src/followcamera';
import {
  MAST_MALBATROSS_ID,
  mastMalbatrossPrefabs,
  type MastMalbatrossInstance,
} from '../../packages/prefab/src/mast_malbatross';
import { createOceanLimits } from '../../packages/prefab/src/oceanLimits';
import { PrefabEntityManager, type PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { SoundEmitter } from '../../packages/prefab/src/soundEmitter';
import { SEASTACK_ID, seastackPrefabs } from '../../packages/prefab/src/seastack';
import { WORLD_SCALE } from '../../packages/prefab/src/tile';
import { TurfMap, WORLD_TILES, type TurfTileSave } from '../../packages/prefab/src/turfMap';
import { Update } from '../../packages/prefab/src/update';
import { wortox } from '../../packages/prefab/src/wortox';
import { createBufferedAction, customArriveCheck } from '../../packages/stategraphs/src/actionfns';
import { collectPointActions } from '../../packages/stategraphs/src/componentactions';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { TheWorld } from '../../packages/prefab/src/TheWorld';

const DT = 1 / 30;
/** The boat's centre: open ocean from x 0 east, land west of it. */
const CENTER = 90;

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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function voyage() {
  const tiles: TurfTileSave[] = Array.from({ length: 1600 }, (_, i) => ({
    col: Math.floor(i / 20),
    row: (i % 20) - 10,
    tileId: WORLD_TILES.OCEAN_COASTAL,
  }));
  const turf = new TurfMap(960, tiles);
  TheWorld.BindMap(turf);
  const physics = new PhysicsWorld({ gravity: new CANNON.Vec3(0, -9.82, 0) });
  physics.limits = createOceanLimits(turf);
  const { instance: player, body, display } = wortox('/dst/data/anim', physics, {});
  await display.artLoaded();
  const displays = new PrefabDisplayGroup(new THREE.Scene());
  const prefabs = new PrefabEntityManager<string, PrefabInstance>(displays, '/dst/data/anim', { physics });
  prefabs.track(player);
  const platforms = TheWorld.AddComponent('walkableplatformmanager', new WalkablePlatformManager());
  prefabs.register({
    ...boatPrefabs({ spawnGroundItem: () => undefined }),
    ...seastackPrefabs(),
    ...mastMalbatrossPrefabs(),
  });
  const boat = prefabs.spawn(BOAT_ID, new THREE.Vector3(CENTER, 0, 0)) as BoatInstance;
  /** Puts the player `x` DST units east of the boat's centre, aboard from the next frame. */
  const board = (x: number) => {
    body.position.set(boat.position.x + x * WORLD_SCALE, body.position.y, boat.position.z);
    player.setPosition(body.position.x, 0, body.position.z);
    platforms.PostUpdate();
  };
  const frame = () => {
    physics.step(DT);
    player.setPosition(body.position.x, 0, body.position.z);
    scheduler.advance(DT);
    Update(DT);
    platforms.PostUpdate();
  };
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      frame();
    }
  };
  const inventory = createPickupInventory();
  const oar = inventory.entities.create({ itemId: 'oar', count: 1 });
  if (!oar.components.oar) {
    addComponent(oar, 'oar', Oar, 0.3, 2);
  }
  /** The action a right click at the point picks with the oar in hand, pushed as the locomotor pushes it on arrival. */
  const click = (x: number, z: number) => {
    const pos = new THREE.Vector3(x, 0, z);
    const [action] = collectPointActions(oar, player, pos, true);
    if (action !== 'ROW' && action !== 'ROW_FAIL') {
      return undefined;
    }
    const buffered = createBufferedAction(action, { doer: player as never, invobject: oar, pos });
    const arrived = customArriveCheck(buffered)?.() ?? true;
    if (arrived) {
      player.sg.pushBufferedAction(buffered);
    }
    return { action, arrived };
  };
  const dispose = () => {
    player.remove();
    prefabs.dispose();
    displays.dispose();
  };
  return { prefabs, player, body, platforms, boat, board, frame, run, oar, click, dispose };
}

it('rows the boat with who is aboard, drags it to rest, and keeps its velocity in the save', async () => {
  const s = await voyage();
  const { boat, player, body, run } = s;
  try {
    // Off a boat, or towards the deck, there is nothing to row.
    expect(s.click(CENTER + 30, 0)).toBeUndefined();
    s.board(3.6);
    expect(player.GetCurrentPlatform()).toBe(boat);
    expect(s.click(CENTER, 0)).toBeUndefined();
    // CheckRowRange: across the deck the player has to walk to that rim first.
    expect(s.click(CENTER - 30, 0)).toEqual({ action: 'ROW', arrived: false });

    const started = vi.fn();
    const stopped = vi.fn();
    boat.ListenForEvent('boat_start_moving', started);
    boat.ListenForEvent('boat_stop_moving', stopped);
    expect(s.click(CENTER + 30, 0)).toEqual({ action: 'ROW', arrived: true });
    expect(player.sg.stateName).toBe('row');
    expect(player.hasTag('is_rowing')).toBe(true);
    // Frame 8 commits the stroke: 0.3 units per second, less a little drag.
    run(6 * DT);
    expect(boat.components.boatphysics.GetVelocity()).toBe(0);
    run(4 * DT);
    const { velocity_x, velocity_z } = boat.components.boatphysics;
    expect(velocity_x).toBeGreaterThan(0.27);
    expect(velocity_x).toBeLessThanOrEqual(0.3);
    expect(velocity_z).toBeCloseTo(0);
    expect(boat.components.boatphysics.OnSave()).toMatchObject({ velocity_x, velocity_z });

    // The player keeps its place on the deck, and its own steps on a moving deck.
    const place = body.position.x - boat.position.x;
    run(1);
    expect(boat.position.x).toBeGreaterThan(CENTER + 0.1 * WORLD_SCALE);
    expect(body.position.x - boat.position.x).toBeCloseTo(place, 3);
    expect(player.position.x).toBeCloseTo(body.position.x, 3);
    for (let i = 0; i < 10; i++) {
      body.velocity.x = -3;
      s.frame();
    }
    expect(body.position.x - boat.position.x).toBeLessThan(place - 0.5);

    // BASE_DRAG 0.2 stops a single stroke within two seconds.
    run(2);
    expect(boat.components.boatphysics.GetVelocity()).toBe(0);
    expect(started).toHaveBeenCalledOnce();
    expect(stopped).toHaveBeenCalledOnce();
    expect(boat.position.z).toBeCloseTo(0);
  } finally {
    s.dispose();
  }
}, 60_000);

it('fails a stroke that interrupts the last one, and rows on once it is over', async () => {
  const s = await voyage();
  const { player, run } = s;
  try {
    s.board(3.6);
    const wetness = vi.spyOn(player.components.moisture!, 'DoDelta');
    s.click(CENTER + 30, 0);
    run(2 * DT);
    expect(s.click(CENTER + 30, 0)).toEqual({ action: 'ROW_FAIL', arrived: true });
    expect(player.sg.stateName).toBe('row_fail');
    expect(wetness).toHaveBeenCalledWith(9, undefined);
    expect(s.boat.components.boatphysics.GetVelocity()).toBe(0);
    // While it fails no other stroke is offered.
    expect(s.click(CENTER + 30, 0)).toBeUndefined();
    run(1.2);
    expect(player.hasTag('is_row_failing')).toBe(false);
    // Past row_medium's fourth frame the next stroke follows in time.
    s.click(CENTER + 30, 0);
    run(12 * DT);
    expect(s.click(CENTER + 30, 0)).toEqual({ action: 'ROW', arrived: true });
  } finally {
    s.dispose();
  }
}, 60_000);

it('bounces off a sea stack and slides along the shore instead of crossing either', async () => {
  const s = await voyage();
  const { boat, prefabs, run } = s;
  const { boatphysics, waterphysics } = boat.components;
  try {
    const stack = prefabs.spawn(SEASTACK_ID, new THREE.Vector3(CENTER + 8 * WORLD_SCALE, 0, 0));
    const hit = vi.fn();
    stack.ListenForEvent('hit_boat', (_inst, by) => hit(by));
    boatphysics.velocity_x = 4;
    run(1.5);
    expect(hit).toHaveBeenCalledExactlyOnceWith(boat);
    // waterphysics' restitution 0.75 leaves a quarter of the speed, still against the stack.
    expect(boatphysics.velocity_x).toBeLessThanOrEqual(1);
    const reach = (4 + stack.physics.GetRadius()!) * WORLD_SCALE;
    expect(boat.position.distanceTo(stack.position)).toBeGreaterThan(reach - 0.3);
    expect(waterphysics.restitution).toBe(0.75);

    // West into the land's overhang, a unit into the water; the southward half of the velocity goes on.
    boat.setPosition(6 * WORLD_SCALE, 0, 0);
    boat.physics.Teleport();
    boatphysics.velocity_x = -4;
    boatphysics.velocity_z = 4;
    run(1);
    expect(boat.position.x).toBeCloseTo(5 * WORLD_SCALE, 0);
    expect(boatphysics.velocity_x).toBeGreaterThan(-0.5);
    expect(boat.position.z).toBeGreaterThan(2 * WORLD_SCALE);
    expect(boat.components.health.IsDead()).toBe(false);
  } finally {
    s.dispose();
  }
}, 60_000);

it('sails along its rudder with an open sail, turns to a new course, and closes the sail to halt', async () => {
  const s = await voyage();
  const { boat, prefabs, run } = s;
  const { boatphysics } = boat.components;
  try {
    const inst = prefabs.spawn(MAST_MALBATROSS_ID, new THREE.Vector3(CENTER, 0, 0)) as MastMalbatrossInstance;
    const { mast } = inst.components;
    s.platforms.PostUpdate();
    run(DT);
    expect(mast.boat).toBe(boat);
    expect(boatphysics.masts.has(mast)).toBe(true);
    expect(mast.CalcSailForce()).toBe(0);
    mast.SailFurled();
    expect(mast.CalcSailForce()).toBe(MAST_MALBATROSS.SAIL_FORCE);
    run(5);
    expect(boatphysics.velocity_x).toBeGreaterThan(3);
    expect(boatphysics.velocity_x).toBeLessThanOrEqual(MAST_MALBATROSS.MAX_VELOCITY);
    expect(boat.hasTag('scarytoprey')).toBe(true);
    boatphysics.SetTargetRudderDirection(0, 1);
    run(6);
    expect(boatphysics.rudder_direction_z).toBeGreaterThan(0.95);
    expect(boatphysics.velocity_z).toBeGreaterThan(1);

    boatphysics.SetHalting(true);
    expect(mast.CalcSailForce()).toBe(0);
    boatphysics.AddEmergencyBrakeSource('test');
    // The step before the component's update still runs the last motor.
    run(DT);
    const { x, z } = boat.position;
    run(1);
    expect(boat.position).toMatchObject({ x, z });
    boatphysics.RemoveEmergencyBrakeSource('test');
    run(0.5);
    expect(boat.position.z).toBeGreaterThan(z);
  } finally {
    s.dispose();
  }
}, 60_000);

/** The part of the follow camera a focus source moves. */
class TestCamera implements FocusCamera {
  offset = new THREE.Vector3();
  gains: readonly [number, number, number] = [0, 0, 0];
  constructor() {
    this.SetDefault();
  }
  SetDefault(): void {
    this.offset.set(0, DEFAULT_CAMERA_OFFSET_Y, 0);
    this.gains = [4, 20, 1];
  }
  Snap(): void {}
  SetOffset(offset: THREE.Vector3): void {
    this.offset.copy(offset);
  }
  SetGains(pan: number, heading: number, distance: number): void {
    this.gains = [pan, heading, distance];
  }
  GetGains() {
    return this.gains;
  }
}

it('moves the camera to the boat, looks ahead and zooms out under sail, and gives it back ashore', async () => {
  const s = await voyage();
  const { boat, player, prefabs } = s;
  const camera = new TestCamera();
  const TheFocalPoint = focalpoint(player, camera);
  try {
    player.BindWorld({ ...player.worldServices, TheFocalPoint });
    const zooms: boolean[] = [];
    player.ListenForEvent('zoomcamera', (_inst, data) => {
      expect(data.zoom).toBe(0.25);
      zooms.push(data.zoomout === true);
    });
    const run = (seconds: number) => {
      for (let i = 0; i < Math.round(seconds / DT); i++) {
        s.frame();
        TheFocalPoint.components.focalpoint.CameraUpdate(DT);
      }
    };
    player.PushEvent('enableboatcamera', true);
    s.board(2);
    // The camera looks at the boat's centre, not at the player, and catches up slowly at first.
    expect(camera.offset.x).toBeCloseTo(-2 * WORLD_SCALE);
    expect(camera.offset.y).toBe(DEFAULT_CAMERA_OFFSET_Y);
    expect(camera.gains).toEqual([1.5, 20, 1]);

    const mast = prefabs.spawn(MAST_MALBATROSS_ID, new THREE.Vector3(CENTER, 0, 0)) as MastMalbatrossInstance;
    s.platforms.PostUpdate();
    run(DT);
    mast.components.mast.SailFurled();
    run(8);
    const ahead = player.position.x + camera.offset.x - boat.position.x;
    expect(ahead).toBeGreaterThan(WORLD_SCALE);
    expect(ahead).toBeLessThan(5 * WORLD_SCALE);
    expect(camera.gains[0]).toBeGreaterThan(3.9);
    expect(boat.doplatformcamerazoom.value()).toBe(true);
    // player_zooms runs from 0 to NUM_ZOOMS, both included.
    expect(zooms).toEqual(Array(21).fill(true));

    // Ashore the camera has its defaults again and zooms back in.
    s.body.position.set(CENTER - 200, s.body.position.y, 0);
    player.setPosition(CENTER - 200, 0, 0);
    s.platforms.PostUpdate();
    expect(player.GetCurrentPlatform()).toBeUndefined();
    expect(camera.offset.toArray()).toEqual([0, DEFAULT_CAMERA_OFFSET_Y, 0]);
    expect(camera.gains).toEqual([4, 20, 1]);
    scheduler.advance(10);
    expect(zooms.slice(21).length).toBeGreaterThan(20);
    expect(zooms.slice(21)).not.toContain(true);

    // With the boat camera off, boarding leaves the camera alone.
    player.PushEvent('enableboatcamera', false);
    s.board(2);
    expect(player.GetCurrentPlatform()).toBe(boat);
    expect(camera.offset.x).toBe(0);
  } finally {
    TheFocalPoint.remove();
    s.dispose();
  }
}, 60_000);

it('plays the sailing music by day as the boat picks up speed, and lets it fade out', async () => {
  const s = await voyage();
  const { boat, player } = s;
  const emitter = new SoundEmitter();
  const play = vi.spyOn(emitter, 'PlaySound');
  const intensity = vi.spyOn(emitter, 'SetParameter');
  const phase = createSignal('night');
  const music = new DynamicMusic(emitter, phase);
  music.StartPlayerListeners(player);
  const sail = (seconds: number) => {
    for (let i = 0; i < seconds * 2; i++) {
      boat.setPosition(boat.position.x + WORLD_SCALE, 0, 0);
      player.setPosition(boat.position.x, 0, 0);
      scheduler.advance(0.5);
    }
  };
  try {
    s.board(0);
    sail(2);
    expect(play).not.toHaveBeenCalled();
    scheduler.advance(1);
    phase.set('day');
    await Promise.resolve();
    // OnPhase: nothing starts for 15 seconds after the day has.
    scheduler.advance(16);
    sail(2);
    expect(play).toHaveBeenCalledExactlyOnceWith('turnoftides/music/sailing', 'busy');
    expect(intensity).toHaveBeenLastCalledWith('busy', 'intensity', 1);
    scheduler.advance(30);
    expect(intensity).toHaveBeenLastCalledWith('busy', 'intensity', 0);
    // The same theme goes on from where it faded.
    sail(1);
    expect(play).toHaveBeenCalledOnce();
    expect(intensity).toHaveBeenLastCalledWith('busy', 'intensity', 1);
    // The moonbase's danger music ends it, and none starts until that is over.
    music.TriggerMoonbase(1);
    expect(intensity).toHaveBeenLastCalledWith('busy', 'intensity', 0);
    expect(music.busytimer.value.status).toBe('stopped');
    scheduler.advance(1);
    sail(1);
    expect(music.busytimer.value.status).toBe('stopped');
  } finally {
    music.dispose();
    s.dispose();
  }
}, 60_000);
