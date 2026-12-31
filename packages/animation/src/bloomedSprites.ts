import type * as THREE from 'three';

/** The visuals of the sprites whose AnimState has a bloom effect (SetBloomEffectHandle), mounted or not. */
const bloomed = new Set<THREE.Object3D>();

/** Written by the sprite as its declaration changes, and as it is disposed. */
export function setSpriteBloomed(visual: THREE.Object3D, bloom: boolean): void {
  if (bloom) {
    bloomed.add(visual);
  } else {
    bloomed.delete(visual);
  }
}

/** The bloomed visuals drawn in `scene`: what the engine draws into its bloom buffer in their own colours. */
export function bloomedSprites(scene: THREE.Scene): THREE.Object3D[] {
  return [...bloomed].filter(visual => {
    let node: THREE.Object3D | null = visual;
    while (node?.visible && node !== scene) {
      node = node.parent;
    }
    return node === scene && scene.visible;
  });
}
