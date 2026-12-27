#!/usr/bin/env python3
"""Mirror tilemanager.lua's ground atlas/noise paths from tiledefs.lua."""
import argparse
import json
from pathlib import Path
import re
import runpy
import xml.etree.ElementTree as ET


def parse_lua_table(text, pos):
    """Parse a literal Lua table of numbers and nested tables at text[pos] == '{'."""
    assert text[pos] == '{'
    pos += 1
    items, keyed = [], {}
    while True:
        while text[pos] in ' \t\r\n,':
            pos += 1
        if text[pos] == '}':
            return (keyed if keyed else items), pos + 1
        key = re.match(r'(\w+)\s*=\s*', text[pos:])
        if key:
            pos += key.end()
        if text[pos] == '{':
            value, pos = parse_lua_table(text, pos)
        else:
            number = re.match(r'-?\d+(?:\.\d+)?', text[pos:])
            if not number:
                raise ValueError(f'Unsupported Lua value near: {text[pos:pos + 30]!r}')
            value, pos = float(number[0]), pos + number.end()
        if key:
            keyed[key[1]] = value
        else:
            items.append(value)


def read_ocean_minimap_tuning(scripts):
    source = (scripts / 'tuning.lua').read_text()
    source = re.sub(r'--[^\n]*', '', source)
    start = source.index('OCEAN_MINIMAP_SHADER')
    return parse_lua_table(source, source.index('{', start))[0]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=Path('/data/copy/AssetArchive-Dev/data/DST/data'))
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    package = Path(__file__).resolve().parent.parent
    scripts = args.source / 'databundles/scripts_unpacked/scripts'
    definitions = {}
    assets = set()
    read_tiles = runpy.run_path(str(Path(__file__).with_name('turf-source.py')))['read_tiles']
    for tile in read_tiles(scripts):
        if not tile['turf'] and not tile['ocean'] and tile['name'] not in {'DIRT', 'FARMING_SOIL', 'OCEAN_ICE', 'MONKEY_DOCK', 'VAULT', 'ROPE_BRIDGE', 'RIFT_MOON'}:
            continue
        ground = tile['ground']
        name = ground['name']
        noise = ground['noise_texture']
        atlas_name = ground.get('atlas', name)
        texture_path = f'levels/tiles/{name}.tex'
        atlas_path = f'levels/tiles/{atlas_name}.xml'
        noise_path = noise if (args.source / noise).is_file() else f'levels/textures/{noise}.tex'
        # Verify source atlas variants instead of assuming numbered rectangles.
        elements = ET.fromstring((args.source / atlas_path).read_text()).find('Elements')
        if {element.attrib['name'] for element in elements} != {f'{n:02}' for n in range(1, 49)}:
            raise ValueError(f'Unexpected ground tile variants: {atlas_path}')
        # tilemanager.lua ValidateMinimapTileDef: atlas and texture from `name`, noise from `noise_texture`.
        mini = tile['minimap']
        mini_noise = mini['noise_texture']
        mini_atlas_path = f'levels/tiles/{mini.get("atlas", mini["name"])}.xml'
        mini_texture_path = f'levels/tiles/{mini["name"]}.tex'
        mini_noise_path = mini_noise if (args.source / mini_noise).is_file() else f'levels/textures/{mini_noise}.tex'
        mini_elements = ET.fromstring((args.source / mini_atlas_path).read_text()).find('Elements')
        if {element.attrib['name'] for element in mini_elements} != {f'{n:02}' for n in range(1, 49)}:
            raise ValueError(f'Unexpected minimap tile variants: {mini_atlas_path}')
        definitions[tile['name']] = {
            **({'oceanColours': tile['oceanColours']} if tile['ocean'] else {}),
            'tileId': tile['tileId'], 'plantable': tile['land'] and not tile['hard'],
            'name': name, 'atlas': atlas_path, 'texture': texture_path, 'noise': noise_path,
            'renderOrder': tile['renderOrder'], 'cannotBeDug': ground.get('cannotbedug') == 'true',
            'minimapColour': tile['minimapColour'],
            'minimap': {'atlas': mini_atlas_path, 'texture': mini_texture_path, 'noise': mini_noise_path},
            # isinvisibletile: GROUND_INVISIBLETILES, whose top and skirt the ground renderer skips.
            **({'invisible': True} if ground.get('isinvisibletile') == 'true' else {}),
            **({'no_fire_spread': True} if ground.get('no_fire_spread') == 'true' else {}),
            **({'flashpoint_modifier': int(ground['flashpoint_modifier'])} if 'flashpoint_modifier' in ground else {}),
            # worldtiledefs.lua PlayFootstep's tileinfo: the run / walk / snow / mud sounds, and nogroundoverlays.
            **{key: ground[key] for key in ('runsound', 'walksound', 'snowsound', 'mudsound') if key in ground},
            **({'nogroundoverlays': True} if ground.get('nogroundoverlays') == 'true' else {}),
        }
        assets.update([texture_path, atlas_path, noise_path, mini_atlas_path, mini_texture_path, mini_noise_path])
    # falloffdefs.lua FALLOFF_IDS.FALLOFF: the cliff face hanging under land edges that border non-land.
    falloff_source = (scripts / 'falloffdefs.lua').read_text()
    falloff_name = re.search(r'FALLOFF_IDS\.FALLOFF,\s*\{\s*name\s*=\s*"(\w+)"', falloff_source)[1]
    falloff_atlas_path = f'levels/tiles/{falloff_name}.xml'
    falloff_texture_path = f'levels/tiles/{falloff_name}.tex'
    falloff_elements = ET.fromstring((args.source / falloff_atlas_path).read_text()).find('Elements')
    if {element.attrib['name'] for element in falloff_elements} != {f'{n:02}' for n in range(1, 7)}:
        raise ValueError(f'Unexpected falloff variants: {falloff_atlas_path}')
    assets.update([falloff_atlas_path, falloff_texture_path])
    # groundcreepdefs.lua TileManager.AddGroundCreep: the creep render layer, with tilemanager.lua's Ground* paths.
    creep_source = (scripts / 'groundcreepdefs.lua').read_text()
    creep = re.search(r'GROUND_CREEP_IDS\.(\w+),\s*\{\s*name\s*=\s*"(\w+)",\s*noise_texture\s*=\s*"(\w+)"', creep_source)
    creep_atlas_path = f'levels/tiles/{creep[2]}.xml'
    creep_elements = ET.fromstring((args.source / creep_atlas_path).read_text()).find('Elements')
    if {element.attrib['name'] for element in creep_elements} != {f'{n:02}' for n in range(1, 49)}:
        raise ValueError(f'Unexpected ground creep variants: {creep_atlas_path}')
    creep_art = {'id': creep[1], 'name': creep[2], 'atlas': creep_atlas_path,
                 'texture': f'levels/tiles/{creep[2]}.tex', 'noise': f'levels/textures/{creep[3]}.tex'}
    assets.update([creep_art['atlas'], creep_art['texture'], creep_art['noise']])
    paper_path = 'images/minimap_paper.tex'  # prefabs/minimap.lua Asset("IMAGE", ...) used by minimapocean.ksh
    assets.add(paper_path)
    assets.add('images/shadow.tex')  # main.lua ShadowManager:SetTexture, drawn by packages/display/src/dynamicShadow.ts
    outputs = {
        'src/groundTiles.json': definitions,
        'src/groundFalloff.json': {'atlas': falloff_atlas_path, 'texture': falloff_texture_path, 'variants': 6},
        'src/minimapOcean.json': {'paper': paper_path, 'tuning': read_ocean_minimap_tuning(scripts)},
        'src/groundCreep.json': creep_art,
    }
    for name, content in outputs.items():
        target = package / name
        serialized = json.dumps(content, indent=2) + '\n'
        if args.check:
            if target.read_text() != serialized:
                raise ValueError(f'{name} is out of date')
        else:
            target.write_text(serialized)
    for relative in sorted(assets):
        data = (args.source / relative).read_bytes()
        target = package.parent.parent / 'public/dst/data' / relative
        if args.check:
            if not target.exists() or target.read_bytes() != data:
                raise ValueError(f'Missing or different asset: {relative}')
        else:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
    print(f'{"Checked" if args.check else "Imported"} {len(definitions)} terrain definitions, {len(assets)} assets')


if __name__ == '__main__':
    main()
