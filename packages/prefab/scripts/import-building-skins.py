#!/usr/bin/env python3
"""Mirror DST prefab archives, skin build archives and their companion atlas packages.

--check compares every mirrored file byte for byte. The clips a prefab's Lua plays are checked against the mirrored
bank by `pnpm extract:lua --prefab <id> --check`, which generates the schema's clip table from the bank's anim.bin.
"""

import argparse
import json
from pathlib import Path
import sys
import zipfile

SKINNED_PREFABS = ["campfire", "cookpot", "firepit", "pighouse", "researchlab", "researchlab2", "researchlab3", "researchlab4", "sculptingtable", "winterometer", "lightning_rod", "birdcage", "moondial", "bookstation", "dragonflyfurnace", "wood_chair", "wood_table_round", "wood_table_square", "stone_table_round", "stone_table_square", "stagehand", "sewing_mannequin", "rabbithouse", "boat", "chester", "hutch", "magician_chest", "resurrectionstatue", "tent", "siestahut", "saltbox", "icebox", "hambat", "firesuppressor", "winona_spotlight", "winona_battery_low"]
# Buildings whose base Asset("ANIM", ...) archives this script mirrors from data/anim, by prefab.
BASE_ARCHIVES = {
    # resurrectionstatue.lua Asset("ANIM", "anim/wilsonstatue.zip"): bank and build in one archive.
    "resurrectionstatue": ["anim/wilsonstatue.zip"],
    "magician_chest": ["anim/magician_chest.zip"],
    "stagehand": ["anim/stagehand.zip"],
    # sewing_mannequin.lua Asset("ANIM", "anim/sewing_mannequin.zip"): bank and build in one archive.
    "sewing_mannequin": ["anim/sewing_mannequin.zip"],
    # rabbithouse.lua Asset("ANIM", "anim/rabbit_house.zip"): bank and build in one archive.
    "rabbithouse": ["anim/rabbit_house.zip"],
    # furniture_chairs.lua AddChair("wood_chair", "wood_chair", "wood_chair_chair", ...): the build, then the bank.
    "wood_chair": ["anim/wood_chair_chair.zip", "anim/wood_chair.zip"],
    # furniture_tables.lua AddTable: the four builds share the wood_table bank.
    "wood_table_round": ["anim/wood_table.zip", "anim/wood_table_round.zip"],
    "wood_table_square": ["anim/wood_table.zip", "anim/wood_table_square.zip"],
    "stone_table_round": ["anim/wood_table.zip", "anim/stone_table_round.zip"],
    "stone_table_square": ["anim/wood_table.zip", "anim/stone_table_square.zip"],
    # boat.lua wood_assets Asset("ANIM", "anim/boat_test.zip"): the boat_01 bank and the boat_test build.
    "boat": ["anim/boat_test.zip"],
    # tent.lua tent_assets Asset("ANIM", "anim/tent.zip"): bank and build in one archive.
    "tent": ["anim/tent.zip"],
    # saltbox.lua Asset("ANIM", "anim/saltbox.zip"): bank and build in one archive.
    "saltbox": ["anim/saltbox.zip"],
    # icebox.lua Asset("ANIM", "anim/ice_box.zip"): bank and build in one archive.
    "icebox": ["anim/ice_box.zip"],
    # tent.lua siestahut_assets Asset("ANIM", "anim/siesta_canopy.zip"): bank and build in one archive.
    "siestahut": ["anim/siesta_canopy.zip"],
    # firesuppressor.lua Asset("ANIM", "anim/firefighter.zip"): bank and build in one archive.
    "firesuppressor": ["anim/firefighter.zip"],
    # winona_spotlight.lua Asset("ANIM", "anim/winona_spotlight.zip"): bank and build of the base, the head and the item.
    "winona_spotlight": ["anim/winona_spotlight.zip"],
    # winona_battery_low.lua Asset("ANIM", "anim/winona_battery_low.zip"): bank and build in one archive.
    "winona_battery_low": ["anim/winona_battery_low.zip"],
}
# What a skin's fx_prefab draws with, by the skinned prefab.
SKIN_FX_ARCHIVES = {
    # carnival_sparkle_bush.lua, which siestahut_init_fn spawns for siestahut_cawnival.
    "siestahut": ["anim/carnival_sparkle_bush.zip"],
    # icebox_coffin_bat_fx.lua, which icebox_init_fn spawns for icebox_coffin. The other skins' FX draw with ice_box.zip.
    "icebox": ["anim/bat_tree_fx.zip"],
}

# What else a prefab draws with. chester.lua's bank, builds, breath FX and container widgets, plus chesterlight.lua and fx.lua.
EXTRA_ARCHIVES = {
    # firesuppressor.lua's fuel meter, warning light and range, and waterprojectiles.lua's snowball.
    "firesuppressor": [
        "anim/firefighter_meter.zip", "anim/firefighter_glow.zip", "anim/firefighter_placement.zip",
        "anim/firefighter_projectile.zip",
    ],
    # winona_spotlight.lua's two range rings.
    "winona_spotlight": ["anim/winona_spotlight_placement.zip", "anim/winona_battery_placement.zip"],
    # winona_battery_low.lua's range ring, and winona_battery_sparks.lua, which the wire of what it powers throws.
    "winona_battery_low": ["anim/winona_battery_placement.zip", "anim/sparks.zip"],
    "hutch": [
        "anim/hutch.zip", "anim/hutch_build.zip", "anim/hutch_musicbox_build.zip",
        "anim/hutch_pufferfish_build.zip", "anim/hutch_lightfx_base.zip",
        "anim/lavae_move_fx.zip", "anim/ui_chest_3x3.zip", "anim/die.zip", "anim/impact.zip",
    ],
    "chester": [
        "anim/chester.zip", "anim/chester_build.zip", "anim/chester_snow_build.zip",
        "anim/chester_shadow_build.zip", "anim/tophat_fx.zip", "anim/shadow_breath.zip",
        "anim/ui_portal_shadow_3x4.zip", "anim/ui_chest_3x3.zip", "anim/cave_exit_lightsource.zip",
        "anim/die.zip", "fx/frostbreath.tex",
    ],
}


def skinned_entry(definitions, prefab):
    """The definitions.json row that lists the prefab's skins."""
    return next(definitions[section][prefab] for section in ("creatures", "equipment", "animatedBuildings")
                if prefab in definitions[section])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--source", type=Path,
        default=Path("/data/copy/AssetArchive-Dev/data/DST/data"),
    )
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--prefab", choices=SKINNED_PREFABS)
    parser.add_argument("--base-only", action="store_true", help="mirror base art before generating the skin catalog")
    args = parser.parse_args()
    package = Path(__file__).resolve().parent.parent
    destination = package.parent.parent / "public/dst/data"
    definitions = json.loads((package / "src/definitions.json").read_text())
    archives = sorted({
        f"anim/{archive}"
        for prefab in (SKINNED_PREFABS if args.prefab is None else [args.prefab])
        if not args.base_only
        for archive in skinned_entry(definitions, prefab)["skinArchives"].values()
    })
    files = {}
    with zipfile.ZipFile(args.source / "databundles/anim_dynamic.zip") as bundle:
        for archive in archives:
            files[archive] = bundle.read(archive)
            atlas = str(Path(archive).with_suffix(".dyn"))
            files[atlas] = (args.source / atlas).read_bytes()
    for prefab, paths in BASE_ARCHIVES.items():
        if args.prefab is not None and prefab != args.prefab:
            continue
        if not args.base_only:
            entry = definitions["animatedBuildings"][prefab]
            declared = {f"anim/{entry['archive']}", f"anim/{entry.get('buildArchive', entry['archive'])}"}
            if declared != set(paths):
                raise SystemExit(f"{prefab}: definitions.json declares {sorted(declared)}, not {sorted(paths)}")
        for path in paths:
            files[path] = (args.source / path).read_bytes()

    for prefab, paths in [*EXTRA_ARCHIVES.items(), *SKIN_FX_ARCHIVES.items()]:
        if args.prefab is None or args.prefab == prefab:
            for path in paths:
                files[path] = (args.source / path).read_bytes()

    if args.check:
        stale = [path for path, data in files.items()
                 if not (destination / path).is_file() or (destination / path).read_bytes() != data]
        problems = [f"{path} differs from the source" for path in stale]
        if problems:
            print("\n".join(problems), file=sys.stderr)
            raise SystemExit(1)
        print(f"Checked {len(files)} prefab archives and atlas packages")
        return
    for path, data in files.items():
        target = destination / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
    print(f"Imported {len(files)} prefab archives and atlas packages into {destination}")


if __name__ == "__main__":
    main()
