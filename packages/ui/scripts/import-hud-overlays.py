#!/usr/bin/env python3
"""Mirror the original playerhud.lua CreateOverlays art, or verify paths and bytes."""
import argparse
import shutil
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--source', type=Path, default=Path('/data/copy/AssetArchive-Dev/data/DST/data'))
parser.add_argument('--check', action='store_true')
args = parser.parse_args()
target = Path(__file__).resolve().parents[3] / 'public' / 'dst' / 'data'
# The sanity vignette (vig), the wetness drops (drops_vig), IceOver and HeatOver.
OVERLAYS = (
    'anim/vig.zip', 'anim/paddle_over.zip',
    'images/fx.xml', 'images/fx.tex', 'images/fx2.xml', 'images/fx2.tex',
)
for relative in OVERLAYS:
    source, output = args.source / relative, target / relative
    if args.check:
        if not output.is_file() or source.read_bytes() != output.read_bytes():
            raise SystemExit(f'Missing or changed HUD overlay: {relative}')
    else:
        output.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, output)
print(f'{"Checked" if args.check else "Imported"} {len(OVERLAYS)} original HUD overlay assets')
