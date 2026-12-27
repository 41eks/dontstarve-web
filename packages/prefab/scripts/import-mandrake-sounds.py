#!/usr/bin/env python3
"""Mirror the mandrake FEV/FSB streams as the runtime's one-based sound files (fsb-streams.py)."""
import argparse
import json
from pathlib import Path
import runpy

SCRIPT = Path(__file__).resolve()
SOURCE = Path('/data/copy/AssetArchive-Dev/data/DST/data/sound')
DESTINATION = SCRIPT.parents[3] / 'public/dst/data/sound'
EVENTS = {
    # mandrake_inactive.lua oneaten_raw / oncooked (death), SGMandrake.lua (death, hit, walk, footstep, pullout, pop,
    # plant, plant_dirt) and mandrake_planted.lua replant (plant, plant_dirt).
    'dontstarve': tuple(f'creatures/mandrake/{name}' for name in (
        'death', 'footstep', 'hit', 'plant', 'plant_dirt', 'pop', 'pullout', 'walk')),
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
            yield f'{project}/{path}', dict(layers=layers, volume=event['volume'], loop=event.get('loop', False))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=SOURCE)
    parser.add_argument('--check', action='store_true')
    parser.add_argument('--print', action='store_true', help='print the event arguments as JSON for src/sound.ts')
    args = parser.parse_args()
    events = dict(mappings(args.source))
    if args.print:
        print(json.dumps(events, indent=2))
        return
    streams = sorted({
        (layer['bank'], index)
        for event in events.values() for layer in event['layers'] for index in layer['streams']
    })
    mirror_stream = runpy.run_path(str(SCRIPT.with_name('fsb-streams.py')))['mirror_stream']
    for bank, index in streams:
        mirror_stream(args.source / f'{bank}.fsb', index, DESTINATION, args.check)
    print(f'{"Checked" if args.check else "Imported"} {len(streams)} mandrake sound streams')


if __name__ == '__main__':
    main()
