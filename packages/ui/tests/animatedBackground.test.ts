import { expect, it, vi } from 'vitest';
import type { Animation } from '@dontstarve-web/animation/animationAssets';
import type * as UiAnim from '@dontstarve-web/animation/uiAnim';
import { advanceAnimatedBackgrounds, AnimatedBackground } from '../src/animated-background';

function clip(name: string, frames: number): Animation {
  return {
    name,
    facing: 0,
    bankHash: 0,
    frameRate: 30,
    frames: Array.from({ length: frames }, (_, index) => ({
      elements: [{ imageHash: index, imageIndex: 0, layerHash: 0, matrix: [1, 0, 0, 1, 0, 0], z: 0 }],
    })),
  };
}

vi.mock('@dontstarve-web/animation/uiAnim', async original => ({
  ...(await original<typeof UiAnim>()),
  uiAnimBounds: () => ({ minX: -10, minY: -20, width: 30, height: 40 }),
  loadUiAnim: async () => ({
    buildPackage: { build: { name: 'panel', atlasNames: [], symbols: new Map() }, atlases: [] },
    atlases: [],
    animations: new Map([clip('open', 3), clip('close', 3)].map(entry => [entry.name, entry])),
    tinted: new Map(),
  }),
}));

function background() {
  const context = new Proxy({}, { get: () => () => {}, set: () => true });
  const canvas = { width: 1, height: 1, dataset: {}, getContext: () => context } as unknown as HTMLCanvasElement;
  const onLayout = vi.fn();
  return { canvas, onLayout, panel: new AnimatedBackground(canvas, '/anim/panel.zip', onLayout) };
}
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

it('plays the clip declared before its art loaded, holds it while paused and reports its end once', async () => {
  const { canvas, onLayout, panel } = background();
  const opened = vi.fn();
  panel.playOnce('open', opened);
  advanceAnimatedBackgrounds(1);
  await settle();
  expect(onLayout).toHaveBeenCalledExactlyOnceWith({ width: 30, height: 40, originX: 10, originY: 20 });
  expect(canvas.width).toBe(30);
  advanceAnimatedBackgrounds(0.05);
  // The open map autopauses the game: its frames advance by zero.
  for (let frame = 0; frame < 60; frame++) {
    advanceAnimatedBackgrounds(0);
  }
  expect(opened).not.toHaveBeenCalled();
  expect(canvas.dataset.playing).toBe('true');
  advanceAnimatedBackgrounds(0.06);
  advanceAnimatedBackgrounds(1);
  expect(opened).toHaveBeenCalledTimes(1);
  expect(canvas.dataset.playing).toBe('false');
  panel.dispose();
});

it('lets a finished clip replace its background and never completes a disposed one', async () => {
  const first = background();
  const second = background();
  const secondClosed = vi.fn();
  first.panel.playOnce('close', () => {
    first.panel.dispose();
    second.panel.dispose();
  });
  second.panel.playOnce('close', secondClosed);
  await settle();
  advanceAnimatedBackgrounds(1);
  advanceAnimatedBackgrounds(1);
  expect(secondClosed).not.toHaveBeenCalled();
});
