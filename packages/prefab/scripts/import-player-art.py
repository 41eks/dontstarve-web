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
    parser.add_argument('--woodie', action='store_true',
                        help='mirror the animation archives woodie.lua declares for Woodie and his three were forms')
    parser.add_argument('--idles', action='store_true',
                        help='mirror the freezing idle clips SGwilson plays for every player')
    parser.add_argument('--groggy', action='store_true',
                        help='mirror the groggy, yawn and knocked out clips SGwilson plays for every player')
    parser.add_argument('--electric', action='store_true',
                        help='mirror the electric buff and electric hit effects of electric_charged_fx.lua and sparks.lua')
    args = parser.parse_args()
    destination = Path(__file__).resolve().parents[3] / 'public/dst/data'
    if args.chairs:
        # player_common.lua registers these three banks for SGwilson's seating states.
        archives = ('player_sit.zip', 'player_sit_nofaced.zip', 'player_sit_transition.zip')
        for archive in archives:
            relative = Path('anim') / archive
            mirror(destination, relative, (args.source / relative).read_bytes(), args.check)
        description = '3 player seating archives'
    elif args.idles:
        relative = Path('anim/player_idles_shiver.zip')
        mirror(destination, relative, (args.source / relative).read_bytes(), args.check)
        description = 'the player_idles_shiver archive'
    elif args.groggy:
        archives = ('player_idles_groggy.zip', 'player_groggy.zip', 'player_knockedout.zip')
        for archive in archives:
            relative = Path('anim') / archive
            mirror(destination, relative, (args.source / relative).read_bytes(), args.check)
        description = '3 player grogginess archives'
    elif args.electric:
        archives = ('elec_charged_fx.zip', 'elec_hit_fx.zip', 'elec_immune_fx.zip')
        for archive in archives:
            relative = Path('anim') / archive
            mirror(destination, relative, (args.source / relative).read_bytes(), args.check)
        description = '3 electric effect archives'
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
    elif args.woodie:
        # woodie.lua's assets and the *_basic banks it leaves to global.lua. The builds and skins come with the port.
        kinds = {
            'werebeaver': ('basic', 'groggy', 'dance', 'boat_jump', 'boat_plank', 'boat_sink', 'abyss_fall'),
            'weremoose': ('basic', 'attacks', 'transform', 'groggy', 'dance', 'boat_jump', 'boat_plank', 'boat_sink',
                          'abyss_fall'),
            'weregoose': ('basic', 'groggy', 'dance', 'boat_jump', 'boat_plank', 'boat_sink'),
        }
        archives = [f'{form}_{kind}' for form, names in kinds.items() for kind in names]
        archives += [f'player_{action}_{form}' for action in ('revive_to', 'amulet_resurrect', 'rebirth') for form in kinds]
        archives += ['player_woodie', 'player_idles_woodie', 'player_actions_woodcarving', 'player_mount_woodcarving']
        # The rider's clips, for the fall_off a transformation starts with.
        archives += ['player_mount', 'player_mount_actions']
        for archive in archives:
            relative = Path('anim') / f'{archive}.zip'
            mirror(destination, relative, (args.source / relative).read_bytes(), args.check)
        description = f'{len(archives)} Woodie animation archives'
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
