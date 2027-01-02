import * as THREE from 'three';
import { isSpriteRenderGroupDrawn } from './renderOrder';

/** The visuals of the sprites whose AnimState has a bloom effect (SetBloomEffectHandle), mounted or not. */
const bloomed = new Set<THREE.Object3D>();
/** What each batching pass last drew with bloom: its instances in batches of their own, and the scene they are of. */
const batches = new Map<THREE.Scene, THREE.Scene>();

/** Written by the sprite as its declaration changes, and as it is disposed. */
export function setSpriteBloomed(visual: THREE.Object3D, bloom: boolean): void {
  if (bloom) {
    bloomed.add(visual);
  } else {
    bloomed.delete(visual);
  }
}

/** Written by a batching pass each frame: `batch` holds its bloomed instances of `scene`, or none without a `scene`. */
export function setBloomBatch(batch: THREE.Scene, scene: THREE.Scene | undefined): void {
  if (scene) {
    batches.set(batch, scene);
  } else {
    batches.delete(batch);
  }
}

/** The bloomed visuals shown in `scene`, whether each draws its own mesh or is an instance of a shared batch. */
export function bloomedSprites(scene: THREE.Scene): THREE.Object3D[] {
  return [...bloomed].filter(visual => {
    let node: THREE.Object3D | null = visual;
    while (node?.visible && node !== scene) {
      node = node.parent;
    }
    return node === scene && scene.visible;
  });
}

/**
 * What to draw for `scene`'s bloom buffer, which the engine draws the bloomed entities into in their own colours: the
 * batches of the instanced ones, and each of the others.
 */
export function bloomDraws(scene: THREE.Scene): THREE.Object3D[] {
  const draws = bloomedSprites(scene).filter(isSpriteRenderGroupDrawn);
  for (const [batch, drawn] of batches) {
    if (drawn === scene) {
      draws.push(batch);
    }
  }
  return draws;
}
