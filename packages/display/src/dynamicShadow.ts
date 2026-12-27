import * as THREE from 'three';
import { registerSceneRenderPass } from '@dontstarve-web/animation/sceneRenderPass';
import { WORLD_SCALE } from '@dontstarve-web/animation/units';
import { loadGroundTexture } from './groundAssets';

/** inst.DynamicShadow's settings as SetSize takes them: the drawn quad's full width and height, in DST units. */
export interface DynamicShadowJson {
  readonly width: number;
  readonly height: number;
  readonly enabled: boolean;
}

/** main.lua:452: ShadowManager:SetTexture("images/shadow.tex"). */
export const SHADOW_TEXTURE = 'images/shadow.tex';

/**
 * The group order of LAYER_WORLD_BACKGROUND, which the engine's ShadowRenderer draws in: over the terrain, its overlays
 * and the ground art (group orders 0 to 3), under every foot-sorted world sprite (`spriteRenderOrderKey`).
 */
const SHADOW_RENDER_ORDER = 16;
/** Values per instance: the centre's world x and z, then the width and height in world units. */
const INSTANCE_SIZE = 4;
const INITIAL_CAPACITY = 64;

/** A shadow the display layer lists: the declaring display's model, at whose world position it lies. */
interface DisplayShadow {
  readonly model: THREE.Object3D;
  readonly shadow: DynamicShadowJson;
}

const shadows = new Map<THREE.Object3D, DisplayShadow>();

/** Every shadow drawn now, as the displays of active, visible entities list it. */
export function displayShadows(): ReadonlyMap<THREE.Object3D, DisplayShadow> {
  return shadows;
}

/** The display lists its entity's shadow while it is drawn. SetSize's default is 0 x 0, which covers nothing. */
export function listDisplayShadow(model: THREE.Object3D, shadow: DynamicShadowJson | undefined): void {
  if (shadow?.enabled && shadow.width > 0 && shadow.height > 0) {
    shadows.set(model, { model, shadow });
  } else {
    shadows.delete(model);
  }
}

/** An entity held out of the scene (in a pack) keeps its declaration but casts nothing. */
function isIn(object: THREE.Object3D, scene: THREE.Scene): boolean {
  let node: THREE.Object3D | null = object;
  while (node && node !== scene) {
    node = node.parent;
  }
  return node === scene;
}

const VERTEX_SHADER = /* glsl */ `
  attribute vec4 shadow;
  uniform vec2 right;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec2 corner = position.xy * shadow.zw;
    // The camera's right on the ground, and the direction it looks along it.
    vec2 offset = corner.x * right + corner.y * vec2(right.y, -right.x);
    gl_Position = projectionMatrix * viewMatrix * vec4(shadow.x + offset.x, 0.0, shadow.y + offset.y, 1.0);
  }
`;
/** splat.ksh. shadow.tex is black, so the lightmap the original multiplies its colour by changes nothing. */
const FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D map;
  varying vec2 vUv;
  void main() {
    gl_FragColor = texture2D(map, vUv);
  }
`;

/**
 * The engine's ShadowRenderer: one draw of every listed DynamicShadow, read from dontstarve_steam_x64.exe
 * (docs/dst-dynamic-shadow.md). A shadow is a quad on the ground (y = 0, whatever the entity's height) centred on the
 * entity's world position, its width along the screen and its height away from the camera at every camera heading.
 */
export class DynamicShadows {
  readonly root = new THREE.Group();
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly material: THREE.ShaderMaterial;
  private readonly right = new THREE.Vector2(1, 0);
  private instances!: THREE.InstancedBufferAttribute;
  private readonly unregister: () => void;
  private texture?: THREE.Texture;
  private disposed = false;

  constructor(scene: THREE.Object3D) {
    this.root.name = 'DynamicShadows';
    this.root.renderOrder = SHADOW_RENDER_ORDER;
    this.geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3),
    );
    // The engine lays the texture's v along the width and its u from far to near; ours is decoded with v flipped.
    this.geometry.setAttribute('uv', new THREE.Float32BufferAttribute([1, 1, 1, 0, 0, 0, 0, 1], 2));
    this.geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.allocate(INITIAL_CAPACITY);
    this.geometry.instanceCount = 0;
    this.material = new THREE.ShaderMaterial({
      name: 'DST dynamic shadow',
      uniforms: { map: { value: null }, right: { value: this.right } },
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    // One pass over both faces: the quads are flat, so neither covers the other.
    this.material.forceSinglePass = true;
    const mesh = new THREE.Mesh(this.geometry, this.material);
    mesh.name = 'DynamicShadows';
    mesh.frustumCulled = false;
    this.root.add(mesh);
    // Nothing is drawn until the texture has loaded.
    this.root.visible = false;
    scene.add(this.root);
    // After the scene's matrices settle, so a shadow never trails its entity.
    this.unregister = registerSceneRenderPass(this.root, {
      render: (_renderer, camera, _lighting, world) => this.update(camera, world),
      prewarm: () => Promise.resolve(),
    });
  }

  /** `dataBaseUrl` is the mirrored DST data root, `${BASE_URL}dst/data`. */
  async load(dataBaseUrl: string): Promise<void> {
    const texture = await loadGroundTexture(dataBaseUrl, SHADOW_TEXTURE, false);
    if (this.disposed) {
      texture.dispose();
      return;
    }
    this.texture = texture;
    this.material.uniforms.map.value = texture;
    this.root.visible = true;
  }

  private allocate(capacity: number): void {
    this.instances = new THREE.InstancedBufferAttribute(new Float32Array(capacity * INSTANCE_SIZE), INSTANCE_SIZE);
    this.instances.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('shadow', this.instances);
  }

  private update(camera: THREE.Camera, world: THREE.Scene): void {
    const view = camera.matrixWorld.elements;
    // The camera has no roll: its right axis lies along the ground.
    this.right.set(view[0], view[2]).normalize();
    if (shadows.size > this.instances.count) {
      // three keeps the replaced attribute's buffer until its geometry is disposed.
      this.geometry.dispose();
      this.allocate(Math.max(shadows.size, this.instances.count * 2));
    }
    const { array } = this.instances;
    let count = 0;
    for (const { model, shadow } of shadows.values()) {
      if (!isIn(model, world)) {
        continue;
      }
      const { elements } = model.matrixWorld;
      const at = count++ * INSTANCE_SIZE;
      array[at] = elements[12];
      array[at + 1] = elements[14];
      array[at + 2] = shadow.width * WORLD_SCALE;
      array[at + 3] = shadow.height * WORLD_SCALE;
    }
    this.geometry.instanceCount = count;
    this.instances.clearUpdateRanges();
    this.instances.addUpdateRange(0, count * INSTANCE_SIZE);
    this.instances.needsUpdate = true;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.unregister();
    this.root.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
    this.texture?.dispose();
  }
}
