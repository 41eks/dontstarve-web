#!/usr/bin/env python3
"""Mirror pet and shadow chest FEV/FSB streams as the runtime's one-based sound files (fsb-streams.py)."""
import argparse
from pathlib import Path
import runpy

SCRIPT = Path(__file__).resolve()
SOURCE = Path('/data/copy/AssetArchive-Dev/data/DST/data/sound')
DESTINATION = SCRIPT.parents[3] / 'public/dst/data/sound'
EVENTS = {
    'dontstarve': (
        *(f'creatures/chester/{name}' for name in ('hurt', 'pant', 'death', 'open', 'close', 'pop', 'boing', 'lick', 'raise')),
        *(f'creatures/together/hutch/{name}' for name in (
            'bounce', 'clap', 'sleep', 'hit', 'pant', 'death', 'open', 'close', 'pop', 'lick',
            'land_hit', 'land', 'one_man_band', 'light_on', 'light_off',
        )),
    ),
    'maxwell_rework': ('shadow_magic/storage_void_LP',),
}


MAGICIAN_CHEST_EVENTS = {
    'maxwell_rework': tuple(f'magician_chest/{name}' for name in ('open', 'close', 'place', 'curtain_lp')),
}


def mappings(source, event_paths=EVENTS):
    """The runtime event arguments, read directly from the registered FEV projects."""
    parse = runpy.run_path(str(SCRIPT.with_name('fev-events.py')))['json_events']
    for project, paths in event_paths.items():
        events = parse(source / f'{project}.fev', paths, False)
        for path in paths:
            event = events[path]
            definition, = event['definitions']
            banks = {waveform['bank'] for waveform in definition['waveforms']}
            bank, = banks
            yield f'{project}/{path}', dict(
                bank=bank,
                streams=[waveform['stream'] for waveform in definition['waveforms']],
                loop=path.lower().endswith('_lp') or path == 'creatures/together/hutch/one_man_band',
                volume=event['volume'],
                pitchOctaves=event['pitchOctaves'],
                playMode=definition['playMode'],
            )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=SOURCE)
    parser.add_argument('--prefab', choices=['magician_chest'])
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    event_paths = MAGICIAN_CHEST_EVENTS if args.prefab == 'magician_chest' else EVENTS
    streams = sorted({(event['bank'], index) for _, event in mappings(args.source, event_paths) for index in event['streams']})
    mirror_stream = runpy.run_path(str(SCRIPT.with_name('fsb-streams.py')))['mirror_stream']
    for bank, index in streams:
        mirror_stream(args.source / f'{bank}.fsb', index, DESTINATION, args.check)
    label = args.prefab or 'Chester and Hutch'
    print(f'{"Checked" if args.check else "Imported"} {len(streams)} {label} sound streams')


if __name__ == '__main__':
    main()
