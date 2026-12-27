#!/usr/bin/env python3
"""Mirror the spider den's FEV/FSB streams as the runtime's one-based sound files (fsb-streams.py)."""
import argparse
from pathlib import Path
import runpy

SCRIPT = Path(__file__).resolve()
SOURCE = Path('/data/copy/AssetArchive-Dev/data/DST/data/sound')
DESTINATION = SCRIPT.parents[3] / 'public/dst/data/sound'
EVENTS = {
    # spiderden.lua; PlayLegBurstSound asks for `legburst`, which FMOD matches to legBurst without regard to case.
    'dontstarve': (
        'creatures/spider/spiderLair_grow', 'creatures/spider/spiderLair_hit', 'creatures/spider/spiderLair_destroy',
        'creatures/spider/spidernest_LP', 'creatures/spiderqueen/legBurst',
    ),
    # spiderden.lua OnUpgrade, onsleep, onwake and OnShaved, and bedazzlement.lua.
    'webber2': (
        'common/spiderden_upgrade', 'common/spiderden/in', 'common/spiderden/out', 'common/spiderden/downgrade',
        'common/spiderden/bedazzle',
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
    print(f'{"Checked" if args.check else "Imported"} {len(streams)} spider den sound streams')


if __name__ == '__main__':
    main()
