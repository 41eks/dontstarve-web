import type { Vector3 } from 'three';
import { DataGrid } from './datagrid';

/** TheWorld.Map as dockmanager.lua uses it, by the project's signed tile coordinates, with tilegroups.lua's groups. */
export interface DockMap {
  /** Map:GetSize, as the range of tile coordinates [min, max) on both axes. */
  cellRange(): { readonly min: number; readonly max: number };
  /** Map:GetTileCoordsAtPoint */
  tileCoordsAtPoint(point: Vector3): readonly [tile_x: number, tile_y: number];
  getTile(tile_x: number, tile_y: number): number;
  /** Map:SetTile, then undertile:SetTileUnderneath(tile_x, tile_y, underTile). */
  setTile(tile_x: number, tile_y: number, tile: number, underTile: number): void;
  /** The coordinates whose saved tile is `tile`, which the grids are rebuilt from after a load. */
  cellsOfTile(tile: number): Iterable<readonly [tile_x: number, tile_y: number]>;
  isLandTile(tile: number): boolean;
  isTemporaryTile(tile: number): boolean;
}

/** The WORLD_TILES dockmanager.lua names. */
export interface DockTiles {
  readonly MONKEY_DOCK: number;
  readonly FARMING_SOIL: number;
}

/**
 * components/dockmanager.lua: the docks are a graph of adjacent tiles whose roots touch permanent land; a dock with no
 * path to a root breaks.
 */
export class DockManager {
  private readonly _map: DockMap;
  private readonly WORLD_TILES: DockTiles;
  /** Whether each dock tile is a root; tiles without a dock have no data. */
  readonly _is_root_grid: DataGrid<boolean>;
  readonly _marked_for_delete_grid: DataGrid<boolean>;
  // Not ported (Lua 32, 35): _dock_health_grid and _dock_damage_prefabs_grid; nothing damages a dock.
  private readonly WIDTH: number;
  private readonly HEIGHT: number;
  /** The lowest tile coordinate, which is 0 in the Lua. */
  private readonly MIN: number;

  /** Lua 8-38. TheWorld's map and tiles are passed in; `inst` is only TheWorld. */
  constructor(map: DockMap, tiles: DockTiles) {
    // Lua 23
    this._map = map;
    this.WORLD_TILES = tiles;
    // Lua 64-76: initialize_grids, on "worldmapsetsize". The map already has its size.
    const { min, max } = map.cellRange();
    this.MIN = min;
    // Lua 69
    this.WIDTH = this.HEIGHT = max - min;
    // Lua 71
    this._is_root_grid = new DataGrid(this.WIDTH, this.HEIGHT, min);
    // Lua 72
    this._marked_for_delete_grid = new DataGrid(this.WIDTH, this.HEIGHT, min);
    // Not ported (Lua 421-466): OnSave and OnLoad. The dock tiles are saved with the map, and the grid of roots comes
    // from them; health and marked tiles only matter to the destruction, which is not ported.
    //   data.dock_tiles = _is_root_grid:Save()
    //   data.marked_for_delete = _marked_for_delete_grid:Save()
    //   data.dock_health = _dock_health_grid:Save()
    for (const [tile_x, tile_y] of map.cellsOfTile(tiles.MONKEY_DOCK)) {
      this._GenerateDockDataForTile(tile_x, tile_y);
    }
  }

  /** Lua 43-46 */
  private tile_is_a_root(x: number, y: number): boolean {
    // Lua 44
    const tile_to_test = this._map.getTile(x, y);
    // Lua 45
    return (
      this._map.isLandTile(tile_to_test) &&
      tile_to_test !== this.WORLD_TILES.MONKEY_DOCK &&
      !(this._map.isTemporaryTile(tile_to_test) && tile_to_test !== this.WORLD_TILES.FARMING_SOIL)
    );
  }

  /** Lua 48-62 */
  private generate_dock_data(tile_x: number, tile_y: number): boolean {
    // Lua 49
    let dock_is_root = false;

    // Lua 51
    for (let xoffset = -1; xoffset <= 1; xoffset++) {
      // Lua 52
      for (let yoffset = -1; yoffset <= 1; yoffset++) {
        // Lua 53
        if (xoffset !== 0 || yoffset !== 0) {
          // Lua 54
          if (this.tile_is_a_root(tile_x + xoffset, tile_y + yoffset)) {
            // Lua 55
            dock_is_root = true;
          }
        }
      }
    }

    // Lua 61
    return dock_is_root;
  }

  // Not ported (Lua 78-85): toss_debris, the loot of a destroyed dock.
  // private toss_debris(debris_prefab: string, dx: number, dz: number): void {
  //   // Lua 79: local dock_debris = SpawnPrefab(debris_prefab)
  //   // Lua 80: dock_debris.Physics:Teleport(dx, 0.1, dz)
  //   // Lua 82: local debris_angle = TWOPI*math.random()
  //   // Lua 83: local debris_speed = 2.5 + 2*math.random()
  //   // Lua 84: dock_debris.Physics:SetVel(debris_speed * math.cos(debris_angle), 10, debris_speed * math.sin(debris_angle))
  // }

  /** Lua 88-139: a breadth-first search for a root node (a dock adjacent to land). */
  private bfs_for_root(start_xy: number, visited: DataGrid<boolean>): boolean {
    // Lua 89
    let found_root = false;

    // Lua 91
    const to_visit_queue = [start_xy];
    // Lua 92: from 0 here.
    let queue_index = 0;
    // Lua 93
    while (queue_index < to_visit_queue.length) {
      // Lua 94
      const next_xy = to_visit_queue[queue_index];
      // Lua 95
      queue_index = queue_index + 1;

      // Lua 98: a point that has already been visited cuts this branch of the search.
      const next_visiteddata = visited.GetDataAtIndex(next_xy);
      // Lua 99
      if (next_visiteddata === undefined) {
        // Lua 100
        const next_isroot = this._is_root_grid.GetDataAtIndex(next_xy);

        // Lua 102
        visited.SetDataAtIndex(next_xy, false);

        // Lua 104
        if (next_isroot) {
          // Lua 105
          found_root = true;
          // Lua 106
          break;
        }

        // Lua 109
        const [nx, ny] = visited.GetXYFromIndex(next_xy);
        // Lua 110
        for (let off_x = -1; off_x <= 1; off_x++) {
          // Lua 111
          for (let off_y = -1; off_y <= 1; off_y++) {
            // Lua 112
            if (off_x !== 0 || off_y !== 0) {
              // Lua 113
              const adjacent = visited.GetIndex(nx + off_x, ny + off_y);

              // Lua 116: the next loop would test this, but this keeps the queue minimal.
              const adjacent_visited_data = visited.GetDataAtIndex(adjacent);
              // Lua 117-118
              if (adjacent_visited_data === undefined && this._is_root_grid.GetDataAtIndex(adjacent) !== undefined) {
                // Lua 119
                to_visit_queue.push(adjacent);
              } else if (adjacent_visited_data === true) {
                // Lua 121
                found_root = true;
                // Lua 122
                break;
              }
            }
          }

          // Lua 127
          if (found_root) {
            break;
          }
        }
      }
    }

    // Lua 132
    if (found_root) {
      // Lua 133
      for (let i = 0; i < queue_index; i++) {
        // Lua 134
        visited.SetDataAtIndex(to_visit_queue[i], true);
      }
    }

    // Lua 138
    return found_root;
  }

  // Not ported (Lua 141-149): destroy_dock_at_point and start_destroy_for_tile, the tasks of a dock's destruction.
  // private destroy_dock_at_point(world, dx: number, dz: number, dockmanager: DockManager, dont_toss_loot?: boolean): void {
  //   // Lua 142: dockmanager:DestroyDockAtPoint(dx, 0, dz, dont_toss_loot)
  // }
  // private start_destroy_for_tile(_, txy: number, wid: number, dockmanager: DockManager): void {
  //   // Lua 146: local center_x, center_y, center_z = _map:GetTileCenterPoint(txy % wid, math.floor(txy / wid))
  //   // Lua 148: dockmanager:QueueDestroyForDockAtPoint(center_x, center_y, center_z)
  // }

  /** Lua 151-170 */
  private test_for_destroy_at_point(txy: number, visited: DataGrid<boolean>): boolean {
    // Lua 152
    let should_delete = false;

    // Lua 155: a tile visited as true touches a root and shouldn't break.
    if (visited.GetDataAtIndex(txy) !== true) {
      // Lua 158: delete when no root is connected to this node.
      should_delete = !this.bfs_for_root(txy, visited);
    }

    // Lua 161
    if (should_delete && !this._marked_for_delete_grid.GetDataAtIndex(txy)) {
      // Lua 162
      this._marked_for_delete_grid.SetDataAtIndex(txy, true);

      // Not ported (Lua 164): the destruction. A dock kit only deploys next to land or a dock, so nothing leaves a dock
      // without a root yet.
      //   _world:DoTaskInTime(math.random(1, 10)*FRAMES, start_destroy_for_tile, txy, WIDTH, dockmanager)

      // Lua 166
      return true;
    }

    // Lua 169
    return false;
  }

  /** Lua 176-189 */
  _TestForBreaking(test_tiles: readonly number[]): boolean {
    // Lua 178: tile_xy : marked-for-delete
    const visited = new DataGrid<boolean>(this.WIDTH, this.HEIGHT, this.MIN);

    // Lua 180
    let any_destroyed = false;

    // Lua 182
    for (const tile_xy of test_tiles) {
      // Lua 183
      if (this.test_for_destroy_at_point(tile_xy, visited)) {
        // Lua 184
        any_destroyed = true;
      }
    }

    // Lua 188
    return any_destroyed;
  }

  // Not ported (Lua 191-194): _GenerateDockDataForPoint; only world generation calls it.
  // _GenerateDockDataForPoint(point: Vector3): void {
  //   // Lua 192: local tile_x, tile_y = _map:GetTileCoordsAtPoint(x, y, z)
  //   // Lua 193: self:_GenerateDockDataForTile(tile_x, tile_y)
  // }

  /** Lua 196-199 */
  _GenerateDockDataForTile(tile_x: number, tile_y: number): void {
    // Lua 197
    this._is_root_grid.SetDataAtPoint(tile_x, tile_y, this.generate_dock_data(tile_x, tile_y));
    // Not ported (Lua 198): the dock's health.
    //   _dock_health_grid:SetDataAtPoint(tile_x, tile_y, TUNING.MONKEYISLANDDOCK_HEALTH)
  }

  /** Lua 205-208 */
  CreateDockAtPoint(point: Vector3, dock_tile_type: number): boolean {
    // Lua 206
    const [tile_x, tile_y] = this._map.tileCoordsAtPoint(point);
    // Lua 207
    return this.CreateDockAtTile(tile_x, tile_y, dock_tile_type);
  }

  /** Lua 210-228 */
  CreateDockAtTile(tile_x: number, tile_y: number, dock_tile_type: number): boolean {
    // Lua 211-215
    const current_tile = this._map.getTile(tile_x, tile_y);

    // Lua 217, 221-223: the map keeps the covered tile as the undertile.
    this._map.setTile(tile_x, tile_y, dock_tile_type, current_tile);

    // Lua 225
    this._GenerateDockDataForTile(tile_x, tile_y);

    // Lua 227
    return true;
  }

  // Not ported (Lua 230-353): DestroyDockAtPoint and QueueDestroyForDockAtPoint, which sink what stands on the dock and
  // spawn fx_dock_crackle, fx_dock_pop and the debris.
  // DestroyDockAtPoint(point: Vector3, dont_toss_loot?: boolean): boolean {}
  // QueueDestroyForDockAtPoint(point: Vector3, dont_toss_loot?: boolean): void {}

  /** Lua 355-359: true when the dock at the point has no path to a root and breaks. */
  ResolveDockSafetyAtPoint(point: Vector3): boolean {
    // Lua 356
    const [tile_x, tile_y] = this._map.tileCoordsAtPoint(point);
    // Lua 357
    const tile_xy = this._is_root_grid.GetIndex(tile_x, tile_y);
    // Lua 358
    return this._TestForBreaking([tile_xy]);
  }

  // Not ported (Lua 361-415): DamageDockAtPoint, DamageDockAtTile, GetCoordsFromIndex and SpawnDamagePrefab; nothing
  // damages a dock, and dock_damage is not a ported prefab.
  // DamageDockAtPoint(point: Vector3, damage: number): number | undefined {}
  // DamageDockAtTile(tx: number, ty: number, damage: number): number | undefined {}
  // GetCoordsFromIndex(index: number): [x: number, z: number] {}
  // SpawnDamagePrefab(tile_index: number, health: number): void {}
}
