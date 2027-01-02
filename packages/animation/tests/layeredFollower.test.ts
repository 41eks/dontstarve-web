import * as THREE from 'three';
import { expect, it } from 'vitest';
import { smallHash, SpriteFrameRenderer, type ResolvedSprite } from '../src/animationAssets';
import { bloomDraws } from '../src/bloomedSprites';
import { AnimState, mergeAnimStates, resolveAnimState } from '../src/animState';
import type { AnimElement } from '../src/animationArchive';
import { NO_OCEAN_SHADING } from '../src/oceanShading';
import { SpriteStyle, type SpriteStyleValues } from '../src/spriteStyle';
import {
  resolveDressedFrame,
  SpriteMaterialDresser,
  symbolPoint,
  type CompositeSpriteFrame,
} from '../src/spriteDressing';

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

it("preserves each layered follower's symbol colour independently of the owner's colour and resets a white multiplier", () => {
  const socketHash = smallHash('socket');
  const state = new AnimState();
  const slot = new AnimState();
  state.SetSymbolMultColour('socket', 1, 0.5, 1, 0.6);
  slot.SetSymbolMultColour('socket', 0.5, 1, 1, 0.4);
  const parts = () =>
    resolveDressedFrame([{ elements: [element(BODY, 0), element(socketHash, 1)] }], {
      animState: resolveAnimState(mergeAnimStates([state.json.value, slot.json.value]), undefined).state,
      composites: [{ sprites: [{ ...part(FIRE), multColour: [1, 1, 1, 0.2] }], symbol: socketHash }],
      mirrored: false,
      materials: new SpriteMaterialDresser(),
      visible: () => true,
      resolveArt: element => ({ element, materials: [] }) as unknown as ResolvedSprite,
    });
  expect(parts().map(({ multColour }) => multColour)).toEqual([[0.5, 1, 1, 0.4], [1, 1, 1, 0.2], undefined]);
  slot.SetSymbolMultColour('socket', 1, 1, 1, 1);
  expect(parts().map(({ multColour }) => multColour)).toEqual([[1, 0.5, 1, 0.6], [1, 1, 1, 0.2], undefined]);
  state.SetSymbolMultColour('socket', 1, 1, 1, 1);
  expect(parts().map(({ multColour }) => multColour)).toEqual([undefined, [1, 1, 1, 0.2], undefined]);
});

it("gives the owner's style to its own parts, of whichever build, and not to a layered follower", () => {
  const [body, socket, fire] = Array.from({ length: 3 }, () => new THREE.MeshBasicMaterial({ transparent: true }));
  const style = new SpriteStyle();
  const dresser = new SpriteMaterialDresser(style);
  const parts = () =>
    resolveDressedFrame([{ elements: [element(BODY, 0), element(SOCKET, 1)] }], {
      composites: [{ sprites: [{ ...part(FIRE), materials: [fire] }], symbol: SOCKET }],
      mirrored: false,
      materials: dresser,
      visible: () => true,
      resolveArt: element =>
        ({ element, materials: [element.imageHash === BODY ? body : socket] }) as unknown as ResolvedSprite,
    }).map(({ materials }) => materials[0]);
  expect(parts()).toEqual([socket, fire, body]);
  style.set('colour', [0.5, 1, 1]);
  style.set('opacity', 0.4);
  expect(dresser.refresh()).toBe(true);
  const [ownSocket, follower, ownBody] = parts();
  expect(follower).toBe(fire);
  for (const material of [ownSocket, ownBody]) {
    expect(material).toMatchObject({ opacity: 0.4, color: { r: 0.5, g: 1, b: 1 } });
  }
  expect([socket, fire, body].map(({ opacity }) => opacity)).toEqual([1, 1, 1]);
  dresser.dispose();
});

it('gives its ocean shading and light override to private materials, and the shared ones back without them', () => {
  const shared = new THREE.MeshBasicMaterial({ transparent: true });
  const style = new SpriteStyle();
  const dresser = new SpriteMaterialDresser(style);
  const set = <K extends keyof SpriteStyleValues>(field: K, value: SpriteStyleValues[K]) => {
    style.set(field, value);
    return dresser.refresh();
  };
  expect(set('light', 0.4)).toBe(true);
  const [own] = dresser.dress([shared]);
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.basic.vertexShader,
    fragmentShader: THREE.ShaderLib.basic.fragmentShader,
  } as unknown as THREE.WebGLProgramParametersWithUniforms;
  own.onBeforeCompile(shader, undefined as unknown as THREE.WebGLRenderer);
  expect(shader.vertexShader).toContain('vSpriteLightOverride = max(spriteLightOverride, spriteLight);');
  expect(shader.vertexShader).toContain('dstShaderTime * 3.0');
  expect(shader.uniforms.spriteLight.value).toBe(0.4);
  // New values reach the compiled program, of the same material.
  expect(set('ocean', { float: [-0.05, 1, 1], blend: 0.6 })).toBe(false);
  expect(dresser.dress([shared])[0]).toBe(own);
  expect(shader.uniforms.dstFloatParams.value.toArray()).toEqual([-0.05, 1, 1]);
  expect(shader.uniforms.dstOceanBlend.value).toBe(0.6);
  expect(set('light', 0)).toBe(false);
  expect(set('ocean', NO_OCEAN_SHADING)).toBe(true);
  expect(dresser.dress([shared])[0]).toBe(shared);
  dresser.dispose();
});

it("draws a child before or after all of its owner's art, clear of the owner's style and the pointer", () => {
  const matrix: [number, number, number, number, number, number] = [2, 0, 0, 2, 7, 0];
  const child = { behind: false, position: [0, 0, 0], scale: [1, 1] } as const;
  const parts = resolveDressedFrame([{ elements: [element(BODY, 0), element(SOCKET, 1)] }], {
    composites: [
      { sprites: [{ ...part(FIRE), bloom: true }], child, lightOverride: 0.2 },
      { sprites: [part(4)], child: { ...child, behind: true } },
    ],
    mirrored: true,
    bloom: false,
    materials: new SpriteMaterialDresser(),
    childMatrix: () => matrix,
    visible: () => true,
    resolveArt: element => ({ element, materials: [] }) as unknown as ResolvedSprite,
  });
  expect(order(parts)).toEqual([4, SOCKET, BODY, FIRE]);
  expect(parts[3]).toMatchObject({ unpickable: true, bloom: true, lightOverride: 0.2, element: { matrix } });
  expect(parts[1].unpickable).toBeUndefined();
});

it("picks and blooms a frame's parts apart", () => {
  const image = { x: 0, y: 0, width: 2, height: 2, bbx: 0, bby: 0, canvasWidth: 2, canvasHeight: 2 };
  const quad = (x: number, more: Partial<ResolvedSprite>) =>
    ({
      element: { ...element(BODY, 0), matrix: [1, 0, 0, 1, x, 0] },
      image,
      materials: [new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })],
      ...more,
    }) as unknown as ResolvedSprite;
  const scene = new THREE.Scene();
  const visual = new THREE.Group();
  scene.add(visual);
  const renderer = new SpriteFrameRenderer(visual);
  renderer.show([quad(0, {}), quad(10, { unpickable: true, bloom: true })]);
  scene.updateMatrixWorld();
  const hits = (x: number) =>
    new THREE.Raycaster(new THREE.Vector3(x, 0.1, 5), new THREE.Vector3(0, 0, -1)).intersectObject(scene).length;
  expect([hits(0.2), hits(10.2)]).toEqual([1, 0]);
  // The bloom buffer draws the one part of this frame, where the frame stands, and nothing while it is hidden.
  const [bloom] = bloomDraws(scene) as THREE.Mesh<THREE.BufferGeometry, THREE.Material[]>[];
  expect(bloom.material.map(({ visible }) => visible)).toEqual([false, true]);
  visual.visible = false;
  expect(bloomDraws(scene)).toEqual([]);
  visual.visible = true;
  renderer.show([quad(0, {})]);
  expect(bloomDraws(scene)).toEqual([]);
  renderer.dispose();
});

it("finds a followed point in a frame by the last element of the symbol's followed frames", () => {
  const elements = [
    element(SOCKET, 0, 1),
    { ...element(SOCKET, 1, 2), matrix: [1, 0, 0, 1, 3, 4] as AnimElement['matrix'] },
  ];
  expect(symbolPoint(elements, { symbol: SOCKET, x: 1, y: 2 })).toEqual([4, 6]);
  // In the symbol's space: turned and scaled with it.
  expect(symbolPoint(elements, { symbol: SOCKET, x: 1, y: 2, frames: [1, 2] })).toEqual([6, 22]);
  expect(symbolPoint(elements, { symbol: FIRE, x: 0, y: 0 })).toBeUndefined();
});
