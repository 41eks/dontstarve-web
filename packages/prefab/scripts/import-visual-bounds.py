#!/usr/bin/env python3
"""Import the height of each frame's bounding box, which AnimState:GetVisualBB gives gameplay without waiting for art."""
import argparse
import json
import pathlib
import struct
import zipfile

# The animation archives of the ported lunarplant_target prefabs, whose height lunarthrall_plant.lua infest reads.
ARCHIVES = (
    'grass.zip', 'sapling.zip', 'berrybush.zip',
    'farm_plant_asparagus.zip', 'farm_plant_carrot.zip', 'farm_plant_garlic.zip', 'farm_plant_pepper.zip',
    'farm_plant_potato.zip', 'farm_plant_pumpkin.zip', 'farm_plant_tomato.zip',
)
OUTPUT = pathlib.Path(__file__).resolve().parents[1] / 'src/visualBounds.json'


def heights(path):
    """clip name -> bounding box height of each frame, in whole anim.bin pixels, of the archive's one bank."""
    with zipfile.ZipFile(path) as archive:
        data = archive.read('anim.bin')
    if data[:4] != b'ANIM':
        raise ValueError(f'Invalid animation archive: {path}')
    offset = 20

    def read(fmt):
        nonlocal offset
        result = struct.unpack_from('<' + fmt, data, offset)
        offset += struct.calcsize('<' + fmt)
        return result[0] if len(result) == 1 else result

    clips, banks = {}, set()
    for _ in range(read('I')):
        length = read('I')
        name = data[offset:offset + length].decode('utf-8')
        offset += length
        _facing, bank, _rate, count = read('BIfI')
        banks.add(bank)
        frames = []
        for _ in range(count):
            _x, _y, _width, height = read('4f')
            frames.append(round(height))
            events = read('I')
            offset += events * 4
            elements = read('I')
            offset += elements * 40
        if clips.setdefault(name, frames) != frames:
            raise ValueError(f'Facing-dependent bounds in {path}:{name}')
    if len(banks) != 1:
        raise ValueError(f'{path} holds {len(banks)} banks')
    return clips


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source-root', type=pathlib.Path, default=pathlib.Path('/data/copy/AssetArchive-Dev/data/DST/data'))
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    content = json.dumps({name: heights(args.source_root / 'anim' / name) for name in ARCHIVES}, separators=(',', ':')) + '\n'
    if args.check:
        if not OUTPUT.exists() or OUTPUT.read_text() != content:
            raise SystemExit('Visual bounds differ; rerun import-visual-bounds.py')
        print(f'Checked the visual bounds of {len(ARCHIVES)} archives')
    else:
        OUTPUT.write_text(content)


if __name__ == '__main__':
    main()
