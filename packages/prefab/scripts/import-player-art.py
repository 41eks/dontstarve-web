#!/usr/bin/env python3
"""Mirror player builds and seating animations, preserving source bytes."""

import argparse
from pathlib import Path
from zipfile import ZipFile


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path,
                        default=Path('/data/copy/AssetArchive-Dev/data/DST/data'))
    parser.add_argument('--check', action='store_true')
    parser.add_argument('--chairs', action='store_true',
                        help='mirror the three seating archives declared by player_common.lua')
    parser.add_argument('--wanda', action='store_true',
                        help='mirror the animation archives wanda.lua declares and the pocket watch portal one')
    args = parser.parse_args()
    destination = Path(__file__).resolve().parents[3] / 'public/dst/data'
    if args.chairs:
        # player_common.lua registers these three banks for SGwilson's seating states.
        archives = ('player_sit.zip', 'player_sit_nofaced.zip', 'player_sit_transition.zip')
        for archive in archives:
            relative = Path('anim') / archive
            mirror(destination, relative, (args.source / relative).read_bytes(), args.check)
        description = '3 player seating archives'
    elif args.wanda:
        # wanda.lua's assets, the pocket watches' own bank, whose cooldown clips a cast plays, and player_common.lua's
        # archives of the clips SGwilson plays for her: the portal, using a watch on foot and mounted, and the rebirth.
        archives = ('status_oldage', 'wanda_basics', 'wanda_mount_basics', 'wanda_attack', 'wanda_casting',
                    'wanda_casting2', 'wanda_mount_casting2', 'player_idles_wanda', 'player_pocketwatch_portal',
                    'pocketwatch', 'player_actions_useitem', 'player_actions_reversedeath', 'player_idles_lunacy', 'player_mount',
                    'player_mount_actions_useitem')
        for archive in archives:
            relative = Path('anim') / f'{archive}.zip'
            mirror(destination, relative, (args.source / relative).read_bytes(), args.check)
        description = f'{len(archives)} Wanda animation archives'
    else:
        # skinprefabs.lua wortox_none.skins; ZIP holds build.bin, DYN holds KTEX atlases.
        with ZipFile(args.source / 'databundles/anim_dynamic.zip') as bundle:
            for build in ('wortox', 'ghost_wortox_build'):
                for extension in ('zip', 'dyn'):
                    relative = Path(f'anim/dynamic/{build}.{extension}')
                    data = (bundle.read(str(relative)) if extension == 'zip'
                            else (args.source / relative).read_bytes())
                    mirror(destination, relative, data, args.check)
        description = '4 Wortox player art assets'
    print(f'{"Checked" if args.check else "Imported"} {description}')


def mirror(destination, relative, data, check):
    target = destination / relative
    if check:
        if not target.is_file() or target.read_bytes() != data:
            raise ValueError(f'Missing or different source asset: {relative}')
    else:
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)


if __name__ == '__main__':
    main()
