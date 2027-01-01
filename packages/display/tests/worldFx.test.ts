import { SpawnPrefab } from '../../prefab/src/SpawnPrefab';
import { bloomDraws } from '@dontstarve-web/animation/bloomedSprites';
import { bindTestCamera } from '../../../tests/fixtures/worldContentFixture';
import { prefabManager } from '../../../tests/fixtures/prefabManagerFixture';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { prewarmScenePasses, renderScenePasses } from '../../animation/src/sceneRenderPass';
import { prefabDisplay } from '../src/prefabDisplay';
import { PrefabDisplayGroup } from '../src/prefabDisplayGroup';
import { scheduler } from '../../componets/src/gameTimeScheduler';
import { prefabInstance } from '../../prefab/src/prefabInstance';
import type { SpriteState } from '../src/spriteState';
import { TurnFx, type ShatterFxInstance, worldFxPrefabs, type WorldFxPrefab } from '../../prefab/src/world_fx';
import { createTestWorldFx } from '../../../tests/fixtures/worldFxFixture';

beforeEach(() =>
  vi.stubGlobal(
    'fetch',
    async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url))),
  ),
);
afterEach(() => vi.unstubAllGlobals());

const camera = new THREE.OrthographicCamera(-20, 20, 20, -20, 0.1, 1000);
camera.position.set(0, 30, 30);
camera.lookAt(0, 0, 0);
const renderer = {
  domElement: new EventTarget(),
  capabilities: { maxTextureSize: 4096 },
  extensions: { has: () => false },
  getContext: () => ({ isContextLost: () => false }),
  initTexture() {},
  compile: () => new Set(),
  properties: { get: () => ({}) },
} as unknown as THREE.WebGLRenderer;

// The real archive decoder, atlas layout and instance batches; only browser canvas drawing is replaced in Node.
class Canvas {
  width = 0;
  height = 0;
  getContext() {
    return {
      createImageData: (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }),
      putImageData() {},
      setTransform() {},
      resetTransform() {},
      drawImage() {},
    };
  }
}

/** The scene's passes and painter, then the shared batches they drew. */
async function renderBatches(scene: THREE.Scene) {
  vi.stubGlobal('document', { createElement: () => new Canvas() });
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
    setTimeout(() => callback(performance.now()), 0),
  );
  await prewarmScenePasses(renderer, scene, camera);
  renderScenePasses(renderer, scene, camera);
  const batches: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  scene.traverse(object => {
    if (object instanceof THREE.InstancedMesh && object.name === 'ArchiveSpriteInstances:colour' && object.count > 0) {
      batches.push(object as (typeof batches)[number]);
    }
  });
  return batches;
}

async function spawned(
  fx: ReturnType<typeof createTestWorldFx>,
  prefab: WorldFxPrefab,
  position = new THREE.Vector3(),
) {
  await fx.preload(prefab);
  const before = new Set(fx.renderEntities.map(({ object }) => object));
  fx.spawn(prefab, position);
  const model = fx.renderEntities.find(({ object }) => !before.has(object))!.object;
  await prefabDisplay(model)!.artLoaded();
  const mesh = () => {
    let found: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial[]> | undefined;
    model.traverse(object => {
      if (object instanceof THREE.Mesh) {
        found = object as typeof found;
      }
    });
    return found!;
  };
  return { model, mesh, instance: prefabInstance(model)! };
}

it('draws a spawned fx in the shared batches, with the entity unturned at its foot point', async () => {
  const world = bindTestCamera();
  const scene = new THREE.Scene(),
    fx = createTestWorldFx(scene);
  try {
    const { model } = await spawned(fx, 'wortox_portal_jumpin_fx', new THREE.Vector3(3, 0, 6));
    fx.update(1 / 60, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2));
    // The one-shot only plays its clip: the shared batches draw it, turned to the camera in their shader.
    expect(prefabDisplay(model)!.drawnInstanced).toBe(true);
    const batches = await renderBatches(scene);
    expect(batches.reduce((count, mesh) => count + mesh.count, 0)).toBe(1);
    model.traverse(object => {
      if (object instanceof THREE.Mesh) {
        // Its own frame is only the picking proxy, never a second draw.
        expect(object.visible).toBe(false);
      }
    });
    expect(model.position.toArray()).toEqual([3, 0, 6]);
    expect(model.quaternion.angleTo(new THREE.Quaternion())).toBe(0);
  } finally {
    fx.dispose();
    world.unbind();
  }
});

it('keeps rendering when a mole move effect starts on a blank frame', async () => {
  const scene = new THREE.Scene(),
    fx = createTestWorldFx(scene);
  try {
    await spawned(fx, 'mole_move_fx');
    expect(await renderBatches(scene)).toEqual([]);

    fx.update(1 / 30, new THREE.Quaternion());
    const batches = await renderBatches(scene);
    expect(batches.reduce((count, mesh) => count + mesh.count, 0)).toBe(1);
  } finally {
    fx.dispose();
  }
});

it('removes an fx at animover, or the frames its source waits after it', async () => {
  const scene = new THREE.Scene(),
    fx = createTestWorldFx(scene),
    rotation = new THREE.Quaternion();
  const advance = (frames: number) => {
    for (let frame = 0; frame < frames; frame++) {
      scheduler.advance(1 / 30);
      fx.update(1 / 30, rotation);
    }
  };
  try {
    const portal = await spawned(fx, 'wortox_portal_jumpin_fx');
    const frames = portal.instance.sprite.numFrames;
    expect(frames).toBeGreaterThan(0);
    advance(frames + 1);
    expect(portal.instance.isRemoved).toBe(false);
    expect(portal.instance.sprite.currentAnimation).toBe('wortox_portal_jumpin');
    advance(2);
    expect(portal.instance.isRemoved).toBe(true);
    expect(fx.renderEntities).toEqual([]);
    expect(scene.children).toEqual([]);

    const explosion = await spawned(fx, 'lightning_rod_fx');
    advance(explosion.instance.sprite.numFrames + 1);
    expect(explosion.instance.isRemoved).toBe(true);
    expect(scene.children).toEqual([]);
  } finally {
    fx.dispose();
  }
});

it('plays the shatter of its level from its spawn and removes it at animover', async () => {
  const fx = createTestWorldFx(new THREE.Scene());
  try {
    await fx.preload('shatter');
    (fx.spawn('shatter', new THREE.Vector3()) as ShatterFxInstance).SetLevel(3);
    const model = fx.renderEntities[0].object;
    const inst = prefabInstance(model)!;
    expect(inst.isRemoved).toBe(false);
    expect(inst.sprite.currentAnimation).toBe('medium');
    const frames = inst.sprite.numFrames;
    expect(frames).toBeGreaterThan(1);
    for (let frame = 0; frame <= frames; frame++) {
      expect(inst.isRemoved).toBe(frame === frames);
      fx.update(1 / 30, new THREE.Quaternion());
    }
    expect(inst.isRemoved).toBe(true);
  } finally {
    fx.dispose();
  }
});

it('draws the source tint, alpha and final offset in the batches, and is released with the spawner', async () => {
  const scene = new THREE.Scene(),
    fx = createTestWorldFx(scene);
  try {
    const sanity = await spawned(fx, 'sanity_raise', new THREE.Vector3(-4, 0, 0));
    const smoke = await spawned(fx, 'die_fx', new THREE.Vector3(0, 0, 0));
    const lightning = await spawned(fx, 'lightning', new THREE.Vector3(4, 0, 0));
    const portal = await spawned(fx, 'wortox_portal_jumpout_fx', new THREE.Vector3(8, 0, 0));
    fx.update(0, new THREE.Quaternion());
    for (const { model } of [sanity, smoke, lightning, portal]) {
      expect(prefabDisplay(model)!.drawnInstanced).toBe(true);
    }
    const batches = await renderBatches(scene);
    // Of them only the lightning blooms, and the bloom buffer draws only its instances.
    const bloomed = () => {
      let count = 0;
      for (const draw of bloomDraws(scene)) {
        draw.traverse(object => {
          count += object instanceof THREE.InstancedMesh ? object.count : 0;
        });
      }
      return count;
    };
    expect(bloomed()).toBeGreaterThan(0);
    expect(bloomed()).toBeLessThan(batches.reduce((count, mesh) => count + mesh.count, 0));
    // die_fx's brown SetMultColour is its build's material colour, which the batch of that build draws with.
    expect(batches.some(mesh => Math.abs(mesh.material.color.r - 90 / 255) < 1e-6)).toBe(true);
    // sanity_raise's tintalpha is its instance's opacity.
    const opacities = batches.flatMap(mesh =>
      Array.from({ length: mesh.count }, (_, index) =>
        (mesh.geometry.getAttribute('spriteTint') as THREE.BufferAttribute).getW(index),
      ),
    );
    expect(opacities.some(opacity => Math.abs(opacity - 0.5) < 1e-6)).toBe(true);
    expect(lightning.instance.scale.x).toBe(2);
    // SetFinalOffset: drawn after what shares its foot, which a batched instance takes as sort layer 2.
    expect(portal.instance.sprite.sprite.value.depthOffset).toBe(true);
    expect(portal.instance.persists).toBe(false);
    expect(portal.instance.hasTag('FX')).toBe(true);
    lightning.instance.AnimState.ClearBloomEffectHandle();
    await new Promise(resolve => setTimeout(resolve, 0));
    await renderBatches(scene);
    expect(bloomed()).toBe(0);
    expect(prefabDisplay(lightning.model)!.drawnInstanced).toBe(true);
    fx.dispose();
    for (const { instance } of [sanity, smoke, lightning, portal]) {
      expect(instance.isRemoved).toBe(true);
    }
  } finally {
    fx.dispose();
  }
});

it('fades the chest upgrade dust once the chest has changed, and stretches only the taller one', async () => {
  const fx = createTestWorldFx(new THREE.Scene());
  try {
    const { instance } = await spawned(fx, 'chestupgrade_stacksize_fx');
    const colour = () => (instance.sprite as SpriteState).getMultColour();
    const expectColour = (expected: number[]) =>
      colour().forEach((channel, index) => expect(channel).toBeCloseTo(expected[index]));
    const advance = (frames: number) => {
      for (let frame = 0; frame < frames; frame++) {
        scheduler.advance(1 / 30);
      }
    };
    expectColour([0.5, 0.75, 1, 1]);
    advance(6);
    expectColour([0.5, 0.75 + 0.25 / 8, 1 - 0.4 / 8, 1]);
    advance(24);
    expectColour([0.5, 0.75 + (0.25 * 30) / 48, 1 - (0.4 * 30) / 48, 0.5]);
    advance(24);
    expectColour([0.5, 1, 0.6, 0]);
    advance(2);
    expectColour([0.5, 1, 0.6, 0]);
    const taller = await spawned(fx, 'chestupgrade_stacksize_taller_fx');
    expect(taller.instance.sprite.sprite.get().animScale).toEqual([1, 1.3]);
    expect(instance.sprite.sprite.get().animScale).toBeUndefined();
  } finally {
    fx.dispose();
  }
});

it('plays the leaf pile clips of leafpile.zip in the red build', async () => {
  const scene = new THREE.Scene(),
    fx = createTestWorldFx(scene);
  try {
    const { instance } = await spawned(fx, 'leafpile_red_shatter_fx');
    expect(instance.sprite.currentAnimation).toBe('leaves_shatter');
    expect(instance.sprite.numFrames).toBeGreaterThan(1);
    fx.update(1 / 30, new THREE.Quaternion());
    const batches = await renderBatches(scene);
    // One instance for each leaf of the frame.
    expect(batches.reduce((count, mesh) => count + mesh.count, 0)).toBeGreaterThan(1);
  } finally {
    fx.dispose();
  }
});

it('leaves an fx out of mouse targets, entity queries and saves', async () => {
  const scene = new THREE.Scene(),
    displays = new PrefabDisplayGroup(scene);
  const manager = prefabManager(displays, undefined, {}, worldFxPrefabs);
  try {
    await Promise.all([manager.preloadArt('explode_small'), manager.preloadArt('collapse_small')]);
    SpawnPrefab('explode_small', new THREE.Vector3(1, 0, 2));
    SpawnPrefab('collapse_small', new THREE.Vector3(1, 0, 2));
    // fx.lua tags its prefabs FX: they are in Ents, and the source's queries leave them out with that cant tag.
    expect(manager.FindEntities(1, 0, 2, 5)).toHaveLength(2);
    expect(manager.FindEntities(1, 0, 2, 5, [], ['FX'])).toEqual([]);
    const [explosion, collapse] = manager.renderEntities.map(({ object }) => prefabInstance(object)!);
    expect(explosion.sprite.loaded).toBe(true);
    expect(explosion.hasTag('NOCLICK')).toBe(false);
    expect(collapse.hasTag('NOCLICK')).toBe(true);
    expect(collapse.sprite.currentAnimation).toBe('collapse_small');
    expect(manager.exportRecords()).toEqual([]);
  } finally {
    manager.dispose();
    displays.dispose();
  }
});

it('turns a faced fx.lua effect with its rotation, and leaves a nofaced one a billboard', async () => {
  const scene = new THREE.Scene(),
    displays = new PrefabDisplayGroup(scene);
  const manager = prefabManager(displays, undefined, {}, worldFxPrefabs);
  try {
    // shock_arc_fx is eightfaced; honey_splash is nofaced.
    await Promise.all([manager.preloadArt('shock_arc_fx'), manager.preloadArt('honey_splash')]);
    TurnFx(SpawnPrefab('shock_arc_fx', new THREE.Vector3(1, 0, 2))!, 90);
    TurnFx(SpawnPrefab('honey_splash', new THREE.Vector3(1, 0, 2))!, 90);
    const [arc, splash] = manager.renderEntities.map(({ object }) => prefabInstance(object)!.sprite.sprite.get());
    expect([arc.facingRotation, arc.facingMode]).toEqual([90, 8]);
    expect(splash.facingRotation).toBeUndefined();
  } finally {
    manager.dispose();
    displays.dispose();
  }
});

it('attaches an effect to its parent, which it retires with, and to the symbol it follows', async () => {
  const scene = new THREE.Scene(),
    displays = new PrefabDisplayGroup(scene);
  const manager = prefabManager(displays, undefined, {}, worldFxPrefabs);
  try {
    await Promise.all([manager.preloadArt('explode_small'), manager.preloadArt('splash')]);
    const parent = manager.spawn('explode_small', new THREE.Vector3(1, 0, 2));
    const child = SpawnPrefab('splash')!;
    child.entityParent = parent;
    child.AddFollower().FollowSymbol(parent, 'swap_object', 0, -20);
    const [splash] = manager.FindEntities(1, 0, 2, 5).filter(entity => entity !== parent);
    expect(splash.entityParent).toBe(parent);
    expect(splash.getPosition().toArray()).toEqual([1, 0, 2]);
    expect([...(parent.sprite as SpriteState).peekFx().keys()]).toEqual([expect.stringMatching(/^splash:follower-/)]);
    parent.remove();
    expect(splash.isRemoved).toBe(true);
  } finally {
    manager.dispose();
    displays.dispose();
  }
});
