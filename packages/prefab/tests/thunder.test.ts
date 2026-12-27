import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { dstUnitsToWorld } from '../../animation/src/units';
import { scheduler } from '../../componets/src/gameTimeScheduler';
import * as sound from '../src/sound';
import { fn as thunderClose } from '../src/thunder_close';
import { fn as thunderFar } from '../src/thunder_far';

afterEach(() => {
  sound.UpdateSoundListener(new THREE.Vector3());
  vi.restoreAllMocks();
});

it('plays thunder_close 10 DST units from the listener after its random delay, then thunder_far at it', () => {
  const play = vi
    .spyOn(sound, 'PlaySound')
    .mockReturnValue({ stop: vi.fn(), isPlaying: () => true, setVolume: vi.fn() });
  // delay = .1 + 0.5 * .2; _rand = math.random(255) = 128.
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  sound.UpdateSoundListener(new THREE.Vector3(5, 0, 7));

  const close = thunderClose();
  expect(close.hasTag('FX')).toBe(true);
  expect(close.persists).toBe(false);
  scheduler.advance(0.2 - 0.01);
  expect(play).not.toHaveBeenCalled();
  // OnInitRand at 0.2, OnRandDirty's task the frame after.
  scheduler.advance(0.1);
  expect(play).toHaveBeenCalledTimes(1);
  const [path, position] = play.mock.calls[0];
  const theta = (128 / 255) * 2 * Math.PI;
  expect(path).toBe('dontstarve/rain/thunder_close');
  expect((position as THREE.Vector3).x).toBeCloseTo(5 + dstUnitsToWorld(10 * Math.cos(theta)));
  expect((position as THREE.Vector3).z).toBeCloseTo(7 + dstUnitsToWorld(10 * Math.sin(theta)));
  expect(close.isValid()).toBe(true);
  scheduler.advance(1);
  expect(close.isValid()).toBe(false);
  expect(play).toHaveBeenCalledTimes(1);

  const far = thunderFar();
  scheduler.advance(0.05);
  expect(play).toHaveBeenLastCalledWith('dontstarve/rain/thunder_far', new THREE.Vector3(5, 0, 7));
  scheduler.advance(2);
  expect(far.isValid()).toBe(false);
});
