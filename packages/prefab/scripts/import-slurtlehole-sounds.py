#!/usr/bin/env python3
"""Mirror the slurtle sound streams slurtlehole.lua plays, resolved from dontstarve.fev (fsb-streams.py)."""
import argparse
from pathlib import Path
import runpy


# dontstarve.fev sounddefs 827 (mound_LP) and 828 (mound_explode), slurtle file_index 48 / 5 zero-based.
STREAMS = (6, 49)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=Path('/data/copy/AssetArchive-Dev/data/DST/data'))
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    destination = Path(__file__).resolve().parents[3] / 'public/dst/data/sound'
    mirror_stream = runpy.run_path(str(Path(__file__).with_name('fsb-streams.py')))['mirror_stream']
    for index in STREAMS:
        mirror_stream(args.source / 'sound/slurtle.fsb', index, destination, args.check)
    print(f'{"Checked" if args.check else "Imported"} {len(STREAMS)} slurtle sound streams')


if __name__ == '__main__':
    main()
