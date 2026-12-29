import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { VfxEffect, type VfxEmitterJson } from '../src/vfx';

const emitter = (blendMode: VfxEmitterJson['blendMode']): VfxEmitterJson => ({
  texture: 'fx/torchfire.tex',
  maxParticles: 4,
  maxLifetime: 1,
  blendMode,
  uvFrameWidth: 1,
  sortOffset: 0,
  colourEnvelope: [[0, [1, 1, 1, 1]]],
  scaleEnvelope: [[0, [1, 1]]],
  particlesPerSecond: 30,
  initialCount: 2,
  sphereRadius: 0,
  velocity: [0, 0, 0],
  velocitySpread: [0, 0, 0],
  lifetime: [1, 0],
});

const meshes = (node: THREE.Object3D) => node.children as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[];

it('shares a material by texture and blend mode, and keeps it when an effect is disposed', () => {
  const texture = new THREE.Texture();
  const vfx = { emitters: [emitter('additive'), emitter('premultiplied')] };
  const first = new THREE.Object3D();
  const second = new THREE.Object3D();
  const effect = new VfxEffect(first, vfx, [texture, texture]);
  const other = new VfxEffect(second, vfx, [texture, new THREE.Texture()]);
  const [additive, premultiplied] = meshes(first);
  expect(meshes(second)[0].material).toBe(additive.material);
  expect(premultiplied.material).not.toBe(additive.material);
  expect(meshes(second)[1].material).not.toBe(premultiplied.material);
  expect(meshes(second)[0].geometry).not.toBe(additive.geometry);

  const materialDisposed = vi.fn();
  const geometryDisposed = vi.fn();
  additive.material.addEventListener('dispose', materialDisposed);
  additive.geometry.addEventListener('dispose', geometryDisposed);
  effect.dispose();
  expect(first.children).toHaveLength(0);
  expect(geometryDisposed).toHaveBeenCalledOnce();
  expect(materialDisposed).not.toHaveBeenCalled();
  other.update(1 / 30);
  expect(meshes(second)[0].geometry.drawRange.count).toBeGreaterThan(0);

  const again = new THREE.Object3D();
  new VfxEffect(again, vfx, [texture, texture]);
  expect(meshes(again).map(({ material }) => material)).toEqual([additive.material, premultiplied.material]);
});
