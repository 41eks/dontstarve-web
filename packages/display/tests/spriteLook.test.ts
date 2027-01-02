import { expect, it } from 'vitest';
import { SpriteState, type SpriteJson } from '../src/spriteState';
import { applySpriteLook } from '../src/spriteLook';
import type { DisplayEngine } from '../src/displayEngine';

/** An engine that records the calls it gets, in order. */
function recorder() {
  const calls: [string, ...unknown[]][] = [];
  const engine = new Proxy({} as DisplayEngine, {
    get:
      (_, name) =>
      (...args: unknown[]) =>
        void calls.push([String(name), ...args]),
  });
  return { engine, take: () => calls.splice(0) };
}
const jsonOf = (write: (sprite: SpriteState) => void): SpriteJson => {
  const sprite = new SpriteState({ name: 'idle' });
  write(sprite);
  return sprite.sprite.value;
};
const plain = jsonOf(() => {});
const dressed = jsonOf(sprite => {
  sprite.setColour([0.5, 0.5, 0.5]);
  sprite.setOpacity(0.4);
  sprite.setTint({ colour: [1, 0, 0], amount: 0.5 });
  sprite.setLightOverride(0.5);
  sprite.setPlaybackRate(2);
  sprite.setErosion(0.3);
  sprite.setAnimScale(-1, 1);
  sprite.setGround(0);
  sprite.setMeshOrder(-0.4);
  sprite.setDepthOffset(true);
  sprite.setVisualHeight(3);
});

it('gives a newly drawn sprite everything its json declares, though nothing in it changed', () => {
  const { engine, take } = recorder();
  applySpriteLook(engine, dressed, undefined, true);
  const all = take();
  expect(all.map(([name]) => name)).toEqual([
    'setColour',
    'setOpacity',
    'setTint',
    'setPlaybackRate',
    'setErosion',
    'setAnimScale',
    'setLightOverride',
    'setGround',
    'setMeshOrder',
    'setDepthOffset',
    'setVisualHeight',
  ]);
  applySpriteLook(engine, dressed, dressed, true);
  expect(take()).toEqual(all);
  applySpriteLook(engine, plain, undefined, true);
  expect(take()).toEqual([]);
});

it('sends only what changed, and the built value of what was cleared', () => {
  const { engine, take } = recorder();
  applySpriteLook(engine, dressed, dressed, false);
  expect(take()).toEqual([]);
  applySpriteLook(engine, { ...dressed, erosion: 0.6 }, dressed, false);
  expect(take()).toEqual([['setErosion', 0.6]]);
  applySpriteLook(engine, { ...plain, ground: dressed.ground, meshOrder: dressed.meshOrder }, dressed, false);
  expect(take()).toEqual([
    ['setColour', [1, 1, 1]],
    ['setOpacity', 1],
    ['setTint', { colour: [1, 1, 1], amount: 0 }],
    ['setPlaybackRate', 1],
    ['setErosion', 0],
    ['setAnimScale', 1, 1],
    ['setLightOverride', 0],
    ['setDepthOffset', false],
    ['setVisualHeight', 0],
  ]);
});
