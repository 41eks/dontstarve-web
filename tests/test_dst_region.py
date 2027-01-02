import base64
import json
import subprocess
import sys
import tempfile
from pathlib import Path
import runpy
import struct
import zlib
import unittest
from unittest.mock import patch

SAVECONVERT = Path(__file__).resolve().parents[1] / 'scripts/saveconvert'
IMPORT_SCRIPT = SAVECONVERT / 'import-dst-region.py'
with patch.object(sys, 'path', [str(SAVECONVERT), *sys.path]):
    IMPORTER = runpy.run_path(str(IMPORT_SCRIPT))
TILE, PREFAB, PLAYER = IMPORTER['TILE'], IMPORTER['PREFAB'], IMPORTER['PLAYER']
SYSTEMS = IMPORTER['SYSTEMS']


class RegionImportTest(unittest.TestCase):
    def test_ruins_relic_health_schema_checks_strict_numbers_and_relative_bounds(self):
        convert = lambda data: PREFAB['convert_components']('ruins_table', data)
        self.assertEqual(convert({'maxhealth': 50, 'health': {'health': 12.5}}),
                         {'health': {'current': 12.5, 'maximum': 50}})
        self.assertEqual(convert({'maxhealth': 50, 'rubble': True}),
                         {'ruinsRelic': {'rubble': True}, 'health': {'current': 10, 'maximum': 50}})
        for current in (True, '12.5', float('nan'), float('inf'), -1, 50.01):
            with self.subTest(current=current), self.assertRaisesRegex(ValueError, 'health'):
                convert({'maxhealth': 50, 'health': {'health': current}})
        with self.assertRaisesRegex(ValueError, 'maxhealth'):
            convert({'maxhealth': 0, 'health': {'health': 0}})

    def test_pond_plants_keep_their_offsets_in_the_project_handedness(self):
        convert = lambda data: PREFAB['convert_components']('pond', data)
        self.assertEqual(convert({'plants': [{'offset': [-1.5, 0, 0.25]}], 'childspawner': {}}), {'plants': [{'offset': [-1.5, 0, -0.25]}]})
        self.assertEqual(convert({}), {})
        with self.assertRaisesRegex(ValueError, 'plants'):
            convert({'plants': [{'offset': [1, 0]}]})

    def test_hotspring_import_keeps_each_saved_state_and_the_remaining_glass(self):
        convert = lambda data: PREFAB['convert_components']('hotspring', data)
        self.assertEqual(convert({}), {'hotspring': {}})
        self.assertEqual(convert({'workable': {'maxwork': -1, 'workleft': 6}}),
                         {'hotspring': {}, 'workable': {'workleft': 6}})
        for state in ('delay_refill', 'glassed', 'isbathbombed', 'empty'):
            self.assertEqual(convert({'workable': {'maxwork': -1, 'workleft': 2}, state: True}),
                             {'hotspring': {state: True}, 'workable': {'workleft': 2}})
        for data in ({'glassed': True, 'isbathbombed': True}, {'empty': True, 'delay_refill': True},
                     {'isbathbombed': False}, {'workable': {'maxwork': 6, 'workleft': 6}},
                     {'workable': {'maxwork': -1, 'workleft': 7}}, {'unknown': True}):
            with self.assertRaises(ValueError):
                convert(data)

    def test_farming_manager_mirrors_its_cells_like_the_tiles_and_rejects_invalid_state(self):
        def terrain(lua):
            raw = lua.encode()
            packed = zlib.compress(raw)
            encoded = base64.b64encode(struct.pack('<4I', 1, 16, len(raw), len(packed)) + packed).decode()
            return {'width': 4, 'height': 3, 'persistdata': {'farming_manager': {'str': encoded}}}
        convert = TILE['convert_farming_manager']
        self.assertEqual(convert({'width': 4, 'height': 3}, [1, 2]), (None, None))
        self.assertIsNone(convert(terrain('return {nutrientgrid={},moisturegrid={},version=2}'), [1, 2])[0])
        saved, report = convert(terrain(
            'return {nutrientgrid={[6]=2295590},moisturegrid={[6]=12.5,[9]=0},lordfruitfly_queued_spawn=true,version=2}'), [1, 2])
        self.assertEqual(saved, {'nutrientgrid': [(1, 0, 2295590)], 'moisturegrid': [(1, 0, 12.5), (0, -1, 0)],
                                 'lordfruitfly_queued_spawn': True})
        self.assertEqual(report['dropped'], {})
        for lua in ('return {nutrientgrid={[12]=1},moisturegrid={},version=2}',
                    'return {nutrientgrid={[6]=255},moisturegrid={},version=2}',
                    'return {nutrientgrid={},moisturegrid={[6]=101},version=2}',
                    'return {nutrientgrid={},moisturegrid={},version=1}'):
            with self.assertRaises(ValueError):
                convert(terrain(lua), [1, 2])

    def test_worldsettingstimer_keeps_only_the_lordfruitfly(self):
        convert = lambda timers: TILE['convert_worldsettingstimer']({'persistdata': {'worldsettingstimer': {'timers': timers}}})
        timer = {'timeleft': 1.5, 'paused': False, 'initial_time': 16800}
        self.assertEqual(TILE['convert_worldsettingstimer']({}), (None, None))
        self.assertEqual(convert({'deerclops_timetoattack': {}, 'lordfruitfly_spawntime': timer}),
                         ({'timers': {'lordfruitfly_spawntime': timer}}, {'dropped': ['deerclops_timetoattack']}))
        self.assertEqual(convert({'deerclops_timetoattack': {}}), (None, {'dropped': ['deerclops_timetoattack']}))
        for invalid in ({**timer, 'timeleft': 2}, {**timer, 'unknown': 1}, {'timeleft': 1}):
            with self.assertRaises(ValueError):
                convert({'lordfruitfly_spawntime': invalid})

    def test_staff_lights_keep_the_source_extinguish_timer_and_reject_unknown_state(self):
        encode = lambda values: base64.b64encode(b'VRSN\0\x01\0\0\0' + struct.pack(f'<{len(values)}H', *values)).decode()
        terrain = {'width': 3, 'height': 3, 'topology': {'ids': ['Forest']}, 'nodeidtilemap': encode([1] * 9)}
        timer = {'timers': {'extinguish': {'timeleft': 485.5, 'initial_time': 960, 'paused': False}}}
        source = {'staffcoldlight': [{'id': 7, 'x': 4, 'z': 8, 'data': {'timer': timer}}]}
        entities, _ = PREFAB['convert_entities'](terrain, source, {'translation': [0, 0, 0]}, 'ART')
        self.assertEqual(entities['staffcoldlight'][0]['components'], {'timer': timer})
        too_long = {'timers': {'extinguish': {'timeleft': 1000, 'initial_time': 1000, 'paused': False}}}
        with self.assertRaisesRegex(ValueError, 'extinguish timer'):
            PREFAB['convert_entities'](terrain, {'staffcoldlight': [{'id': 8, 'data': {'timer': too_long}}]}, {'translation': [0, 0, 0]}, 'ART')

    def test_loose_ground_art_preserves_visuals_quantity_skin_and_height_without_inventory_components(self):
        encode = lambda values: base64.b64encode(b'VRSN\0\x01\0\0\0' + struct.pack(f'<{len(values)}H', *values)).decode()
        terrain = {'width': 3, 'height': 3, 'topology': {'ids': ['Forest']}, 'nodeidtilemap': encode([1] * 9)}
        source = {
            'rocks': [{'id': 1, 'x': 2, 'y': 1, 'z': -3, 'data': {'anim': 'f2', 'stackable': {'stack': 8}}}],
            'singingshell_octave3': [{'id': 2, 'data': {'variation': 3, 'cyclable': {'step': 11}}}],
            'goldenaxe': [{'id': 3, 'skinname': 'goldenaxe_invisible', 'skin_id': 42,
                           'data': {'finiteuses': {'uses': 72.5}}}],
            'bundle': [{'data': {'unwrappable': {'items': [{'prefab': 'goldnugget'}, {'prefab': 'charcoal'}]}}}],
            'blueprint': [{'data': {'is_rare': True, 'recipetouse': 'dock_kit'}}],
            'rabbit': [{'id': 9}],
        }
        catalog = {'items': {'goldnugget': {'maxStack': 40}, 'charcoal': {'maxStack': 40}}, 'skins': {}, 'noArtItems': []}
        entities, provenance = PREFAB['convert_entities'](terrain, source, {'translation': [12, 0, 24]}, 'ART', catalog)
        records = {prefab: group[0] for prefab, group in entities.items()}
        # Each item is saved under its own prefab, with stackable's record, its ground variant and GetSaveRecord's skinname.
        self.assertEqual(records['rocks'], {'id': 'dst_ART_rocks_id_1',
                         'transform': {'position': [18, 3, -15], 'rotationY': 0},
                         'components': {'stackable': {'stack': 8}, 'groundVariant': 'f2'}})
        self.assertEqual(records['goldenaxe']['components'], {})
        self.assertEqual(records['goldenaxe']['skinname'], 'goldenaxe_invisible')
        # A bundle's size follows the items it wraps, which unwrappable.lua saves.
        self.assertEqual(records['bundle']['components'], {'unwrappable': {'items': [
            {'id': 'dst_ART_bundle_index_000001_unwrappable_0', 'prefab': 'goldnugget', 'components': {}},
            {'id': 'dst_ART_bundle_index_000001_unwrappable_1', 'prefab': 'charcoal', 'components': {}}]}})
        self.assertEqual(records['blueprint']['components'], {'is_rare': True, 'recipetouse': 'dock_kit'})
        self.assertEqual(records['singingshell_octave3']['components']['groundVariant'], '3')
        self.assertNotIn('rabbit', provenance['groundItemCounts'])
        self.assertEqual(provenance['groundItemCounts']['rocks']['quantity'], 8)
        self.assertEqual(set(entities), set(records))
        source['rocks'][0]['data']['anim'] = 'f99'
        with self.assertRaisesRegex(ValueError, 'ground variant'):
            PREFAB['convert_entities'](terrain, source, {'translation': [12, 0, 24]}, 'ART', catalog)

    def test_full_map_remaps_ids_and_preserves_holes_and_unassigned_cells(self):
        width, height = 7, 5
        tiles, nodes = [1] * (width * height), [0] * (width * height)
        for z in range(1, 4):
            for x in range(1, 4):
                tiles[z * width + x], nodes[z * width + x] = 14, 1
        tiles[2 * width + 4], nodes[2 * width + 4] = 200, 2
        tiles[2 * width + 5], nodes[2 * width + 5] = 45, 0
        encode = lambda values: base64.b64encode(b'VRSN\0\x01\0\0\0' + struct.pack(f'<{len(values)}H', *values)).decode()
        terrain = {'prefab': 'cave', 'width': width, 'height': height,
                   'tiles': encode(tiles), 'nodeidtilemap': encode(nodes),
                   'topology': {'ids': ['BlueForest:0:Forest', 'ArchiveMaze:0:Room'],
                                'nodes': [{'x': 2, 'y': -4, 'type': 0, 'area': 9}, {'x': 6, 'y': 0, 'type': 7}]},
                   'world_tile_map': {'IMPASSABLE': 1, 'FUNGUS': 14, 'ARCHIVE': 45, 'FAKE_GROUND': 200}}
        template = {'session': {}, 'players': {'local': {'ghost': True, 'inventory': {'old': 'discard'}}}}
        result, report = IMPORTER['convert'](terrain, template,
                                             {'FUNGUS': 256, 'ARCHIVE': 45, 'FAKE_GROUND': 200}, None)
        self.assertEqual(result['world']['prefab'], 'cave')
        self.assertEqual(result['world']['map']['defaultTileId'], 1)
        self.assertEqual(report['landCells'], 10)
        self.assertEqual(report['tileCounts'], {'ARCHIVE': 1, 'FAKE_GROUND': 1, 'FUNGUS': 9})
        cells = {(t['col'], t['row']): t['tileId'] for t in result['world']['map']['tiles']}
        self.assertEqual(cells, {(x - 3, 1 - z): 256 for x in range(1, 4) for z in range(1, 4)} | {(1, -1): 200, (2, -1): 45})
        self.assertEqual(result['players']['local']['transform']['position'], [-6, 0, -6])
        self.assertEqual(report['scope'], 'full-map')
        self.assertEqual(report['nodes'], terrain['topology']['ids'])
        # TheWorld.topology.nodes keep their centre, projected as positions are, and their NODE_TYPE.
        self.assertEqual(result['world']['map']['topology']['nodes'],
                         [{'x': 18.0, 'z': 0.0, 'type': 0}, {'x': 30.0, 'z': -12.0, 'type': 7}])
        self.assertEqual(result['world']['map']['generator']['options']['size'], 144)
        self.assertNotIn('ghost', result['players']['local'])
        self.assertEqual(result['world']['entities'], {})
        self.assertIn('ghost', template['players']['local'])
        extended, _ = IMPORTER['convert'](terrain, template,
                                         {'FUNGUS': 256, 'ARCHIVE': 45, 'FAKE_GROUND': 200}, [5, 2])
        self.assertEqual(extended['world']['map']['tiles'],
                         [{**tile, 'col': tile['col'] - 2} for tile in result['world']['map']['tiles']])
        with self.assertRaisesRegex(ValueError, 'Unsupported terrain'):
            IMPORTER['convert'](terrain, template, {}, None)

    def test_cluster_imports_both_active_sessions_and_checks_without_writing(self):
        encode = lambda values: base64.b64encode(b'VRSN\0\x01\0\0\0' + struct.pack(f'<{len(values)}H', *values)).decode()

        def literal(value):
            if isinstance(value, dict):
                return '{' + ','.join(f'[{json.dumps(k)}]={literal(v)}' for k, v in value.items()) + '}'
            if isinstance(value, list):
                return '{' + ','.join(map(literal, value)) + '}'
            return json.dumps(value)

        with tempfile.TemporaryDirectory() as directory:
            cluster = Path(directory) / 'source'
            for name, prefab, session_id, snapshot in [('Master', 'forest', 'FOREST', '0000000003'),
                                                       ('Caves', 'cave', 'CAVE', '0000000005')]:
                shard = cluster / name
                session = shard / 'save/session' / session_id
                session.mkdir(parents=True)
                (shard / 'save/shardindex').write_text(f'return {{session_id="{session_id}"}}')
                tiles = [201 if prefab == 'forest' else 1] * 49
                for row in range(1, 4):
                    for col in range(1, 4):
                        tiles[row * 7 + col] = 8
                if prefab == 'forest':
                    tiles[5 * 7 + 5] = 300  # OCEAN_ICE is land despite its name.
                terrain = {'prefab': prefab, 'width': 7, 'height': 7, 'tiles': encode(tiles),
                           'nodeidtilemap': encode([1] * 49), 'topology': {'ids': ['Room'], 'nodes': []},
                           'world_tile_map': {'IMPASSABLE': 1, 'GRASS': 8, 'OCEAN_SWELL': 201, 'OCEAN_ICE': 300}}
                source = 'tablefunctions["map_fn"] = function() return ' + literal(terrain) + '\nend\n'
                network = 'tablefunctions["world_network_fn"] = function() return {persistdata={}} end\n'
                (session / '0000000001').write_text(source + network)
                (session / snapshot).write_text(
                    source + network
                    + 'tablefunctions["ents_grass_fn"] = function() return {{id=7,x=0,z=0}} end\n'
                    + 'tablefunctions["ents_insanityrock_fn"] = function() return {{x=4,z=-8}} end')
                player = {'prefab': 'wortox', 'x': 0 if prefab == 'forest' else 2,
                          'z': 0 if prefab == 'forest' else -2,
                          'data': {'migration': {'worldid': '1', 'portalid': 4, 'sessionid': session_id}}
                          if prefab == 'forest' else {}}
                user = session / 'USER'
                user.mkdir()
                (user / snapshot).write_text('return ' + literal(player))
            # The newer cave snapshot is kept in Master even though Caves/shardindex names the same Session; the
            # Caves copy (0000000001, 0000000005) is left over and skipped.
            newer_cave = cluster / 'Master/save/session/CAVE'
            (newer_cave / 'USER').mkdir(parents=True)
            (newer_cave / '0000000006').write_text(source + network)
            (newer_cave / 'USER/0000000006').write_text('return ' + literal({
                'prefab': 'wortox', 'x': 4, 'z': -4, 'data': {}}))
            output = Path(directory) / 'converted'
            command = [sys.executable, str(IMPORT_SCRIPT), '--cluster', str(cluster), '--output', str(output)]
            subprocess.run(command, check=True, stdout=subprocess.DEVNULL)
            forest = json.loads((output / 'Master.json').read_text())
            caves = json.loads((output / 'Caves.json').read_text())
            self.assertEqual((forest['world']['prefab'], forest['world']['shardId'], forest['snapshot']['id']),
                             ('forest', 'master', '0000000003'))
            self.assertEqual((forest['world']['systems'], forest['world']['elapsedSeconds']), ({}, 0))
            self.assertEqual((caves['world']['prefab'], caves['snapshot']['id']), ('cave', '0000000006'))
            self.assertEqual(forest['players'], {})
            self.assertEqual(caves['players'], {})
            forest_player = json.loads((output / forest['session']['playerFile']).read_text())
            cave_player = json.loads((output / caves['session']['playerFile']).read_text())
            self.assertEqual(forest_player['migration'], {'worldid': '1', 'portalid': 4, 'sessionid': 'FOREST'})
            self.assertIsNone(cave_player['migration'])
            self.assertEqual(cave_player['player']['shardId'], 'caves')
            index = json.loads((output / 'session.json').read_text())
            self.assertEqual(index['activeShard'], 'Caves')
            self.assertEqual(len(index['snapshots']), 3)
            self.assertNotIn('Caves/save/session/CAVE/0000000005.json',
                             [entry['worldFile'] for entry in index['snapshots']])
            self.assertEqual(index['snapshots'][-1]['worldFile'], 'Master/save/session/FOREST/0000000003.json')
            self.assertIn('Master/save/session/CAVE/0000000006',
                          json.loads((output / 'Caves.import.json').read_text())['source'])
            self.assertNotEqual(forest['session']['id'], caves['session']['id'])
            report = json.loads((output / 'Master.import.json').read_text())
            self.assertEqual(report['landCells'], 10)
            self.assertEqual(report['savedCells'], 49)
            position = forest_player['player']['transform']['position']
            self.assertEqual(position, TILE['project_position']([0, 0, 0], report['translation']))
            cave_report = json.loads((output / 'Caves.import.json').read_text())
            self.assertEqual(cave_player['player']['transform']['position'],
                             TILE['project_position']([4, 0, -4], cave_report['translation']))
            self.assertIn('dst_FOREST_grass_id_7', forest['world']['entities']['grass'][0]['id'])
            self.assertEqual(forest['world']['entities']['insanityrock'], [{
                'id': 'dst_FOREST_insanityrock_index_000001',
                'transform': {'position': TILE['project_position']([4, 0, -8], report['translation']), 'rotationY': 0},
                'components': {},
            }])
            before = {str(path.relative_to(output)): path.read_bytes() for path in output.rglob('*') if path.is_file()}
            subprocess.run([*command, '--check'], check=True, capture_output=True)
            self.assertEqual(before, {str(path.relative_to(output)): path.read_bytes()
                                      for path in output.rglob('*') if path.is_file()})
            (output / 'Master.json').write_text('{}')
            self.assertNotEqual(subprocess.run([*command, '--check'], capture_output=True).returncode, 0)
            self.assertEqual((output / 'Master.json').read_text(), '{}')
            # Failure in the second shard must not replace the first shard's existing save.
            (newer_cave / '0000000006').write_text('invalid snapshot')
            self.assertNotEqual(subprocess.run(command, capture_output=True).returncode, 0)
            self.assertEqual((output / 'Master.json').read_text(), '{}')

    def test_rejects_bad_grid_and_lua_code_without_execution(self):
        for raw in [b'garbage', b'VRSN\0\x02\0\0\0\x01\0', b'VRSN\0\x01\0\0\0']:
            with self.assertRaises(ValueError):
                TILE['decode_grid'](base64.b64encode(raw).decode(), 1, 1)
        reader = IMPORTER['LITERALS']['returned_table']
        self.assertEqual(reader('KLEI     1 return {session_id="ABC", nested={true, false, 2.5}}'),
                         {'session_id': 'ABC', 'nested': [True, False, 2.5]})
        with self.assertRaises(ValueError):
            reader('return {session_id=os.execute("touch /tmp/should-not-execute")}')

    def test_surface_entities_preserve_flower_origin_tree_timers_and_insect_stack_identity(self):
        encode = lambda values: base64.b64encode(b'VRSN\0\x01\0\0\0' + struct.pack(f'<{len(values)}H', *values)).decode()
        terrain = {'width': 3, 'height': 3, 'topology': {'ids': ['Forest']}, 'nodeidtilemap': encode([1] * 9)}
        report = {'translation': [12, 0, 24]}
        tree = {'monster': False, 'growable': {'stage': 2, 'time': 512, 'sleeptime': 68},
                'plantregrowth': {'regrowthtime': 100}, 'leaf_state': 'colorful',
                'target_leaf_state': 'barren', 'build': 'red', 'leaveschangetime': 30}
        stump = {'monster': False, 'stump': True, 'growable': {'stage': 1, 'sleeptime': 4805}, 'leaf_state': 'normal',
                 'timer': {'timers': {'decay': {'timeleft': 100, 'initial_time': 200, 'paused': True}}}}
        source = {
            'pigking': [{'x': 0, 'z': 0}],
            'deciduoustree': [{'id': 1, 'data': tree}, {'id': 2, 'data': stump}],
            'moon_tree': [{'id': 6, 'data': {'size': 'normal', 'growable': tree['growable']}},
                          {'id': 7, 'data': {'size': 'short', 'stump': True, 'timer': stump['timer']}}],
            'moonbutterfly_sapling': [{'id': 8, 'data': {'timer': {'timers': {
                'grow': {'timeleft': 80, 'initial_time': 225, 'paused': False}}}}}],
            'flower': [{'id': 3, 'data': {'anim': 'rose', 'pickable': {'caninteractwith': True}}},
                       {'id': 4, 'data': {'anim': 'f9', 'planted': True}}],
            'fireflies': [{'data': {'stackable': {'stack': 8}}}],
            'butterfly': [{'id': 5, 'data': {'health': {'health': 1}, 'stackable': {'stack': 2},
                                             'perishable': {'time': 720, 'paused': True}}}],
        }
        entities, provenance = PREFAB['convert_entities'](terrain, source, report, 'SURFACE')
        self.assertEqual(entities['pigking'][0]['components'], {})
        self.assertEqual(entities['pigking'][0]['transform']['position'], [12, 0, -24])
        self.assertEqual(entities['deciduoustree'][0]['components'], {
            'growable': tree['growable'], 'deciduoustree': {'build': 'red', 'leaf_state': 'colorful',
                'target_leaf_state': 'barren', 'leaveschangetime': 30}})
        self.assertEqual(entities['deciduoustree'][1]['components'], {
            'growable': stump['growable'], 'deciduoustree': {'stump': True, 'leaf_state': 'normal'},
            'deciduousTimer': stump['timer']})
        self.assertEqual(entities['moon_tree'][0]['components'], {
            'moonTree': {'size': 'normal'}, 'growable': tree['growable']})
        self.assertEqual(entities['moon_tree'][1]['components'], {
            'moonTree': {'size': 'short', 'stump': True}, 'moonTreeTimer': stump['timer']})
        self.assertEqual(entities['moonbutterfly_sapling'][0]['components'], {
            'saplingTimer': source['moonbutterfly_sapling'][0]['data']['timer']})
        self.assertEqual(provenance['entityCounts']['moon_tree'], {'source': 2, 'imported': 2})
        self.assertEqual([record['components']['flower'] for record in entities['flower']],
                         [{'animation': 'rose'}, {'animation': 'f9', 'planted': True}])
        insects = [*entities['fireflies'], *entities['butterfly']]
        self.assertEqual([record['components']['stackable']['stack'] for record in insects], [8, 2])
        self.assertEqual(insects[1]['components']['perishable'], {'time': 720, 'paused': True})
        self.assertEqual(provenance['entityCounts']['fireflies'], {'source': 1, 'imported': 1})
        self.assertEqual(provenance['entityCounts']['butterfly'], {'source': 1, 'imported': 1})
        self.assertEqual(PREFAB['convert_entities'](terrain, source, report, 'SURFACE')[0], entities)
        self.assertNotIn('growable', PREFAB['convert_components']('deciduoustree', {'burnt': True, 'leaf_state': 'normal'}))
        for prefab, data in [('moon_tree', {'size': 'short', 'growable': {'stage': 2}}),
                             ('moonbutterfly_sapling', {'timer': {'timers': {}}}),
                             ('deciduoustree', {**tree, 'monster': True}),
                             ('deciduoustree', {**tree, 'growable': {'stage': 4}}),
                             ('flower', {'anim': 'f1', 'pickable': {'picked': True}}),
                             ('fireflies', {'stackable': {'stack': 41}}),
                             ('butterfly', {'health': {'health': 0}})]:
            with self.subTest(prefab=prefab, data=data), self.assertRaises(ValueError):
                PREFAB['convert_components'](prefab, data)

    def test_warg_keeps_its_ambush_and_reads_the_one_of_old_saves(self):
        convert = lambda data: PREFAB['convert_components']('warg', data)
        full = {'health': {'health': 1800, 'maxhealth': 1800}}
        self.assertEqual(convert({'health': {'health': 900}, 'prophider': {'hiding': True, 'counter': 4}}),
                         {'health': {'health': 900, 'maxhealth': 1800}, 'prophider': {'hiding': True, 'counter': 4}})
        self.assertEqual(convert({'prophider': {'hidetime': 3.5}, 'looted': True}),
                         {**full, 'prophider': {'hiding': True}, 'looted': True})
        for data in ({'prophider': {}}, {'prophider': {'hiding': True, 'counter': 0}}, {'reanimated': True}):
            with self.subTest(data=data), self.assertRaises(ValueError):
                convert(data)

    def test_plant_import_preserves_wither_check_and_protection(self):
        convert = lambda data: PREFAB['convert_components']('grass', data)
        self.assertEqual(convert({'pickable': {'caninteractwith': True},
                                  'witherable': {'task_time_remaining': 25.566665861756}}),
                         {'witherable': {'taskSeconds': 25.566665861756}})
        self.assertEqual(convert({'witherable': {'protect_time_remaining': 30}}),
                         {'witherable': {'protectSeconds': 30}})
        with self.assertRaisesRegex(ValueError, 'Unsupported grass witherable state'):
            convert({'witherable': {'protect_time_remaining': -1}})

    def test_rock_import_preserves_variation_and_rejects_unsupported_source_state(self):
        self.assertEqual(PREFAB['convert_components']('rock_moon', {}), {})
        self.assertEqual(PREFAB['convert_components']('rock1', {'workable': {}}), {})
        convert = lambda data: PREFAB['convert_components']('cavein_boulder', data)
        self.assertEqual(convert({'variation': 7, 'submersible': {'force_no_repositioning': False}}),
                         {'caveinBoulder': {'variation': 7}})
        self.assertEqual(convert({'raised': True}), {'caveinBoulder': {'variation': 1, 'raised': True}})
        for data in ({'variation': 9}, {'variation': True}, {'formed': False}, {'fallx': 1, 'fallz': 2}):
            with self.assertRaises(ValueError):
                convert(data)
        with self.assertRaises(ValueError):
            PREFAB['convert_components']('rock1', {'workable': {'workleft': 2}})

    def test_research_labs_import_skin_burnt_state_and_identity(self):
        encode = lambda values: base64.b64encode(b'VRSN\0\x01\0\0\0' + struct.pack(f'<{len(values)}H', *values)).decode()
        terrain = {'width': 3, 'height': 3, 'topology': {'ids': ['Forest']}, 'nodeidtilemap': encode([1] * 9)}
        source = {
            'researchlab2': [{'x': 4, 'z': -8, 'data': {'workable': {}}}],
            'researchlab3': [{'id': 19, 'skinname': 'researchlab3_nature', 'skin_id': 88267382,
                              'data': {'burnt': True}}],
        }
        entities, report = PREFAB['convert_entities'](terrain, source, {'translation': [12, 0, -24]}, 'LAB')
        self.assertEqual(entities['researchlab2'], [
            {'id': 'dst_LAB_researchlab2_index_000001',
             'transform': {'position': [24, 0, 48], 'rotationY': 0},
             'components': {'building': {'state': 'idle'}}},
        ])
        self.assertEqual(entities['researchlab3'][0]['id'], 'dst_LAB_researchlab3_id_19')
        self.assertEqual(entities['researchlab3'][0]['components'], {'building': {'state': 'idle', 'burnt': True}})
        self.assertEqual(entities['researchlab3'][0]['skinname'], 'researchlab3_nature')
        self.assertEqual(report['entityCounts']['researchlab3'], {'source': 1, 'imported': 1})
        self.assertTrue({'researchlab', 'researchlab2', 'researchlab3', 'researchlab4'} <= set(report['entityWhitelist']))
        for bad in ({'burnt': False}, {'workable': {'workleft': 2}}, {'unknown': True}):
            with self.assertRaises(ValueError):
                PREFAB['convert_components']('researchlab2', bad, skin=None)
        with self.assertRaisesRegex(ValueError, 'Unsupported researchlab3 skin'):
            PREFAB['convert_components']('researchlab3', {}, skin='researchlab2_pod')

    def test_furniture_tables_link_the_item_on_them_and_only_wooden_ones_burn(self):
        encode = lambda values: base64.b64encode(b'VRSN\0\x01\0\0\0' + struct.pack(f'<{len(values)}H', *values)).decode()
        terrain = {'width': 3, 'height': 3, 'topology': {'ids': ['Forest']}, 'nodeidtilemap': encode([1] * 9)}
        source = {
            'wood_table_round': [{'id': 5, 'skinname': 'round_table_rose', 'data': {
                'burnt': True, 'controlled_burn': True, 'savedrotation': {'rotation': 90},
                'furnituredecortaker': {'item_guid': 7}}}],
            # The item on this one is outside the import.
            'stone_table_square': [{'id': 6, 'data': {'furnituredecortaker': {'item_guid': 8}}}],
            'ruinsrelic_vase': [{'id': 7, 'y': 1, 'data': {}}],
        }
        entities, _ = PREFAB['convert_entities'](terrain, source, {'translation': [12, 0, -24]}, 'TABLE')
        table = entities['wood_table_round'][0]
        self.assertEqual(table['components'], {
            'building': {'burnt': True}, 'controlled_burn': True, 'savedrotation': {'rotation': 90},
            'furnituredecortaker': {'item_guid': entities['ruinsrelic_vase'][0]['id']}})
        self.assertEqual(table['skinname'], 'round_table_rose')
        self.assertEqual(entities['stone_table_square'][0]['components'], {'building': {}})
        for bad in ({'burnt': True}, {'controlled_burn': True}, {'furnituredecortaker': {}}, {'unknown': 1}):
            with self.assertRaises(ValueError):
                PREFAB['convert_components']('stone_table_square', bad, skin=None)

    def test_moonbase_imports_repair_state_and_held_staff_charge_timers(self):
        encode = lambda values: base64.b64encode(b'VRSN\0\x01\0\0\0' + struct.pack(f'<{len(values)}H', *values)).decode()
        terrain = {'width': 3, 'height': 3, 'topology': {'ids': ['Forest']}, 'nodeidtilemap': encode([1] * 9)}
        catalog = {'items': {'yellowstaff': {'maxStack': 1, 'maxUses': 20},
                             'opalstaff': {'maxStack': 1, 'maxUses': 50}},
                   'skins': {'starstaff_crystal': 'yellowstaff'}, 'noArtItems': []}
        timer = {'timers': {'mooncharge': {'timeleft': 25, 'paused': False, 'initial_time': 49.9},
                            'mooncharge3': {'timeleft': 3, 'paused': True, 'initial_time': 18.7}}}
        source = {'moonbase': [
            {'id': 8, 'x': -20, 'z': 172, 'data': {
                'workable': {'maxwork': 6, 'workleft': 6}, 'pickable': {'paused': True, 'picked': True}}},
            {'id': 9, 'data': {'workable': {'maxwork': 6, 'workleft': 2},
                              'pickable': {'caninteractwith': True, 'paused': True},
                              'staff': {'prefab': 'yellowstaff', 'skinname': 'starstaff_crystal',
                                        'data': {'finiteuses': {'uses': 7}}}, 'timer': timer}},
            {'data': {'pickable': {'caninteractwith': True}, 'staffname': 'opalstaff', 'staffuse': 12}},
        ]}
        entities, report = PREFAB['convert_entities'](terrain, source, {'translation': [12, 0, -24]}, 'MOON', catalog)
        fixed, charging, legacy = entities['moonbase']
        self.assertEqual(fixed, {'id': 'dst_MOON_moonbase_id_8',
                                'transform': {'position': [-48, 0, -492], 'rotationY': 0},
                                'components': {'building': {'state': 'idle'},
                                               'workable': {'maxwork': 6, 'workleft': 6}}})
        self.assertEqual(charging['components'], {
            'building': {'state': 'idle'}, 'workable': {'maxwork': 6, 'workleft': 2},
            'moonbase': {'staff': {'id': 'dst_MOON_moonbase_id_9_staff', 'prefab': 'yellowstaff',
                                   'skinname': 'starstaff_crystal', 'components': {'finiteuses': {'uses': 7}}}, 'timer': timer}})
        self.assertEqual(legacy['components']['moonbase']['staff']['components']['finiteuses'], {'uses': 12})
        self.assertEqual(report['entityCounts']['moonbase'], {'source': 3, 'imported': 3})
        self.assertIn('moonbase', PREFAB['source_prefabs']())
        convert = lambda data: PREFAB['convert_components']('moonbase', data)
        for bad in ({'workable': {'maxwork': 6, 'workleft': 7}},
                    {'timer': timer}, {'pickable': {'caninteractwith': True}, 'staffname': 'firestaff'}):
            with self.assertRaises(ValueError):
                convert(bad)

    def test_goose_idol_keeps_its_stack_and_moisture_and_rejects_other_state(self):
        convert = lambda data: PREFAB['convert_components']('wereitem_goose', data)
        moisture = {'moisture': 40, 'wet': True}
        self.assertEqual(convert({}), {})
        self.assertEqual(convert({'stackable': {'stack': 3}, 'inventoryitemmoisture': moisture}),
                         {'stackable': {'stack': 3}, 'inventoryitemmoisture': moisture})
        for bad in ({'stackable': {'stack': 11}}, {'edible': {'chill': 1}}, {'were_mode': 'moose'}):
            with self.assertRaises(ValueError):
                convert(bad)

    def test_a_folded_generator_keeps_its_fuel_by_type(self):
        item = runpy.run_path(str(SAVECONVERT / 'dst-region-item.py'))
        convert = lambda data: item['item_components'](
            'winona_battery_low_item', data, {'maxStack': 1, 'maxFuel': 180, 'savesShadowFuel': True}, 'item', 'id', {}, {})
        self.assertEqual(convert({'fueled': {'fuel': 100}, 'nightmare': 30, 'horror': 10.5}),
                         ({'fueled': {'fuel': 100}, 'winonaBatteryLow': {'nightmare': 30, 'horror': 10.5}}, []))
        for nightmare in (-1, 181, True, '5'):
            with self.subTest(nightmare=nightmare), self.assertRaisesRegex(ValueError, 'nightmare'):
                convert({'nightmare': nightmare})

    def test_malbatross_sculpture_source_group_imports_as_marble_and_rejects_other_materials(self):
        convert = lambda data: PREFAB['convert_components']('chesspiece_malbatross', data)
        self.assertEqual(convert({'materialid': 1, 'submersible': {'force_no_repositioning': False}}),
                         {'chesspiece': {'materialid': 1}, 'submersible': {'force_no_repositioning': False}})
        self.assertEqual(PREFAB['ENTITIES']['chesspiece_malbatross'].save_as, 'chesspiece_malbatross_marble')
        with self.assertRaises(ValueError):
            convert({'materialid': 2})

    def test_entity_whitelist_imports_all_nodes_and_preserves_source_state_and_identity(self):
        nodes = [0] * 48
        nodes[3 * 8 + 3] = nodes[3 * 8 + 4] = 1
        terrain = {'width': 8, 'height': 6, 'topology': {'ids': ['BlueForest:0:Room']},
                   'nodeidtilemap': base64.b64encode(b'VRSN\0\x01\0\0\0' + struct.pack('<48H', *nodes)).decode()}
        # All records are imported, including unassigned nodes, void and coordinates outside the grid.
        report = {'nodes': ['BlueForest:0:Room'], 'translation': [12, 0, -24]}
        source = '''
tablefunctions["ents_pighead_fn"] = function()
return {{x=1000,z=0},{x=-4,z=0},{id=9,x=0,z=0,data={burnt=true}}}
end
tablefunctions["ents_archive_moon_statue_fn"] = function()
return {{id=42,x=0,z=0,data={anim=4}},{id=43,x=-16,z=-12,data={anim=2}}}
end
tablefunctions["ents_mushtree_medium_fn"] = function()
return {{id=5,x=0,z=0,data={growable={usetimemultiplier=false,time=0,stage=3,sleeptime=4836},plantregrowth={regrowthtime=1.5},treestate="bloom"}}}
end
tablefunctions["ents_mushtree_moon_fn"] = function()
return {{id=6,x=0,z=0,data={plantregrowth={regrowthtime=294.1}}},{id=8,x=0,z=0,data={stump=true,plantregrowth={}}}}
end
tablefunctions["ents_mushtree_tall_fn"] = function()
return {{id=11,x=0,z=0,data={growable={usetimemultiplier=false,time=0,stage=2,sleeptime=4836},plantregrowth={regrowthtime=514.0},treestate="normal"}}}
end
tablefunctions["ents_blue_mushroom_fn"] = function()
return {{x=0,z=0},{id=12,x=0,z=0,data={rain=14}}}
end
tablefunctions["ents_cave_exit_fn"] = function()
return {{id=7,x=0,z=0,data={worldmigrator={id=7,auto=true,linkedWorld="1",receivedPortal=7}}}}
end
tablefunctions["ents_grotto_pool_big_fn"] = function()
return {{id=20,x=0,z=0,data={children_ids={21,22,99},children_indexes={1,2,3}}}}
end
tablefunctions["ents_grotto_waterfall_big_fn"] = function()
return {{id=21,x=0,z=0}}
end
tablefunctions["ents_grotto_moonglass_1_fn"] = function()
return {{id=22,x=0,z=0,data={workable={maxwork=-1,workleft=0}}}}
end
tablefunctions["ents_grotto_pool_small_fn"] = function()
return {{id=23,x=0,z=0,data={wf_id=24}}}
end
tablefunctions["ents_grotto_waterfall_small2_fn"] = function()
return {{id=24,x=0,z=0,data={workable={maxwork=-1,workleft=3}}}}
end
tablefunctions["ents_mermhead_fn"] = function()
return os.execute("not-whitelisted")
end
'''
        groups = IMPORTER['LITERALS']['snapshot_entities'](source, PREFAB['ENTITIES'])
        entities, provenance = PREFAB['convert_entities'](terrain, groups, report, 'SESSION')
        self.assertEqual(set(entities), {'pighead', 'archive_moon_statue', 'cave_exit', 'mushtree_medium', 'mushtree_moon', 'mushtree_tall', 'blue_mushroom',
                                    'grotto_pool_big', 'grotto_pool_small', 'grotto_moonglass_1', 'grotto_waterfall_big', 'grotto_waterfall_small2'})
        self.assertEqual(entities['pighead'], [
            {'id': 'dst_SESSION_pighead_index_000001', 'transform': {'position': [3012, 0, 24], 'rotationY': 0},
             'components': {'building': {'state': 'idle'}}},
            {'id': 'dst_SESSION_pighead_index_000002', 'transform': {'position': [0, 0, 24], 'rotationY': 0},
             'components': {'building': {'state': 'idle'}}},
            {'id': 'dst_SESSION_pighead_id_9', 'transform': {'position': [12, 0, 24], 'rotationY': 0},
             'components': {'building': {'state': 'idle', 'burnt': True}}},
        ])
        self.assertEqual(entities['archive_moon_statue'], [
            {'id': 'dst_SESSION_archive_moon_statue_id_42', 'transform': {'position': [12, 0, 24], 'rotationY': 0},
             'components': {'archiveProp': {'anim': 4}}},
            {'id': 'dst_SESSION_archive_moon_statue_id_43', 'transform': {'position': [-36, 0, 60], 'rotationY': 0},
             'components': {'archiveProp': {'anim': 2}}},
        ])
        # worldmigrator.lua's portal ids match an arriving player's portal to this one; linkedWorld and auto are not kept.
        self.assertEqual(entities['cave_exit'], [
            {'id': 'dst_SESSION_cave_exit_id_7', 'transform': {'position': [12, 0, 24], 'rotationY': 0},
             'components': {'worldmigrator': {'id': 7, 'receivedPortal': 7}}}])
        # Pools keep only the children that were imported, linked by project entity ID; props keep their work left.
        self.assertEqual(entities['grotto_pool_big'][0]['components'], {'grottoPool': {'children': [
            {'index': 1, 'id': 'dst_SESSION_grotto_waterfall_big_id_21'}, {'index': 2, 'id': 'dst_SESSION_grotto_moonglass_1_id_22'}]}})
        self.assertEqual(entities['grotto_pool_small'][0]['components'], {'grottoPool': {'children': [
            {'index': 1, 'id': 'dst_SESSION_grotto_waterfall_small2_id_24'}]}})
        self.assertEqual(entities['grotto_moonglass_1'][0]['components'], {'grottoGlass': {'workleft': 0}})
        self.assertEqual(entities['grotto_waterfall_small2'][0]['components'], {'grottoGlass': {'workleft': 3}})
        self.assertEqual(entities['grotto_waterfall_big'][0]['components'], {})
        self.assertEqual([e['components'] for e in entities['mushtree_medium']], [
            {'mushtree': {'treestate': 'bloom'}, 'growable': {'stage': 3, 'time': 0, 'sleeptime': 4836}}])
        self.assertEqual([e['components'] for e in entities['mushtree_tall']], [
            {'mushtree': {'treestate': 'normal'}, 'growable': {'stage': 2, 'time': 0, 'sleeptime': 4836}}])
        self.assertEqual([e['components'] for e in entities['blue_mushroom']], [{}, {'mushroom': {'rain': 14}}])
        self.assertEqual([e['components'] for e in entities['mushtree_moon']], [{}, {'mushtree': {'stump': True}}])
        self.assertEqual(provenance['entityCounts']['pighead'], {'source': 3, 'imported': 3})
        self.assertEqual(provenance['entityCounts']['archive_moon_statue'], {'source': 2, 'imported': 2})
        self.assertEqual(next(e for e in provenance['entitySources'] if e['prefab'] == 'archive_moon_statue')['sourceId'], 42)
        self.assertIsNone(provenance['entitySources'][0]['sourceNode'])
        self.assertIsNone(next(e for e in provenance['entitySources'] if e.get('sourceId') == 43)['sourceNode'])
        self.assertEqual(PREFAB['convert_entities'](terrain, groups, report, 'SESSION')[0], entities)
        groups['pighead'][2]['data']['unsupported'] = True
        with self.assertRaisesRegex(ValueError, 'Unsupported pighead save state'):
            PREFAB['convert_entities'](terrain, groups, report, 'SESSION')

    def test_lightninggoat_keeps_health_herd_location_and_charge(self):
        terrain = {'width': 8, 'height': 6, 'topology': {'ids': ['Room']},
                   'nodeidtilemap': base64.b64encode(b'VRSN\0\x01\0\0\0' + struct.pack('<48H', *[1] * 48)).decode()}
        report = {'nodes': ['Room'], 'translation': [0, 0, 0]}
        source = '''
tablefunctions["ents_lightninggoat_fn"] = function()
return {{id=1,x=4,z=8,data={health={health=460},knownlocations={locations={{name="herd",x=4,y=0,z=8}}},charged=true,chargeleft=2}}}
end
'''
        entities, entity_report = PREFAB['convert_entities'](
            terrain, IMPORTER['LITERALS']['snapshot_entities'](source, ['lightninggoat']), report, 'S')
        self.assertEqual(entity_report['skippedEntities'], [])
        self.assertEqual(entities['lightninggoat'][0]['components'], {
            'health': {'health': 460, 'maxhealth': 700},
            'knownlocations': {'locations': [{'name': 'herd', 'x': 12, 'y': 0, 'z': -24}]},
            'lightninggoat': {'charged': True, 'chargeleft': 2}})
        for data, message in [({'health': {'health': 701}}, 'health'), ({'charged': True}, 'charge'),
                              ({'burnable': {}}, 'save state')]:
            with self.assertRaisesRegex(ValueError, f'Unsupported lightninggoat {message}'):
                PREFAB['convert_entities'](terrain, {'lightninggoat': [{'id': 2, 'x': 0, 'z': 0, 'data': data}]}, report, 'S')

    def test_farm_plant_keeps_its_growth_stress_and_soil_time(self):
        terrain = {'width': 8, 'height': 6, 'topology': {'ids': ['Room']},
                   'nodeidtilemap': base64.b64encode(b'VRSN\0\x01\0\0\0' + struct.pack('<48H', *[1] * 48)).decode()}
        report = {'nodes': ['Room'], 'translation': [0, 0, 0]}
        stress = {'stress_points': 3, 'stressors': {'season': True, 'happiness': False}}
        drinker = {'time': {'dry': 5, 'wet': 60.5}, 'timer_start_time': 4}
        data = {'growable': {'stage': 4, 'time': 300}, 'farmplantstress': stress, 'farmsoildrinker': drinker,
                'farmplanttendable': {'tendable': True}, 'pickable': {'caninteractwith': True},
                'is_oversized': False, 'long_life': True, 'scale': 0.95}
        entities, _ = PREFAB['convert_entities'](
            terrain, {'farm_plant_corn': [{'id': 1, 'x': 0, 'z': 0, 'data': data}]}, report, 'S')
        self.assertEqual(entities['farm_plant_corn'][0]['components'], {
            'growable': {'stage': 4, 'time': 300}, 'farmplantstress': stress, 'farmsoildrinker': drinker,
            'farmplanttendable': {'tendable': True}, 'farmPlant': {'long_life': True, 'scale': 0.95}})
        for prefab, bad in [('farm_plant_corn', {'scale': 2}), ('farm_plant_corn', {'bogus': True}),
                            ('farm_plant_randomseed', {'identified_plant_type': 'weed_ivy'})]:
            with self.assertRaisesRegex(ValueError, f'Unsupported {prefab}'):
                PREFAB['convert_entities'](terrain, {prefab: [{'id': 2, 'x': 0, 'z': 0, 'data': bad}]}, report, 'S')

    def test_beefalo_keeps_a_hurt_ones_health_and_imports_a_domesticated_one_as_wild(self):
        terrain = {'width': 8, 'height': 6, 'topology': {'ids': ['Room']},
                   'nodeidtilemap': base64.b64encode(b'VRSN\0\x01\0\0\0' + struct.pack('<48H', *[1] * 48)).decode()}
        report = {'nodes': ['Room'], 'translation': [0, 0, 0]}
        clothing = '{clothing={beef_body="",beef_feet="",beef_head="",beef_horn="",beef_tail=""}}'
        source = '''
tablefunctions["ents_beefalo_fn"] = function()
return {{id=1,x=0,z=0,data={health={health=998.9},hunger={hunger=0},tendency="DEFAULT",skinner_beefalo=CLOTHING}},
{id=2,x=4,z=0,data={beefalometrics={lastdomesticator_id="KU_x"},eater={time_since_eat=10.5},health={health=1000},
hunger={hunger=0},tendency="RIDER",skinner_beefalo=CLOTHING,writeable={netid="1",userid="KU_x"},
domesticatable={domesticated=true,domestication=1,domestication_latch=false,lastdomesticationgaindelta=9.3,
minobedience=0.95,obedience=0.95,rideable={lastridedelta=1.5,saddle={prefab="saddle_shadow",x=4,z=0}},
tendencies={ORNERY=6.1,PUDGY=0,RIDER=4.6}},beard={bits=3,growth=177,growthaccumulator=0},periodicspawner={time=56}}}}
end
'''.replace('CLOTHING', clothing)
        entities, entity_report = PREFAB['convert_entities'](
            terrain, IMPORTER['LITERALS']['snapshot_entities'](source, ['beefalo']), report, 'S')
        self.assertEqual(entity_report['skippedEntities'], [])
        self.assertEqual([entity['id'] for entity in entities['beefalo']], ['dst_S_beefalo_id_1', 'dst_S_beefalo_id_2'])
        self.assertEqual(entities['beefalo'][0]['components'], {'health': {'health': 998.9, 'maxhealth': 1000}})
        self.assertEqual(entities['beefalo'][1]['components'], {'health': {'health': 1000, 'maxhealth': 1000},
            'periodicspawner': {'time': 56}, 'beard': {'bits': 3, 'growth': 177, 'growthaccumulator': 0}})
        with self.assertRaisesRegex(ValueError, 'Unsupported beefalo health'):
            PREFAB['convert_entities'](terrain, {'beefalo': [{'id': 4, 'x': 0, 'z': 0, 'data': {'health': {'health': 0}}}]},
                                       report, 'S')
        with self.assertRaisesRegex(ValueError, 'Unsupported beefalo tendency'):
            PREFAB['convert_entities'](terrain, {'beefalo': [{'id': 3, 'x': 0, 'z': 0, 'data': {'tendency': 'RIDER'}}]},
                                       report, 'S')

    def test_player_snapshot_migrates_mirrored_position_and_inventory(self):
        literals = IMPORTER['LITERALS']
        # A dedicated server's player file wraps the table in a binary header and session trailer.
        source = literals['player_snapshot']('\x03\r\x1dreturn {x=4,z=8,prefab="wortox",data={inventory={'
            'items={[1]={prefab="meat",data={stackable={stack=3},perishable={time=1440},'
            'inventoryitemmoisture={wet=true,moisture=100}}},[3]={prefab="armorwood",data={armor={condition=10}}},'
            '[4]={prefab="unknown_item"}},'
            'equip={hands={prefab="hambat"},body={prefab="backpack",skinname="backpack_catcoon",'
            'data={container={items={[2]={prefab="lantern",data={fueled={fuel=100}}}}}}}}}}}\x01\x00\x10SESSION\x00')
        catalog = {'items': {'meat': {'maxStack': 40, 'perishTime': 2880}, 'armorwood': {'maxStack': 40},
                             'hambat': {'maxStack': 40}, 'lantern': {'maxStack': 1, 'maxFuel': 468, 'equippable': 'hand'},
                             'backpack': {'maxStack': 1, 'equippable': 'body', 'canGoInContainer': False, 'containerSlots': 8}},
                   'skins': {'backpack_catcoon': 'backpack'}, 'noArtItems': []}
        position, inventory, report = PLAYER['convert_player'](source, [12, 0, 24], 1000, 'dst_S_U', catalog)
        self.assertEqual(position, [24, 0, -48])
        # inventory.lua OnSave's records: items by one-based slot, equip by EQUIPSLOTS name, the item data as saved.
        self.assertEqual(inventory, {
            'items': {'1': {'id': 'dst_S_U_items_0', 'prefab': 'meat', 'components': {
                'stackable': {'stack': 3}, 'perishable': {'time': 1440}, 'inventoryitemmoisture': {'moisture': 100, 'wet': True}}},
                      '3': {'id': 'dst_S_U_items_2', 'prefab': 'armorwood', 'components': {}}},
            'equip': {'body': {'id': 'dst_S_U_equip_body', 'prefab': 'backpack', 'skinname': 'backpack_catcoon', 'components': {
                'container': {'items': {'2': {'id': 'dst_S_U_equip_body_1', 'prefab': 'lantern', 'components': {'fueled': {'fuel': 100}}}}}}}}})
        self.assertEqual(report['character'], 'wortox')
        self.assertEqual([(s['prefab'], s['reason']) for s in report['skipped']],
                         [('unknown_item', 'unknown item'), ('hambat', 'not equippable in hands')])
        self.assertEqual(report['droppedComponents'], [{'path': 'inventory.items.3', 'prefab': 'armorwood', 'components': ['armor']}])

    def test_treasurechest_import_preserves_contents_skin_and_burnt_state(self):
        encode = lambda values: base64.b64encode(b'VRSN\0\x01\0\0\0' + struct.pack(f'<{len(values)}H', *values)).decode()
        terrain = {'width': 3, 'height': 3, 'topology': {'ids': ['Forest']}, 'nodeidtilemap': encode([1] * 9)}
        catalog = {'items': {'log': {'maxStack': 40}, 'backpack': {'maxStack': 1, 'canGoInContainer': False}},
                   'skins': {}, 'noArtItems': []}
        sign = {'sign': {'prefab': 'minisign', 'x': 1, 'z': 1}, 'nohuaminisign': False}
        source = {'treasurechest': [
            {'id': 5, 'x': 1, 'z': 1, 'skinname': 'treasurechest_cake', 'skin_id': 42, 'data': {
                'container': {'items': {2: {'prefab': 'log', 'data': {'stackable': {'stack': 7}}},
                                        3: {'prefab': 'backpack'}, 4: {'prefab': 'unknown_item'}}},
                'upgradeable': {'numupgrades': 0, 'stage': 1}, 'smart_minisign': sign,
                'scenariorunner': {'hasrunonce': True, 'scriptname': 'chest_abandonedboat'}}},
            {'id': 6, 'data': {'burnt': True}},
        ]}
        report = {'translation': [12, 0, 24]}
        entities, provenance = PREFAB['convert_entities'](terrain, source, report, 'BOX', catalog)
        chest, burnt = entities['treasurechest']
        self.assertEqual(chest['components'], {
            'container': {'items': {'2': {'id': 'dst_BOX_treasurechest_id_5_1', 'prefab': 'log', 'components': {'stackable': {'stack': 7}}}}},
            'building': {'state': 'closed'}})
        self.assertEqual(chest['skinname'], 'treasurechest_cake')
        self.assertEqual(burnt['components'], {'building': {'state': 'closed', 'burnt': True}})
        self.assertEqual([(s['path'], s['reason']) for s in provenance['containerItems']['skipped']],
                         [('treasurechest.id_5.container.3', 'cannot go in a container'),
                          ('treasurechest.id_5.container.4', 'unknown item')])
        for data, skin in [({'upgradeable': {'numupgrades': 1, 'stage': 2}}, None),
                           ({'scenariorunner': {'scriptname': 'chest_labyrinth'}}, None),
                           ({'burnt': True, 'container': {'items': {}}}, None),
                           ({}, 'treasurechest_upgraded_ancient')]:
            with self.assertRaises(ValueError):
                PREFAB['convert_entities'](terrain, {'treasurechest': [{'skinname': skin, 'data': data}]}, report, 'BOX', catalog)
        with self.assertRaisesRegex(ValueError, 'item catalog'):
            PREFAB['convert_entities'](terrain, source, report, 'BOX')

    def test_container_buildings_import_contents_stewer_and_skins(self):
        encode = lambda values: base64.b64encode(b'VRSN\0\x01\0\0\0' + struct.pack(f'<{len(values)}H', *values)).decode()
        terrain = {'width': 3, 'height': 3, 'topology': {'ids': ['Forest']}, 'nodeidtilemap': encode([1] * 9)}
        catalog = {'items': {'log': {'maxStack': 40}}, 'skins': {}, 'noArtItems': []}
        source = {
            'cookpot': [
                {'id': 1, 'x': 1, 'z': 1, 'skinname': 'cookpot_kitchen', 'data': {
                    'stewer': {'product': 'meatballs', 'done': True, 'ingredient_prefabs': ['plantmeat'],
                               'chef_id': 'KU_1', 'product_spoilage': 0.75, 'spoiltime': 3600,
                               'remainingtime': 2614.5},
                    'lunarhailbuildup': {'workleft': 2, 'buildupcurrent': 0.83125}, 'container': {'items': {}}}},
                {'id': 2, 'x': 2, 'z': 2, 'data': {
                    'container': {'items': {3: {'prefab': 'log', 'data': {'stackable': {'stack': 2}}}}},
                    'stewer': {'product': 'kabobs', 'done': False, 'remainingtime': 12.5, 'chef_id': False}}},
                {'id': 3, 'x': 3, 'z': 3, 'data': {'burnt': True}},
                {'id': 6, 'x': 6, 'z': 6, 'data': {
                    'container': {'items': {}},
                    'stewer': {'chef_id': 'KU_1', 'ingredient_prefabs': ['kelp', 'kelp', 'kelp', 'kelp']}}},
            ],
            'icebox': [{'id': 4, 'x': 4, 'z': 4, 'skinname': 'icebox_kitchen',
                        'data': {'container': {'items': {1: {'prefab': 'log'}}},
                                 'lunarhailbuildup': {'workleft': 3, 'buildupcurrent': 0.83125}}}],
            'saltbox': [{'id': 5, 'x': 5, 'z': 5, 'data': {'lunarhailbuildup': {'workleft': 2, 'buildupcurrent': 0.83125}}}],
            'dragonflychest': [
                {'id': 7, 'x': 7, 'z': 7, 'skinname': 'dragonflychest_fantasy', 'data': {
                    'container': {'items': {12: {'prefab': 'log'}}},
                    'upgradeable': {'numupgrades': 0, 'stage': 1}}},
                {'id': 10, 'data': {
                    'container': {'items': {1: {'prefab': 'log', 'data': {'stackable': {'stack': 88}}}}},
                    'upgradeable': {'numupgrades': 1, 'stage': 1}}},
            ],
            'dragonflyfurnace': [{'id': 8, 'x': 8, 'z': 8,
                                  'data': {'container': {'items': {4: {'prefab': 'log'}}}}}],
            'wardrobe': [{'id': 9, 'x': 9, 'z': 9}],
            'campfire': [{'id': 14, 'x': 4, 'z': 9, 'skinname': 'campfire_cabin',
                          'data': {'fueled': {'fuel': 62.5}, 'queued_charcoal': True}}],
            'mushroom_light2': [
                {'id': 11, 'x': 1, 'z': 9, 'skinname': 'mushroom_light2_lily', 'data': {
                    'container': {'items': {4: {'prefab': 'log'}}}, 'lunarhailbuildup': {'workleft': 2}}},
                {'id': 12, 'x': 2, 'z': 9, 'data': {'burnt': True}},
            ],
            'ocean_trawler': [
                {'id': 13, 'x': 3, 'z': 9, 'skinname': 'ocean_trawler_pirate', 'data': {
                    'container': {'items': {}}, 'lunarhailbuildup': {'workleft': 3, 'buildupcurrent': 0.83125},
                    'oceantrawler': {'overflowfish': {}, 'lowered': True, 'fishescaped': False,
                                     'elapsedsleeptime': 12.5}}}],
        }
        entities, provenance = PREFAB['convert_entities'](terrain, source, {'translation': [0, 0, 0]}, 'CONT', catalog)
        self.assertEqual(entities['campfire'][0]['components'],
                         {'building': {}, 'fueled': {'fuel': 62.5}, 'queued_charcoal': True})
        cooked, empty, burnt, harvested = entities['cookpot']
        # cookpot.lua keeps only burnt; stewer.lua OnSave writes the product, its cooking state and how long it keeps.
        self.assertEqual(cooked['components'], {
            'container': {'items': {}},
            'building': {},
            'stewer': {'product': 'meatballs', 'done': True, 'product_spoilage': 0.75, 'spoiltime': 3600,
                       'remainingtime': 2614.5, 'ingredient_prefabs': ['plantmeat'], 'chef_id': 'KU_1'},
            'lunarhailbuildup': {'workleft': 2, 'buildupcurrent': 0.83125}})
        self.assertEqual(cooked['skinname'], 'cookpot_kitchen')
        self.assertEqual(empty['components'], {
            'container': {'items': {'3': {'id': 'dst_CONT_cookpot_id_2_2', 'prefab': 'log',
                                          'components': {'stackable': {'stack': 2}}}}},
            'building': {},
            'stewer': {'product': 'kabobs', 'remainingtime': 12.5, 'chef_id': False}})
        self.assertEqual(burnt['components'], {'building': {'burnt': True}})
        # stewer.lua OnLoad ignores a harvested pot's remaining ingredients.
        self.assertEqual(harvested['components'], {'container': {'items': {}}, 'building': {}})
        # icebox.lua / saltbox.lua save only container.lua's items and the hail's record; preserver.lua saves nothing.
        self.assertEqual(entities['icebox'][0]['components'], {
            'container': {'items': {'1': {'id': 'dst_CONT_icebox_id_4_0', 'prefab': 'log', 'components': {}}}},
            'building': {}, 'lunarhailbuildup': {'workleft': 3, 'buildupcurrent': 0.83125}})
        self.assertEqual(entities['icebox'][0]['skinname'], 'icebox_kitchen')
        # MakeSnowCovered's hail on the salt box saves its own record.
        self.assertEqual(entities['saltbox'][0]['components'], {
            'container': {'items': {}}, 'building': {},
            'lunarhailbuildup': {'workleft': 2, 'buildupcurrent': 0.83125}})
        # dragonfly_chest.lua saves container.lua's items and upgradeable.lua's unupgraded state; it cannot burn.
        self.assertEqual(entities['dragonflychest'][0]['components'], {
            'container': {'items': {'12': {'id': 'dst_CONT_dragonflychest_id_7_11', 'prefab': 'log', 'components': {}}}},
            'building': {}})
        self.assertEqual(entities['dragonflychest'][0]['skinname'], 'dragonflychest_fantasy')
        # dragonfurnace.lua's furnace saves only its container; the incinerator and heater save nothing.
        self.assertEqual(entities['dragonflyfurnace'][0]['components'], {
            'container': {'items': {'4': {'id': 'dst_CONT_dragonflyfurnace_id_8_3', 'prefab': 'log', 'components': {}}}},
            'building': {}})
        # wardrobe.lua saves only burnt.
        self.assertEqual(entities['wardrobe'][0]['components'], {'building': {}})
        # mushroom_light.lua saves burnt, which drops the container; MakeSnowCovered's hail saves its own record.
        lit, burnt_lamp = entities['mushroom_light2']
        self.assertEqual(lit['components'], {
            'container': {'items': {'4': {'id': 'dst_CONT_mushroom_light2_id_11_3', 'prefab': 'log', 'components': {}}}},
            'building': {}, 'lunarhailbuildup': {'workleft': 2}})
        self.assertEqual(lit['skinname'], 'mushroom_light2_lily')
        self.assertEqual(burnt_lamp['components'], {'building': {'burnt': True}})
        # oceantrawler.lua saves its net's state beside the container.
        self.assertEqual(entities['ocean_trawler'][0]['components'], {
            'container': {'items': {}}, 'building': {},
            'lunarhailbuildup': {'workleft': 3, 'buildupcurrent': 0.83125},
            'oceantrawler': {'overflowfish': [], 'lowered': True, 'fishescaped': False, 'elapsedsleeptime': 12.5}})
        self.assertEqual(provenance['skippedEntities'], [{'prefab': 'dragonflychest', 'sourceIndex': 2, 'sourceId': 10}])
        for prefab, data, skin in [
                ('cookpot', {'burnt': True, 'container': {'items': {}}}, None),
                ('cookpot', {'stewer': {'product': 'meatballs', 'cooktime': 3}}, None),
                ('cookpot', {'stewer': {'product': 'meatballs', 'done': 'yes'}}, None),
                ('cookpot', {'stewer': {'product': 'meatballs', 'product_spoilage': 2}}, None),
                ('cookpot', {'lunarhailbuildup': {'workleft': 3}}, None),
                ('cookpot', {}, 'cookpot_unknown'),
                ('icebox', {'preserver': {}}, None),
                ('icebox', {'lunarhailbuildup': {'workleft': 4}}, None),
                ('icebox', {}, 'icebox_unknown'),
                ('saltbox', {'burnt': True}, None),
                ('saltbox', {'lunarhailbuildup': {'workleft': 3}}, None),
                ('dragonflychest', {'upgradeable': {'numupgrades': 1, 'stage': 2}}, None),
                ('dragonflychest', {'burnt': True}, None),
                ('dragonflychest', {}, 'dragonflychest_upgraded_fantasy'),
                ('dragonflyfurnace', {'salad': True}, None),
                ('dragonflyfurnace', {}, 'dragonflyfurnace_unknown'),
                ('mushroom_light', {'burnt': True, 'container': {'items': {}}}, None),
                ('mushroom_light2', {'light_str': 1}, None),
                ('campfire', {'fueled': {'fuel': 271}}, None),
                ('campfire', {'disable_charcoal': True}, None),
                ('ocean_trawler', {'oceantrawler': {'lowered': True}}, None),
                ('ocean_trawler', {'oceantrawler': {'overflowfish': ['oceanfish_small_1_inv'], 'lowered': True,
                                                    'fishescaped': False, 'elapsedsleeptime': 0}}, None)]:
            with self.assertRaises(ValueError):
                PREFAB['convert_entities'](terrain, {prefab: [{'skinname': skin, 'data': data}]},
                                           {'translation': [0, 0, 0]}, 'CONT', catalog)
        with self.assertRaisesRegex(ValueError, 'item catalog'):
            PREFAB['convert_entities'](terrain, {'icebox': [{'data': {}}]}, {'translation': [0, 0, 0]}, 'CONT')

    def test_world_network_imports_clock_season_temperature_and_weather(self):
        persistdata = {
            'clock': {'cycles': 282, 'phase': 'day', 'mooomphasecycle': 11, 'totaltimeinphase': 270,
                      'remainingtimeinphase': 197.89109802246, 'segs': {'day': 9, 'dusk': 4, 'night': 3},
                      'dsa_clocksync_moonphaselocked': True, 'dsa_clock_is_cave': False,
                      'dsa_extradata': {'dsa_shard_proxy': {'from': 'forest'}}},
            'seasons': {'mode': 'cycle', 'premode': False,
                        'israndom': {'autumn': False, 'winter': False, 'spring': False, 'summer': False},
                        'season': 'autumn', 'totaldaysinseason': 20, 'elapseddaysinseason': 2,
                        'remainingdaysinseason': 18,
                        'segs': {name: {'day': 8, 'dusk': 4, 'night': 4} for name in ('autumn', 'winter', 'spring',
                                                                                      'summer')},
                        'lengths': {'autumn': 20, 'winter': 15, 'spring': 20, 'summer': 15}},
            'worldtemperature': {'season': 'autumn', 'seasontemperature': 50, 'phasetemperature': 3.7199605273993,
                                 'noisetime': 133451.859375, 'daylight': True},
            'weather': {'moisture': 2198.4311523438, 'moisturefloor': 279.15209960938,
                        'moistureceil': 11392.370117188, 'preciptype': 'none',
                        'peakprecipitationrate': 0.73351341485977, 'snowlevel': 0.62,
                        'wetness': 0, 'lightningmode': 'rain', 'minlightningdelay': 5, 'maxlightningdelay': 30.5,
                        'nextlightningtime': 12.25, 'precipmode': 'dynamic', 'temperature': 52.8},
        }
        systems, elapsed, report = SYSTEMS['convert_systems'](persistdata, 'forest')
        # clock.lua's completed cycles are the project's elapsed cycle count; day 283 is the displayed day.
        progress = 1 - 197.89109802246 / 270
        self.assertEqual(systems['clock'], {'day': 283, 'phase': 'day', 'phaseProgress': progress})
        self.assertEqual(systems['moon'], {'mooomphasecycle': 11})
        self.assertEqual(systems['season'], {'name': 'autumn', 'daysRemaining': 18})
        self.assertEqual(systems['worldtemperature'], {
            'season': 'autumn', 'seasontemperature': 50, 'phasetemperature': 3.7199605273993,
            'noisetime': 133451.859375, 'daylight': True})
        # Only the weather fields the project stores survive; unported wetness, precipmode and snow thresholds drop.
        self.assertEqual(systems['weather'], {
            'moisture': 2198.4311523438, 'moisturefloor': 279.15209960938, 'moistureceil': 11392.370117188,
            'preciptype': 'none', 'peakprecipitationrate': 0.73351341485977, 'snowlevel': 0.62,
            'lightningmode': 'rain', 'minlightningdelay': 5, 'maxlightningdelay': 30.5, 'nextlightningtime': 12.25})
        # seasons.lua's own 9/4/3 day is mapped onto the project's 10/4/2 day so the same phase progresses.
        self.assertAlmostEqual(elapsed, 282 * 480 + progress * 300)
        self.assertEqual(report['season'], {'name': 'autumn', 'remainingDays': 18})
        # A cave keeps its nightmare clock; a forest world has no such component.
        cave = {'clock': persistdata['clock'],
                'nightmareclock': {'lengths': {'calm': 12, 'warn': 3, 'wild': 5, 'dawn': 2}, 'phase': 'calm',
                                   'totaltimeinphase': 447.65588378906, 'remainingtimeinphase': 366.03344726563}}
        cave_systems, _, _ = SYSTEMS['convert_systems'](cave, 'cave')
        self.assertEqual(cave_systems['nightmareclock'], cave['nightmareclock'])
        for prefab, data in [('forest', cave), ('cave', {**cave, 'clock': {**persistdata['clock'], 'phase': 'full_moon'}}),
                             ('forest', {**persistdata, 'seasons': {**persistdata['seasons'],
                                                                    'israndom': {**persistdata['seasons']['israndom'],
                                                                                 'winter': True}}}),
                             ('forest', {**persistdata, 'weather': {**persistdata['weather'], 'peakprecipitationrate': 2}}),
                             ('forest', {**persistdata, 'weather': {**persistdata['weather'], 'lightningmode': 'storm'}}),
                             ('forest', {**persistdata, 'weather': persistdata['weather'],
                                         'caveweather': persistdata['weather']})]:
            with self.assertRaises(ValueError):
                SYSTEMS['convert_systems'](data, prefab)

    def test_layout_entities_align_with_wood_floor_for_odd_and_even_map_dimensions(self):
        for width, height, source_centre in [(7, 5, (0, 0)), (8, 6, (-2, -2))]:
            with self.subTest(width=width, height=height):
                tiles, nodes = [1] * (width * height), [1] * (width * height)
                for row in range(2, 4):
                    for col in range(3, 5):
                        tiles[row * width + col] = 10
                # Give the region a safe spawn interior, independently of the two-by-two layout.
                for row in range(1, 4):
                    for col in range(1, 4):
                        if tiles[row * width + col] == 1:
                            tiles[row * width + col] = 14
                encode = lambda values: base64.b64encode(b'VRSN\0\x01\0\0\0' + struct.pack(f'<{len(values)}H', *values)).decode()
                terrain = {'prefab': 'cave', 'width': width, 'height': height,
                           'tiles': encode(tiles), 'nodeidtilemap': encode(nodes),
                           'topology': {'ids': ['BlueForest:0:Room'], 'nodes': []},
                           'world_tile_map': {'IMPASSABLE': 1, 'WOODFLOOR': 10, 'FUNGUS': 14}}
                save, report = IMPORTER['convert'](terrain, {'session': {}, 'players': {'local': {}}},
                                                    {'WOODFLOOR': 10, 'FUNGUS': 14}, [3, 2])
                # resurrectionstone.lua puts heads at the four midpoints of the floor's outer edges.
                cx, cz = source_centre
                heads = [{'x': cx + x, 'z': cz + z} for x, z in [(0, -4), (4, 0), (0, 4), (-4, 0)]]
                entities, _ = PREFAB['convert_entities'](terrain, {'pighead': heads}, report, 'SESSION')
                wood = {(t['col'], t['row']) for t in save['world']['map']['tiles'] if t['tileId'] == 10}
                self.assertEqual(wood, {(0, -1), (1, -1), (0, -2), (1, -2)})
                self.assertEqual([e['transform']['position'] for e in entities['pighead']],
                                 [[12, 0, 0], [24, 0, -12], [12, 0, -24], [0, 0, -12]])


if __name__ == '__main__':
    unittest.main()
