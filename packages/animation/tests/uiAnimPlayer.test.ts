import { expect, it, vi } from 'vitest';
import type { Animation } from '../src/animationAssets';
import type { UiAnimAsset } from '../src/uiAnim';
import { UiAnimPlayer, type UiAnimClip } from '../src/uiAnimPlayer';

const FRAME = 1000 / 30;

/** `pictures` numbers each frame's picture: equal numbers are identical frames. */
function clip(name: string, pictures: number[]): Animation {
  return {
    name,
    facing: 0,
    bankHash: 0,
    frameRate: 30,
    frames: pictures.map(picture => ({
      elements: [{ imageHash: picture, imageIndex: 0, layerHash: 0, matrix: [1, 0, 0, 1, 0, 0], z: 0 }],
    })),
  };
}

const asset: UiAnimAsset = {
  buildPackage: { build: { name: 'test', atlasNames: [], symbols: new Map() }, atlases: [] },
  atlases: [],
  animations: new Map(
    [clip('open', [0, 1, 2]), clip('idle', [0, 1]), clip('still', [0, 0, 0])].map(entry => [entry.name, entry]),
  ),
  tinted: new Map(),
};

const drawn = (player: UiAnimPlayer) => [player.picture.value?.animation.name, player.picture.value?.frame];

it('plays a queue, reports a finished clip once and repeats only the last looping clip', () => {
  const player = new UiAnimPlayer(asset);
  const complete = vi.fn();
  const open: UiAnimClip = { name: 'open', loop: false, complete };
  player.set({ clip: open, queue: [{ name: 'idle', loop: true }] });
  player.update(2.5 * FRAME);
  expect(drawn(player)).toEqual(['open', 2]);
  expect(complete).not.toHaveBeenCalled();
  player.update(FRAME);
  expect(drawn(player)).toEqual(['idle', 0]);
  player.update(FRAME);
  expect(drawn(player)).toEqual(['idle', 1]);
  player.update(FRAME);
  expect(drawn(player)).toEqual(['idle', 0]);
  expect(complete).toHaveBeenCalledTimes(1);
});

it('holds the last frame of a finished queue until a clip is pushed', () => {
  const player = new UiAnimPlayer(asset);
  const open: UiAnimClip = { name: 'open', loop: false };
  player.set({ clip: open, queue: [] });
  player.update(1000);
  expect(drawn(player)).toEqual(['open', 2]);
  player.set({ clip: open, queue: [{ name: 'idle', loop: false }] });
  expect(drawn(player)).toEqual(['idle', 0]);
});

it('keeps the same picture within a frame and between identical frames', () => {
  const player = new UiAnimPlayer(asset);
  player.set({ clip: { name: 'open', loop: false }, queue: [] });
  const first = player.picture.value;
  player.update(FRAME / 2);
  expect(player.picture.value).toBe(first);
  player.set({ clip: { name: 'still', loop: true }, queue: [] });
  const still = player.picture.value;
  player.update(2 * FRAME);
  player.update(5 * FRAME);
  expect(player.picture.value).toBe(still);
});
