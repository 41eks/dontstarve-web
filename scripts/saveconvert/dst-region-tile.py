#!/usr/bin/env python3
"""DST map grid -> project world map: tile remapping, coordinate projection and spawn selection."""
import base64
from collections import Counter
from pathlib import Path
import runpy
import struct
import zlib
from typing import Any, Sequence

from dst_save_schema import (
    FarmingManagerSave, NodeIdGridSave, Number, Position, RopeBridgeTileSave, SavedWorld, Shard, TopologyNode, TurfTileSave, WorldPrefab,
    WorldSettingsTimerSave,
)

LITERALS = runpy.run_path(str(Path(__file__).with_name('dst-save-literal.py')))
TILE_SIZE = 12
SHARDS: dict[WorldPrefab, tuple[Shard, str]] = {'forest': ('Master', 'master'), 'cave': ('Caves', 'caves')}
# tiledefs.lua TileRanges.OCEAN; OCEAN_ICE belongs to LAND.
OCEAN_TILES = {'OCEAN_COASTAL_SHORE', 'OCEAN_COASTAL', 'OCEAN_WATERLOG', 'OCEAN_BRINEPOOL',
               'OCEAN_SWELL', 'OCEAN_ROUGH', 'OCEAN_HAZARDOUS', 'OCEAN_BRINEPOOL_SHORE'}


def source_grid_position(coordinate: float, extent: int) -> float:
    # map/bunch_spawner.lua and waterlog_worldgen.lua checkIfValidGround:
    # floor(extent / 2 + .5 + coordinate / TILE_SCALE).
    # These are cell-boundary coordinates, matching the project's floor(world / TILE_SIZE).
    return coordinate / 4 + extent / 2 + .5


def project_position(coordinates: Sequence[float], translation: Position) -> Position:
    # DST's world is left-handed and Three.js is right-handed (see packages/ui/src/minimap-view.ts):
    # keep X and negate Z so the imported map is not mirrored.
    x, y, z = (round(value * TILE_SIZE / 4 + shift, 6) for value, shift in zip(coordinates, translation))
    return [x, y, 0 - z]


def decode_grid(encoded: str, width: int, height: int) -> tuple[int, ...]:
    data = base64.b64decode(encoded, validate=True)
    if data[:9] != b'VRSN\0\x01\0\0\0' or len(data) != 9 + width * height * 2:
        raise ValueError('Unsupported DST grid header or dimensions')
    return struct.unpack(f'<{width * height}H', data[9:])


def decode_zipped(saved, component):
    # ZipAndEncodeSaveData: a base64 header (version, offset, raw and compressed sizes) and zlib-compressed Lua.
    if not isinstance(saved, dict) or set(saved) != {'str'}:
        raise ValueError(f'Unsupported {component} save state')
    encoded = base64.b64decode(saved['str'], validate=True)
    if len(encoded) < 16:
        raise ValueError(f'Invalid zipped {component} header')
    version, offset, raw_size, compressed_size = struct.unpack('<4I', encoded[:16])
    if version != 1 or offset != 16 or compressed_size != len(encoded) - offset or raw_size > 16 * 1024 * 1024:
        raise ValueError(f'Unsupported zipped {component} header')
    decoder = zlib.decompressobj()
    raw = decoder.decompress(encoded[offset:], raw_size + 1)
    if len(raw) != raw_size or not decoder.eof or decoder.unused_data:
        raise ValueError(f'Invalid zipped {component} data')
    return LITERALS['returned_table'](raw.decode())


def decode_rope_bridges(terrain: dict[str, Any]) -> dict[int, RopeBridgeTileSave]:
    # components/ropebridgemanager.lua OnSave: the duration grid's { health, direction, icon_offset } per tile index.
    saved = terrain.get('persistdata', {}).get('ropebridgemanager')
    if saved is None:
        return {}
    data = decode_zipped(saved, 'ropebridgemanager')
    if set(data) - {'duration', 'marked_for_delete'}:
        raise ValueError(f'Unsupported ropebridgemanager save state: {sorted(data)}')
    if data.get('marked_for_delete') not in (None, [], {}):
        raise ValueError('Rope bridges mid-destruction are not supported')
    grid = data.get('duration') or {}
    if grid == []:
        return {}
    bridges: dict[int, RopeBridgeTileSave] = {}
    for index, entry in grid.items():
        # Older saves kept only the health number, without a direction for SpawnBridgeAnim.
        if type(index) is not int or not 0 <= index < terrain['width'] * terrain['height'] \
                or not isinstance(entry, list) or len(entry) not in (2, 3):
            raise ValueError(f'Unsupported rope bridge entry at {index}: {entry}')
        health, direction, icon_offset = entry[0], entry[1], entry[2] if len(entry) == 3 else None
        if type(health) not in (int, float) or not 0 <= health <= 200:
            raise ValueError(f'Unsupported rope bridge health at {index}: {health}')
        if not isinstance(direction, dict) or set(direction) != {'x', 'z'} \
                or any(type(direction[axis]) not in (int, float) or not -4 <= direction[axis] <= 4 for axis in 'xz'):
            raise ValueError(f'Unsupported rope bridge direction at {index}: {direction}')
        if icon_offset is not None and (type(icon_offset) is not int or icon_offset < 0):
            raise ValueError(f'Unsupported rope bridge icon offset at {index}: {icon_offset}')
        # The world is mirrored along z (mirroredAxis), as positions are.
        bridge: RopeBridgeTileSave = {
            'health': health, 'direction': {'x': direction['x'], 'z': -direction['z'] if direction['z'] else 0},
        }
        if icon_offset is not None:
            bridge['iconOffset'] = icon_offset
        bridges[index] = bridge
    return bridges


def decode_underneath(terrain: dict[str, Any]) -> dict[int, int]:
    # components/undertile.lua -> DataGrid:Save -> ZipAndEncodeSaveData.
    saved = terrain.get('persistdata', {}).get('undertile')
    if saved is None:
        return {}
    data = decode_zipped(saved, 'undertile')
    grid = data.get('underneath_tiles')
    if grid == []:
        return {}
    if not isinstance(grid, dict) or any(type(key) is not int or not 0 <= key < terrain['width'] * terrain['height']
                                         or type(value) is not int for key, value in grid.items()):
        raise ValueError('Invalid underlying tile grid')
    return grid


def convert_farming_manager(
    terrain: dict[str, Any], origin_cell: list[int],
) -> tuple[FarmingManagerSave | None, dict[str, Any] | None]:
    # components/farming_manager.lua OnSave, version 2: DataGrid:Save of the encoded nutrients and of the moisture per
    # tile index. The cells are mirrored like the tiles.
    saved = terrain.get('persistdata', {}).get('farming_manager')
    if saved is None:
        return None, None
    data = decode_zipped(saved, 'farming_manager')
    known = {'version', 'nutrientgrid', 'moisturegrid', 'remaining_weed_spawns', 'lordfruitfly_queued_spawn'}
    if set(data) - known or data.get('version') != 2:
        raise ValueError(f'Unsupported farming_manager save state: {sorted(data)}')
    width, height = terrain['width'], terrain['height']
    origin_x, origin_z = origin_cell

    def cells(name: str) -> list[tuple[int, int, Number]]:
        # An empty Lua table reads as [], and one whose only key is 1 as a list; no soil lies on the map's border.
        grid = data.get(name) or {}
        if not isinstance(grid, dict):
            raise ValueError(f'Unsupported farming_manager {name}')
        converted: list[tuple[int, int, Number]] = []
        for index, value in sorted(grid.items()):
            if type(index) is not int or not 0 <= index < width * height:
                raise ValueError(f'Invalid farming_manager {name} tile {index}')
            if name == 'nutrientgrid':
                valid = type(value) is int and 0 <= value <= 0xFFFFFF \
                    and all((value >> shift) & 0xFF <= 100 for shift in (16, 8, 0))
            else:
                valid = type(value) in (int, float) and 0 <= value <= 100
            if not valid:
                raise ValueError(f'Invalid farming_manager {name} at {index}: {value}')
            converted.append((index % width - origin_x, origin_z - index // width - 1, value))
        return converted

    result: FarmingManagerSave = {'nutrientgrid': cells('nutrientgrid'), 'moisturegrid': cells('moisturegrid')}
    # Whether the lordfruitfly waits for a ripe farm, his timer being over: farming_manager.lua loads it even without soil.
    queued = data.get('lordfruitfly_queued_spawn')
    if queued is not None:
        if type(queued) is not bool:
            raise ValueError(f'Invalid farming_manager lordfruitfly_queued_spawn: {queued}')
        result['lordfruitfly_queued_spawn'] = queued
    # The seasonal weeds are not ported: their queue is dropped, and reported.
    dropped = {key: data[key] for key in ('remaining_weed_spawns',) if key in data}
    report = {'nutrientTiles': len(result['nutrientgrid']), 'moistureTiles': len(result['moisturegrid']),
              'dropped': dropped}
    return (result if result['nutrientgrid'] or result['moisturegrid'] or queued is not None else None), report


# tuning.lua LORDFRUITFLY_RESPAWN_TIME, the timer's maximum, and LORDFRUITFLY_INITIALSPAWN_TIME, its longest run.
LORDFRUITFLY_RESPAWN_TIME, LORDFRUITFLY_INITIALSPAWN_TIME = 9600, 16800


def convert_worldsettingstimer(terrain: dict[str, Any]) -> tuple[WorldSettingsTimerSave | None, dict[str, Any] | None]:
    """components/worldsettingstimer.lua OnSave: only farming_manager.lua's timer is ported; the others are reported."""
    saved = terrain.get('persistdata', {}).get('worldsettingstimer')
    if saved is None:
        return None, None
    if not isinstance(saved, dict) or set(saved) != {'timers'} or not isinstance(saved['timers'], dict):
        raise ValueError(f'Unsupported worldsettingstimer save state: {saved}')
    timers = dict(saved['timers'])
    report = {'dropped': sorted(set(timers) - {'lordfruitfly_spawntime'})}
    timer = timers.get('lordfruitfly_spawntime')
    if timer is None:
        return None, report
    if not isinstance(timer, dict) or not {'timeleft', 'paused'} <= set(timer) \
            or set(timer) - {'timeleft', 'paused', 'initial_time', 'blocklongupdate'} \
            or type(timer['timeleft']) not in (int, float) or type(timer.get('initial_time', 0)) not in (int, float) \
            or not 0 <= timer['timeleft'] <= LORDFRUITFLY_INITIALSPAWN_TIME / LORDFRUITFLY_RESPAWN_TIME \
            or not 0 <= timer.get('initial_time', 0) <= LORDFRUITFLY_INITIALSPAWN_TIME \
            or any(type(timer.get(key, False)) is not bool for key in ('paused', 'blocklongupdate')):
        raise ValueError(f'Invalid lordfruitfly_spawntime timer: {timer}')
    return {'timers': {'lordfruitfly_spawntime': timer}}, report


def convert_topology_nodes(nodes: list[dict[str, Any]], translation: Position) -> list[TopologyNode]:
    # TheWorld.topology.nodes as staff.lua getrandomposition and areaaware.lua read them: each node's centre (node.x,
    # node.y are the world X and Z) projected like entity positions, its NODE_TYPE and its tags.
    converted: list[TopologyNode] = []
    for node in nodes:
        if type(node.get('type')) is not int or any(type(node.get(axis)) not in (int, float) for axis in 'xy'):
            raise ValueError(f'Unsupported topology node: {sorted(node)}')
        tags = node.get('tags') or []
        # Worldgen keeps tags as given; a few rooms carry a number beside their names (table.contains compares any type).
        if not isinstance(tags, list) or any(type(tag) not in (str, int) for tag in tags):
            raise ValueError(f'Unsupported topology node tags: {tags}')
        x, _, z = project_position([node['x'], 0, node['y']], translation)
        saved: TopologyNode = {'x': x, 'z': z, 'type': node['type']}
        if tags:
            saved['tags'] = tags
        converted.append(saved)
    return converted


def convert_node_id_grid(
    nodes: tuple[int, ...], width: int, height: int, origin_x: int, origin_z: int,
) -> NodeIdGridSave:
    # The map's nodeidtilemap (Map:GetNodeIdAtPoint) in project cells, row by row as [nodeId, count] runs. Source
    # rows grow along DST +Z and are mirrored like the tiles: source cell (x, z) is project (x - origin_x,
    # origin_z - z - 1).
    runs: list[int] = []
    for z in range(height - 1, -1, -1):
        for x in range(width):
            node_id = nodes[z * width + x]
            if runs and runs[-2] == node_id:
                runs[-1] += 1
            else:
                runs += [node_id, 1]
    return {'col': -origin_x, 'row': origin_z - height, 'width': width, 'height': height, 'runs': runs}


def convert_map(
    terrain: dict[str, Any], supported: dict[str, int], origin_cell: list[int] | None = None,
) -> tuple[SavedWorld, Position, dict[str, Any]]:
    """The project world (without entities), the player's spawn position and the provenance report."""
    prefab = terrain['prefab']
    if prefab not in SHARDS:
        raise ValueError('Only forest and cave terrain imports are supported')
    _, shard_id = SHARDS[prefab]
    width, height = terrain['width'], terrain['height']
    tiles = decode_grid(terrain['tiles'], width, height)
    nodes = decode_grid(terrain['nodeidtilemap'], width, height)
    names = terrain['topology']['ids']
    # IDs are versioned: resolve source ID -> source name -> current runtime ID.
    source_names = {tile_id: name for name, tile_id in terrain['world_tile_map'].items()}
    unassigned_nodes = set()
    map_cells = []
    for index, (tile_id, node_id) in enumerate(zip(tiles, nodes)):
        name = source_names.get(tile_id)
        if node_id > len(names):
            # Forest ocean cells can retain IDs after their topology nodes have been removed.
            if prefab != 'forest' or name not in OCEAN_TILES:
                raise ValueError('Grid references an unknown topology node')
            unassigned_nodes.add(node_id)
        if name == 'IMPASSABLE':
            continue
        if name not in supported:
            raise ValueError(f'Unsupported terrain {name or tile_id} at source cell ({index % width}, {index // width})')
        map_cells.append((index % width, index // width, name, supported[name], node_id))
    land = [cell for cell in map_cells if cell[2] != 'FAKE_GROUND' and cell[2] not in OCEAN_TILES]
    if not land:
        raise ValueError('Source map contains no land')
    min_x, max_x = min(c[0] for c in land), max(c[0] for c in land)
    min_z, max_z = min(c[1] for c in land), max(c[1] for c in land)
    origin_x, origin_z = origin_cell if origin_cell is not None else ((min_x + max_x) // 2, (min_z + max_z) // 2)
    # Include the complete source grid, including its impassable outer border.
    half = max(abs(origin_x), abs(width - 1 - origin_x), abs(origin_z), abs(height - 1 - origin_z)) + 3
    underneath = decode_underneath(terrain)
    bridges = decode_rope_bridges(terrain)
    saved_tiles: list[TurfTileSave] = []
    for x, z, name, tile_id, _ in map_cells:
        # Source rows grow along DST +Z; project_position negates Z, so rows are mirrored around the origin.
        tile: TurfTileSave = {'col': x - origin_x, 'row': origin_z - z - 1, 'tileId': tile_id}
        if name in ('FARMING_SOIL', 'MONKEY_DOCK', 'OCEAN_ICE', 'RIFT_MOON') and z * width + x in underneath:
            under_name = source_names.get(underneath[z * width + x])
            if under_name not in supported:
                raise ValueError(f'Unsupported underlying terrain {under_name}')
            tile['underTileId'] = supported[under_name]
        if name == 'MONKEY_DOCK' and 'underTileId' not in tile:
            raise ValueError(f'Missing underlying ocean at dock ({x}, {z})')
        if name == 'RIFT_MOON' and 'underTileId' not in tile:
            # rift_terraformer.lua records the replaced tile; retrofitforestmap_anr.lua turns undertile-less RIFT_MOON into BEARD_RUG.
            raise ValueError(f'Missing underlying terrain at lunar rift ground ({x}, {z})')
        if name == 'ROPE_BRIDGE':
            # Map:IsValidTileForRopeBridgeAtPoint only accepts the void, which DestroyRopeBridgeAtPoint restores.
            under_name = source_names.get(underneath.get(z * width + x))
            if under_name not in (None, 'IMPASSABLE'):
                raise ValueError(f'Unsupported terrain {under_name} under the rope bridge at ({x}, {z})')
            if z * width + x in bridges:
                tile['ropeBridge'] = bridges.pop(z * width + x)
        saved_tiles.append(tile)
    if bridges:
        raise ValueError(f'Rope bridge data off rope bridge tiles: {sorted(bridges)}')
    # Choose a safe land tile near the map's land centre, without selecting a region.
    spawn_cells = land
    occupied = {(c[0], c[1]) for c in land}
    interior = [c for c in spawn_cells if all((c[0] + dx, c[1] + dz) in occupied
                for dx in (-1, 0, 1) for dz in (-1, 0, 1))]
    if not interior:
        raise ValueError('No safe interior spawn tile in the source map')
    cx = sum(c[0] for c in spawn_cells) / len(spawn_cells)
    cz = sum(c[1] for c in spawn_cells) / len(spawn_cells)
    spawn = min(interior, key=lambda c: (c[0] - cx) ** 2 + (c[1] - cz) ** 2)
    translation: Position = [(source_grid_position(0, width) - origin_x) * TILE_SIZE, 0,
                             (source_grid_position(0, height) - origin_z) * TILE_SIZE]
    world: SavedWorld = {
        'shardId': shard_id, 'prefab': prefab, 'elapsedSeconds': 0, 'systems': {},
        'map': {'kind': 'generated', 'defaultTileId': 1, 'tiles': saved_tiles,
                'generator': {'id': 'dst-map-v1', 'options': {
                    'size': half * 2 * TILE_SIZE, 'moonTreeCount': 0, 'moonTreeExclusionRadiusSquared': 0}},
                'topology': {'nodes': convert_topology_nodes(terrain['topology']['nodes'], translation),
                             'nodeIdGrid': convert_node_id_grid(nodes, width, height, origin_x, origin_z)}},
        'entities': {},
    }
    spawn_position: Position = [(spawn[0] - origin_x + .5) * TILE_SIZE, 0, (origin_z - spawn[1] - .5) * TILE_SIZE]
    report = {
        'scope': 'full-map', 'nodes': names,
        **({'unassignedNodeIds': sorted(unassigned_nodes)} if unassigned_nodes else {}),
        'sourceDimensions': [width, height], 'sourceBounds': [min_x, min_z, max_x, max_z],
        'sourceOriginCell': [origin_x, origin_z], 'worldScale': TILE_SIZE / 4, 'mirroredAxis': 'z',
        'translation': translation,
        'tileCounts': dict(sorted(Counter(c[2] for c in map_cells).items())),
        'landCells': len(land), 'savedCells': len(saved_tiles),
        'note': 'Original impassable gaps and FAKE_GROUND are non-walkable; only whitelisted source entities are imported. No bridges are generated.',
    }
    return world, spawn_position, report
