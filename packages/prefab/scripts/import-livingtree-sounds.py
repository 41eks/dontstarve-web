#!/usr/bin/env python3
"""Mirror the sound streams of the livingtree.lua events from the original FEV and FSB banks (fsb-streams.py)."""
import argparse
from pathlib import Path
import runpy

SCRIPT = Path(__file__).resolve()
DESTINATION = SCRIPT.parents[3] / 'public/dst/data/sound'
SOURCE = Path('/data/copy/AssetArchive-Dev/data/DST/data/sound')
EVENTS = (
    'creatures/leif/livingtree_hit', 'creatures/leif/livingtree_die',
    'characters/woodie/beaver_chop_tree', 'wilson/use_axe_tree',
    'forest/treeCrumble', 'forest/treeFall',
)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=SOURCE)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    parse = runpy.run_path(str(SCRIPT.with_name('fev-events.py')))['parse']
    definitions = parse(args.source / 'dontstarve.fev')
    streams = sorted({
        (bank, index + 1) for event in EVENTS for _, files in definitions[event]
        for _, bank, index, _ in files
    })
    mirror_stream = runpy.run_path(str(SCRIPT.with_name('fsb-streams.py')))['mirror_stream']
    for bank, index in streams:
        mirror_stream(args.source / f'{bank}.fsb', index, DESTINATION, args.check)
    print(f'{"Checked" if args.check else "Imported"} {len(streams)} livingtree sound streams')


if __name__ == '__main__':
    main()
