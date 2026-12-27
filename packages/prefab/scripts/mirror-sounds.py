#!/usr/bin/env python3
"""Mirror every bank stream packages/prefab/src/sound.ts names to public/dst/data/sound, through fsb-streams.py.

Vorbis banks' streams become `<bank>.fsb-<index>.ogg`, PCM16 banks' `<bank>.fsb-<index>.wav`; sound.ts's PCM_BANKS
must list exactly the PCM16 banks it names, since the runtime picks the extension from it. Without --check the
script writes missing or different files and removes `.ogg` / `.wav` files no entry names. --check exits 1 on a
missing, different or unnamed file, or on a PCM_BANKS difference.
"""
import argparse
import re
import runpy
from pathlib import Path

SCRIPT = Path(__file__).resolve()
SOUND_TS = SCRIPT.parents[1] / 'src/sound.ts'
SOURCE = Path('/data/copy/AssetArchive-Dev/data/DST/data/sound')
DESTINATION = SCRIPT.parents[3] / 'public/dst/data/sound'


def named_streams(text):
    """Every (bank, one-based stream) a `bank: '...', streams: [...]` pair of sound.ts names."""
    return sorted({
        (bank, int(stream))
        for bank, streams in re.findall(r"bank: '([^']+)',\s*streams: \[([^\]]*)\]", text)
        for stream in streams.split(',') if stream.strip()
    })


def pcm_banks(text):
    m = re.search(r'const PCM_BANKS[^=]*= new Set\(\[([^\]]*)\]\)', text)
    if not m:
        raise SystemExit(f'{SOUND_TS} has no PCM_BANKS set')
    return set(re.findall(r"'([^']+)'", m[1]))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--source', type=Path, default=SOURCE)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    streams = runpy.run_path(str(SCRIPT.with_name('fsb-streams.py')))
    text = SOUND_TS.read_text()
    named = named_streams(text)
    banks = sorted({bank for bank, _ in named})
    pcm = {bank for bank in banks if streams['read_bank'](args.source / f'{bank}.fsb')[0] == streams['CODEC_PCM16']}
    if pcm != pcm_banks(text):
        raise SystemExit(f'sound.ts PCM_BANKS should be {sorted(pcm)}')
    written = {streams['mirror_stream'](args.source / f'{bank}.fsb', index, DESTINATION, args.check).name
               for bank, index in named}
    unnamed = sorted(path for path in DESTINATION.iterdir()
                     if path.suffix in ('.ogg', '.wav') and path.name not in written)
    if unnamed and args.check:
        raise SystemExit(f'{len(unnamed)} mirrored sound files are named by no sound.ts entry, e.g. {unnamed[0]}')
    for path in unnamed:
        path.unlink()
    ogg = sum(name.endswith('.ogg') for name in written)
    print(f'{"Checked" if args.check else "Mirrored"} {ogg} Ogg and {len(written) - ogg} WAV streams of '
          f'{len(banks)} banks{"" if args.check else f"; removed {len(unnamed)} unnamed files"}')


if __name__ == '__main__':
    main()
