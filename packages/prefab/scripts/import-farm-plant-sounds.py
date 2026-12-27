#!/usr/bin/env python3
"""Mirror the farm plants' FEV/FSB streams as the runtime's one-based sound files (fsb-streams.py)."""
import argparse
from pathlib import Path
import runpy

SCRIPT = Path(__file__).resolve()
SOURCE = Path('/data/copy/AssetArchive-Dev/data/DST/data/sound')
DESTINATION = SCRIPT.parents[3] / 'public/dst/data/sound'
# The veggies drawn from another one's bank share its event.
VEGGIES = ('asparagus', 'carrot', 'garlic', 'pepper', 'potato', 'pumpkin', 'tomato')
EVENTS = {
    # farm_plant_defs.lua: every veggie's sounds. farm_plants.lua's PlaySound finds no `sow` or `grow_rot_oversized` there.
    'farming': (
        'common/farm/grow_full', 'common/farm/rot', *(f'common/farm/{name}/grow_oversized' for name in VEGGIES),
    ),
}


def mappings(source):
    """The runtime event arguments, read directly from the registered FEV projects."""
    parse = runpy.run_path(str(SCRIPT.with_name('fev-events.py')))['json_events']
    for project, paths in EVENTS.items():
        events = parse(source / f'{project}.fev', paths, False)
        for path in paths:
            event = events[path]
            layers = []
            for definition in event['definitions']:
                bank, = {waveform['bank'] for waveform in definition['waveforms']}
                layers.append(dict(
                    bank=bank,
                    streams=[waveform['stream'] for waveform in definition['waveforms']],
                    playMode=definition['playMode'],
                ))
            yield f'{project}/{path}', dict(layers=layers, volume=event['volume'])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=SOURCE)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    streams = sorted({
        (layer['bank'], index)
        for _, event in mappings(args.source) for layer in event['layers'] for index in layer['streams']
    })
    mirror_stream = runpy.run_path(str(SCRIPT.with_name('fsb-streams.py')))['mirror_stream']
    for bank, index in streams:
        mirror_stream(args.source / f'{bank}.fsb', index, DESTINATION, args.check)
    print(f'{"Checked" if args.check else "Imported"} {len(streams)} farm plant sound streams')


if __name__ == '__main__':
    main()
