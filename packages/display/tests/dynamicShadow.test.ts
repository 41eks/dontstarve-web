import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { renderScenePasses } from '../../animation/src/sceneRenderPass';
import { WORLD_SCALE } from '../../animation/src/units';
import { createEmptyEntity } from '../../prefab/src/prefabInstance';
import { displayShadows, DynamicShadows } from '../src/dynamicShadow';

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

afterEach(() => {
  vi.unstubAllGlobals();
});

it('draws the enabled shadows of the active, visible entities in the scene on the ground', async () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const shadows = new DynamicShadows(scene);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(await readFile(new URL(`../../../public${url}`, import.meta.url)))),
  );
  await shadows.load('/dst/data');
  const mesh = shadows.root.children[0] as THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  const shown = createEmptyEntity('shown'),
    unsized = createEmptyEntity('unsized'),
    held = createEmptyEntity('held');
  scene.add(shown.display.model, unsized.display.model);
  shown.instance.AddDynamicShadow().SetSize(2.2, 1.4);
  unsized.instance.AddDynamicShadow();
  held.instance.AddDynamicShadow().SetSize(1, 1);
  shown.instance.setPosition(30, 6, -12);
  const draw = async () => {
    await settle();
    scene.updateMatrixWorld();
    camera.updateMatrixWorld();
    renderScenePasses({} as THREE.WebGLRenderer, scene, camera, undefined);
    const { geometry } = mesh;
    return [...geometry.getAttribute('shadow').array.slice(0, geometry.instanceCount * 4)];
  };
  try {
    // Centred on the entity at any height. Without a size, or held out of the scene, nothing is drawn.
    const drawn = await draw();
    expect(drawn).toHaveLength(4);
    [30, -12, 2.2 * WORLD_SCALE, 1.4 * WORLD_SCALE].forEach((value, i) => expect(drawn[i]).toBeCloseTo(value, 4));

    // The width follows the camera's right.
    camera.rotation.y = Math.PI / 2;
    await draw();
    const right = mesh.material.uniforms.right.value as THREE.Vector2;
    expect(right.x).toBeCloseTo(0);
    expect(right.y).toBeCloseTo(-1);

    const { instance } = shown;
    const toggles: [off: () => void, on: () => void][] = [
      [() => instance.DynamicShadow!.Enable(false), () => instance.DynamicShadow!.Enable(true)],
      [() => instance.Hide(), () => instance.Show()],
      [() => instance.setActive(false), () => instance.setActive(true)],
      [() => instance.RemoveFromScene(), () => instance.ReturnToScene()],
    ];
    for (const [off, on] of toggles) {
      off();
      expect(await draw()).toHaveLength(0);
      on();
      expect(await draw()).toHaveLength(4);
    }

    // More shadows than the buffer first holds.
    const crowd = Array.from({ length: 100 }, () => createEmptyEntity('crowd'));
    for (const { instance, display } of crowd) {
      scene.add(display.model);
      instance.AddDynamicShadow().SetSize(1, 0.5);
    }
    expect(await draw()).toHaveLength(101 * 4);
    crowd.forEach(({ instance }) => instance.remove());
  } finally {
    for (const { instance } of [shown, unsized, held]) {
      instance.remove();
    }
    await settle();
    shadows.dispose();
  }
  expect(displayShadows().size).toBe(0);
  expect(scene.children).not.toContain(shadows.root);
});
