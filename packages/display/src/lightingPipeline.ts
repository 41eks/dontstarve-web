import * as THREE from 'three';
import { createRenderEffect } from '@dontstarve-web/signals';
import { bloomedSprites } from '@dontstarve-web/animation/bloomedSprites';
import { prewarmScenePasses, renderSceneWithPasses } from '@dontstarve-web/animation/sceneRenderPass';
import { prewarmScene, yieldLoadingFrame } from '@dontstarve-web/animation/prewarmScene';
import type { ColourCube, ColourCubeLayers } from './colourCube';
import type { DstLocalLighting } from './localLighting';

/** postprocesseffects.lua BuildBloomShader: the bloom buffer and both blurs are a quarter of the screen each way. */
const BLOOM_SCALE = 0.25;

/** A bloom buffer: display colour, stored as drawn. */
function createBloomTarget(name: string): THREE.WebGLRenderTarget {
  const target = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  target.texture.name = name;
  target.texture.colorSpace = THREE.NoColorSpace;
  return target;
}

/** The canvas copy the post-process pass samples: display colour, read as stored. */
function createSceneTexture(width: number, height: number): THREE.FramebufferTexture {
  const texture = new THREE.FramebufferTexture(width, height);
  texture.name = 'DST lighting scene colour';
  texture.colorSpace = THREE.NoColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}

const VERTEX_SHADER = /* glsl */ `
  uniform float distortionTime;
  varying vec2 vUv;
  varying vec2 vDistortedUv;

  void main() {
    vUv = uv;
    // Match DST's vertex shader: interpolate one affine UV transform across
    // the fullscreen triangle rather than evaluate sin/cos for every pixel.
    const float range = 0.00625;
    vec2 orbit = vec2(cos(distortionTime * 50.0 + 0.25), sin(distortionTime * 50.0));
    vDistortedUv = uv * (1.0 - 2.0 * range) + range + orbit * range;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// combine_colour_cubes.ksh: blends the source/destination cubes of every layer
// into one cube only when a blend input changes, so the full-screen pass below
// (postprocess_colourcube.ksh) samples a single cube regardless of transitions.
const BAKE_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D sourceLut;
  uniform sampler2D destinationLut;
  uniform sampler2D sourceInsanityLut;
  uniform sampler2D destinationInsanityLut;
  uniform float lutBlend;
  uniform float insanityIntensity;

  varying vec2 vUv;

  void main() {
    vec3 graded = mix(texture2D(sourceLut, vUv).rgb, texture2D(destinationLut, vUv).rgb, lutBlend);
    if (insanityIntensity > 0.0) {
      vec3 insane = mix(texture2D(sourceInsanityLut, vUv).rgb, texture2D(destinationInsanityLut, vUv).rgb, lutBlend);
      graded = mix(graded, insane, insanityIntensity);
    }
    // Raw cube values: the target is NoColorSpace and nothing converts them.
    gl_FragColor = vec4(graded, 1.0);
  }
`;

const BLOOM_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// blurh.ksh / blurv.ksh: nine taps, whose weights sum to 0.98 in the source. The first pass also makes the bloom
// buffer, which the engine draws the entities into: the frame's own colour where a bloomed sprite covers it.
const BLUR_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D sourceTexture;
  uniform vec2 pixelStep;
  #ifdef BLOOM_MASK
    uniform sampler2D maskTexture;
  #endif

  varying vec2 vUv;

  vec3 tap(float offset) {
    vec2 uv = vUv + offset * pixelStep;
    vec3 colour = texture2D(sourceTexture, uv).rgb;
    #ifdef BLOOM_MASK
      colour *= texture2D(maskTexture, uv).a;
    #endif
    return colour;
  }

  void main() {
    vec3 sum = tap(0.0) * 0.16;
    sum += (tap(-1.0) + tap(1.0)) * 0.15;
    sum += (tap(-2.0) + tap(2.0)) * 0.12;
    sum += (tap(-3.0) + tap(3.0)) * 0.09;
    sum += (tap(-4.0) + tap(4.0)) * 0.05;
    gl_FragColor = vec4(sum, 1.0);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D sceneTexture;
  uniform sampler2D colourCube;
  uniform float lutSize;
  uniform float distortionIntensity;
  uniform vec2 sceneTexelSize;
  uniform sampler2D bloomTexture;
  uniform bool bloomEnabled;

  varying vec2 vUv;
  varying vec2 vDistortedUv;

  vec3 sampleColourCube(sampler2D lut, vec3 colour) {
    float blue = colour.b * (lutSize - 1.0);
    float slice0 = floor(blue);
    float slice1 = min(slice0 + 1.0, lutSize - 1.0);
    float row = (colour.g * (lutSize - 1.0) + 0.5) / lutSize;
    float width = lutSize * lutSize;
    float red = colour.r * (lutSize - 1.0) + 0.5;
    vec2 uv0 = vec2((slice0 * lutSize + red) / width, row);
    vec2 uv1 = vec2((slice1 * lutSize + red) / width, row);
    return mix(texture2D(lut, uv0).rgb, texture2D(lut, uv1).rgb, fract(blue));
  }

  void main() {
    vec4 sceneColour = texture2D(sceneTexture, vUv);
    // The scene was drawn to the canvas in display colour (sRGB), as DST draws and blends; the colour cubes operate
    // there too.
    vec3 displayColour = sceneColour.rgb;
    // postprocess_bloom.ksh, which precedes the distortion.
    if (bloomEnabled) {
      displayColour = min(displayColour + textureLod(bloomTexture, vUv, 0.0).rgb, 1.0);
    }
    // postprocess_distort.ksh precedes colour grading. Its 0.00625 UV orbit
    // affects the edges while the centre stays steady (radii 0.5 / 0.685).
    if (distortionIntensity > 0.0) {
      float mask = clamp((1.0 - distance(vUv, vec2(0.5)) - 0.5) / (0.685 - 0.5), 0.0, 1.0);
      float distortionWeight = distortionIntensity * (1.0 - mask);
      // Keep both linear-filter taps inside the scene texture even
      // when interpolation/driver rounding reaches the screen boundary.
      vec2 halfTexel = sceneTexelSize * 0.5;
      vec2 distortedUv = clamp(vDistortedUv, halfTexel, vec2(1.0) - halfTexel);
      // Explicit LOD avoids implicit texture derivatives in this per-pixel
      // branch. The scene texture has exactly one mip level.
      vec3 distorted = textureLod(sceneTexture, distortedUv, 0.0).rgb;
      if (bloomEnabled) {
        distorted = min(distorted + textureLod(bloomTexture, distortedUv, 0.0).rgb, 1.0);
      }
      displayColour = mix(displayColour, distorted, distortionWeight);
    }
    // World materials already apply ambient + local lighting before composition.
    vec3 litColour = clamp(displayColour, 0.0, 1.0);
    // The graded value is already in the drawing buffer's sRGB encoding, so it
    // is written directly instead of a decode/re-encode round trip.
    gl_FragColor = vec4(sampleColourCube(colourCube, litColour), sceneColour.a);
  }
`;

/**
 * The world's frame: the local lightmap, the world drawn to the canvas, copied into a texture, then
 * postprocess_bloom (while a bloomed sprite is drawn), postprocess_distort and postprocess_colourcube back to the canvas. The world is drawn to the canvas because three
 * writes display colour (sRGB) only there: DST blends translucent art (creep, particles, sprite edges) on display
 * colour, and a linear offscreen target would blend the same art on linear colour and lose its contrast. The combined cube is re-blended (combine_colour_cubes) by a render effect on
 * the ColourCube's layers, blend and insanity intensity, so only when one of them changes.
 */
export class LightingPipeline {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly cube: ColourCube;
  private readonly local: DstLocalLighting;
  /** The canvas's world, copied before the post-process pass draws over it; rebuilt when the canvas resizes. */
  private sceneTexture: THREE.FramebufferTexture;
  private readonly bakeTarget: THREE.WebGLRenderTarget;
  /** Its alpha is where the bloomed sprites are. */
  private readonly bloomMask = createBloomTarget('DST bloom mask');
  private readonly bloomBlurH = createBloomTarget('DST bloom horizontal blur');
  private readonly bloomBlurV = createBloomTarget('DST bloom');
  private readonly blurHMaterial: THREE.ShaderMaterial;
  private readonly blurVMaterial: THREE.ShaderMaterial;
  private readonly blurQuad: THREE.Mesh;
  private readonly postScene = new THREE.Scene();
  private readonly bakeScene = new THREE.Scene();
  private readonly postCamera = new THREE.Camera();
  private readonly material: THREE.ShaderMaterial;
  private readonly bakeMaterial: THREE.ShaderMaterial;
  private readonly geometry = new THREE.BufferGeometry();
  private readonly cleanups: (() => void)[] = [];
  private readonly drawingBufferSize = new THREE.Vector2();
  /** The sceneTexelSize uniform's value, written in place. */
  private readonly sceneTexelSize = new THREE.Vector2(1, 1);
  private readonly litBackground = new THREE.Color();
  private readonly clearColour = new THREE.Color();

  constructor(renderer: THREE.WebGLRenderer, cube: ColourCube, local: DstLocalLighting, cubeSize: number) {
    this.renderer = renderer;
    this.cube = cube;
    this.local = local;
    this.bakeTarget = new THREE.WebGLRenderTarget(cubeSize * cubeSize, cubeSize, {
      depthBuffer: false,
      magFilter: THREE.LinearFilter,
      minFilter: THREE.LinearFilter,
    });
    this.bakeTarget.texture.name = 'DST baked colour cube';
    this.bakeTarget.texture.colorSpace = THREE.NoColorSpace;
    this.bakeTarget.texture.generateMipmaps = false;
    this.bakeTarget.texture.wrapS = THREE.ClampToEdgeWrapping;
    this.bakeTarget.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.bakeMaterial = new THREE.ShaderMaterial({
      name: 'DST combined colour cube',
      uniforms: {
        sourceLut: { value: null },
        destinationLut: { value: null },
        sourceInsanityLut: { value: null },
        destinationInsanityLut: { value: null },
        lutBlend: { value: 1 },
        insanityIntensity: { value: 0 },
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: BAKE_FRAGMENT_SHADER,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      precision: 'highp',
    });

    this.sceneTexture = createSceneTexture(1, 1);

    this.material = new THREE.ShaderMaterial({
      name: 'DST ambient and colour cube',
      uniforms: {
        sceneTexture: { value: this.sceneTexture },
        colourCube: { value: this.bakeTarget.texture },
        lutSize: { value: cubeSize },
        distortionIntensity: { value: 0 },
        distortionTime: { value: 0 },
        sceneTexelSize: { value: this.sceneTexelSize },
        bloomTexture: { value: this.bloomBlurV.texture },
        bloomEnabled: { value: false },
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      precision: 'highp',
    });
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    const quad = new THREE.Mesh(this.geometry, this.material);
    quad.frustumCulled = false;
    this.postScene.add(quad);
    const blurMaterial = (name: string, uniforms: Record<string, THREE.IUniform>, defines = {}) =>
      new THREE.ShaderMaterial({
        name,
        defines,
        uniforms: { pixelStep: { value: new THREE.Vector2() }, ...uniforms },
        vertexShader: BLOOM_VERTEX_SHADER,
        fragmentShader: BLUR_FRAGMENT_SHADER,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      });
    this.blurHMaterial = blurMaterial(
      'DST bloom horizontal blur',
      { sourceTexture: { value: this.sceneTexture }, maskTexture: { value: this.bloomMask.texture } },
      { BLOOM_MASK: '' },
    );
    this.blurVMaterial = blurMaterial('DST bloom vertical blur', {
      sourceTexture: { value: this.bloomBlurH.texture },
    });
    this.blurQuad = new THREE.Mesh(this.geometry, this.blurHMaterial);
    this.blurQuad.frustumCulled = false;
    const bakeQuad = new THREE.Mesh(this.geometry, this.bakeMaterial);
    bakeQuad.frustumCulled = false;
    this.bakeScene.add(bakeQuad);
    this.cleanups.push(
      createRenderEffect(() => this.bakeColourCube(cube.layers.get(), cube.blend.get(), cube.insanityIntensity.get())),
      createRenderEffect(() => {
        this.material.uniforms.distortionIntensity.value = cube.distortionIntensity.get();
      }),
    );
  }

  private resizeSceneTexture(): void {
    this.renderer.getDrawingBufferSize(this.drawingBufferSize);
    const { width, height } = this.sceneTexture.image;
    if (width !== this.drawingBufferSize.x || height !== this.drawingBufferSize.y) {
      this.sceneTexture.dispose();
      this.sceneTexture = createSceneTexture(this.drawingBufferSize.x, this.drawingBufferSize.y);
      this.material.uniforms.sceneTexture.value = this.sceneTexture;
      this.blurHMaterial.uniforms.sourceTexture.value = this.sceneTexture;
      this.sceneTexelSize.set(1 / this.drawingBufferSize.x, 1 / this.drawingBufferSize.y);
    }
  }

  /** combine_colour_cubes: blend the cubes into the one the screen pass samples. */
  private bakeColourCube(layers: ColourCubeLayers, blend: number, insanityIntensity: number): void {
    const uniforms = this.bakeMaterial.uniforms;
    uniforms.sourceLut.value = layers.source;
    uniforms.destinationLut.value = layers.destination;
    uniforms.sourceInsanityLut.value = layers.insanitySource;
    uniforms.destinationInsanityLut.value = layers.insanityDestination;
    uniforms.lutBlend.value = blend;
    uniforms.insanityIntensity.value = insanityIntensity;
    const previousTarget = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.bakeTarget);
    try {
      this.renderer.render(this.bakeScene, this.postCamera);
    } finally {
      this.renderer.setRenderTarget(previousTarget);
    }
  }

  /**
   * The engine's bloom buffer and BlurH / BlurV: what the bloomed sprites show in the frame, blurred. Whatever stands in
   * front of one is taken for a part of it, where the engine draws every other entity black (anim_bloom.ksh).
   */
  private renderBloom(sprites: readonly THREE.Object3D[], camera: THREE.Camera): void {
    const { renderer } = this;
    const width = Math.max(1, Math.round(this.drawingBufferSize.x * BLOOM_SCALE));
    const height = Math.max(1, Math.round(this.drawingBufferSize.y * BLOOM_SCALE));
    for (const target of [this.bloomMask, this.bloomBlurH, this.bloomBlurV]) {
      target.setSize(width, height);
    }
    this.blurHMaterial.uniforms.pixelStep.value.set(1 / width, 0);
    this.blurVMaterial.uniforms.pixelStep.value.set(0, 1 / height);
    const { autoClear } = renderer;
    const clearAlpha = renderer.getClearAlpha();
    renderer.getClearColor(this.clearColour);
    renderer.autoClear = false;
    try {
      renderer.setRenderTarget(this.bloomMask);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      for (const sprite of sprites) {
        renderer.render(sprite, camera);
      }
      for (const [material, target] of [
        [this.blurHMaterial, this.bloomBlurH],
        [this.blurVMaterial, this.bloomBlurV],
      ] as const) {
        this.blurQuad.material = material;
        renderer.setRenderTarget(target);
        renderer.render(this.blurQuad, this.postCamera);
      }
    } finally {
      renderer.setRenderTarget(null);
      renderer.setClearColor(this.clearColour, clearAlpha);
      renderer.autoClear = autoClear;
    }
  }

  /** Compile the actual world/lightmap/post-process variants without drawing the world. */
  async prewarm(scene: THREE.Scene, camera: THREE.Camera, signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    this.resizeSceneTexture();
    this.local.prepareScene(scene);
    await this.local.prewarm(this.renderer, signal);
    await yieldLoadingFrame();
    signal?.throwIfAborted();
    const previousTarget = this.renderer.getRenderTarget();
    // The world compiles for the canvas, where it draws.
    this.renderer.setRenderTarget(null);
    try {
      await prewarmScenePasses(this.renderer, scene, camera, signal);
      await prewarmScene(this.renderer, scene, camera, signal);
      await prewarmScene(this.renderer, this.postScene, this.postCamera, signal);
    } finally {
      this.renderer.setRenderTarget(previousTarget);
    }
  }

  /** The world's frame, with its background colour scaled by the lit ambient. */
  render(scene: THREE.Scene, camera: THREE.Camera, ambient: THREE.Vector3): void {
    this.resizeSceneTexture();
    this.material.uniforms.distortionTime.value = this.cube.distortionTime;

    const originalBackground = scene.background;
    if (originalBackground instanceof THREE.Color) {
      this.litBackground.copy(originalBackground).convertLinearToSRGB();
      this.litBackground.r *= ambient.x;
      this.litBackground.g *= ambient.y;
      this.litBackground.b *= ambient.z;
      scene.background = this.litBackground.convertSRGBToLinear();
    }
    this.renderer.setRenderTarget(null);
    try {
      renderSceneWithPasses(this.renderer, scene, camera, () => {
        this.local.renderLightmap(this.renderer, scene);
        return this.local.getRenderPassLighting();
      });
    } finally {
      scene.background = originalBackground;
    }
    this.renderer.copyFramebufferToTexture(this.sceneTexture);
    const bloomed = bloomedSprites(scene);
    this.material.uniforms.bloomEnabled.value = bloomed.length > 0;
    if (bloomed.length > 0) {
      this.renderBloom(bloomed, camera);
    }
    this.renderer.render(this.postScene, this.postCamera);
  }

  dispose(): void {
    this.cleanups.splice(0).forEach(stop => stop());
    this.sceneTexture.dispose();
    this.bakeTarget.dispose();
    this.bakeMaterial.dispose();
    for (const owned of [this.bloomMask, this.bloomBlurH, this.bloomBlurV, this.blurHMaterial, this.blurVMaterial]) {
      owned.dispose();
    }
    this.material.dispose();
    this.geometry.dispose();
    this.bakeScene.clear();
    this.postScene.clear();
  }
}
