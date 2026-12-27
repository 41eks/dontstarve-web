#!/usr/bin/env python3
"""Import and byte-check Wortox soul-hop art and FEV-resolved, unlooped sounds."""
import argparse
from pathlib import Path
import runpy


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=Path('/data/copy/AssetArchive-Dev/data/DST/data'))
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    destination = Path(__file__).resolve().parents[3] / 'public/dst/data'
    source_art = args.source / 'anim/wortox_portal.zip'
    target_art = destination / 'anim/wortox_portal.zip'
    if args.check:
        if target_art.read_bytes() != source_art.read_bytes():
            raise ValueError('Different wortox_portal.zip')
    else:
        target_art.write_bytes(source_art.read_bytes())
    parse = runpy.run_path(str(Path(__file__).with_name('fev-events.py')))['parse']
    events = parse(args.source / 'sound/dontstarve.fev')
    # SGwilson portal_jumpin / portal_jumpout; each file_index converts from zero-based FEV to one-based CLI.
    event_paths = ['creatures/together/toad_stool/infection_post', 'characters/wortox/soul/spawn',
                   'characters/wortox/soul/hop_out', 'movement/bodyfall_dirt']
    streams = {(bank, index + 1) for event in event_paths for _, files in events[event]
               for _, bank, index, _ in files}
    mirror_stream = runpy.run_path(str(Path(__file__).with_name('fsb-streams.py')))['mirror_stream']
    for bank, index in sorted(streams):
        mirror_stream(args.source / f'sound/{bank}.fsb', index, destination / 'sound', args.check)
    print(f'{"Checked" if args.check else "Imported"} wortox_portal.zip and {len(streams)} FEV-resolved sound streams')


if __name__ == '__main__':
    main()
