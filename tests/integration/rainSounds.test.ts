import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { EYEBRELLAHAT_ID } from '../../packages/prefab/src/eyebrellahat';
import { RainEffect, UMBRELLA_RAIN_SOUND } from '../../packages/prefab/src/rain';
import { createSignal } from '../../packages/signals/src';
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
  const rain = new RainEffect({
    scene: new THREE.Scene(),
    dataBaseUrl: '/dst/data',
    animationBaseUrl: '/dst/data/anim',
    getFocus: () => new THREE.Vector3(),
    camera: new THREE.PerspectiveCamera(),
    rate,
    inventory,
    umbrellaSound: UMBRELLA_RAIN_SOUND,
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
