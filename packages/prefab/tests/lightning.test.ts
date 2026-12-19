import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import * as sound from '../src/sound';
import { createTestWorldFx } from '../../../tests/fixtures/worldFxFixture';
import { scheduler } from '../../componets/src/gameTimeScheduler';

afterEach(() => {
  sound.UpdateSoundListener(new THREE.Vector3());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  );
  const volumes: number[] = [];
  const play = vi.spyOn(sound, 'PlaySound').mockImplementation(() => ({
    stop: vi.fn(),
    isPlaying: () => true,
    setVolume: volume => volumes.push(volume),
  }));
  return { fx: createTestWorldFx(new THREE.Scene()), play, volumes };
}

it('plays thunder at the bolt, then nearer the listener by distance, and removes the bolt after half a second', () => {
  const { fx, play, volumes } = setup();
  try {
    const listener = new THREE.Vector3(4, 0, 0);
    sound.UpdateSoundListener(listener);
    // 70 DST units east of the listener: k = (70 / 140)^2.
    const strike = new THREE.Vector3(4 + dstUnitsToWorld(70), 0, 0);
    fx.spawn('lightning', strike);
    expect(play).toHaveBeenCalledTimes(1);
    expect(play.mock.calls[0][0]).toBe('dontstarve/rain/thunder_close');
    expect(play.mock.calls[0][1]).toMatchObject({ x: strike.x, z: 0 });
    expect(fx.renderEntities).toHaveLength(1);

    // PlayThunderSound on the next tick: 10 DST units from the listener toward the bolt, at k * 1.1 * (k - 2) + 1.1.
    scheduler.advance(0);
    expect(play).toHaveBeenCalledTimes(2);
    expect(play.mock.calls[1][0]).toBe('dontstarve/rain/thunder_close');
    expect((play.mock.calls[1][1] as THREE.Vector3).x).toBeCloseTo(4 + dstUnitsToWorld(10));
    const k = 0.25;
    expect(volumes).toHaveLength(1);
    expect(volumes[0]).toBeCloseTo(k * 1.1 * (k - 2) + 1.1);

    scheduler.advance(0.4);
    expect(fx.renderEntities).toHaveLength(1);
    scheduler.advance(0.1);
    expect(fx.renderEntities).toHaveLength(0);

    // At 140 DST units and beyond the intensity is 0: no thunder at the listener.
    fx.spawn('lightning', new THREE.Vector3(4 + dstUnitsToWorld(150), 0, 0));
    scheduler.advance(0);
    expect(play).toHaveBeenCalledTimes(3);
  } finally {
    fx.dispose();
  }
});
