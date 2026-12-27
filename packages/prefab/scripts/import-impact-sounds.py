#!/usr/bin/env python3
"""Mirror the impact sounds combat.lua GetImpactSound plays as the runtime's one-based sound files (fsb-streams.py).

GetImpactSound builds `dontstarve/impacts/impact_<material>_<size or kind>_<dull|sharp>`
(componentutil.lua); every such event of dontstarve.fev is mirrored, so a combination the project
lacks plays nothing, as FMOD does. `--entries` prints the sound.ts entries instead.
"""
import argparse
from pathlib import Path
import re
import runpy

SCRIPT = Path(__file__).resolve()
SOURCE = Path('/data/copy/AssetArchive-Dev/data/DST/data/sound')
DESTINATION = SCRIPT.parents[3] / 'public/dst/data/sound'
EVENT = re.compile(r'impacts/impact_[a-z]+(?:_[a-z]+)*_(?:dull|sharp)')


def mappings(source):
    """The runtime event arguments of every impact event, read from dontstarve.fev."""
    run = runpy.run_path(str(SCRIPT.with_name('fev-events.py')))
    fev = source / 'dontstarve.fev'
    events = run['json_events'](fev, ['impacts/'], True)
    for path in sorted(path for path in events if EVENT.fullmatch(path)):
        event = events[path]
        definition, = event['definitions']
        bank, = {waveform['bank'] for waveform in definition['waveforms']}
        yield f'dontstarve/{path}', dict(
            bank=bank,
            streams=[waveform['stream'] for waveform in definition['waveforms']],
            volume=event['volume'],
            pitchOctaves=event['pitchOctaves'],
            playMode=definition['playMode'],
        )


def entries(source):
    for path, event in mappings(source):
        fields = [f"bank: '{event['bank']}'", f"streams: [{', '.join(map(str, event['streams']))}]", 'loop: false']
        if event['volume'] != 1:
            fields.append(f"volume: {event['volume']}")
        if event['pitchOctaves'] != 0:
            fields.append(f"pitchOctaves: {event['pitchOctaves']}")
        if isinstance(event['playMode'], str):
            fields.append(f"playMode: '{event['playMode']}'")
        print(f"  '{path}': {{ {', '.join(fields)} }},")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--source', type=Path, default=SOURCE)
    parser.add_argument('--check', action='store_true')
    parser.add_argument('--entries', action='store_true')
    args = parser.parse_args()
    if args.entries:
        entries(args.source)
        return
    streams = sorted({(event['bank'], index) for _, event in mappings(args.source) for index in event['streams']})
    mirror_stream = runpy.run_path(str(SCRIPT.with_name('fsb-streams.py')))['mirror_stream']
    for bank, index in streams:
        mirror_stream(args.source / f'{bank}.fsb', index, DESTINATION, args.check)
    print(f'{"Checked" if args.check else "Imported"} {len(streams)} impact sound streams')


if __name__ == '__main__':
    main()
