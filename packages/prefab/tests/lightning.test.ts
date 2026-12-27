import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { dstUnitsToWorld } from '@dontstarve-web/animation/units';
import * as sound from '../src/sound';
import { createTestWorldFx } from '../../../tests/fixtures/worldFxFixture';
import { scheduler } from '../../componets/src/gameTimeScheduler';
import { SpriteState } from '@dontstarve-web/display';
import { fixedCamera } from '../src/followcamera';
import type { LightningViewer } from '../src/lightning';
import { PlayerInstance, fns_ShakeCamera } from '../src/player_common';

afterEach(() => {
  sound.UpdateSoundListener(new THREE.Vector3());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup(AllPlayers?: () => readonly LightningViewer[]) {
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
  return { fx: createTestWorldFx(new THREE.Scene(), AllPlayers), play, volumes };
}

/** A player with a HUD whose TheCamera records its shakes, as the scene binds the local player. */
function viewer() {
  const player = new PlayerInstance('wilson', new SpriteState({ name: 'idle_loop', billboard: true }));
  player.HUD = {} as PlayerInstance['HUD'];
  const Shake = vi.fn();
  player.BindWorld({ TheCamera: { ...fixedCamera(45), Shake } });
  player.ShakeCamera = (mode, duration, speed, scale, source_or_pt, maxDist) =>
    fns_ShakeCamera(player, mode, duration, speed, scale, source_or_pt, maxDist);
  return { player, Shake };
}

it('shakes the camera of a player with a HUD, by the source distance and with net_byte precision', () => {
  const { player, Shake } = viewer();
  // easing.outQuad(0.25, 1, -1, 1) = 0.5625 at half of maxDist; 0.7 s and 0.02 s rounded to 16ths and 256ths.
  player.ShakeCamera('FULL', 0.7, 0.02, 1, new THREE.Vector3(dstUnitsToWorld(5), 0, 0), 10);
  expect(Shake).toHaveBeenLastCalledWith('FULL', 11 / 16, 5 / 256, 18 / 32);
  // Beyond maxDist the scale is 0 and nothing shakes; without a HUD neither.
  player.ShakeCamera('FULL', 0.7, 0.02, 1, new THREE.Vector3(dstUnitsToWorld(20), 0, 0), 10);
  player.HUD = undefined;
  player.ShakeCamera('FULL', 0.7, 0.02, 1);
  expect(Shake).toHaveBeenCalledOnce();
});

it('shakes each player by its distance from the bolt the frame after it strikes', () => {
  const near = viewer();
  const far = viewer();
  far.player.setPosition(dstUnitsToWorld(200), 0, 0);
  const { fx } = setup(() => [near.player, far.player]);
  try {
    // 70 of LIGHTNING_MAX_DIST_SQ's 140 DST units: k = 0.25, intensity = 0.75^3, scale intensity / 3.
    fx.spawn('lightning', new THREE.Vector3(-dstUnitsToWorld(70), 0, 0));
    expect(near.Shake).not.toHaveBeenCalled();
    scheduler.advance(0);
    const scale = Math.floor((0.75 ** 3 / 3) * 32 + 0.5) / 32;
    expect(near.Shake).toHaveBeenCalledExactlyOnceWith('FULL', 11 / 16, 5 / 256, scale);
    expect(far.Shake).not.toHaveBeenCalled();
  } finally {
    fx.dispose();
  }
});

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
