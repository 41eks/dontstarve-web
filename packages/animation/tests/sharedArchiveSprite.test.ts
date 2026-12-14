import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ArchiveSpriteAssets, createSharedArchiveSprite, type ArchiveSprite } from '../src/archiveSprite';
import { SPRITE_SCALE } from '../src/units';
import { isSpriteEntityRendered, spriteRenderOrderKey, updateSpriteRenderOrders } from '../src/renderOrder';

beforeEach(() =>
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  ),
);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const definition = {
  animationArchive: 'mushroom_tree_tall.zip',
  buildArchives: ['mushroom_tree_tall.zip', 'mushroom_tree_tall_bloom.zip'],
  bank: 'mushroom_tree',
  hiddenSymbols: [1, 2, 3].flatMap(index => [`swap_acidglob${index}`, `swap_acidglob_bloom${index}`]),
  animation: 'idle_loop',
  loop: true,
};
const mesh = (sprite: ArchiveSprite) =>
  sprite.model.children[0].children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial[]>;
function finish(sprite: ArchiveSprite, next: string) {
  for (let i = 0; i < 300 && sprite.currentAnimation !== next; i++) {
    sprite.update(0.1);
  }
  expect(sprite.currentAnimation).toBe(next);
}

it('changes baked animation geometry without invalidating static transforms, and updates them on movement or camera turns', async () => {
  const assets = new ArchiveSpriteAssets();
  const sprite = await createSharedArchiveSprite(assets, definition, { instancedAnimations: ['idle_loop'] });
  const scene = new THREE.Scene();
  scene.add(sprite.model);
  const update = vi.spyOn(sprite.model.children[0], 'updateMatrixWorld');
  try {
    scene.updateMatrixWorld();
    expect(isSpriteEntityRendered(sprite.model)).toBe(false); // The idle batch owns sorting.
    const initialVisits = update.mock.calls.length;
    const firstFrame = mesh(sprite).geometry;
    sprite.setFrame(5);
    scene.updateMatrixWorld();
    expect(mesh(sprite).geometry).not.toBe(firstFrame);
    expect(update).toHaveBeenCalledTimes(initialVisits);
    sprite.playOnce('chop');
    scene.updateMatrixWorld();
    expect(isSpriteEntityRendered(sprite.model)).toBe(true);
    updateSpriteRenderOrders([{ object: sprite.model, footPosition: sprite.model.position }], new THREE.Matrix4());
    expect(sprite.model.children[0].renderOrder).toBe(spriteRenderOrderKey(sprite.model.position, new THREE.Matrix4()));
    expect(update).toHaveBeenCalledTimes(initialVisits);
    sprite.model.position.set(30, 0, 60);
    sprite.refreshTransform();
    scene.updateMatrixWorld();
    expect(mesh(sprite).matrixWorld.elements[12]).toBe(30);
    expect(update).toHaveBeenCalledTimes(initialVisits + 1);
    const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.5);
    sprite.faceCamera(rotation);
    scene.updateMatrixWorld();
    expect(update).toHaveBeenCalledTimes(initialVisits + 2);
    sprite.start('idle_loop');
    expect(isSpriteEntityRendered(sprite.model)).toBe(false);
  } finally {
    sprite.dispose();
    assets.dispose();
  }
});

it('scales and mirrors the art alone with AnimState:SetScale, keeping it batched and across redrawn frames', async () => {
  const assets = new ArchiveSpriteAssets();
  const sprite = await createSharedArchiveSprite(assets, definition, { instancedAnimations: ['idle_loop'] });
  const scene = new THREE.Scene();
  scene.add(sprite.model);
  const visual = sprite.model.children[0];
  try {
    scene.updateMatrixWorld();
    const before = visual.matrixWorld.clone();
    sprite.setAnimScale(-0.5, 2);
    expect(visual.scale.toArray()).toEqual([-0.5 * SPRITE_SCALE, -2 * SPRITE_SCALE, SPRITE_SCALE]);
    // The entity's own transform stays; the static billboard's visual takes the new scale at once.
    expect(sprite.model.scale.toArray()).toEqual([1, 1, 1]);
    scene.updateMatrixWorld();
    expect(visual.matrixWorld.elements[0]).toBeCloseTo(-0.5 * before.elements[0]);
    // Still drawn by the idle batch, which takes the scale from the visual.
    expect(isSpriteEntityRendered(sprite.model)).toBe(false);
    sprite.setFrame(5);
    sprite.playOnce('chop');
    expect(visual.scale.x).toBe(-0.5 * SPRITE_SCALE);
    sprite.setAnimScale(1, 1);
    expect(visual.scale.toArray()).toEqual([SPRITE_SCALE, -SPRITE_SCALE, SPRITE_SCALE]);
  } finally {
    sprite.dispose();
    assets.dispose();
  }
});

it('shares idle, work and fall frames across tinted trees while playback and resource lifetimes stay independent', async () => {
  const assets = new ArchiveSpriteAssets();
  const first = await createSharedArchiveSprite(assets, definition, { colour: [0.5, 0.5, 0.5] });
  const second = await createSharedArchiveSprite(assets, definition, { colour: [0.9, 0.9, 0.9] });
  try {
    const sharedIdle = mesh(first).geometry;
    expect(mesh(second).geometry).toBe(sharedIdle);
    expect(mesh(first).material[0]).not.toBe(mesh(second).material[0]);
    expect(mesh(first).material[0].map).toBe(mesh(second).material[0].map);
    expect(mesh(first).material[0].color.r).toBeCloseTo(0.5);
    expect(mesh(second).material[0].color.r).toBeCloseTo(0.9);
    first.setFrame(5);
    expect(mesh(first).geometry).not.toBe(mesh(second).geometry);
    second.setFrame(5);
    expect(mesh(first).geometry).toBe(mesh(second).geometry);
    const idlePositions = [...mesh(second).geometry.getAttribute('position').array];
    first.playOnce('chop', () => first.start('idle_loop'));
    const workGeometry = mesh(first).geometry;
    expect(workGeometry).not.toBe(mesh(second).geometry);
    expect(first.currentAnimation).toBe('chop');
    expect(second.currentAnimation).toBe('idle_loop');
    second.playOnce('chop');
    expect(mesh(second).geometry).toBe(workGeometry);
    second.start('idle_loop');
    second.setFrame(5);
    // A second hit restarts the local work animation without affecting other trees.
    first.update(0.1);
    first.playOnce('chop', () => first.start('idle_loop'));
    finish(first, 'idle_loop');
    first.setFrame(5);
    expect(mesh(first).geometry).toBe(mesh(second).geometry);
    expect([...mesh(second).geometry.getAttribute('position').array]).toEqual(idlePositions);
    first.playOnce('fall', () => first.start('idle_stump'));
    const fallGeometry = mesh(first).geometry;
    finish(first, 'idle_stump');
    expect(second.currentAnimation).toBe('idle_loop');
    second.playOnce('fall', () => second.start('idle_stump'));
    expect(mesh(second).geometry).toBe(fallGeometry);
    finish(second, 'idle_stump');
    expect(mesh(first).geometry).toBe(mesh(second).geometry);

    const sharedStump = mesh(second).geometry;
    const sharedDisposed = vi.fn(),
      workDisposed = vi.fn(),
      textureDisposed = vi.fn();
    sharedStump.addEventListener('dispose', sharedDisposed);
    workGeometry.addEventListener('dispose', workDisposed);
    mesh(second).material[0].map!.addEventListener('dispose', textureDisposed);
    first.dispose();
    expect(workDisposed).not.toHaveBeenCalled();
    expect(sharedDisposed).not.toHaveBeenCalled();
    expect(textureDisposed).not.toHaveBeenCalled();
    second.setFrame(0);
    expect(mesh(second).geometry).toBe(sharedStump);
    second.dispose();
    expect(sharedDisposed).not.toHaveBeenCalled();
    assets.dispose();
    await Promise.resolve();
    expect(sharedDisposed).toHaveBeenCalledOnce();
    expect(workDisposed).toHaveBeenCalledOnce();
    expect(textureDisposed).toHaveBeenCalledOnce();
  } finally {
    first.dispose();
    second.dispose();
    assets.dispose();
  }
});

it('keeps bloom builds and hidden-symbol variants separate without changing neighbouring trees', async () => {
  const assets = new ArchiveSpriteAssets();
  const first = await createSharedArchiveSprite(assets, definition);
  const second = await createSharedArchiveSprite(assets, definition);
  try {
    const normal = mesh(second).geometry;
    first.setBuildArchive('mushroom_tree_tall_bloom.zip');
    expect(mesh(first).geometry).not.toBe(normal);
    expect(mesh(second).geometry).toBe(normal);
    second.setBuildArchive('mushroom_tree_tall_bloom.zip');
    const bloom = mesh(first).geometry;
    expect(mesh(second).geometry).toBe(bloom);
    // Appearance changes during a one-shot clip must still select the new idle cache on return.
    first.playOnce('chop', () => first.start('idle_loop'));
    first.setBuildArchive('mushroom_tree_tall.zip');
    finish(first, 'idle_loop');
    expect(mesh(second).geometry).toBe(bloom);
    expect(mesh(first).geometry).not.toBe(bloom);
    second.setBuildArchive('mushroom_tree_tall.zip');
    first.setFrame(0);
    second.setFrame(0);
    const normalAgain = mesh(first).geometry;
    expect(mesh(second).geometry).toBe(normalAgain);
    first.setSymbolHidden('trnk_top', true);
    expect(mesh(first).geometry.drawRange.count).toBeLessThan(normalAgain.drawRange.count);
    expect(mesh(second).geometry).toBe(normalAgain);
    second.setSymbolHidden('trnk_top', true);
    expect(mesh(first).geometry).toBe(mesh(second).geometry);
    first.setSymbolHidden('trnk_top', false);
    expect(mesh(first).geometry).toBe(normalAgain);
  } finally {
    first.dispose();
    second.dispose();
    assets.dispose();
  }
});

it('shares birch appearances across private tints and changes leaf overrides without restarting work or changing neighbours', async () => {
  const assets = new ArchiveSpriteAssets();
  const definition = {
    animationArchive: 'tree_leaf_tall.zip',
    buildArchives: ['tree_leaf_trunk_build.zip', 'tree_leaf_green_build.zip', 'tree_leaf_red_build.zip'],
    bank: 'tree_leaf',
    animation: 'sway1_loop_tall',
    loop: true,
    symbolOverrides: { swap_leaves: { archive: 'tree_leaf_green_build.zip', symbol: 'swap_leaves' } },
    hiddenSymbols: ['mouseover', 'snow'],
  };
  const first = await createSharedArchiveSprite(assets, definition, {
    colour: [0.6, 0.6, 0.6],
    instancedAnimations: ['sway1_loop_tall'],
  });
  const second = await createSharedArchiveSprite(assets, definition, {
    colour: [0.9, 0.9, 0.9],
    instancedAnimations: ['sway1_loop_tall'],
  });
  try {
    for (const sprite of [first, second]) {
      sprite.setBuildArchive('tree_leaf_trunk_build.zip');
    }
    const green = mesh(second).geometry;
    expect(mesh(first).geometry).toBe(green);
    expect(mesh(first).visible).toBe(false);
    first.setColour([1, 1, 1]);
    expect(mesh(first).geometry).toBe(green);
    expect(mesh(first).material[0].color.r).toBe(1);
    expect(mesh(second).material[0].color.r).toBeCloseTo(0.9);
    const finished = vi.fn(() => first.start('sway1_loop_tall'));
    first.playOnce('chop_tall', finished);
    first.update(0.1);
    first.setSymbolOverride('swap_leaves', 'tree_leaf_red_build.zip');
    expect(first.currentAnimation).toBe('chop_tall');
    expect(mesh(first).visible).toBe(true);
    expect(mesh(second).geometry).toBe(green);
    finish(first, 'sway1_loop_tall');
    expect(finished).toHaveBeenCalledOnce();
    const red = mesh(first).geometry;
    expect(red).not.toBe(green);
    first.setSymbolOverride('swap_leaves');
    expect(mesh(first).geometry).not.toBe(red);
    expect(mesh(first).material).toHaveLength(1);
    expect(mesh(second).geometry).toBe(green);
    first.setSymbolOverride('swap_leaves', 'tree_leaf_red_build.zip');
    expect(mesh(first).geometry).toBe(red);
    expect(mesh(first).visible).toBe(false);
  } finally {
    first.dispose();
    second.dispose();
    assets.dispose();
  }
});
