#!/usr/bin/env python3
"""Mirror the footstep sounds worldtiledefs.lua PlayFootstep plays as the runtime's one-based WAV files.

PlayFootstep builds `dontstarve/movement/<run|walk>_<tile sound><_small|_large|>` from the tile's runsound /
walksound / snowsound / mudsound, a platform's walksound, `run_web` and `walk_goop`; every such event of
dontstarve.fev is mirrored, so a combination the project lacks plays nothing, as FMOD does. The hot rocks events
(TrapFumaroleUtil) are left out: the trap is not ported. `--entries` prints the sound.ts entries instead.
"""
import argparse
from pathlib import Path
import re
import runpy
import subprocess
from tempfile import TemporaryDirectory

SCRIPT = Path(__file__).resolve()
SOURCE = Path('/data/copy/AssetArchive-Dev/data/DST/data/sound')
DESTINATION = SCRIPT.parents[3] / 'public/dst/data/sound'
EVENT = re.compile(r'movement/(?:run|walk)_(?!hotrocks)[a-z]+(?:_small|_large)?')


def mappings(source):
    """The runtime event arguments of every footstep event, read from dontstarve.fev."""
    run = runpy.run_path(str(SCRIPT.with_name('fev-events.py')))
    fev = source / 'dontstarve.fev'
    events = run['json_events'](fev, ['movement/'], True)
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
    with TemporaryDirectory() as directory:
        wav = Path(directory) / 'stream.wav'
        for bank, index in streams:
            fsb = f'{bank}.fsb'
            subprocess.run(
                ['vgmstream-cli', '-i', '-s', str(index), '-o', str(wav), str(args.source / fsb)],
                check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
            )
            decoded = wav.read_bytes()
            extracted = args.source / f'{fsb}#{index}.wav'
            if extracted.is_file() and extracted.read_bytes() != decoded:
                raise SystemExit(f'{extracted} differs from the decoded source stream')
            target = DESTINATION / f'{fsb}-{index}.wav'
            if args.check:
                if not target.is_file() or target.read_bytes() != decoded:
                    raise SystemExit(f'{target} differs from the decoded source stream')
            else:
                target.write_bytes(decoded)
    print(f'{"Checked" if args.check else "Imported"} {len(streams)} footstep WAVs')


if __name__ == '__main__':
    main()
