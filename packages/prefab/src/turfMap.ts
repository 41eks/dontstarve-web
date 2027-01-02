import * as THREE from 'three';
import {
  FALLOFF_EDGES,
  type FalloffEdge,
  type GroundCellBounds,
  type GroundLayerDeclaration,
  type GroundTerrain,
  type GroundTileArt,
} from '@dontstarve-web/display';
import { TILE_SIZE, snapToTileCenter, type Vector2 } from './tile';
import {
  GROUND_FALLOFF_ART,
  GROUND_TILE_DEFINITIONS,
  groundTileMinimapArt,
  groundTileVariant,
  groundTileArt,
  type GroundTileMinimapArt,
  type GroundTileQuad,
  type GroundTileName,
} from './groundTiles';
import { groundTileLayerQuads, isLandTile, isOceanTile } from './groundTileQuads';
import {
  CAST_DEPLOY_IGNORE_TAGS,
  FARM_TILL_SPACING,
  IsDeployPointClear,
  IsGroundTargetBlocked,
  IsNearOther,
  TILLSOIL_IGNORE_TAGS,
} from './mapEntities';
import { TheSim } from './TheSim';
import { TheWorld } from './TheWorld';
import { FindVisualNodeAtPoint } from './topology';
import type { ReadonlyVector3 } from './transform';
import { dstUnitsToWorld } from '../../animation/src/units';
import { FirstPlatformCovers, GetPlatformAtPoint } from './walkablePlatformMap';

// tiledefs.lua preserves these vanilla GROUND IDs in WORLD_TILES.
export const WORLD_TILES = {
  ...(Object.fromEntries(Object.entries(GROUND_TILE_DEFINITIONS).map(([name, tile]) => [name, tile.tileId])) as {
    readonly [K in GroundTileName]: (typeof GROUND_TILE_DEFINITIONS)[K]['tileId'];
  }),
  INVALID: 0,
  IMPASSABLE: 1,
  FAKE_GROUND: 200,
  DIRT: 4,
  GRASS: GROUND_TILE_DEFINITIONS.GRASS.tileId,
  WOODFLOOR: GROUND_TILE_DEFINITIONS.WOODFLOOR.tileId,
  DECIDUOUS: GROUND_TILE_DEFINITIONS.DECIDUOUS.tileId,
  FARMING_SOIL: GROUND_TILE_DEFINITIONS.FARMING_SOIL.tileId,
  OCEAN_COASTAL: GROUND_TILE_DEFINITIONS.OCEAN_COASTAL.tileId,
  MONKEY_DOCK: GROUND_TILE_DEFINITIONS.MONKEY_DOCK.tileId,
} as const;

export { isLandTile, isOceanTile };

/** tilegroups.lua TileGroupManager:IsShallowOceanTile. */
export function isShallowOceanTile(tileId: number): boolean {
  return (
    tileId === WORLD_TILES.OCEAN_COASTAL_SHORE ||
    tileId === WORLD_TILES.OCEAN_COASTAL ||
    tileId === WORLD_TILES.OCEAN_WATERLOG
  );
}

/**
 * tiledefs.lua istemptile: TileGroupManager:IsTemporaryTile. LUNAR_MARSH, SHADOW_MARSH and CHARLIE_VINE have no
 * definition here.
 */
const TEMPORARY_TILE_IDS: ReadonlySet<number> = new Set([
  WORLD_TILES.MONKEY_DOCK,
  WORLD_TILES.OCEAN_ICE,
  WORLD_TILES.ROPE_BRIDGE,
  WORLD_TILES.FARMING_SOIL,
  WORLD_TILES.RIFT_MOON,
]);
export function isTemporaryTile(tileId: number): boolean {
  return TEMPORARY_TILE_IDS.has(tileId);
}

/** minimapocean.ksh draws every tile with ocean colours. */
const MINIMAP_OCEAN_TILE_IDS: ReadonlySet<number> = new Set(
  Object.values(GROUND_TILE_DEFINITIONS).flatMap(tile => ('oceanColours' in tile ? [tile.tileId] : [])),
);

const OCEAN_COLOURS = new Map(
  Object.values(GROUND_TILE_DEFINITIONS).flatMap(tile =>
    'oceanColours' in tile ? [[tile.tileId, tile.oceanColours] as const] : [],
  ),
);

export interface TurfTileSave {
  /** Signed grid coordinates: floor(world x/z / TILE_SIZE). */
  col: number;
  row: number;
  tileId: number;
  /** undertile component: the tile restored when a farm soil is dug or a dock is destroyed. */
  underTileId?: number;
  /** A ROPE_BRIDGE tile's ropebridgemanager data; the bridge covers the void, which needs no underTileId. */
  ropeBridge?: import('../../componets/src/ropebridgemanager').RopeBridgeTileSave;
}

/** GROUND_INVISIBLETILES (isinvisibletile): the renderer skips their top and skirt. */
const INVISIBLE_TILE_IDS: ReadonlySet<number> = new Set(
  Object.values(GROUND_TILE_DEFINITIONS).flatMap(tile => ('invisible' in tile && tile.invisible ? [tile.tileId] : [])),
);

/** TileGroups.LandTilesWithDefaultFalloff: land without docks and invisible tiles (world.lua AddInvalidTile). */
function hasDefaultFalloff(tileId: number): boolean {
  return isLandTile(tileId) && tileId !== WORLD_TILES.MONKEY_DOCK && !INVISIBLE_TILE_IDS.has(tileId);
}

const MAX_GROUND_RENDER_ORDER = Math.max(...Object.values(GROUND_TILE_DEFINITIONS).map(tile => tile.renderOrder));

/** LAYER_GROUND: stay within [-1, -0.6), below snow (-0.55) and LAYER_BACKGROUND decor (-0.5). */
function groundLayerRenderOrder(name: GroundTileName): number {
  return -1 + (0.4 * GROUND_TILE_DEFINITIONS[name].renderOrder) / (MAX_GROUND_RENDER_ORDER + 1);
}

/** map.lua Map:SetTile's `onterraform`: the cell and its tile before and after. */
export interface TerraformEvent {
  x: number;
  y: number;
  original_tile: number;
  tile: number;
}

/** Inclusive-exclusive signed cells; omitted on a full terrain/resource change. */
export interface TerrainCellBounds {
  minCol: number;
  minRow: number;
  maxCol: number;
  maxRow: number;
}

/** Generated terrain plus authoritative saved tile overrides and TERRAFORM changes.
 * Like world.lua, it declares the ground render layers, cliffs and ocean and owns the tiles; GroundDisplay draws them.
 */
export class TurfMap implements GroundTerrain {
  readonly size: number;
  readonly tileSize = TILE_SIZE;
  readonly defaultTileId: number;
  private readonly originalTiles = new Map<string, number>();
  private readonly dugTiles = new Map<string, TurfTileSave>();
  readonly falloffArt = GROUND_FALLOFF_ART;
  private readonly listeners = new Set<(world: Vector2, originalTileId: number) => void>();
  private readonly terraformListeners = new Set<(data: TerraformEvent) => void>();
  private readonly terrainListeners = new Set<(bounds?: TerrainCellBounds) => void>();
  private terrainNamesCache?: GroundTileName[];
  /** Effective tile id (dug override, else generated, else default) per cell; the maps stay authoritative. */
  private readonly cells: Uint16Array;
  private readonly cellMin: number;
  private readonly cellWidth: number;
  /** Cells holding a generated or saved tile; the base plane draws the rest, so deciduous skirts stay near them. */
  private readonly keyed: Uint8Array;

  private terrainNames(): GroundTileName[] {
    if (this.terrainNamesCache) {
      return this.terrainNamesCache;
    }
    const ids = new Set([...this.dugTiles.values()].map(tile => tile.tileId));
    return (this.terrainNamesCache = (Object.keys(GROUND_TILE_DEFINITIONS) as GroundTileName[]).filter(
      name =>
        ['DIRT', 'DECIDUOUS', 'GRASS', 'WOODFLOOR', 'FARMING_SOIL', 'MONKEY_DOCK', 'OCEAN_COASTAL'].includes(name) ||
        ids.has(WORLD_TILES[name]),
    ));
  }

  constructor(size: number, savedTiles: readonly TurfTileSave[] = [], defaultTileId: number = WORLD_TILES.DECIDUOUS) {
    this.size = size;
    this.defaultTileId = defaultTileId;
    const { min, max } = this.cellRange();
    this.cellMin = min;
    this.cellWidth = max - min;
    this.cells = new Uint16Array(this.cellWidth * this.cellWidth).fill(defaultTileId);
    this.keyed = new Uint8Array(this.cellWidth * this.cellWidth);
    for (const tile of savedTiles) {
      this.setDug(tile.col, tile.row, { ...tile });
    }
  }

  private setDug(col: number, row: number, tile: TurfTileSave): void {
    this.dugTiles.set(`${col},${row}`, tile);
    this.markKeyed(col, row);
    this.writeCell(col, row, tile.tileId);
  }

  private markKeyed(col: number, row: number): void {
    const c = col - this.cellMin,
      r = row - this.cellMin;
    if (c >= 0 && c < this.cellWidth && r >= 0 && r < this.cellWidth) {
      this.keyed[r * this.cellWidth + c] = 1;
    }
  }

  private isKeyed(col: number, row: number): boolean {
    const c = col - this.cellMin,
      r = row - this.cellMin;
    return c >= 0 && c < this.cellWidth && r >= 0 && r < this.cellWidth && this.keyed[r * this.cellWidth + c] === 1;
  }

  private writeCell(col: number, row: number, tileId: number): void {
    const c = col - this.cellMin,
      r = row - this.cellMin;
    if (c >= 0 && c < this.cellWidth && r >= 0 && r < this.cellWidth) {
      this.cells[r * this.cellWidth + c] = tileId;
    }
  }

  /** Map:GetTileAtPoint(x, y, z): the WORLD_TILES id under the point, INVALID outside the world. */
  GetTileAtPoint(x: number, _y: number, z: number): number {
    const half = this.size / 2;
    if (!Number.isFinite(x) || !Number.isFinite(z) || x < -half || x >= half || z < -half || z >= half) {
      return WORLD_TILES.INVALID;
    }
    const key = `${Math.floor(x / TILE_SIZE)},${Math.floor(z / TILE_SIZE)}`;
    return this.dugTiles.get(key)?.tileId ?? this.originalTiles.get(key) ?? this.defaultTileId;
  }

  /** Registers generated terrain without overwriting saved dug tiles. */
  setOriginalTile(world: Vector2, tileId: number): void {
    this.setOriginalTiles([{ position: world, tileId }]);
  }

  /** Apply a generated layout before rebuilding. Saved overrides and unchanged cells need no visual update. */
  setOriginalTiles(tiles: Iterable<{ position: Vector2; tileId: number }>): void {
    let bounds: TerrainCellBounds | undefined;
    for (const { position, tileId } of tiles) {
      const col = Math.floor(position.x / TILE_SIZE),
        row = Math.floor(position.z / TILE_SIZE),
        key = `${col},${row}`;
      this.originalTiles.set(key, tileId);
      this.markKeyed(col, row);
      const effective = this.dugTiles.get(key)?.tileId ?? tileId;
      if (this.tileAt(col, row) === effective) {
        continue;
      }
      this.writeCell(col, row, effective);
      if (!bounds) {
        bounds = { minCol: col, minRow: row, maxCol: col + 1, maxRow: row + 1 };
      } else {
        bounds.minCol = Math.min(bounds.minCol, col);
        bounds.minRow = Math.min(bounds.minRow, row);
        bounds.maxCol = Math.max(bounds.maxCol, col + 1);
        bounds.maxRow = Math.max(bounds.maxRow, row + 1);
      }
    }
    if (bounds) {
      this.rebuildGeometry(bounds);
    }
  }

  /** Inclusive-exclusive signed cell range [min, max) covering the generated world on both axes. */
  cellRange(): { min: number; max: number } {
    return { min: Math.floor(-this.size / 2 / TILE_SIZE), max: Math.ceil(this.size / 2 / TILE_SIZE) };
  }

  /**
   * Map:GetLunacyAreaModifier(x, y, z), map.lua 1088-1099: 1 in a lunacy area, and half as much again for each further
   * reason. Not ported of CHECK_LUNACY_FNS: an awake Alter, a rift's full moon and a moonstorm (Lua 1058-1068), and the
   * LUNAR_MARSH tile, which has no definition.
   */
  GetLunacyAreaModifier(x: number, y: number, z: number): number {
    const EXTRA_MODIFIER = 0.5;
    let modifier = 0;
    for (const lunacy of [
      this.GetTileAtPoint(x, y, z) === WORLD_TILES.RIFT_MOON,
      FindVisualNodeAtPoint(this, TheWorld.topology, { x, z }).node?.tags?.includes('lunacyarea'),
    ]) {
      if (lunacy) {
        // Each extra lunacy modifier adds a 50% additive increase
        modifier = Math.max(1, modifier + EXTRA_MODIFIER);
      }
    }
    return modifier;
  }

  /** Map:GetTileCoordsAtPoint(x, y, z): the signed grid cell holding a ground position. */
  GetTileCoordsAtPoint(x: number, _y: number, z: number): [col: number, row: number] {
    return [Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE)];
  }

  /** Map:GetTile(x, y): the tile id of a signed grid cell; INVALID outside the world. */
  GetTile(col: number, row: number): number {
    return this.tileAt(col, row);
  }

  isVoidAtCell(col: number, row: number): boolean {
    const tile = this.tileAt(col, row);
    return !isLandTile(tile) && !isOceanTile(tile);
  }

  /** undertile:GetTileUnderneath for a signed grid cell. */
  underTileAtCell(col: number, row: number): number | undefined {
    return this.dugTiles.get(`${col},${row}`)?.underTileId;
  }

  /** Signed cells currently holding `tileId` as a saved override. */
  cellsOfTile(tileId: number): [number, number][] {
    return [...this.dugTiles.values()].filter(tile => tile.tileId === tileId).map(tile => [tile.col, tile.row]);
  }

  /** Map:SetTile(x, y, tile) plus the undertile component's record (dock tiles keep the ocean tile they cover). */
  SetTile(col: number, row: number, tileId: TurfTileSave['tileId'], underTileId?: TurfTileSave['underTileId']): void {
    if (this.tileAt(col, row) === WORLD_TILES.INVALID) {
      throw new RangeError('Tile is outside the world');
    }
    this.terraform({ col, row, tileId, ...(underTileId === undefined ? {} : { underTileId }) });
  }

  /** map.lua Map:SetTile while the game runs: the tile, its art, then the world's `onterraform`. */
  private terraform(tile: TurfTileSave): void {
    const { col, row, tileId } = tile;
    const original_tile = this.tileAt(col, row);
    this.setDug(col, row, tile);
    this.rebuildGeometry({ minCol: col, minRow: row, maxCol: col + 1, maxRow: row + 1 });
    for (const listener of this.terraformListeners) {
      listener({ x: col, y: row, original_tile, tile: tileId });
    }
  }

  /** Every tile changed while the game runs, as the world's `onterraform` event reports them. */
  onTerraform(listener: (data: TerraformEvent) => void): () => void {
    this.terraformListeners.add(listener);
    return () => this.terraformListeners.delete(listener);
  }

  /** One minimap render layer per land tile type of the map; the minimap loads the art. */
  tileLayerArt(): Map<number, GroundTileMinimapArt> {
    return new Map(
      this.terrainNames()
        .filter(name => !isOceanTile(WORLD_TILES[name]))
        .map(name => [WORLD_TILES[name], groundTileMinimapArt(name)]),
    );
  }

  /** Land render masks, including skirts in neighbouring cells. UI consumes the
   * same eight-neighbour variant selection as the world terrain renderer.
   */
  tileLayerQuads(bounds?: TerrainCellBounds): ReadonlyMap<number, readonly GroundTileQuad[]> {
    const ids = this.terrainNames()
      .filter(name => !isOceanTile(WORLD_TILES[name]))
      .map(name => WORLD_TILES[name]);
    return groundTileLayerQuads((col, row) => this.tileAt(col, row), ids, this.cellRange(), bounds);
  }

  /** Tiles of the separate minimapocean.ksh pass. */
  minimapOceanTileIds(): ReadonlySet<number> {
    return MINIMAP_OCEAN_TILE_IDS;
  }

  /** Map:GetTileCenterPoint(x, y, z): the centre of the tile holding a ground position. */
  GetTileCenterPoint(x: number, _y: number, z: number): [x: number, y: number, z: number] {
    const center = snapToTileCenter({ x, z });
    return [center.x, 0, center.z];
  }

  /** map.lua Map:IsInvalidTileAtPoint: neither land nor ocean, which are the impassable tiles and INVALID. */
  IsInvalidTileAtPoint(x: number, y: number, z: number): boolean {
    const tile = this.GetTileAtPoint(x, y, z);
    return !isLandTile(tile) && !isOceanTile(tile);
  }

  /** map.lua Map:IsInMapBounds, its last row and column one past the map's as in the source. */
  IsInMapBounds(x: number, y: number, z: number): boolean {
    const [col, row] = this.GetTileCoordsAtPoint(x, y, z);
    const { min, max } = this.cellRange();
    return col >= min && row >= min && col <= max && row <= max;
  }

  /** map.lua Map:IsOceanTileAtPoint: the tile is in the ocean range, overhang included. */
  IsOceanTileAtPoint(x: number, y: number, z: number): boolean {
    return isOceanTile(this.GetTileAtPoint(x, y, z));
  }

  /** map.lua Map:IsOceanAtPoint: an ocean tile under neither the land's overhang nor, unless allowed, a platform. */
  IsOceanAtPoint(x: number, y: number, z: number, allow_boats?: boolean): boolean {
    return (
      this.IsOceanTileAtPoint(x, y, z) &&
      !this.IsVisualGroundAtPoint(x, y, z) &&
      (allow_boats === true || GetPlatformAtPoint(x, z) === undefined)
    );
  }

  /**
   * Map:IsVisualGroundAtPoint, as the engine computes it (dontstarve_steam_x64.exe 0x1400c8a50): a land tile, or the
   * part of a non-land tile the land beside it overhangs. A land side neighbour covers the quarter of the tile next to
   * it; a land corner, or a corner whose two sides are land, covers a diagonal band across that corner.
   */
  IsVisualGroundAtPoint(px: number, py: number, pz: number): boolean {
    const tile = this.GetTileAtPoint(px, py, pz);
    if (tile === WORLD_TILES.INVALID) {
      return false;
    }
    if (isLandTile(tile)) {
      return true;
    }
    const [col, row] = this.GetTileCoordsAtPoint(px, py, pz);
    const land = (dc: number, dr: number) => isLandTile(this.tileAt(col + dc, row + dr));
    // The engine's neighbour mask, in DST's tile axes: rows run against DST's y (the imported map negates z), so its
    // y - 1 neighbour is row + 1.
    const mask =
      (land(0, 1) ? 0x1 : 0) |
      (land(1, 0) ? 0x2 : 0) |
      (land(0, -1) ? 0x4 : 0) |
      (land(-1, 0) ? 0x8 : 0) |
      (land(1, 1) ? 0x10 : 0) |
      (land(1, -1) ? 0x20 : 0) |
      (land(-1, -1) ? 0x40 : 0) |
      (land(-1, 1) ? 0x80 : 0);
    if (mask === 0) {
      return false;
    }
    // The point within the tile, 0..1 along DST's x and y.
    const x = px / TILE_SIZE - col,
      y = 1 - (pz / TILE_SIZE - row);
    if (
      (mask & 0x1 && y <= 0.25) ||
      (mask & 0x4 && y >= 0.75) ||
      (mask & 0x8 && x <= 0.25) ||
      (mask & 0x2 && x >= 0.75)
    ) {
      return true;
    }
    // Each corner: both sides and the corner land, the corner alone, or both sides without the corner.
    const low = mask & 0x89,
      right = mask & 0x13,
      up = mask & 0x4c,
      far = mask & 0x26;
    return (
      (low === 0x89 && 0.75 - x > y) ||
      (right === 0x13 && x - 0.25 > y) ||
      (up === 0x4c && y > x + 0.25) ||
      (far === 0x26 && y > 1.25 - x) ||
      (low === 0x80 && 0.25 - x >= y) ||
      (right === 0x10 && x - 0.75 >= y) ||
      (up === 0x40 && y >= x + 0.75) ||
      (far === 0x20 && y >= 1.75 - x) ||
      (low === 0x9 && 0.75 - x > y) ||
      (right === 0x3 && x - 0.25 > y) ||
      (up === 0xc && y > x + 0.25) ||
      (far === 0x6 && y > 1.25 - x)
    );
  }

  /** map.lua Map:IsLandTileAtPoint: the tile is land, overhang excluded. */
  IsLandTileAtPoint(x: number, y: number, z: number): boolean {
    return isLandTile(this.GetTileAtPoint(x, y, z));
  }

  /** map.lua Map:IsAboveGroundAtPoint: a land tile, or an ocean tile when water is allowed; overhang excluded. */
  IsAboveGroundAtPoint(x: number, y: number, z: number, allow_water?: boolean): boolean {
    const tile = this.GetTileAtPoint(x, y, z);
    return (allow_water === true && isOceanTile(tile)) || isLandTile(tile);
  }

  /** map.lua Map:IsPassableAtPoint. */
  IsPassableAtPoint(x: number, y: number, z: number, allow_water?: boolean, exclude_boats?: boolean): boolean {
    return this.IsPassableAtPointWithPlatformRadiusBias(x, y, z, allow_water, exclude_boats, 0);
  }

  /**
   * map.lua Map:IsPassableAtPointWithPlatformRadiusBias: the ground, with the land's overhang unless it is ignored, or a
   * walkable platform. `platform_radius_bias`, in DST units, only widens or narrows the platform search, as in the
   * source. Its second result, is_overhang, has no ported reader.
   */
  IsPassableAtPointWithPlatformRadiusBias(
    x: number,
    y: number,
    z: number,
    allow_water: boolean | undefined,
    exclude_boats: boolean | undefined,
    platform_radius_bias: number,
    ignore_land_overhang?: boolean,
  ): boolean {
    if (
      this.IsAboveGroundAtPoint(x, y, z, allow_water) ||
      (ignore_land_overhang !== true && this.IsVisualGroundAtPoint(x, y, z))
    ) {
      return true;
    }
    return allow_water !== true && exclude_boats !== true && FirstPlatformCovers(x, z, platform_radius_bias);
  }

  /**
   * falloffdefs.lua FALLOFF: a LandTilesWithDefaultFalloff cell (not a dock or an invisible tile) gets a cliff on each
   * side whose neighbour is void or an invisible tile, such as a rope bridge over the abyss. INVISIBLE's
   * invisible_falloff on the invisible tile's own sides is not drawn.
   */
  falloffEdges(bounds?: GroundCellBounds): FalloffEdge[] {
    const edges: FalloffEdge[] = [];
    const { min, max } = this.cellRange();
    for (let row = Math.max(min, bounds?.minRow ?? min); row < Math.min(max, bounds?.maxRow ?? max); row++) {
      for (let col = Math.max(min, bounds?.minCol ?? min); col < Math.min(max, bounds?.maxCol ?? max); col++) {
        if (!hasDefaultFalloff(this.tileAt(col, row))) {
          continue;
        }
        FALLOFF_EDGES.forEach(({ dx, dz }, edge) => {
          const neighbour = this.tileAt(col + dx, row + dz);
          if (this.isVoidAtCell(col + dx, row + dz) || INVISIBLE_TILE_IDS.has(neighbour)) {
            edges.push({ col, row, edge });
          }
        });
      }
    }
    return edges;
  }

  /** The ocean pass is drawn when the saved map holds ocean tiles. */
  oceanArt(): GroundTileArt | undefined {
    return [...this.dugTiles.values()].some(tile => isOceanTile(tile.tileId))
      ? groundTileArt('OCEAN_COASTAL')
      : undefined;
  }

  /** The saved ocean tiles inside the world, or only those within `bounds`. */
  *oceanSurfaceCells(bounds?: GroundCellBounds): Iterable<readonly [number, number]> {
    const isSurface = (tile: TurfTileSave | undefined): tile is TurfTileSave =>
      tile !== undefined && isOceanTile(tile.tileId) && this.tileAt(tile.col, tile.row) !== WORLD_TILES.INVALID;
    if (!bounds) {
      for (const tile of this.dugTiles.values()) {
        if (isSurface(tile)) {
          yield [tile.col, tile.row];
        }
      }
      return;
    }
    const { min, max } = this.cellRange();
    for (let row = Math.max(min, bounds.minRow); row < Math.min(max, bounds.maxRow); row++) {
      for (let col = Math.max(min, bounds.minCol); col < Math.min(max, bounds.maxCol); col++) {
        if (isSurface(this.dugTiles.get(`${col},${row}`))) {
          yield [col, row];
        }
      }
    }
  }

  isOceanTileAt(col: number, row: number): boolean {
    return isOceanTile(this.tileAt(col, row));
  }

  /** tiledefs.lua ocean colours of a cell's tile. */
  oceanColoursAt(col: number, row: number) {
    return OCEAN_COLOURS.get(this.tileAt(col, row));
  }

  /** world.lua: one render layer per land tile type, in source layer order (ocean is its own pass); invisible tiles draw none. */
  groundLayers(): readonly GroundLayerDeclaration[] {
    return this.terrainNames()
      .filter(name => !isOceanTile(WORLD_TILES[name]) && !INVISIBLE_TILE_IDS.has(WORLD_TILES[name]))
      .map(name => ({
        tileId: WORLD_TILES[name],
        art: groundTileArt(name),
        renderOrder: groundLayerRenderOrder(name),
      }));
  }

  /** Edge-mask quads within `bounds`: every cell inside the world (void included, which carries skirts)
   * gets a quad of each declared layer among its eight neighbours. Deciduous quads stay next to generated
   * or saved cells; the base plane fills the rest of the default ground.
   */
  groundLayerQuads(bounds: GroundCellBounds): Map<number, GroundTileQuad[]> {
    const layers = new Map<number, GroundTileQuad[]>(this.groundLayers().map(({ tileId }) => [tileId, []]));
    const { min, max } = this.cellRange();
    const ids: number[] = [];
    for (let row = Math.max(min, bounds.minRow); row < Math.min(max, bounds.maxRow); row++) {
      for (let col = Math.max(min, bounds.minCol); col < Math.min(max, bounds.maxCol); col++) {
        if (this.tileAt(col, row) === WORLD_TILES.INVALID) {
          continue;
        }
        ids.length = 0;
        let keyed = false;
        for (let dz = -1; dz <= 1; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            const id = this.tileAt(col + dx, row + dz);
            if (!ids.includes(id)) {
              ids.push(id);
            }
            keyed ||= this.isKeyed(col + dx, row + dz);
          }
        }
        for (const tileId of ids) {
          const quads = layers.get(tileId);
          if (!quads || (tileId === WORLD_TILES.DECIDUOUS && !keyed)) {
            continue;
          }
          const variant = this.variantAt(col, row, tileId);
          if (variant !== 17) {
            quads.push({ col, row, variant });
          }
        }
      }
    }
    return layers;
  }

  /** ground_overlay.ksh coverage within `bounds`: full land cells, and land skirts extending into ocean cells. */
  landOverlayQuads(bounds: GroundCellBounds): Map<number, GroundTileQuad[]> {
    const layers = new Map<number, GroundTileQuad[]>(this.groundLayers().map(({ tileId }) => [tileId, []]));
    const { min, max } = this.cellRange();
    for (let row = Math.max(min, bounds.minRow); row < Math.min(max, bounds.maxRow); row++) {
      for (let col = Math.max(min, bounds.minCol); col < Math.min(max, bounds.maxCol); col++) {
        const tileId = this.tileAt(col, row);
        if (!isOceanTile(tileId)) {
          layers.get(tileId)?.push({ col, row, variant: 1 });
        } else {
          for (const [landId, quads] of layers) {
            const variant = this.variantAt(col, row, landId);
            if (variant !== 17) {
              quads.push({ col, row, variant });
            }
          }
        }
      }
    }
    return layers;
  }

  onTerrainChanged(listener: (bounds?: TerrainCellBounds) => void): () => void {
    this.terrainListeners.add(listener);
    return () => this.terrainListeners.delete(listener);
  }

  CanTerraformAtPoint(x: number, y: number, z: number): boolean {
    const tile = this.GetTileAtPoint(x, y, z);
    return (
      tile !== WORLD_TILES.DIRT &&
      !isOceanTile(tile) &&
      Object.values(GROUND_TILE_DEFINITIONS).some(definition => definition.tileId === tile && !definition.cannotBeDug)
    );
  }

  /** map.lua 227-238; `range` in world units. */
  IsGroundTargetBlocked(pt: ReadonlyVector3, range?: number): boolean {
    return IsGroundTargetBlocked(pt, range);
  }

  /** map.lua 1101-1106. `deployradius` is in world units. */
  CanCastAtPoint(pt: ReadonlyVector3, alwayspassable?: boolean, allowwater?: boolean, deployradius?: number): boolean {
    if (alwayspassable || (this.IsPassableAtPoint(pt.x, 0, pt.z, allowwater) && !this.IsGroundTargetBlocked(pt))) {
      return (
        deployradius === undefined ||
        deployradius <= 0 ||
        IsDeployPointClear(pt, undefined, deployradius, IsNearOther, CAST_DEPLOY_IGNORE_TAGS)
      );
    }
    return false;
  }

  /** map.lua 178-183. */
  CollapseSoilAtPoint(x: number, y: number, z: number): void {
    for (const v of TheSim.FindEntities(x, y, z, FARM_TILL_SPACING, ['soil'])) {
      // GetDistanceSqToPoint < till_spacing * 0.5, a squared distance against Lua units.
      const distsq = (v.position.x - x) ** 2 + (v.position.z - z) ** 2;
      v.PushEvent(distsq < dstUnitsToWorld(FARM_TILL_SPACING) * 0.5 ? 'collapsesoil' : 'breaksoil');
    }
  }

  /** map.lua 209-212. */
  CanTillSoilAtPoint(x: number, y: number, z: number, ignore_tile_type?: boolean): boolean {
    return (
      (ignore_tile_type ? this.canPlant({ x, z }) : this.GetTileAtPoint(x, y, z) === WORLD_TILES.FARMING_SOIL) &&
      IsDeployPointClear(new THREE.Vector3(x, y, z), undefined, FARM_TILL_SPACING, IsNearOther, TILLSOIL_IGNORE_TAGS)
    );
  }

  /** map.lua CanPlaceTurfAtPoint: only bare dirt accepts turf. */
  canPlaceTurf(point: THREE.Vector3): boolean {
    return this.GetTileAtPoint(point.x, point.y, point.z) === WORLD_TILES.DIRT;
  }

  /** map.lua CanPlantAtPoint: a land tile outside GROUND_HARD. */
  canDeployPlantAtPoint(world: THREE.Vector3): boolean {
    const tile = this.GetTileAtPoint(world.x, 0, world.z);
    return Object.values(GROUND_TILE_DEFINITIONS).some(
      definition => definition.tileId === tile && definition.plantable,
    );
  }

  canPlant(world: Vector2): boolean {
    const tile = this.GetTileAtPoint(world.x, 0, world.z);
    return tile === WORLD_TILES.DECIDUOUS || tile === WORLD_TILES.DIRT || tile === WORLD_TILES.FARMING_SOIL;
  }

  canPlow(world: Vector2): boolean {
    return this.canPlant(world) && this.GetTileAtPoint(world.x, 0, world.z) !== WORLD_TILES.FARMING_SOIL;
  }

  plow(world: Vector2): boolean {
    if (!this.canPlow(world)) {
      return false;
    }
    const col = Math.floor(world.x / TILE_SIZE),
      row = Math.floor(world.z / TILE_SIZE);
    this.terraform({
      col,
      row,
      tileId: WORLD_TILES.FARMING_SOIL,
      underTileId: this.GetTileAtPoint(world.x, 0, world.z),
    });
    return true;
  }

  onDig(listener: (world: Vector2, originalTileId: number) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** terraformer.lua: SetTile(..., WORLD_TILES.DIRT); dirt cannot be dug again. */
  dig(world: Vector2): boolean {
    if (!this.CanTerraformAtPoint(world.x, 0, world.z)) {
      return false;
    }
    const originalTileId = this.GetTileAtPoint(world.x, 0, world.z);
    const center = snapToTileCenter(world);
    const col = Math.floor(center.x / TILE_SIZE),
      row = Math.floor(center.z / TILE_SIZE);
    const key = `${col},${row}`;
    const previous = this.dugTiles.get(key);
    if (previous?.tileId === WORLD_TILES.FARMING_SOIL && previous.underTileId !== undefined) {
      this.terraform({ col, row, tileId: previous.underTileId });
    } else {
      this.terraform({ col, row, tileId: WORLD_TILES.DIRT });
    }
    for (const listener of this.listeners) {
      listener(world, originalTileId);
    }
    return true;
  }

  exportTiles(): TurfTileSave[] {
    return [...this.dugTiles.values()].map(tile => ({ ...tile }));
  }

  private tileAt(col: number, row: number): number {
    const half = this.size / 2;
    if (
      (col + 1) * TILE_SIZE <= -half ||
      col * TILE_SIZE >= half ||
      (row + 1) * TILE_SIZE <= -half ||
      row * TILE_SIZE >= half
    ) {
      return WORLD_TILES.INVALID;
    }
    return this.cells[(row - this.cellMin) * this.cellWidth + col - this.cellMin];
  }

  private variantAt(col: number, row: number, tileId: number): number {
    const is = (dx: number, dz: number) => this.tileAt(col + dx, row + dz) === tileId;
    const cardinal = Number(is(-1, 0)) | (Number(is(0, -1)) << 1) | (Number(is(1, 0)) << 2) | (Number(is(0, 1)) << 3);
    const diagonal = Number(is(-1, -1)) | (Number(is(1, -1)) << 1) | (Number(is(1, 1)) << 2) | (Number(is(-1, 1)) << 3);
    return groundTileVariant(is(0, 0), cardinal, diagonal);
  }

  private rebuildGeometry(bounds?: TerrainCellBounds): void {
    this.terrainNamesCache = undefined;
    for (const listener of this.terrainListeners) {
      listener(bounds);
    }
  }

  dispose(): void {
    this.listeners.clear();
    this.terraformListeners.clear();
    this.terrainListeners.clear();
  }
}
