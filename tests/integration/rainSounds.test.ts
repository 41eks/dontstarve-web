import * as THREE from 'three';
import { SpriteState } from '@dontstarve-web/display';
import { afterEach, expect, it, vi } from 'vitest';
import { EYEBRELLAHAT_ID } from '../../packages/prefab/src/eyebrellahat';
import { BARRIER_SOUND, RainEffect, UMBRELLA_RAIN_SOUND } from '../../packages/prefab/src/rain';
import { createSignal } from '../../packages/signals/src';
import { RainDome } from '../../packages/componets/src/raindome';
import { addComponent } from '../../packages/prefab/src/components';
import { PrefabInstance } from '../../packages/prefab/src/prefabInstance';
import { WORLD_SCALE } from '../../packages/prefab/src/tile';
import { testEnts } from '../fixtures/entsFixture';
import { createPickupInventory } from '../fixtures/pickupFixture';

const AMBIENT = 'dontstarve/AMB/rain';
/** The sounds playing now, with the ambience's last intensity. */
const { playing } = vi.hoisted(() => ({ playing: new Map<string, number | undefined>() }));
vi.mock('../../packages/prefab/src/sound', async original => ({
  ...(await original<object>()),
  PlaySound: vi.fn((path: string) => {
    playing.set(path, undefined);
    return {
      looping: true,
      isPlaying: () => playing.has(path),
      setVolume() {},
      setParameter: (_name: string, value: number) => playing.set(path, value),
      stop: () => playing.delete(path),
    };
  }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

it('plays the rain on a worn umbrella and quietens the ambience until it is off or the rain stops', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 404 })),
  );
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const rate = createSignal(1);
  const inventory = createPickupInventory();
  let underdome = false;
  const player = {
    get TheSim(): never {
      throw new Error('No dome is active');
    },
    components: { raindomewatcher: { IsUnderRainDome: () => underdome } },
  };
  const rain = new RainEffect({
    scene: new THREE.Scene(),
    dataBaseUrl: '/dst/data',
    animationBaseUrl: '/dst/data/anim',
    getFocus: () => new THREE.Vector3(),
    camera: new THREE.PerspectiveCamera(),
    rate,
    inventory,
    umbrellaSound: UMBRELLA_RAIN_SOUND,
    player,
  });
  const update = () => {
    // Shorter than a tick, so no splash is spawned.
    rain.update(1e-4, new THREE.Quaternion());
    return Object.fromEntries(playing);
  };
  try {
    expect(update()).toEqual({ [AMBIENT]: 1 });
    inventory.add(EYEBRELLAHAT_ID, 1);
    // Carried, it is not worn.
    expect(update()).toEqual({ [AMBIENT]: 1 });
    inventory.EquipFromInventory(inventory.FindItem(item => item.prefab === EYEBRELLAHAT_ID)!);
    expect(update()).toEqual({ [AMBIENT]: 0.6, [UMBRELLA_RAIN_SOUND]: undefined });
    // Under a dome its own sound replaces the umbrella's, rain or not.
    underdome = true;
    expect(update()).toEqual({ [AMBIENT]: 0.1, [BARRIER_SOUND]: undefined });
    rate.set(0);
    expect(update()).toEqual({ [BARRIER_SOUND]: undefined });
    underdome = false;
    rate.set(0.3);
    expect(update()).toEqual({ [UMBRELLA_RAIN_SOUND]: undefined });
    rate.set(0);
    expect(update()).toEqual({});
    rate.set(1);
    update();
    inventory.Unequip('head');
    expect(update()).toEqual({ [AMBIENT]: 1 });
  } finally {
    rain.dispose();
    inventory.dispose();
  }
  expect(playing.size).toBe(0);
});

it('splashes on the rim of a rain dome instead of under it', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 404 })),
  );
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const ents = testEnts();
  const umbrella = ents.track(new PrefabInstance('voidcloth_umbrella', new SpriteState({ name: 'idle' })));
  const inventory = createPickupInventory();
  const dome = addComponent(umbrella, 'raindome', RainDome);
  // Without its art a splash ends at once, so each is read as it joins the scene.
  const scene = new THREE.Scene();
  const distances: number[] = [];
  vi.spyOn(scene, 'add').mockImplementation(splash => {
    distances.push(splash.position.length() / WORLD_SCALE);
    return scene;
  });
  const rain = new RainEffect({
    scene,
    dataBaseUrl: '/dst/data',
    animationBaseUrl: '/dst/data/anim',
    getFocus: () => new THREE.Vector3(),
    camera: new THREE.PerspectiveCamera(),
    rate: createSignal(1),
    player: umbrella,
    inventory,
    umbrellaSound: UMBRELLA_RAIN_SOUND,
  });
  try {
    dome.Enable();
    // The effect that follows the rate runs.
    await Promise.resolve();
    for (let i = 0; i < 20; i++) {
      rain.update(0.3, new THREE.Quaternion());
    }
    expect(distances.length).toBeGreaterThan(0);
    for (const distance of distances) {
      expect(distance).toBeCloseTo(16);
    }
  } finally {
    rain.dispose();
    umbrella.remove();
    inventory.dispose();
    ents.dispose();
  }
});
