#!/usr/bin/env python3
"""Mirror Chester's FEV/FSB streams as the runtime's one-based WAV files."""
import argparse
from pathlib import Path
import runpy
import subprocess
from tempfile import TemporaryDirectory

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


def mappings(source):
    """The runtime event arguments, read directly from the registered FEV projects."""
    parse = runpy.run_path(str(SCRIPT.with_name('fev-events.py')))['json_events']
    for project, paths in EVENTS.items():
        events = parse(source / f'{project}.fev', paths, False)
        for path in paths:
            event = events[path]
            definition, = event['definitions']
            banks = {waveform['bank'] for waveform in definition['waveforms']}
            bank, = banks
            yield f'{project}/{path}', dict(
                bank=bank,
                streams=[waveform['stream'] for waveform in definition['waveforms']],
                loop=path.endswith('_LP') or path == 'creatures/together/hutch/one_man_band',
                volume=event['volume'],
                pitchOctaves=event['pitchOctaves'],
                playMode=definition['playMode'],
            )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=SOURCE)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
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
    print(f'{"Checked" if args.check else "Imported"} {len(streams)} Chester WAVs')


if __name__ == '__main__':
    main()
