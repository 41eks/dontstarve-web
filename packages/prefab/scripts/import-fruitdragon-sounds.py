#!/usr/bin/env python3
"""Mirror the fruit dragon FEV/FSB streams as the runtime's one-based WAV files."""
import argparse
from pathlib import Path
import runpy
import subprocess
from tempfile import TemporaryDirectory

SCRIPT = Path(__file__).resolve()
SOURCE = Path('/data/copy/AssetArchive-Dev/data/DST/data/sound')
DESTINATION = SCRIPT.parents[3] / 'public/dst/data/sound'
EVENTS = {
    # fruitdragon.lua fruit_dragon_sounds and combat:SetHurtSound, played by SGfruitdragon.lua.
    'turnoftides': tuple(f'creatures/together/fruit_dragon/{name}' for name in (
        'attack', 'attack_fire', 'challenge', 'challenge_pre', 'death', 'eat', 'hit', 'idle', 'sleep', 'stretch')),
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
    parser.add_argument('--carrat', action='store_true', help='Import the carrat stategraph events')
    parser.add_argument('--pigman', action='store_true', help='Import the pig and werepig stategraph events')
    parser.add_argument('--monkey', action='store_true', help="Import only SGmonkey's normal and nightmare events")
    args = parser.parse_args()
    if args.carrat:
        EVENTS['turnoftides'] = tuple(f'creatures/together/carrat/{name}' for name in (
            'idle', 'hit', 'sleep', 'death', 'emerge', 'submerge', 'eat', 'stunned', 'reaction'))
    if args.pigman:
        EVENTS.clear()
        EVENTS['dontstarve'] = ('pig/attack', 'pig/eat', 'pig/grunt', 'pig/oink', 'pig/sleep', 'beefalo/chew',
                               'creatures/werepig/attack', 'creatures/werepig/howl', 'creatures/werepig/sleep',
                               'creatures/werepig/transformToPig', 'creatures/werepig/transformToWere')
    if args.monkey:
        EVENTS.clear()
        EVENTS['dontstarve'] = tuple(
            f'creatures/monkey{suffix}/{name}' for suffix in ('', '_nightmare')
            for name in ('eat', 'chest_pound', 'idle', 'taunt', 'throw', 'sleep', 'attack', 'hurt', 'death')
        )
    streams = sorted({
        (layer['bank'], index)
        for _, event in mappings(args.source) for layer in event['layers'] for index in layer['streams']
    })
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
    print(f'{"Checked" if args.check else "Imported"} {len(streams)} creature WAVs')


if __name__ == '__main__':
    main()
