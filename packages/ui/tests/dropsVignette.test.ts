import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { scheduler } from '@dontstarve-web/signals';
import type * as UiAnim from '@dontstarve-web/animation/uiAnim';
import { DropsVignette, type DropsOwner } from '../src/drops-vignette';

// The paddle_over art never arrives: the test reads the fade, not the picture.
vi.mock('@dontstarve-web/animation/uiAnim', async original => ({
  ...(await original<typeof UiAnim>()),
  loadUiAnim: () => new Promise(() => {}),
}));

beforeEach(() => {
  const context = new Proxy({}, { get: () => () => {}, set: () => true });
  vi.stubGlobal('document', {
    createElement: () => ({
      width: 1,
      height: 1,
      style: {},
      setAttribute() {},
      remove() {},
      getContext: () => context,
    }),
  });
  vi.stubGlobal('fetch', () => new Promise(() => {}));
});
afterEach(() => vi.unstubAllGlobals());

/** A player whose moisture.lua DoDelta pushes moisturedelta. */
function wetPlayer() {
  let listener: Parameters<DropsOwner['ListenForEvent']>[1] | undefined;
  let underdome = false;
  const owner: DropsOwner = {
    components: { raindomewatcher: { IsUnderRainDome: () => underdome } },
    ListenForEvent: (_event, fn) => {
      listener = fn;
      return () => (listener = undefined);
    },
  };
  return {
    owner,
    enterDome: () => (underdome = true),
    delta: (old: number, now: number) => listener?.(owner, { old, new: now }),
  };
}

function frames(drops: DropsVignette, count: number): void {
  for (let i = 0; i < count; i++) {
    drops.UpdateDrops();
  }
}

it('fades the drops in by 0.01 a frame while the player gets wetter, and out by 0.05 three seconds after', () => {
  const { owner, delta, enterDome } = wetPlayer();
  const drops = new DropsVignette(owner, '/anim');
  // Drying or the same moisture splashes nothing.
  delta(10, 5);
  delta(5, 5);
  frames(drops, 5);
  expect(drops.alpha).toBe(0);

  delta(5, 6);
  frames(drops, 30);
  expect(drops.alpha).toBeCloseTo(0.3);
  // Each wetter delta restarts the three seconds.
  scheduler.advance(2);
  delta(6, 7);
  scheduler.advance(2);
  // It stops at 1 or just above, as the sums of 0.01 land.
  frames(drops, 100);
  expect(drops.alpha).toBeCloseTo(1);

  scheduler.advance(1);
  frames(drops, 10);
  expect(drops.alpha).toBeCloseTo(0.5);
  frames(drops, 11);
  expect(drops.alpha).toBe(0);

  // Under a rain dome getting wetter ends the splash at once.
  delta(7, 8);
  frames(drops, 10);
  enterDome();
  delta(8, 9);
  frames(drops, 3);
  expect(drops.alpha).toBe(0);
  drops.dispose();
  // A disposed HUD hears no more moisture.
  delta(7, 8);
  frames(drops, 5);
  expect(drops.alpha).toBe(0);
});
