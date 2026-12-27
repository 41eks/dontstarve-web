import * as THREE from 'three';
import { TILE_SIZE } from '@dontstarve-web/animation/units';
import { displayLightOverride, displayLights, type DisplayLight } from './displaySprites';
import { prewarmScene, yieldLoadingFrame } from '@dontstarve-web/animation/prewarmScene';
import type { ScenePassLighting } from '@dontstarve-web/animation/sceneRenderPass';

// DST tiles are 4 units wide; this scene uses TILE_SIZE (12).
const LIGHTMAP_SIZE = 256;
const LIGHTMAP_SPAN = 2 * (TILE_SIZE / 4) * 6;

const VERTEX_SHADER = /* glsl */ `
  void main() {
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const LIGHT_VERTEX_SHADER = /* glsl */ `
  attribute vec3 lightOriginRadius;
  attribute vec3 lightColour;
  attribute float lightLogFalloff;
  uniform vec4 dstLightmapExtents;
  varying vec2 vLightOffset;
  varying vec3 vLightColour;
  varying float vLightLogFalloff;

  void main() {
    // Each instance covers only its finite support, instead of the whole lightmap.
    vLightOffset = position.xy * 3.0;
    vec2 worldXZ = lightOriginRadius.xy + vLightOffset * lightOriginRadius.z;
    vec2 lightUv = (worldXZ - dstLightmapExtents.xy) * dstLightmapExtents.zw;
    gl_Position = vec4(lightUv * 2.0 - 1.0, 0.0, 1.0);
    vLightColour = lightColour;
    vLightLogFalloff = lightLogFalloff;
  }
`;

const LIGHT_FRAGMENT_SHADER = /* glsl */ `
  varying vec2 vLightOffset;
  varying vec3 vLightColour;
  varying float vLightLogFalloff;

  void main() {
    float normalizedDistance = max(length(vLightOffset), 0.0001);
    float attenuation = clamp(exp(vLightLogFalloff * normalizedDistance * normalizedDistance), 0.0, 1.0);
    attenuation *= 1.0 - smoothstep(2.5, 3.0, normalizedDistance);
    gl_FragColor = vec4(vLightColour * attenuation, 1.0);
  }
`;

type MaterialRenderHook = THREE.Material['onBeforeRender'];

/**
 * Materials are patched and their light override resolved when they are about
 * to be drawn, so no per-frame scene walk is needed. Material.onBeforeRender runs
 * before the program lookup, so a patch applied there compiles in the same frame.
 */
const renderingLighting = new Set<DstLocalLighting>();
let originalMaterialBeforeRender: MaterialRenderHook | undefined;

function installMaterialHook(): void {
  if (originalMaterialBeforeRender) {
    return;
  }
  const original = THREE.Material.prototype.onBeforeRender;
  originalMaterialBeforeRender = original;
  THREE.Material.prototype.onBeforeRender = function (
    this: THREE.Material,
    renderer,
    scene,
    camera,
    geometry,
    object,
    group,
  ) {
    original.call(this, renderer, scene, camera, geometry, object, group);
    for (const lighting of renderingLighting) {
      lighting.prepareDrawnMaterial(this, object, renderer);
    }
  };
}

function uninstallMaterialHook(): void {
  if (!originalMaterialBeforeRender || renderingLighting.size) {
    return;
  }
  THREE.Material.prototype.onBeforeRender = originalMaterialBeforeRender;
  originalMaterialBeforeRender = undefined;
}

/** Three's own isScene flag, which marks a scene without an instanceof check. */
const isScene = (object: THREE.Object3D | null): object is THREE.Scene =>
  object !== null && 'isScene' in object && object.isScene === true;

function sceneOf(object: THREE.Object3D): THREE.Scene | undefined {
  let root = object;
  while (root.parent) {
    root = root.parent;
  }
  return isScene(root) ? root : undefined;
}

/** Display lights are listed only while their entity is active; one held out of the scene (in a pack) emits nothing. */
function lightPositionOf(
  { model, light: { offset } }: DisplayLight,
  target: THREE.Vector3,
  preparedScene?: THREE.Scene,
): THREE.Vector3 | undefined {
  const scene = sceneOf(model);
  if (!scene) {
    return;
  }
  if (offset) {
    if (scene !== preparedScene) {
      model.updateWorldMatrix(true, false);
    }
    return target.fromArray(offset).applyMatrix4(model.matrixWorld);
  }
  return scene === preparedScene ? target.setFromMatrixPosition(model.matrixWorld) : model.getWorldPosition(target);
}

const sampledPosition = new THREE.Vector3();

/**
 * The CPU counterpart of the estimated lightmap, for prefab LightWatchers: the ambient colour plus every listed display
 * light reaching `position`, as luminance. It reads the declared lights and the current ambient, not the lightmap.
 */
export function sampleLightLevel(position: THREE.Vector3, ambient: THREE.Vector3, exclude?: THREE.Object3D): number {
  let r = ambient.x,
    g = ambient.y,
    b = ambient.z;
  for (const listed of displayLights()) {
    const { model: owner, light } = listed;
    if (owner === exclude) {
      continue;
    }
    // Attenuation reaches zero at 3 radii (see the edge fade below), so farther lights cannot contribute.
    // Owners are parented to the scene root or an unrotated group, so the local position is checked before the full lookup.
    const reach = light.radius * 3;
    const local = owner.position;
    if (
      !light.offset &&
      isScene(owner.parent) &&
      (Math.abs(position.x - local.x) >= reach || Math.abs(position.z - local.z) >= reach)
    ) {
      continue;
    }
    const origin = lightPositionOf(listed, sampledPosition);
    if (!origin) {
      continue;
    }
    const distance = Math.max(Math.hypot(position.x - origin.x, position.z - origin.z) / light.radius, 0.0001);
    if (distance >= 3) {
      continue;
    }
    const edge = THREE.MathUtils.clamp((distance - 2.5) / 0.5, 0, 1);
    const attenuation =
      THREE.MathUtils.clamp(Math.exp(Math.log(light.falloff) * distance ** 2), 0, 1) *
      (1 - edge * edge * (3 - 2 * edge));
    const scale = light.intensity * attenuation;
    r += light.colour[0] * scale;
    g += light.colour[1] * scale;
    b += light.colour[2] * scale;
  }
  return Math.min(1, r) * 0.2126 + Math.min(1, g) * 0.7152 + Math.min(1, b) * 0.0722;
}

/** The instanced light attributes for `capacity` lights. */
function lightAttributes(capacity: number) {
  const attribute = (size: number) =>
    new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size).setUsage(THREE.DynamicDrawUsage);
  return { lightOriginRadius: attribute(3), lightColour: attribute(3), lightLogFalloff: attribute(1) };
}

/** World XZ lightmap shared by ground, animated sprites and instanced scenery. */
export class DstLocalLighting {
  private readonly target = new THREE.WebGLRenderTarget(LIGHTMAP_SIZE, LIGHTMAP_SIZE, {
    depthBuffer: false,
    magFilter: THREE.LinearFilter,
    minFilter: THREE.LinearFilter,
  });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly patchedMaterials = new WeakSet<THREE.Material>();
  private readonly lightOverrides = new WeakMap<THREE.Material, { value: number }>();
  private readonly ownerPosition = new THREE.Vector3();
  private readonly lightPosition = new THREE.Vector3();
  private readonly ambient = { value: new THREE.Vector3() };
  private readonly extents = { value: new THREE.Vector4(0, 0, 1 / LIGHTMAP_SPAN, 1 / LIGHTMAP_SPAN) };
  private readonly lightmap = { value: this.target.texture };
  private readonly ambientMaterial: THREE.ShaderMaterial;
  private readonly lightmapMaterial: THREE.ShaderMaterial;
  private readonly lightGeometry = new THREE.InstancedBufferGeometry();
  private lightAttributes = lightAttributes(0);
  private readonly lightMesh: THREE.Mesh;
  private lightCapacity = 0;
  private renderer: THREE.WebGLRenderer | undefined;

  constructor() {
    renderingLighting.add(this);
    installMaterialHook();
    this.target.texture.name = 'DST world XZ lightmap';
    this.target.texture.colorSpace = THREE.NoColorSpace;
    this.ambientMaterial = new THREE.ShaderMaterial({
      name: 'DST lightmap ambient',
      uniforms: { dstAmbientColour: this.ambient },
      vertexShader: VERTEX_SHADER,
      fragmentShader: 'uniform vec3 dstAmbientColour; void main() { gl_FragColor = vec4(dstAmbientColour, 1.0); }',
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      blending: THREE.NoBlending,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.ambientMaterial);
    quad.frustumCulled = false;
    this.scene.add(quad);
    this.lightmapMaterial = new THREE.ShaderMaterial({
      name: 'DST batched local light falloff',
      uniforms: { dstLightmapExtents: this.extents },
      vertexShader: LIGHT_VERTEX_SHADER,
      fragmentShader: LIGHT_FRAGMENT_SHADER,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.lightGeometry.setIndex(quad.geometry.index!.clone());
    this.lightGeometry.setAttribute('position', quad.geometry.getAttribute('position').clone());
    this.ensureLightCapacity(1);
    this.lightGeometry.instanceCount = 0;
    this.lightMesh = new THREE.Mesh(this.lightGeometry, this.lightmapMaterial);
    this.lightMesh.frustumCulled = false;
    this.scene.add(this.lightMesh);
  }

  setAmbientColour(colour: THREE.Vector3): void {
    this.ambient.value.copy(colour);
  }

  getRenderPassLighting(): ScenePassLighting {
    return { texture: this.lightmap.value, extents: this.extents.value, ambient: this.ambient.value };
  }

  async prewarm(renderer: THREE.WebGLRenderer, signal?: AbortSignal): Promise<void> {
    await yieldLoadingFrame();
    signal?.throwIfAborted();
    this.renderer = renderer;
    renderer.initRenderTarget(this.target);
    const previousTarget = renderer.getRenderTarget();
    const previousCount = this.lightGeometry.instanceCount;
    const previousVisible = this.lightMesh.visible;
    this.lightGeometry.instanceCount = Math.max(1, previousCount);
    this.lightMesh.visible = true;
    renderer.setRenderTarget(this.target);
    try {
      await prewarmScene(renderer, this.scene, this.camera, signal);
    } finally {
      this.lightGeometry.instanceCount = previousCount;
      this.lightMesh.visible = previousVisible;
      renderer.setRenderTarget(previousTarget);
    }
  }

  dispose(): void {
    renderingLighting.delete(this);
    this.renderer = undefined;
    uninstallMaterialHook();
    this.target.dispose();
    this.ambientMaterial.dispose();
    this.lightmapMaterial.dispose();
    for (const quad of this.scene.children) {
      if (quad instanceof THREE.Mesh) {
        quad.geometry.dispose();
      }
    }
    this.scene.clear();
  }

  renderLightmap(renderer: THREE.WebGLRenderer, preparedScene?: THREE.Scene): void {
    this.renderer = renderer;
    this.ensureLightCapacity(displayLights().size);
    const { lightOriginRadius: origins, lightColour: colours, lightLogFalloff: falloffs } = this.lightAttributes;
    let count = 0;
    let minX = Infinity,
      minZ = Infinity,
      maxX = -Infinity,
      maxZ = -Infinity;
    for (const listed of displayLights()) {
      const settings = listed.light;
      const position = this.getLightPosition(listed, preparedScene);
      if (!position) {
        continue;
      }
      if (count === 0) {
        this.ownerPosition.copy(position);
      }
      origins.setXYZ(count, position.x, position.z, settings.radius);
      colours.setXYZ(
        count,
        settings.colour[0] * settings.intensity,
        settings.colour[1] * settings.intensity,
        settings.colour[2] * settings.intensity,
      );
      falloffs.setX(count, Math.log(settings.falloff));
      count++;
      const support = settings.radius * 3;
      minX = Math.min(minX, position.x - support);
      minZ = Math.min(minZ, position.z - support);
      maxX = Math.max(maxX, position.x + support);
      maxZ = Math.max(maxZ, position.z + support);
    }
    this.lightGeometry.instanceCount = count;
    this.lightMesh.visible = count > 0;
    if (count) {
      for (const attribute of [origins, colours, falloffs]) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, count * attribute.itemSize);
        attribute.needsUpdate = true;
      }
      this.extents.value.set(minX, minZ, 1 / (maxX - minX), 1 / (maxZ - minZ));
    } else {
      this.extents.value.set(
        this.ownerPosition.x - LIGHTMAP_SPAN / 2,
        this.ownerPosition.z - LIGHTMAP_SPAN / 2,
        1 / LIGHTMAP_SPAN,
        1 / LIGHTMAP_SPAN,
      );
    }
    const previousTarget = renderer.getRenderTarget();
    const previousAutoClear = renderer.autoClear;
    try {
      renderer.setRenderTarget(this.target);
      renderer.autoClear = true;
      // One ambient draw plus one instanced additive draw, independent of light count.
      // RGBA8 clamps after every fragment addition as in the former per-source passes.
      renderer.render(this.scene, this.camera);
    } finally {
      renderer.autoClear = previousAutoClear;
      renderer.setRenderTarget(previousTarget);
    }
  }

  private getLightPosition(listed: DisplayLight, preparedScene?: THREE.Scene): THREE.Vector3 | undefined {
    return lightPositionOf(listed, this.lightPosition, preparedScene);
  }

  private ensureLightCapacity(count: number): void {
    if (count <= this.lightCapacity) {
      return;
    }
    // Release old GPU attributes before replacing them; retain and re-upload the shared quad.
    if (this.lightCapacity) {
      this.lightGeometry.dispose();
    }
    this.lightCapacity = THREE.MathUtils.ceilPowerOfTwo(count);
    this.lightAttributes = lightAttributes(this.lightCapacity);
    for (const [name, attribute] of Object.entries(this.lightAttributes)) {
      this.lightGeometry.setAttribute(name, attribute);
    }
  }

  /** One-off patch of every material already in the scene, for prewarming; frames patch lazily when drawn. */
  prepareScene(scene: THREE.Scene): void {
    scene.traverse(object => {
      if (!('material' in object)) {
        return;
      }
      const { material } = object;
      for (const entry of Array.isArray(material) ? material : [material]) {
        if (entry instanceof THREE.Material) {
          this.patchMaterial(entry);
        }
      }
    });
  }

  /** Called from Material.onBeforeRender for each draw: patch new materials and set this object's light override. */
  prepareDrawnMaterial(material: THREE.Material, object: THREE.Object3D, renderer: THREE.WebGLRenderer): void {
    // The hook is global to three; other renderers (loading and menu stages) are not ours to light.
    if (renderer !== this.renderer) {
      return;
    }
    this.patchMaterial(material);
    const uniform = this.lightOverrides.get(material);
    if (!uniform) {
      return;
    }
    // The entity's AnimState light override is declared on its display; a symbol's own override is a vertex attribute.
    const value = displayLightOverride(object);
    // Sprite materials are per entity; three uploads this uniform when the material changes,
    // so objects that share one material also share its override.
    uniform.value = value;
  }

  private patchMaterial(material: THREE.Material): void {
    if (this.patchedMaterials.has(material) || !material.colorWrite) {
      return;
    }
    if (
      !(
        material instanceof THREE.MeshBasicMaterial ||
        material instanceof THREE.MeshLambertMaterial ||
        material instanceof THREE.MeshStandardMaterial ||
        material instanceof THREE.MeshPhongMaterial ||
        material instanceof THREE.LineBasicMaterial
      )
    ) {
      return;
    }

    const previousCompile = material.onBeforeCompile;
    const previousKey = material.customProgramCacheKey();
    const lightOverride = { value: 0 };
    this.lightOverrides.set(material, lightOverride);
    // Geometry without per-part overrides (anything but merged sprite frames and instance batches) reads 0.
    const withDefaults = material as THREE.Material & { defaultAttributeValues?: Record<string, number[]> };
    withDefaults.defaultAttributeValues = { ...withDefaults.defaultAttributeValues, spriteLightOverride: [0] };
    material.onBeforeCompile = (shader, renderer) => {
      previousCompile.call(material, shader, renderer);
      // Instance batches already pass their members' overrides through these names.
      if (!shader.vertexShader.includes('attribute float spriteLightOverride')) {
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `
          #include <common>
          attribute float spriteLightOverride;
          varying float vSpriteLightOverride;
        `,
          )
          .replace(
            '#include <begin_vertex>',
            `
          #include <begin_vertex>
          vSpriteLightOverride = spriteLightOverride;
        `,
          );
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <common>',
          `
          #include <common>
          varying float vSpriteLightOverride;
        `,
        );
      }
      shader.uniforms.dstAmbientColour = this.ambient;
      shader.uniforms.dstLightmap = this.lightmap;
      shader.uniforms.dstLightmapExtents = this.extents;
      shader.uniforms.dstLightOverride = lightOverride;
      // A copy compiled through its source's patched callback (depth-offset and ocean copies) already has the lighting
      // code; it binds its own uniforms above and adds the code only once.
      if (!shader.vertexShader.includes('varying vec2 vDstWorldXZ')) {
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `
        #include <common>
        varying vec2 vDstWorldXZ;
      `,
          )
          .replace(
            '#include <project_vertex>',
            `
        #include <project_vertex>
        vec4 dstWorldPosition = vec4(transformed, 1.0);
        #ifdef USE_BATCHING
          dstWorldPosition = batchingMatrix * dstWorldPosition;
        #endif
        #ifdef USE_INSTANCING
          dstWorldPosition = instanceMatrix * dstWorldPosition;
        #endif
        vDstWorldXZ = (modelMatrix * dstWorldPosition).xz;
      `,
          );
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `
        #include <common>
        uniform sampler2D dstLightmap;
        uniform vec4 dstLightmapExtents;
        uniform vec3 dstAmbientColour;
        uniform float dstLightOverride;
        varying vec2 vDstWorldXZ;
      `,
          )
          .replace(
            '#include <colorspace_fragment>',
            `
        vec2 dstLightUv = (vDstWorldXZ - dstLightmapExtents.xy) * dstLightmapExtents.zw;
        vec3 dstLight = dstAmbientColour;
        if (all(greaterThanEqual(dstLightUv, vec2(0.0)))
          && all(lessThanEqual(dstLightUv, vec2(1.0)))) {
          dstLight = texture2D(dstLightmap, dstLightUv).rgb;
        }
        // The original ambient colours and LUTs operate in display space.
        dstLight = max(dstLight, vec3(max(dstLightOverride, vSpriteLightOverride)));
        vec3 dstDisplay = sRGBTransferOETF(vec4(max(gl_FragColor.rgb, 0.0), 1.0)).rgb;
        gl_FragColor.rgb = sRGBTransferEOTF(vec4(dstDisplay * dstLight, 1.0)).rgb;
        #include <colorspace_fragment>
      `,
          );
      }
    };
    material.customProgramCacheKey = () => `${previousKey}:dst-world-lightmap-v3`;
    material.needsUpdate = true;
    this.patchedMaterials.add(material);
  }
}
