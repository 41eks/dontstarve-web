import * as THREE from 'three';
import type { Animation, ResolvedSprite } from './animationAssets';
import { setBloomBatch } from './bloomedSprites';
import { compileSceneAsync } from './compileScene';
import { InstancedSpriteAtlases, appearanceLocation, type Appearance } from './instancedSpriteAtlases';
import { InstancedSpriteBatches, type BatchPage, type BatchedSegment, type SegmentKey } from './instancedSpriteBatches';
import {
  SpriteCameraView,
  createSpriteSpatial,
  type FootOrder,
  type ScreenBounds,
  type SpriteSpatial,
} from './instancedSpriteOrder';
import { createSpritePlacement, placeAtRoot, placeSprite } from './instancedSpritePlacement';
import { watchWorldMatrixChanges } from './matrixUpdates';
import { NO_OCEAN_SHADING, type SpriteOceanShading } from './oceanShading';
import type { InstancedPartFrame } from './instancedPartTable';
import type { RgbaSpriteAtlasFrame } from './rgbaSpriteAtlas';
import { registerSceneRenderPass, type SceneRenderPass } from './sceneRenderPass';
import {
  orderScenePainter,
  scenePainter,
  type PainterPage,
  type PainterPass,
  type PainterSegment,
} from './scenePainter';
import { spritePerf } from './spritePerf';

/** One entity's retained instance. The pass draws it only while the display layer lists it as a member. */
export interface InstancedSprite {
  readonly pass: InstancedArchiveSprites;
  show(key: string, animation: Animation, resolve: () => (frameIndex: number) => ResolvedSprite[], frame: number): void;
  hide(): void;
  setOpacity(value: number): void;
  setColour(value: readonly [number, number, number]): void;
  /** AnimState:SetAddColour's rgb, independent for each entity in a shared batch. */
  setAddColour(value: readonly number[]): void;
  /** AnimState:SetErosionParams's amount, independent for each entity in a shared batch. */
  setErosion(value: number): void;
  /** AnimState:SetFloatParams and SetOceanBlendParams, independent for each entity in a shared batch. */
  setOceanShading(value: SpriteOceanShading): void;
  /** AnimState:SetScale(x, y) of a sprite retained at a root, which has no node of its own to scale. */
  setArtScale(x: number, y: number): void;
  /** AnimState:SetBloomEffectHandle: also drawn into the bloom buffer. */
  setBloom(enabled: boolean): void;
  /**
   * Drawn after the others on its foot (a positive SetFinalOffset, as fire.lua's effect after its owner): its foot key
   * takes sort layer 2, as an ordinary billboard's does.
   */
  setDepthOffset(enabled: boolean): void;
  /**
   * A billboard its display turns to the camera: batched, it is turned by the pass's camera rotation in the vertex
   * shader instead, so the rotation its display gives it is not uploaded.
   */
  setFacesCamera(enabled: boolean): void;
  dispose(): void;
}
/** A drawn sprite as the display layer lists it: its instance and its entity's AnimState light override. */
export interface InstancedSpriteMember {
  readonly sprite: InstancedSprite | undefined;
  readonly lightOverride: number;
}
interface Entry extends InstancedSprite {
  /** Unique to this entry, whose `model` an effect drawn at its owner's root shares. */
  id: number;
  model: THREE.Object3D;
  foot: THREE.Object3D;
  visual: THREE.Group;
  colour: THREE.Color;
  addColour: THREE.Color;
  opacity: number;
  erosion: number;
  ocean: SpriteOceanShading;
  depthOffset: boolean;
  bloom: boolean;
  facesCamera: boolean;
  styleVersion: number;
  transformVersion: number;
  /** Where the batch draws it, placed again when `transformVersion` moves past `placedVersion`. */
  placement: ReturnType<typeof createSpritePlacement>;
  placedVersion: number;
  /** Drawn at `model`'s origin with no node of its own; `visual` only holds its scale. */
  atRoot: boolean;
  appearance?: Appearance;
  /** The last drawable appearance, drawn while a newly shown one still waits for its pages or part table. */
  ready?: Appearance;
  frame: number;
  disposed: boolean;
  draw?: DrawEntry;
  spatial?: SpriteSpatial;
}
interface DrawEntry extends FootOrder {
  entry: Entry;
  member: InstancedSpriteMember;
  frame: RgbaSpriteAtlasFrame | InstancedPartFrame;
  page: DrawPage;
  /** Where the sprite lies on screen, for the painter's overlap test; unset while its sphere reaches behind the camera. */
  bounds?: ScreenBounds;
  /** Reused for `bounds`. */
  screen?: ScreenBounds;
  /** The camera and spatial versions `bounds` were projected at. */
  boundsCamera: number;
  boundsSpatial: number;
}
interface DrawPage extends PainterPage {
  /** A composed atlas page, or a part table drawing each entity as one instance per part slot. */
  readonly page: BatchPage;
  source: THREE.MeshBasicMaterial;
  /** This frame's drawn sprites in collection order; only the first `count` are current. */
  members: DrawEntry[];
  /** The current members in draw order: by foot key, then entity. */
  entries: DrawEntry[];
  count: number;
  /** The current members with bloom. */
  bloomed: DrawEntry[];
  sortDirty: boolean;
  version: number;
  boundsVersion: number;
  /** Whether an entry's screen bounds changed this frame. */
  boundsDirty: boolean;
}

let nextPageId = 0;

const byFoot = (a: DrawEntry, b: DrawEntry) => a.key - b.key || a.entry.foot.id - b.entry.foot.id;

/** Main-thread time per rendered frame spent composing atlases for appearances shown for the first time. */
const COMPOSE_BUDGET_MS = 4;
/** How often the pass looks for appearances no entity uses (`InstancedSpriteAtlases.releaseUnused`). */
const RELEASE_SWEEP_MS = 1000;

/** The loading page's composition time per frame: prewarm finishes every atlas, but never in one task. */
const PREWARM_COMPOSE_BUDGET_MS = 8;

const nextFrame = (): Promise<void> => new Promise(resolve => requestAnimationFrame(() => resolve()));

/** Render-only batching. Entity nodes, source geometry and alpha picking remain independently owned. */
export class InstancedArchiveSprites implements SceneRenderPass, PainterPass {
  private readonly atlases = new InstancedSpriteAtlases();
  private readonly batches = new InstancedSpriteBatches(this);
  /** The bloomed instances alone, a batch a page, for the bloom buffer: the same sprites `batches` draws in their order. */
  private readonly bloomBatches = new InstancedSpriteBatches(this);
  /** Made once something blooms. */
  private bloomScene?: THREE.Scene;
  private readonly view = new SpriteCameraView();
  /** Every retained instance, for atlas invalidation, prewarming and disposal; drawing walks the display's members. */
  private readonly retained = new Set<Entry>();
  private members: ReadonlySet<InstancedSpriteMember> = new Set();
  private readonly draws = new Map<THREE.Scene, Map<BatchPage, DrawPage>>();
  private renderer?: THREE.WebGLRenderer;
  private contextLost = false;
  private lastReleaseSweep = -Infinity;

  private readonly onContextLost = (event: Event): void => {
    event.preventDefault();
    this.contextLost = true;
    this.invalidateAtlases();
  };
  private readonly onContextRestored = (): void => {
    this.contextLost = false;
  };

  private bindRenderer(renderer: THREE.WebGLRenderer): void {
    if (this.renderer === renderer) {
      return;
    }
    if (this.renderer) {
      this.unbindRenderer();
      this.invalidateAtlases();
    }
    this.renderer = renderer;
    this.contextLost = renderer.getContext().isContextLost();
    renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestored);
  }

  private unbindRenderer(): void {
    this.renderer?.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer?.domElement.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.renderer = undefined;
  }

  /** Only rendering resources are invalidated; entities retain their current clip, frame, tint and component state. */
  private invalidateAtlases(): void {
    this.batches.invalidate();
    this.bloomBatches.invalidate();
    this.atlases.invalidate();
    this.draws.clear();
    for (const entry of this.retained) {
      entry.ready = undefined;
      if (entry.appearance) {
        this.atlases.enqueue(entry.appearance);
      }
    }
  }

  /**
   * A camera-faced billboard drawn at `root`'s origin, as an effect child drawn by its owner, that has no node of its
   * own: placed by the root and `scale`, ordered by the root's foot, or by `foot`.
   */
  retainAtRoot(root: THREE.Object3D, scale: number, foot = root): InstancedSprite {
    const visual = new THREE.Group();
    visual.scale.set(scale, -scale, scale);
    return this.retain(root, visual, [1, 1, 1], 1, foot, true);
  }

  retain(
    model: THREE.Object3D,
    visual: THREE.Group,
    colour: readonly [number, number, number] = [1, 1, 1],
    opacity = 1,
    foot: THREE.Object3D = model,
    atRoot = false,
  ): InstancedSprite {
    const stopPass = registerSceneRenderPass(model, this);
    const baseScale = visual.scale.clone();
    const entry: Entry = {
      pass: this,
      id: visual.id,
      model,
      foot,
      visual,
      colour: new THREE.Color().setRGB(...colour),
      addColour: new THREE.Color(0, 0, 0),
      opacity,
      erosion: 0,
      ocean: NO_OCEAN_SHADING,
      depthOffset: false,
      bloom: false,
      facesCamera: false,
      styleVersion: 0,
      transformVersion: 0,
      placement: createSpritePlacement(),
      placedVersion: -1,
      atRoot,
      frame: 0,
      disposed: false,
      show: (key, animation, resolve, frame) => {
        entry.appearance = this.atlases.request(key, animation, resolve);
        entry.frame = frame;
      },
      hide: () => {
        entry.appearance = entry.ready = undefined;
      },
      setOpacity: value => {
        if (entry.opacity !== value) {
          entry.opacity = value;
          entry.styleVersion++;
        }
      },
      setColour: value => {
        if (entry.colour.r !== value[0] || entry.colour.g !== value[1] || entry.colour.b !== value[2]) {
          entry.colour.setRGB(...value);
          entry.styleVersion++;
        }
      },
      setAddColour: value => {
        const add = entry.addColour;
        if (add.r !== value[0] || add.g !== value[1] || add.b !== value[2]) {
          add.setRGB(value[0], value[1], value[2]);
          entry.styleVersion++;
        }
      },
      setErosion: value => {
        const amount = Math.max(0, Math.min(1, value));
        if (entry.erosion !== amount) {
          entry.erosion = amount;
          entry.styleVersion++;
        }
      },
      setOceanShading: value => {
        if (entry.ocean !== value) {
          entry.ocean = value;
          entry.styleVersion++;
        }
      },
      setBloom: enabled => {
        entry.bloom = enabled;
      },
      setDepthOffset: enabled => {
        entry.depthOffset = enabled;
      },
      setFacesCamera: enabled => {
        if (entry.facesCamera !== enabled) {
          entry.facesCamera = enabled;
          entry.transformVersion++;
        }
      },
      setArtScale: (x, y) => {
        visual.scale.set(baseScale.x * x, baseScale.y * y, baseScale.z);
        entry.transformVersion++;
      },
      dispose: () => {
        if (entry.disposed) {
          return;
        }
        // A display may still list it until its art changes; it draws nothing from now on.
        entry.disposed = true;
        entry.appearance = entry.ready = undefined;
        stopPass();
        stopMatrix();
        this.retained.delete(entry);
      },
    };
    const stopMatrix = watchWorldMatrixChanges(atRoot ? model : visual, () => {
      entry.transformVersion++;
    });
    this.retained.add(entry);
    return entry;
  }

  /** The display layer's list of drawn sprites of this pass; it adds and removes members as their art is drawn and released. */
  bindMembers(members: ReadonlySet<InstancedSpriteMember>): void {
    this.members = members;
  }

  render(renderer: THREE.WebGLRenderer, camera: THREE.Camera, _lighting: unknown, scene: THREE.Scene): void {
    spritePerf('render', `${this.members.size} members`, () =>
      this.renderPass(renderer, camera, scene, COMPOSE_BUDGET_MS),
    );
  }

  /** Every appearance a retained entity shows, or still draws while the one it shows is composed. */
  private usedAppearances(): Set<Appearance> {
    const used = new Set<Appearance>();
    for (const entry of this.retained) {
      if (entry.appearance) {
        used.add(entry.appearance);
      }
      if (entry.ready) {
        used.add(entry.ready);
      }
    }
    return used;
  }

  /**
   * Spread atlas composition over frames: an appearance is drawn once its pages exist, never composed inside the draw
   * loop. Once a second it releases what no entity uses, so composed pages follow the appearances actually shown.
   */
  private composeAtlases(renderer: THREE.WebGLRenderer, budgetMs: number, phase?: string): void {
    this.bindRenderer(renderer);
    if (this.contextLost) {
      return;
    }
    const now = performance.now();
    const sweep = now - this.lastReleaseSweep >= RELEASE_SWEEP_MS;
    const used = this.atlases.pending || sweep ? this.usedAppearances() : undefined;
    if (sweep) {
      this.lastReleaseSweep = now;
      const released = this.atlases.releaseUnused(used!, now);
      if (released.length) {
        // No entity draws them: their draw pages hold no members and their batches are recycled at the next submit.
        for (const pages of this.draws.values()) {
          for (const page of released) {
            pages.delete(page);
          }
        }
      }
    }
    this.atlases.step(renderer, budgetMs, phase, used);
  }

  /** Composes every pending appearance now, for callers that need the next draw to be complete. */
  flush(renderer: THREE.WebGLRenderer): void {
    this.composeAtlases(renderer, Infinity, 'compose:flush');
  }

  /** The world has one scene: every entity is drawn into the batches of the scene being rendered. */
  private renderPass(
    renderer: THREE.WebGLRenderer,
    camera: THREE.Camera,
    scene: THREE.Scene,
    composeBudgetMs: number,
    composePhase?: string,
  ): void {
    this.composeAtlases(renderer, composeBudgetMs, composePhase);
    if (this.contextLost) {
      return;
    }
    const view = this.view;
    view.update(camera);
    // Every batched billboard turns to this in its vertex shader.
    this.batches.cameraRotation.value.setFromMatrix4(camera.matrixWorld);
    this.bloomBatches.cameraRotation.value.copy(this.batches.cameraRotation.value);
    const draws = this.draws;
    for (const pages of draws.values()) {
      for (const page of pages.values()) {
        page.count = 0;
        page.bloomed.length = 0;
        page.sortDirty = false;
      }
    }
    for (const member of this.members) {
      const entry = member.sprite as Entry | undefined;
      if (!entry || entry.disposed) {
        continue;
      }
      if (entry.appearance?.locations) {
        entry.ready = entry.appearance;
      }
      const appearance = entry.ready;
      if (!appearance?.source) {
        continue;
      }
      // Whether an entity is drawn follows the tickingarea: a sleeping entity has released its entry.
      if (!entry.visual.visible) {
        continue;
      }
      const location = appearanceLocation(appearance, entry.frame);
      if (!location) {
        continue;
      }
      const { page: drawn, frame } = location;
      // Cull the whole assembled frame before sorting or uploading instances, retaining logical
      // playback and the cached atlas while the entity is outside the camera.
      const spatial = (entry.spatial ??= createSpriteSpatial(frame));
      if (entry.placedVersion !== entry.transformVersion) {
        if (entry.atRoot) {
          placeAtRoot(entry.placement, entry.model, entry.visual.scale);
        } else {
          placeSprite(entry.placement, entry.model, entry.visual, entry.facesCamera);
        }
        entry.placedVersion = entry.transformVersion;
      }
      if (!view.isVisible(spatial, frame, entry.placement)) {
        continue;
      }
      let pages = draws.get(scene);
      if (!pages) {
        draws.set(scene, (pages = new Map()));
      }
      let page = pages.get(drawn);
      if (!page) {
        pages.set(
          drawn,
          (page = {
            id: nextPageId++,
            page: drawn,
            source: appearance.source,
            members: [],
            entries: [],
            count: 0,
            bloomed: [],
            sortDirty: false,
            version: 0,
            boundsVersion: 0,
            boundsDirty: false,
          }),
        );
      }
      const draw = (entry.draw ??= {
        entry,
        member,
        frame,
        page,
        x: 0,
        y: 0,
        z: 0,
        sortLayer: -1,
        key: 0,
        camera: -1,
        boundsCamera: -1,
        boundsSpatial: -1,
      });
      // The ordinary sprites' foot key, so batched and ordinary sprites follow one rule.
      if (view.placeFoot(draw, entry.foot.matrixWorld, entry.depthOffset ? 2 : 1)) {
        page.sortDirty = true;
      }
      // The painter batches sprites that do not overlap on screen past each other.
      if (draw.boundsCamera !== view.version || draw.boundsSpatial !== spatial.version) {
        draw.boundsCamera = view.version;
        draw.boundsSpatial = spatial.version;
        const bounds = (draw.screen ??= { minX: 0, minY: 0, maxX: 0, maxY: 0 });
        draw.bounds = view.screenBounds(spatial, entry.placement, bounds) ? bounds : undefined;
        page.boundsDirty = true;
      }
      draw.member = member;
      draw.frame = frame;
      draw.page = page;
      if (page.members[page.count] !== draw) {
        page.members[page.count] = draw;
        page.sortDirty = true;
      }
      page.count++;
      if (entry.bloom) {
        page.bloomed.push(draw);
      }
    }
    for (const [drawn, pages] of draws) {
      const current: DrawPage[] = [];
      for (const page of pages.values()) {
        if (page.members.length !== page.count) {
          page.members.length = page.count;
          page.sortDirty = true;
        }
        if (page.sortDirty) {
          page.entries.length = 0;
          page.entries.push(...page.members);
          page.entries.sort(byFoot);
          page.version++;
        }
        if (page.boundsDirty) {
          page.boundsDirty = false;
          page.boundsVersion++;
        }
        if (page.count > 0) {
          current.push(page);
        }
      }
      // Drawn once the scene's painter has every pass's pages and cuts them into its key order.
      scenePainter(drawn).collect(this, current);
    }
    this.submitBloom(scene, draws.get(scene));
  }

  /** What `scene`'s bloom buffer takes from this pass this frame; nothing in it needs the painter's order. */
  private submitBloom(scene: THREE.Scene, pages: ReadonlyMap<BatchPage, DrawPage> | undefined): void {
    const batched = new Map<SegmentKey, BatchedSegment>();
    for (const page of pages?.values() ?? []) {
      if (page.bloomed.length > 0) {
        batched.set(this.bloomBatches.segmentKey(page.page, 0), {
          source: page.source,
          entries: page.bloomed,
          start: 0,
          end: page.bloomed.length,
          order: 0,
        });
      }
    }
    if (!this.bloomScene && batched.size === 0) {
      return;
    }
    this.bloomScene ??= new THREE.Scene();
    this.bloomBatches.submit(this.bloomScene, batched);
    setBloomBatch(this.bloomScene, batched.size > 0 ? scene : undefined);
  }

  /** The painter's runs of this pass's pages in `scene`: each run is one batch, at its first sprite's key. */
  drawSegments(scene: THREE.Scene, segments: ReadonlyMap<PainterPage, readonly PainterSegment[]>): void {
    const batched = new Map<SegmentKey, BatchedSegment>();
    for (const [painted, runs] of segments) {
      const page = painted as DrawPage;
      for (let index = 0; index < runs.length; index++) {
        const { start, end, key } = runs[index];
        batched.set(this.batches.segmentKey(page.page, index), {
          source: page.source,
          entries: page.entries,
          start,
          end,
          order: key,
        });
      }
    }
    this.batches.submit(scene, batched);
  }

  async prewarm(
    renderer: THREE.WebGLRenderer,
    camera: THREE.Camera,
    signal: AbortSignal | undefined,
    scene: THREE.Scene,
  ): Promise<void> {
    signal?.throwIfAborted();
    // Every visible appearance is composed before the game starts, spread over loading frames: submitting all
    // their uploads, targets and draws from one task queued the whole load's atlas work on the GPU at once.
    this.composeAtlases(renderer, PREWARM_COMPOSE_BUDGET_MS, 'compose:prewarm');
    while (this.atlases.pending && !this.contextLost) {
      await nextFrame();
      signal?.throwIfAborted();
      this.composeAtlases(renderer, PREWARM_COMPOSE_BUDGET_MS, 'compose:prewarm');
    }
    this.renderPass(renderer, camera, scene, 0, 'compose:prewarm');
    orderScenePainter(scene, camera);
    await this.batches.compile(renderer, camera, signal);
    // Prepare the ordinary shared-frame material variant used when an entity starts working.
    const proxies = new Set<THREE.Mesh>();
    for (const entry of this.retained) {
      const proxy = entry.visual.children.find((child): child is THREE.Mesh => child instanceof THREE.Mesh);
      if (proxy && !proxy.visible) {
        proxies.add(proxy);
      }
    }
    const staging = new THREE.Scene();
    staging.children = [...proxies];
    for (const proxy of proxies) {
      proxy.visible = true;
    }
    try {
      await compileSceneAsync(renderer, staging, camera);
    } finally {
      for (const proxy of proxies) {
        proxy.visible = false;
      }
    }
  }

  dispose(): void {
    this.unbindRenderer();
    for (const entry of [...this.retained]) {
      entry.dispose();
    }
    this.batches.dispose();
    this.bloomBatches.dispose();
    if (this.bloomScene) {
      setBloomBatch(this.bloomScene, undefined);
    }
    this.draws.clear();
    this.atlases.dispose();
  }
}
