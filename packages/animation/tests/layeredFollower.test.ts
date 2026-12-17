import { expect, it } from 'vitest';
import type { ResolvedSprite } from '../src/animationAssets';
import type { AnimElement } from '../src/animationArchive';
import { resolveDressedFrame, SpriteMaterialDresser, type CompositeSpriteFrame } from '../src/spriteDressing';

const element = (imageHash: number, z: number, imageIndex = 0): AnimElement => ({
  imageHash,
  imageIndex,
  layerHash: imageHash,
  matrix: [0, 2, -2, 0, 10, 20],
  z,
});
const part = (imageHash: number): ResolvedSprite =>
  ({ element: { ...element(imageHash, 0), matrix: [1, 0, 0, 1, 0, 0] }, materials: [] }) as unknown as ResolvedSprite;

const [BODY, SOCKET, FIRE] = [1, 2, 3];

function drawn(composites: readonly CompositeSpriteFrame[], { imageIndex = 0, hidden = false, mirrored = false } = {}) {
  // File order is front to back: the body is drawn over the socket.
  return resolveDressedFrame([{ elements: [element(BODY, 0), element(SOCKET, 1, imageIndex)] }], {
    composites,
    mirrored,
    materials: new SpriteMaterialDresser(),
    visible: ({ imageHash }) => !hidden || imageHash !== SOCKET,
    resolveArt: element => ({ element, materials: [] }) as unknown as ResolvedSprite,
  });
}
const order = (parts: readonly ResolvedSprite[]) => parts.map(({ element }) => element.imageHash);

it("draws a layered follower right after its symbol's own art, in the symbol's transform", () => {
  const fire = { sprites: [part(FIRE)], symbol: SOCKET, offset: [5, 0] as const };
  const parts = drawn([fire]);
  expect(order(parts)).toEqual([SOCKET, FIRE, BODY]);
  // The offset is in the symbol's space, which the follower turns and scales with.
  expect(parts[1].element.matrix).toEqual([0, 2, -2, 0, 10, 30]);
  // Its own facing undoes the owner's mirror about the symbol's origin.
  expect(drawn([{ ...fire, ownFacing: true }], { mirrored: true })[1].element.matrix.map(v => v + 0)).toEqual([
    0, -2, -2, 0, 10, 30,
  ]);
  expect(order(drawn([fire], { hidden: true }))).toEqual([BODY]);
  // Its own SetLightOverride lights its parts, apart from those with a symbol light override.
  const lit = { ...fire, lightOverride: 0.1, sprites: [part(FIRE), { ...part(FIRE), lightOverride: 0.5 }] };
  expect(drawn([lit]).map(({ lightOverride }) => lightOverride)).toEqual([undefined, 0.1, 0.5, undefined]);
});

it('draws a layered follower only on the symbol frames it follows', () => {
  const fire = { sprites: [part(FIRE)], symbol: SOCKET, symbolFrames: [1, 3] as const };
  expect([0, 1, 2, 3].map(imageIndex => drawn([fire], { imageIndex }).length)).toEqual([2, 3, 3, 2]);
});
