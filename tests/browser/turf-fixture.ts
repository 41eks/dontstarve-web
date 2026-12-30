import { createTestWorldSources } from '../fixtures/worldSources';
import { bindWorldContent } from '@dontstarve-web/signals';
import * as THREE from 'three';
import { prefabDisplay } from '../../packages/display/src';
import { createTurfGround } from '../../packages/prefab/src/turf';
import { TILE_SIZE, snapToTileCenter } from '../../packages/prefab/src/tile';
import { itemAt, ItemWorldFixture } from '../fixtures/itemWorldFixture';
import { createPickupInventory } from '../fixtures/pickupFixture';
import { renderSceneWithPasses } from '../../packages/animation/src/sceneRenderPass';

export async function checkTurfOcclusion() {
  bindWorldContent(createTestWorldSources());
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0000ff);
  scene.add(new THREE.AmbientLight(0xffffff, Math.PI));
  const ground = await createTurfGround({ assetBaseUrl: '/dst/data', noiseTexture: 'Ground_noise_deciduous' });
  const feet = new THREE.Vector3(6, 0, 6);
  // A woodfloor overlay on the nine tiles around the feet, painted over the base terrain at its height.
  const overlay = await createTurfGround({
    assetBaseUrl: '/dst/data',
    noiseTexture: 'noise_woodfloor',
    size: 3 * TILE_SIZE,
  });
  const center = snapToTileCenter(feet);
  overlay.position.set(center.x, feet.y, center.z);
  overlay.renderOrder = -1;
  // Solid colours make the complete framebuffer comparable to a sprite-only
  // reference. Add the overlay first to exercise explicit terrain ordering.
  for (const [mesh, color] of [
    [ground, 0x00ff00],
    [overlay, 0x0000ff],
  ] as const) {
    const material = mesh.material as THREE.MeshLambertMaterial;
    material.map = null;
    material.color.set(color);
    material.needsUpdate = true;
  }
  scene.add(overlay, ground);
  const renderer = new THREE.WebGLRenderer();
  const target = new THREE.WebGLRenderTarget(256, 256);
  renderer.setRenderTarget(target);
  const camera = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 200);
  const reference = new Uint8Array(256 * 256 * 4);
  const actual = new Uint8Array(reference.length);
  const inventory = createPickupInventory();
  const world = new ItemWorldFixture(
    scene,
    new THREE.PerspectiveCamera(),
    undefined,
    inventory,
    '/dst/data/anim',
    new THREE.Group(),
  );
  const failures: string[] = [];
  let comparisons = 0;
  try {
    for (const id of ['meatballs', 'log', 'torch', 'wall_stone_item']) {
      const model = world.spawnFromSave(`turf:${id}`, { itemId: id, count: 1, name: id, icon: '' }, feet);
      await prefabDisplay(model)!.artLoaded();
      world.archives.instancedSprites.flush(renderer);
      for (const pitch of [30, 60]) {
        for (const heading of [0, 45, 90]) {
          const p = THREE.MathUtils.degToRad(pitch),
            h = THREE.MathUtils.degToRad(heading);
          camera.position
            .copy(feet)
            .add(new THREE.Vector3(Math.cos(p) * Math.cos(h) * 50, Math.sin(p) * 50, Math.cos(p) * Math.sin(h) * 50));
          camera.lookAt(feet);
          model.quaternion.copy(camera.quaternion);
          ground.visible = overlay.visible = false;
          renderSceneWithPasses(renderer, scene, camera);
          renderer.readRenderTargetPixels(target, 0, 0, 256, 256, reference);
          if (!reference.some((value, i) => i % 4 < 2 && value > 10)) {
            failures.push(`${id}:missing art`);
          }
          ground.visible = overlay.visible = true;
          renderSceneWithPasses(renderer, scene, camera);
          renderer.readRenderTargetPixels(target, 0, 0, 256, 256, actual);
          comparisons++;
          if (actual.some((value, i) => value !== reference[i])) {
            failures.push(`${id}:${pitch}:${heading}`);
          }
        }
      }
      itemAt(model).remove();
    }
  } finally {
    world.dispose();
    inventory.dispose();
    target.dispose();
    renderer.dispose();
  }
  return { comparisons, failures };
}
