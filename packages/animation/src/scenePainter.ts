import * as THREE from 'three';
import type { OrdinarySprites } from './renderOrder';

/** A batched sprite's rectangle in normalized device coordinates. */
export interface PainterBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/** One batched sprite: its foot key and, when known, where it lies on screen. */
export interface PainterEntry {
  readonly key: number;
  /** Absent: the sprite is taken to cover the whole screen, so it orders against everything. */
  readonly bounds?: PainterBounds;
}

/** One batched page's sprites this frame, in draw order (ascending foot key). */
export interface PainterPage {
  /** A stable tie-break between pages whose sprites share a key. */
  readonly id: number;
  /** Bumped whenever `entries` or their keys change. */
  readonly version: number;
  /** Bumped whenever an entry's `bounds` change without its key (the camera panned). */
  readonly boundsVersion?: number;
  readonly entries: readonly PainterEntry[];
}

/** A run of one page's entries, `[start, end)`, drawn at the painter position of its first key. */
export interface PainterSegment {
  readonly start: number;
  readonly end: number;
  readonly key: number;
}

/** A batching pass that hands its pages to the painter and draws the segments it is given back. */
export interface PainterPass {
  drawSegments(scene: THREE.Scene, segments: ReadonlyMap<PainterPage, readonly PainterSegment[]>): void;
}

interface Item {
  page: PainterPage;
  index: number;
  key: number;
}

/** A page's latest run and its place in the drawing sequence. */
interface Run {
  start: number;
  end: number;
  key: number;
  sequence: number;
}

/** An on-screen ordinary billboard: its key and the grid cells it covers, or none when it is unbounded. */
interface Billboard {
  key: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  everywhere: boolean;
}

/** Screen cells per axis of the overlap grid; each records the latest run drawn over it. */
const GRID = 32;

const cell = (ndc: number) => Math.min(GRID - 1, Math.max(0, Math.floor(((ndc + 1) / 2) * GRID)));

const frustum = new THREE.Frustum();
const viewProjection = new THREE.Matrix4();
const worldSphere = new THREE.Sphere();
const corner = new THREE.Vector4();
const projected = new THREE.Vector2();

/**
 * Where an ordinary billboard's group draws on screen: undefined when none of its meshes is in view, `true` when one
 * reaches behind the camera, else the rectangle its meshes' bounding boxes cover. Matrices are the scene's current.
 */
function groupScreenBounds(group: THREE.Object3D, out: THREE.Box2): THREE.Box2 | true | undefined {
  out.makeEmpty();
  let unbounded = false;
  group.traverseVisible(object => {
    const geometry = (object as Partial<THREE.Mesh>).geometry;
    if (unbounded || !geometry || !(object as THREE.Mesh).isMesh) {
      return;
    }
    geometry.boundingSphere ?? geometry.computeBoundingSphere();
    if (!frustum.intersectsSphere(worldSphere.copy(geometry.boundingSphere!).applyMatrix4(object.matrixWorld))) {
      return;
    }
    geometry.boundingBox ?? geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox!;
    for (let index = 0; index < 8; index++) {
      corner
        .set(index & 1 ? max.x : min.x, index & 2 ? max.y : min.y, index & 4 ? max.z : min.z, 1)
        .applyMatrix4(object.matrixWorld)
        .applyMatrix4(viewProjection);
      if (corner.w <= 0) {
        unbounded = true;
        return;
      }
      out.expandByPoint(projected.set(corner.x / corner.w, corner.y / corner.w));
    }
  });
  return unbounded ? true : out.isEmpty() ? undefined : out;
}

/**
 * DST draws every AnimState of a layer by depth and then final offset, one after another. Three sorts what it draws by
 * group order, which every foot-ordered sprite takes from its key: an ordinary billboard alone, a batch for the whole
 * run of sprites it draws, at its first sprite's key.
 *
 * Only sprites that overlap on screen need that order between them. Sprites and billboards are taken far to near, and
 * each run and billboard gets a sequence number in the order they are drawn; every cell of a screen grid records the
 * latest drawn over it. A sprite joins its page's latest run, drawn at that run's earlier place, when nothing later
 * covers any cell under it: whatever is drawn between them does not touch it, so the picture is the same as drawing it
 * at its own key. Otherwise it starts a new run. A billboard out of view takes no part; a sprite without bounds, or a
 * billboard reaching behind the camera, covers every cell. This is the greedy layering of Unity's canvas batching; the
 * fewest runs is NP-hard in general.
 */
export class ScenePainter {
  private readonly scene: THREE.Scene;
  private readonly collected = new Map<PainterPass, readonly PainterPage[]>();
  /** The ordinary billboards' keys and groups this frame, as last given. */
  private readonly ordinaryKeys: number[] = [];
  private readonly ordinaryGroups: THREE.Object3D[] = [];
  /** The on-screen billboards of the last order, ascending by key, and of this one. */
  private billboards: Billboard[] = [];
  private nextBillboards: Billboard[] = [];
  /** What the last order was made from, and the segments it gave each pass. */
  private readonly ordered = new Map<
    PainterPass,
    {
      pages: { page: PainterPage; version: number; boundsVersion: number | undefined }[];
      segments: ReadonlyMap<PainterPage, readonly PainterSegment[]>;
    }
  >();
  private readonly items: Item[] = [];
  /** The sequence number of the latest run or billboard drawn over each grid cell, or -1. */
  private readonly cells = new Int32Array(GRID * GRID);
  private readonly box = new THREE.Box2();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  /** A pass's pages this frame; it draws nothing until `order` hands back its segments. */
  collect(pass: PainterPass, pages: readonly PainterPage[]): void {
    this.collected.set(pass, pages);
  }

  /** The ordinary billboards drawn this frame, in any order. */
  setOrdinarySprites({ keys, groups }: OrdinarySprites): void {
    this.ordinaryKeys.length = 0;
    this.ordinaryKeys.push(...keys);
    this.ordinaryGroups.length = 0;
    this.ordinaryGroups.push(...groups);
  }

  /** The on-screen billboards in key order, each with the grid cells it covers. */
  private placeBillboards(camera: THREE.Camera): Billboard[] {
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(viewProjection, camera.coordinateSystem);
    const placed = this.nextBillboards;
    let used = 0;
    for (let index = 0; index < this.ordinaryKeys.length; index++) {
      const bounds = groupScreenBounds(this.ordinaryGroups[index], this.box);
      if (!bounds) {
        continue;
      }
      const billboard = (placed[used++] ??= { key: 0, x0: 0, x1: 0, y0: 0, y1: 0, everywhere: false });
      billboard.key = this.ordinaryKeys[index];
      billboard.everywhere = bounds === true;
      if (bounds !== true) {
        billboard.x0 = cell(bounds.min.x);
        billboard.x1 = cell(bounds.max.x);
        billboard.y0 = cell(bounds.min.y);
        billboard.y1 = cell(bounds.max.y);
      }
    }
    placed.length = used;
    // Entities are written in a stable order, and most frames move none past another.
    for (let index = 1; index < used; index++) {
      if (placed[index - 1].key > placed[index].key) {
        placed.sort((x, y) => x.key - y.key);
        break;
      }
    }
    return placed;
  }

  /** Whether the billboards cover the same cells at the same keys as in the last order. */
  private sameBillboards(): boolean {
    const [previous, next] = [this.billboards, this.nextBillboards];
    if (previous.length !== next.length) {
      return false;
    }
    for (let index = 0; index < next.length; index++) {
      const a = previous[index],
        b = next[index];
      if (
        a.key !== b.key ||
        a.everywhere !== b.everywhere ||
        a.x0 !== b.x0 ||
        a.x1 !== b.x1 ||
        a.y0 !== b.y0 ||
        a.y1 !== b.y1
      ) {
        return false;
      }
    }
    return true;
  }

  /** Whether every pass collected the same pages, unchanged. */
  private samePages(): boolean {
    if (this.collected.size !== this.ordered.size) {
      return false;
    }
    for (const [pass, pages] of this.collected) {
      const previous = this.ordered.get(pass)?.pages;
      if (!previous || previous.length !== pages.length) {
        return false;
      }
      for (let index = 0; index < pages.length; index++) {
        const { page, version, boundsVersion } = previous[index];
        if (page !== pages[index] || version !== page.version || boundsVersion !== page.boundsVersion) {
          return false;
        }
      }
    }
    return true;
  }

  /** Groups every collected page into runs around the billboards seen by `camera` and hands each pass its segments. */
  order(camera: THREE.Camera): void {
    if (this.collected.size === 0) {
      return;
    }
    const billboards = this.placeBillboards(camera);
    // A frame that moved no sprite, camera or billboard keeps the last grouping; only the batches' contents are uploaded.
    if (this.sameBillboards() && this.samePages()) {
      for (const [pass, { segments }] of this.ordered) {
        pass.drawSegments(this.scene, segments);
      }
      this.collected.clear();
      return;
    }
    this.nextBillboards = this.billboards;
    this.billboards = billboards;

    const items = this.items;
    let used = 0;
    for (const pages of this.collected.values()) {
      for (const page of pages) {
        for (let index = 0; index < page.entries.length; index++) {
          const item = (items[used++] ??= { page, index, key: 0 });
          item.page = page;
          item.index = index;
          item.key = page.entries[index].key;
        }
      }
    }
    items.length = used;
    items.sort((a, b) => a.key - b.key || a.page.id - b.page.id || a.index - b.index);

    const cells = this.cells;
    cells.fill(-1);
    const segments = new Map<PainterPage, PainterSegment[]>();
    const runs = new Map<PainterPage, Run>();
    let sequence = -1;
    /** The latest run or billboard that covers every cell. */
    let everywhere = -1;
    let nextBillboard = 0;
    const cover = (x0: number, x1: number, y0: number, y1: number, value: number) => {
      for (let y = y0; y <= y1; y++) {
        cells.fill(value, y * GRID + x0, y * GRID + x1 + 1);
      }
    };
    for (const item of items) {
      // Billboards drawn before this sprite take their places in the sequence, over the cells they cover.
      while (nextBillboard < billboards.length && billboards[nextBillboard].key < item.key) {
        const billboard = billboards[nextBillboard++];
        sequence++;
        if (billboard.everywhere) {
          everywhere = sequence;
        } else {
          cover(billboard.x0, billboard.x1, billboard.y0, billboard.y1, sequence);
        }
      }
      const bounds = item.page.entries[item.index].bounds;
      let x0 = 0,
        x1 = GRID - 1,
        y0 = 0,
        y1 = GRID - 1;
      let latest = everywhere;
      if (bounds) {
        x0 = cell(bounds.minX);
        x1 = cell(bounds.maxX);
        y0 = cell(bounds.minY);
        y1 = cell(bounds.maxY);
        for (let y = y0; y <= y1; y++) {
          for (let x = x0; x <= x1; x++) {
            latest = Math.max(latest, cells[y * GRID + x]);
          }
        }
      } else {
        latest = sequence;
      }
      let run = runs.get(item.page);
      if (run && run.end === item.index && latest <= run.sequence) {
        run.end++;
      } else {
        run = { start: item.index, end: item.index + 1, key: item.key, sequence: ++sequence };
        runs.set(item.page, run);
        let list = segments.get(item.page);
        if (!list) {
          segments.set(item.page, (list = []));
        }
        list.push(run);
      }
      // No cell under the sprite holds a later run than its own, so its run is now the latest over all of them.
      if (bounds) {
        cover(x0, x1, y0, y1, run.sequence);
      } else {
        everywhere = run.sequence;
      }
    }

    this.ordered.clear();
    for (const [pass, pages] of this.collected) {
      const own = new Map<PainterPage, readonly PainterSegment[]>();
      for (const page of pages) {
        const list = segments.get(page);
        if (list) {
          own.set(
            page,
            list.map(({ start, end, key }) => ({ start, end, key })),
          );
        }
      }
      this.ordered.set(pass, {
        pages: pages.map(page => ({ page, version: page.version, boundsVersion: page.boundsVersion })),
        segments: own,
      });
      pass.drawSegments(this.scene, own);
    }
    this.collected.clear();
  }
}

const painters = new WeakMap<THREE.Scene, ScenePainter>();

export function scenePainter(scene: THREE.Scene): ScenePainter {
  let painter = painters.get(scene);
  if (!painter) {
    painters.set(scene, (painter = new ScenePainter(scene)));
  }
  return painter;
}

/** The ordinary billboards `updateSpriteRenderOrders` wrote this frame, which cut the batches they overlap. */
export function setOrdinarySprites(scene: THREE.Scene, sprites: OrdinarySprites): void {
  scenePainter(scene).setOrdinarySprites(sprites);
}

/** After every pass has collected its pages: draws each batch at its place in the scene's key order. */
export function orderScenePainter(scene: THREE.Scene, camera: THREE.Camera): void {
  painters.get(scene)?.order(camera);
}
