#!/usr/bin/env python3
"""List the building skins whose build has every symbol of the base build, in src/wholeSkins.json.

Such a skin is drawn without the base build. Skins that replace only some symbols, keep base symbols or draw extra
animation banks, and skins whose build lacks a base symbol, are not listed: they also need the base build.
--check compares the committed file with the mirrored archives.
"""

import argparse
import json
from pathlib import Path
import struct
import sys
import zipfile

PACKAGE = Path(__file__).resolve().parent.parent
ANIM = PACKAGE.parent.parent / "public/dst/data/anim"
OUTPUT = PACKAGE / "src/wholeSkins.json"


def build_symbols(archive):
    with zipfile.ZipFile(ANIM / archive) as bundle:
        data = bundle.read("build.bin")
    if data[:4] != b"BILD":
        raise SystemExit(f"{archive}: not a build")
    symbol_count, name_length = struct.unpack_from("<I4xI", data, 8)
    offset = 20 + name_length
    (material_count,) = struct.unpack_from("<I", data, offset)
    offset += 4
    for _ in range(material_count):
        (length,) = struct.unpack_from("<I", data, offset)
        offset += 4 + length
    symbols = set()
    for _ in range(symbol_count):
        symbol, frame_count = struct.unpack_from("<II", data, offset)
        offset += 8 + 32 * frame_count
        symbols.add(symbol)
    return symbols


def whole_skins():
    result = {}
    buildings = json.loads((PACKAGE / "src/definitions.json").read_text())["animatedBuildings"]
    for prefab, entry in buildings.items():
        skins = entry.get("skinArchives", {})
        if not skins or any(entry.get(key) for key in ("skinSymbols", "baseSymbols", "skinAnimationBanks")):
            continue
        base = build_symbols(entry.get("buildArchive", entry["archive"]))
        whole = [skin for skin, archive in skins.items() if base <= build_symbols(archive)]
        if whole:
            result[prefab] = whole
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    text = json.dumps(whole_skins(), indent=2) + "\n"
    if args.check:
        if not OUTPUT.is_file() or OUTPUT.read_text() != text:
            print(f"{OUTPUT} is out of date", file=sys.stderr)
            raise SystemExit(1)
        print("Checked the whole skins")
        return
    OUTPUT.write_text(text)


if __name__ == "__main__":
    main()
