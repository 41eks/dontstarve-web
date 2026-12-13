#!/usr/bin/env python3
"""Mirror the slurtle sound streams slurtlehole.lua plays, resolved from dontstarve.fev."""
import argparse
from pathlib import Path


# dontstarve.fev sounddefs 827 (mound_LP) and 828 (mound_explode), slurtle file_index 48 / 5 zero-based.
STREAMS = (6, 49)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=Path('/data/copy/AssetArchive-Dev/data/DST/data'))
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    destination = Path(__file__).resolve().parents[3] / 'public/dst/data/sound'
    for index in STREAMS:
        source = args.source / f'sound/slurtle.fsb#{index}.wav'
        target = destination / f'slurtle.fsb-{index}.wav'
        data = source.read_bytes()
        if args.check:
            if not target.is_file() or target.read_bytes() != data:
                raise ValueError(f'Missing or different sound stream: {target}')
        else:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
    print(f'{"Checked" if args.check else "Imported"} {len(STREAMS)} slurtle sound streams')


if __name__ == '__main__':
    main()
