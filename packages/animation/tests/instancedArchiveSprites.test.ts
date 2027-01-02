import * as THREE from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import type { Animation, ResolvedSprite } from '../src/animationAssets';
import { bloomDraws } from '../src/bloomedSprites';
import { InstancedArchiveSprites } from '../src/instancedArchiveSprites';
import { InstancedPartMaterial } from '../src/instancedPartMaterial';
import { installMatrixGate } from '../src/matrixGate';
import { renderScenePasses } from '../src/sceneRenderPass';
import { spriteRenderOrderKey } from '../src/renderOrder';
import { setOrdinarySprites } from '../src/scenePainter';

/** The animation names composed, in order, and the textures of the pages the mock composer delivered. */
const composed = vi.hoisted(() => ({
  names: [] as string[],
  textures: [] as { name: string; texture: THREE.Texture }[],
}));

vi.mock('../src/rgbaSpriteAtlas', async () => {
  const THREE = await import('three');
  return {
    createResolvedRgbaSpriteAtlasComposer: (animation: Animation, resolve: (index: number) => ResolvedSprite[]) => {
      composed.names.push(animation.name);
      const texture = new THREE.DataTexture(new Uint8Array(4 * 4 * 4), 4, 4);
      composed.textures.push({ name: animation.name, texture });
      let prepared = false;
      const frames = [0, 1].map(frameIndex => ({
        animationName: 'idle',
        frameIndex,
        minX: 0,
        minY: 0,
        maxX: 2,
        maxY: 2,
        width: 2,
        height: 2,
        u0: frameIndex / 2,
        v0: 0,
        u1: (frameIndex + 1) / 2,
        v1: 1,
      }));
      if (animation.name === 'resized') {
        Object.assign(frames[1], { minX: -2, maxX: 2, width: 4 });
      }
      // A "huge" appearance reports the page size of a large composed clip (the texture itself stays 4x4).
      const side = animation.name.startsWith('huge') ? 8192 : 4;
      const page = { texture, width: side, height: side, frameRate: 30, resolutionScale: 1, frames };
      const pages =
        animation.name === 'paged'
          ? frames.map(frame => ({ ...page, texture: texture.clone(), frames: [frame] }))
          : [page];
      return {
        step() {
          if (!prepared) {
            resolve(0);
            resolve(1);
            prepared = true;
          }
          return pages;
        },
        cancel() {},
      };
    },
  };
});

afterEach(() => vi.restoreAllMocks());

function setup(separateFoot = false) {
  const scene = new THREE.Scene(),
    parent = new THREE.Group();
  scene.add(parent);
  const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 100);
  camera.position.z = 10;
  const renderer = {
    domElement: new EventTarget(),
    capabilities: { maxTextureSize: 4096 },
    getContext: () => ({ isContextLost: () => false }),
  } as unknown as THREE.WebGLRenderer;
  const instances = new InstancedArchiveSprites();
  const material = new THREE.MeshBasicMaterial();
  const part = { materials: [material], image: { sampler: 0 } } as ResolvedSprite;
  const animation: Animation = {
    name: 'idle',
    facing: 255,
    bankHash: 0,
    frameRate: 30,
    frames: [{ elements: [] }, { elements: [] }],
  };
  // The display layer's list: each drawn sprite and its json's light override.
  const members = new Set<{ sprite: ReturnType<InstancedArchiveSprites['retain']> }>();
  instances.bindMembers(members);
  const entries = [-3, 0, 3].map(x => {
    const model = new THREE.Group(),
      visual = new THREE.Group();
    model.position.x = x;
    model.add(visual);
    parent.add(model);
    const gate = installMatrixGate(model, visual, false, false, true);
    const foot = separateFoot ? new THREE.Group() : model;
    if (separateFoot) {
      foot.position.copy(model.position);
      parent.add(foot);
    }
    const handle = instances.retain(model, visual, undefined, foot);
    const member = { sprite: handle };
    members.add(member);
    const show = (frame: number, key = 'idle') =>
      handle.show(key, { ...animation, name: key }, () => () => [part], frame);
    show(0);
    return { model, visual, foot, handle, member, show, gate };
  });
  // The scene's passes, then its painter, which hands each batch its runs in key order.
  const render = () => renderScenePasses(renderer, scene, camera);
  const batch = () => scene.getObjectByName('ArchiveSpriteInstances:colour') as THREE.InstancedMesh;
  return {
    instances,
    scene,
    parent,
    camera,
    renderer,
    material,
    members,
    entries,
    render,
    batch,
    dispose() {
      entries.forEach(entry => {
        entry.handle.dispose();
        entry.gate.dispose();
      });
      instances.dispose();
      material.dispose();
    },
  };
}

it('advances only UVs on stationary animation frames, reusing culling, depth ordering, draw lists and unchanged instance attributes', () => {
  const s = setup();
  try {
    s.render();
    const mesh = s.batch(),
      uv = mesh.geometry.getAttribute('spriteUv') as THREE.BufferAttribute;
    const versions = () => [
      mesh.instanceMatrix.version,
      mesh.instanceColor!.version,
      ...['spriteAdd', 'spriteTint', 'spriteLightOverride', 'spriteErosion'].map(
        name => (mesh.geometry.getAttribute(name) as THREE.BufferAttribute).version,
      ),
    ];
    const before = versions(),
      uvBefore = uv.version;
    const cull = vi.spyOn(THREE.Frustum.prototype, 'intersectsSphere'),
      sort = vi.spyOn(Array.prototype, 'sort');
    const writes = vi.spyOn(Math, 'fround');
    const compares = vi.spyOn(THREE.Matrix4.prototype, 'equals');
    s.entries[0].show(1);
    s.render();
    const sorts = sort.mock.calls.length,
      culls = cull.mock.calls.length;
    const floats = writes.mock.calls.length;
    expect(
      compares.mock.calls.filter(([matrix]) => s.entries.some(entry => matrix === entry.visual.matrixWorld)),
    ).toHaveLength(0);
    expect(sorts).toBe(0);
    expect(culls).toBe(0);
    expect(floats).toBe(4);
    expect(versions()).toEqual(before);
    expect(uv.version).toBeGreaterThan(uvBefore);
    expect(mesh.count).toBe(3);
    expect(uv.getX(0)).toBe(0.5);
    writes.mockClear();
    s.render();
    const repeatedFloats = writes.mock.calls.length;
    expect(repeatedFloats).toBe(0);
    cull.mockClear();
    sort.mockClear();
    s.entries[0].model.position.x = 5;
    s.render();
    const changedSorts = sort.mock.calls.length,
      changedCulls = cull.mock.calls.length;
    // The page's own order, then the scene's key order across every page and billboard.
    expect(changedSorts).toBe(2);
    expect(changedCulls).toBe(1);
    const matrix = new THREE.Matrix4();
    mesh.getMatrixAt(2, matrix);
    expect(matrix.elements[12]).toBe(5);
    expect(uv.getX(2)).toBe(0.5);
  } finally {
    s.dispose();
  }
});

it('draws only listed sprites, reads light from the members, and updates private tint, added colour, opacity, erosion, ocean shading and culling', () => {
  const s = setup();
  try {
    s.render();
    const mesh = s.batch();
    const cull = vi.spyOn(THREE.Frustum.prototype, 'intersectsSphere');
    // Whether an entity is drawn follows its tile, not its parents; its light is its display's declaration.
    s.parent.visible = false;
    s.entries[2].handle.style.set('light', 0.6);
    s.render();
    expect(mesh.count).toBe(3);
    expect(mesh.geometry.getAttribute('spriteLightOverride').getX(2)).toBeCloseTo(0.6);
    s.parent.visible = true;
    s.entries[0].handle.style.set('colour', [0.2, 0.3, 0.4]);
    s.entries[0].handle.style.set('add', [0.75, 0.25, 0.25]);
    s.entries[0].handle.style.set('opacity', 0.5);
    s.entries[0].handle.style.set('tint', { colour: [1, 0.5, 0], amount: 0.75 });
    s.entries[0].handle.style.set('erosion', 0.25);
    s.entries[0].handle.style.set('ocean', { float: [-0.05, 1, 1], blend: 0.6 });
    s.render();
    expect(mesh.count).toBe(3);
    expect(cull).not.toHaveBeenCalled();
    expect(mesh.instanceColor!.getX(0)).toBeCloseTo(0.2);
    // Its added colour and opacity, for this entity alone.
    const vec4 = (name: string, index: number) => {
      const attribute = mesh.geometry.getAttribute(name);
      return [attribute.getX(index), attribute.getY(index), attribute.getZ(index), attribute.getW(index)];
    };
    expect([vec4('spriteAdd', 0), vec4('spriteAdd', 1)]).toEqual([
      [0.75, 0.25, 0.25, 0.5],
      [0, 0, 0, 1],
    ]);
    expect([vec4('spriteTint', 0), vec4('spriteTint', 1)]).toEqual([
      [1, 0.5, 0, 0.75],
      [1, 1, 1, 0],
    ]);
    expect(mesh.geometry.getAttribute('spriteErosion').getX(0)).toBe(0.25);
    // FLOAT_PARAMS and the ocean blend for this entity alone.
    const ocean = mesh.geometry.getAttribute('spriteOcean');
    expect([ocean.getX(0), ocean.getY(0), ocean.getZ(0), ocean.getW(0)].map(v => +v.toFixed(3))).toEqual([
      -0.05, 1, 1, 0.6,
    ]);
    expect([ocean.getX(1), ocean.getW(1)]).toEqual([0, 0]);
    s.entries[0].handle.style.set('light', 0.1);
    s.render();
    expect(mesh.geometry.getAttribute('spriteLightOverride').getX(0)).toBeCloseTo(0.1);
    s.entries[0].handle.style.set('light', 0);
    s.render();
    expect(mesh.geometry.getAttribute('spriteLightOverride').getX(0)).toBe(0);
    s.camera.position.x = 100;
    s.render();
    expect(cull).toHaveBeenCalledTimes(3);
    expect(mesh.count).toBe(0);
    s.camera.position.x = 0;
    s.render();
    expect(mesh.count).toBe(3);
    s.entries[0].handle.hide();
    s.render();
    expect(mesh.count).toBe(2);
    s.entries[0].show(1);
    s.render();
    expect(mesh.count).toBe(3);
    s.entries[0].visual.visible = false;
    s.render();
    expect(mesh.count).toBe(2);
    s.entries[0].visual.visible = true;
    s.render();
    expect(mesh.count).toBe(3);
    // A retained sprite the display layer does not list is not drawn; listing it again draws it.
    s.members.delete(s.entries[1].member);
    s.render();
    expect(mesh.count).toBe(2);
    s.members.add(s.entries[1].member);
    s.render();
    expect(mesh.count).toBe(3);
    // A display may still list a released instance until its art changes; it draws nothing.
    s.entries[0].handle.dispose();
    s.render();
    expect(mesh.count).toBe(2);
    cull.mockClear();
    s.parent.position.x = 1;
    s.render();
    expect(cull).toHaveBeenCalledTimes(2); // Both remaining entities move with their parent.
    const matrix = new THREE.Matrix4();
    mesh.getMatrixAt(0, matrix);
    expect(matrix.elements[12]).toBe(1);
  } finally {
    s.dispose();
  }
});

it('orders by the independent foot point and refreshes culling and ordering when the camera turns or zooms', () => {
  const s = setup(true);
  try {
    s.entries.forEach((entry, index) => {
      entry.foot.position.z = index - 1;
      entry.handle.style.set('colour', [index / 2, 1, 1]);
    });
    s.render();
    const mesh = s.batch();
    const cull = vi.spyOn(THREE.Frustum.prototype, 'intersectsSphere');
    s.entries[0].foot.position.z = 2;
    s.render();
    expect(cull).not.toHaveBeenCalled();
    expect(mesh.instanceColor!.getX(2)).toBe(0);
    const matrix = new THREE.Matrix4();
    mesh.getMatrixAt(2, matrix);
    expect(matrix.elements[12]).toBe(-3); // The visual stays at its own transform.
    s.camera.position.z = -10;
    s.camera.lookAt(0, 0, 0);
    s.render();
    expect(cull).toHaveBeenCalledTimes(3);
    expect(mesh.instanceColor!.getX(0)).toBe(0);
    expect(mesh.instanceColor!.getX(2)).toBe(0.5);
    cull.mockClear();
    s.camera.left = -0.5;
    s.camera.right = 0.5;
    s.camera.updateProjectionMatrix();
    s.render();
    expect(cull).toHaveBeenCalledTimes(3);
    expect(mesh.count).toBe(1);
    expect(mesh.instanceColor!.getX(0)).toBe(0.5);
  } finally {
    s.dispose();
  }
});

it('invalidates transformed bounds on appearance changes and keeps a recycled page correct', () => {
  const s = setup();
  try {
    s.entries.slice(1).forEach(entry => entry.handle.hide());
    s.entries[0].model.position.x = 12;
    s.entries[0].show(0, 'resized');
    s.render();
    expect(s.batch()).toBeUndefined();
    const cull = vi.spyOn(THREE.Frustum.prototype, 'intersectsSphere');
    s.entries[0].show(1, 'resized');
    s.render();
    expect(cull).toHaveBeenCalledTimes(1);
    const mesh = s.batch();
    expect(mesh.count).toBe(1);
    // The instance places the entity; the frame's rectangle is its own attribute.
    const matrix = new THREE.Matrix4();
    const rect = mesh.geometry.getAttribute('spriteRect');
    mesh.getMatrixAt(0, matrix);
    expect(matrix.elements[12]).toBe(12);
    expect([rect.getX(0), rect.getY(0), rect.getZ(0), rect.getW(0)]).toEqual([-2, 0, 4, 2]);
    s.entries[0].model.position.x = 0;
    s.entries[0].show(0, 'paged');
    s.render();
    const firstTexture = (mesh.material as THREE.MeshBasicMaterial).map;
    expect(s.batch()).toBe(mesh);
    s.entries[0].show(1, 'paged');
    s.render();
    expect(s.batch()).toBe(mesh);
    expect(mesh.count).toBe(1);
    expect((mesh.material as THREE.MeshBasicMaterial).map).not.toBe(firstTexture);
    expect(mesh.geometry.getAttribute('spriteUv').getX(0)).toBe(0.5);
    mesh.getMatrixAt(0, matrix);
    expect(matrix.elements[12]).toBe(0);
    expect([rect.getX(0), rect.getY(0), rect.getZ(0), rect.getW(0)]).toEqual([0, 0, 2, 2]);
    s.entries[0].handle.hide();
    s.render();
    // Parked off-scene with its segment group.
    expect(s.scene.getObjectById(mesh.id)).toBeUndefined();
    s.entries[0].handle.style.set('opacity', 0.25);
    s.entries[0].show(1, 'paged');
    s.render();
    expect(s.batch()).toBe(mesh);
    expect(mesh.geometry.getAttribute('spriteAdd').getW(0)).toBe(0.25);
  } finally {
    s.dispose();
  }
});

it('turns batched billboards to the camera in the shader, writing no instance when the camera turns', () => {
  const s = setup();
  try {
    // Their displays turn them to the camera, against their identity roots: the camera rotation itself.
    const turn = () =>
      s.entries.forEach(entry => {
        entry.handle.setFacesCamera(true);
        entry.model.quaternion.copy(s.camera.quaternion);
        entry.gate.markDirty();
      });
    turn();
    s.render();
    const mesh = s.batch();
    const scale = mesh.geometry.getAttribute('spriteScale') as THREE.BufferAttribute;
    expect([scale.getX(0), scale.getY(0), scale.getZ(0), scale.getW(0)]).toEqual([1, 1, 1, 1]);
    for (const attribute of [mesh.instanceMatrix, scale]) {
      attribute.clearUpdateRanges();
    }
    const cull = vi.spyOn(THREE.Sphere.prototype, 'applyMatrix4');
    s.camera.rotation.z = 0.7;
    turn();
    s.render();
    // Their bounds hold for any rotation, and their placement leaves the rotation out.
    expect(cull).not.toHaveBeenCalled();
    expect(mesh.instanceMatrix.updateRanges).toEqual([]);
    expect(scale.updateRanges).toEqual([]);
    const shader = {
      uniforms: {},
      vertexShader: THREE.ShaderLib.basic.vertexShader,
      fragmentShader: THREE.ShaderLib.basic.fragmentShader,
    } as unknown as THREE.WebGLProgramParametersWithUniforms;
    (mesh.material as THREE.Material).onBeforeCompile(shader, undefined as unknown as THREE.WebGLRenderer);
    const rotation = (shader.uniforms.spriteCameraRotation as THREE.IUniform<THREE.Matrix3>).value;
    expect(rotation.equals(new THREE.Matrix3().setFromMatrix4(s.camera.matrixWorld))).toBe(true);
    expect(shader.vertexShader).toContain('spriteRect.xy + position.xy * spriteRect.zw');
    // Moving one rewrites only what changed of its own placement: its x.
    s.entries[1].model.position.x = 1;
    s.render();
    expect(mesh.instanceMatrix.updateRanges).toEqual([{ start: 16 + 12, count: 1 }]);
  } finally {
    s.dispose();
  }
});

it('retains all unconsumed attribute update ranges across passes', () => {
  const s = setup();
  try {
    s.render();
    const uv = s.batch().geometry.getAttribute('spriteUv') as THREE.BufferAttribute;
    uv.clearUpdateRanges(); // Model the first upload having been consumed by WebGL.
    s.entries[0].show(1);
    s.render();
    expect(uv.updateRanges).toEqual([{ start: 0, count: 3 }]);
    s.entries[2].show(1);
    s.render();
    expect(uv.updateRanges).toEqual([{ start: 0, count: 11 }]);
    const version = uv.version;
    s.render();
    expect(uv.version).toBe(version);
    expect(uv.updateRanges).toEqual([{ start: 0, count: 11 }]);
  } finally {
    s.dispose();
  }
});

it('draws each run of a page at its place in the key order, cut where an ordinary billboard falls between', () => {
  const s = setup();
  try {
    /** Each drawn batch as [its group order, its sprites in draw order by entry index]. */
    const drawn = () => {
      const result: [number, number[]][] = [];
      s.scene.traverse(object => {
        if (object instanceof THREE.InstancedMesh && object.name === 'ArchiveSpriteInstances:colour') {
          const mesh = object as THREE.InstancedMesh;
          result.push([
            mesh.parent!.renderOrder,
            Array.from({ length: mesh.count }, (_, i) => Math.round(mesh.instanceColor!.getX(i) * 2)),
          ]);
        }
      });
      return result.sort(([a], [b]) => a - b);
    };
    // Far to near along the camera: the first is drawn first.
    s.entries.forEach((entry, index) => {
      entry.handle.style.set('colour', [index / 2, 1, 1]);
      entry.model.position.set(0, 0, (index - 1) * 2);
    });
    s.render();
    const keys = s.entries.map(entry => spriteRenderOrderKey(entry.model.position, s.camera.matrixWorldInverse, 0, 1));
    expect(drawn()).toEqual([[keys[0], [0, 1, 2]]]);
    // A billboard (the player) between the first two, over them on screen: the page is drawn as two batches around it.
    const between = spriteRenderOrderKey(new THREE.Vector3(0, 0, -1), s.camera.matrixWorldInverse);
    const player = new THREE.Mesh(new THREE.PlaneGeometry(100, 100));
    player.updateMatrixWorld();
    setOrdinarySprites(s.scene, { keys: [between], groups: [player] });
    s.render();
    expect(drawn()).toEqual([
      [keys[0], [0]],
      [keys[1], [1, 2]],
    ]);
    expect(keys[0] < between && between < keys[1]).toBe(true);
    setOrdinarySprites(s.scene, { keys: [], groups: [] });
    // A positive SetFinalOffset on a shared foot draws after the others there, as an ordinary billboard's would.
    s.entries.forEach(entry => entry.model.position.set(0, 0, 0));
    s.entries[0].handle.setDepthOffset(true);
    s.render();
    expect(drawn().map(([, order]) => order)).toEqual([[1, 2, 0]]);
  } finally {
    s.dispose();
  }
});

it('draws its bloomed instances alone for the bloom buffer, in one batch a page, and stays batched in the world', () => {
  const s = setup();
  /** The instance x positions of each batch drawn under `root`. */
  const drawn = (root: THREE.Object3D) => {
    const batches: number[][] = [];
    root.traverse(object => {
      if (object instanceof THREE.InstancedMesh && object.count > 0) {
        batches.push(Array.from({ length: object.count }, (_, i) => object.instanceMatrix.array[i * 16 + 12]));
      }
    });
    return batches;
  };
  try {
    s.render();
    expect(bloomDraws(s.scene)).toEqual([]);
    s.entries[0].handle.setBloom(true);
    s.entries[2].handle.setBloom(true);
    s.render();
    const [batch, ...others] = bloomDraws(s.scene);
    expect(others).toEqual([]);
    expect(drawn(batch)).toEqual([[-3, 3]]);
    expect(drawn(s.scene)).toEqual([[-3, 0, 3]]);
    expect(bloomDraws(new THREE.Scene())).toEqual([]);
    // It follows the instance, and leaves with the bloom or the sprite.
    s.entries[2].model.position.x = 5;
    s.entries[0].handle.setBloom(false);
    s.render();
    expect(drawn(bloomDraws(s.scene)[0])).toEqual([[5]]);
    s.entries[2].handle.dispose();
    s.render();
    expect(bloomDraws(s.scene)).toEqual([]);
  } finally {
    s.dispose();
  }
});

it('composes only appearances still shown, and releases unused pages past the budget after the delay', () => {
  const s = setup();
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  composed.names.length = composed.textures.length = 0;
  try {
    // A state passed through before the first render is never composed.
    s.entries[0].show(0, 'passing');
    s.entries[0].show(0);
    s.entries[1].show(0, 'huge-a');
    s.entries[2].show(0, 'huge-b');
    s.render();
    expect(composed.names.sort()).toEqual(['huge-a', 'huge-b', 'idle']);

    // Nobody shows the huge appearances any more: 2 x 256 MB of unused pages, over the 256 MB budget. The entities
    // still draw them until this render moves them to the composed idle, so the next sweep starts their idle time.
    s.entries[1].show(0);
    s.entries[2].show(0);
    now = 1_000;
    s.render();
    const texture = (name: string) => composed.textures.find(entry => entry.name === name)!.texture;
    const disposeA = vi.spyOn(texture('huge-a'), 'dispose'),
      disposeB = vi.spyOn(texture('huge-b'), 'dispose');
    now = 2_000;
    s.render();
    now = 11_000;
    s.render();
    expect(disposeA).not.toHaveBeenCalled();
    expect(disposeB).not.toHaveBeenCalled();
    // Ten seconds unused: one goes, and only one, since the other alone fits the budget.
    now = 12_500;
    s.render();
    expect(disposeA.mock.calls.length + disposeB.mock.calls.length).toBe(1);
    // Shown again, a released appearance is composed anew; the kept one is reused.
    composed.names.length = 0;
    s.entries[1].show(0, 'huge-a');
    s.entries[2].show(0, 'huge-b');
    now = 13_000;
    s.render();
    expect(composed.names).toEqual([disposeA.mock.calls.length ? 'huge-a' : 'huge-b']);
    expect(s.batch().count).toBe(1);
  } finally {
    s.dispose();
  }
});

it('draws an appearance too large to compose from a part table, and composes a small one', () => {
  const s = setup();
  composed.names.length = 0;
  const atlas = new THREE.DataTexture(null, 1024, 1024);
  const map = new THREE.MeshBasicMaterial({ map: atlas });
  // A 3000-unit part at full density: two composed frames would take about 72 MB.
  const part = (size: number) =>
    ({
      element: { matrix: [1, 0, 0, 1, 0, 0] },
      image: { x: 0, y: 0, width: size, height: size, bbx: 0, bby: 0, canvasWidth: 1024, canvasHeight: 1024 },
      materials: [map],
    }) as unknown as ResolvedSprite;
  const animation: Animation = {
    name: 'tree',
    facing: 255,
    bankHash: 0,
    frameRate: 30,
    frames: [{ elements: [] }, { elements: [] }],
  };
  try {
    s.entries[0].handle.show('tree', animation, () => frame => (frame === 0 ? [] : [part(3000), part(10)]), 1);
    s.entries[1].handle.show('small', { ...animation, name: 'small' }, () => () => [part(10)], 0);
    s.render();
    expect(composed.names.sort()).toEqual(['idle', 'small']);
    const meshes: THREE.InstancedMesh[] = [];
    s.scene.traverse(object => {
      if (object instanceof THREE.InstancedMesh && object.count > 0) {
        meshes.push(object);
      }
    });
    const parts = meshes.filter(mesh => mesh.material instanceof InstancedPartMaterial);
    // One entity, two part slots, at the frame it shows.
    expect(parts).toHaveLength(1);
    expect(parts[0].count).toBe(2);
    expect((parts[0].geometry.getAttribute('partFrame') as THREE.BufferAttribute).getX(0)).toBe(1);
    expect((parts[0].material as InstancedPartMaterial).map).toBe(atlas);
    // The small appearance and the other idle entity are drawn from composed pages.
    expect(
      meshes.filter(mesh => !(mesh.material instanceof InstancedPartMaterial)).reduce((n, mesh) => n + mesh.count, 0),
    ).toBe(2);
  } finally {
    s.dispose();
    map.dispose();
  }
});
