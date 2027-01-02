import type * as THREE from 'three';

/**
 * AnimState:SetErosionParams's amount for a sprite material's fragment shader: an expression of 0 (whole) to 1 (gone), by
 * which the art is cut away in noise over its atlas texels. It follows `color_fragment`.
 */
export const erosionFragment = (amount: string): string => `
      if (${amount} > 0.0) {
        float erosionNoise = fract(sin(dot(vMapUv * 1024.0, vec2(12.9898, 78.233))) * 43758.5453);
        if (erosionNoise < ${amount}) discard;
      }
`;

/** Erodes a sprite's own material by a uniform; a shared batch reads its instances' attribute instead. */
export function injectErosion(shader: THREE.WebGLProgramParametersWithUniforms, erosion: THREE.IUniform<number>): void {
  shader.uniforms.spriteErosionAmount = erosion;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform float spriteErosionAmount;')
    .replace('#include <color_fragment>', `#include <color_fragment>${erosionFragment('spriteErosionAmount')}`);
}
