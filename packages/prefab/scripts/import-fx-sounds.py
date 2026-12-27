#!/usr/bin/env python3
"""Mirror the sounds fx.lua effects play, and add their sound.ts entries.

prefabs/fx.lua MakeFx plays an entry's `sound` and `sound2` (scripts/fx.lua). Each such event that sound.ts lacks is read
from its project's FEV (fev-events.py): its sound definitions become the entry and its layers, and fsb-streams.py
mirrors their waveforms to public/dst/data/sound/<bank>.fsb-<index>.<ogg|wav>. An event is left out, and listed, when
FEV lacks it, when a definition takes
waveforms from more than one bank, when its play mode has not been verified (fev-events.py PLAY_MODES) or when it loops
(`_LP`), which an unnamed MakeFx sound would never stop.

Then run `python3 packages/prefab/scripts/sound-events.py --write` for the event volume, pitch, fade-out and spawn,
and prettier on sound.ts. --check verifies the mirrored sound streams and that every importable event has an entry.
"""
import argparse
import re
import runpy
from pathlib import Path

SCRIPT = Path(__file__).resolve()
REPO = SCRIPT.parents[3]
SOURCE = Path('/data/copy/AssetArchive-Dev/data/DST/data/sound')
LUA = Path('/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts')
DESTINATION = REPO / 'public/dst/data/sound'
SOUND_TS = REPO / 'packages/prefab/src/sound.ts'
MARKER = '  // fx.lua sounds (import-fx-sounds.py).\n'


def fx_sounds(lua):
    """The `sound` and `sound2` events of scripts/fx.lua, in order."""
    text = (lua / 'fx.lua').read_text()
    return list(dict.fromkeys(re.findall(r'^\s+sound2?\s*=\s*"([^"]+)"', text, re.M)))


def ported(text):
    return set(re.findall(r"^  '([^']+)': \{", text, re.M))


def resolve(paths, source):
    """(path, layers) of each importable event, and (path, reason) of the others."""
    found, skipped = [], []
    json_events = runpy.run_path(str(SCRIPT.with_name('fev-events.py')))['json_events']
    # One parse of each project's FEV for all of its events.
    events = {}
    for project in dict.fromkeys(path.split('/', 1)[0] for path in paths):
        fev = source / f'{project}.fev'
        wanted = [path.split('/', 1)[1] for path in paths if path.split('/', 1)[0] == project]
        events[project] = json_events(fev, wanted, False) if fev.is_file() else {}
    for path in paths:
        project, event = path.split('/', 1)
        if event.lower().endswith('_lp'):
            skipped.append((path, 'it loops (_LP), which an unnamed MakeFx sound never stops'))
            continue
        looked = events[project].get(event)
        if not looked:
            skipped.append((path, f'{project}.fev has no such event'))
            continue
        layers = []
        for definition in looked['definitions']:
            banks = {waveform['bank'] for waveform in definition['waveforms']}
            if len(banks) != 1:
                layers = f'sound definition {definition["id"]} takes waveforms from {len(banks)} banks'
                break
            streams = [waveform['stream'] for waveform in definition['waveforms']]
            mode = definition['playMode']
            if len(streams) > 1 and mode not in ('randomNoRepeat', 'random'):
                layers = f'sound definition {definition["id"]} has the unverified play mode {mode}'
                break
            layers.append({'bank': banks.pop(), 'streams': streams, 'noRepeat': len(streams) > 1 and mode == 'randomNoRepeat'})
        if isinstance(layers, str) or not layers:
            skipped.append((path, layers or 'it has no sound definition'))
        else:
            found.append((path, layers))
    return found, skipped


def layer_fields(layer):
    fields = [f"bank: '{layer['bank']}'", f"streams: [{', '.join(map(str, layer['streams']))}]"]
    if layer['noRepeat']:
        fields.append("playMode: 'randomNoRepeat'")
    return fields


def entry(path, layers):
    first, *rest = layers
    fields = layer_fields(first) + ['loop: false']
    if rest:
        fields.append(f"layers: [{', '.join('{ ' + ', '.join(layer_fields(layer)) + ' }' for layer in rest)}]")
    return f"  '{path}': {{ {', '.join(fields)} }},\n"


def mirror(found, source, check):
    streams = sorted({(layer['bank'], index) for _, layers in found for layer in layers for index in layer['streams']})
    mirror_stream = runpy.run_path(str(SCRIPT.with_name('fsb-streams.py')))['mirror_stream']
    for bank, index in streams:
        mirror_stream(source / f'{bank}.fsb', index, DESTINATION, check)
    return len(streams)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--source', type=Path, default=SOURCE)
    parser.add_argument('--lua', type=Path, default=LUA)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    text = SOUND_TS.read_text()
    have = ported(text)
    wanted = fx_sounds(args.lua)
    # Entries this script added stay in its block; the others came from elsewhere.
    block = text.split(MARKER, 1)[1].split('} as const;', 1)[0] if MARKER in text else ''
    own = set(re.findall(r"^  '([^']+)': \{", block, re.M))
    found, skipped = resolve([path for path in wanted if path not in have or path in own], args.source)
    count = mirror(found, args.source, args.check)
    missing = [path for path, _ in found if path not in have]
    if args.check:
        if missing:
            raise SystemExit(f'sound.ts lacks {len(missing)} fx.lua sounds: {" ".join(missing)}; run import-fx-sounds.py')
    elif missing:
        added = ''.join(entry(path, layers) for path, layers in found if path in missing)
        end = text.index('} as const;', text.index('const sounds = {'))
        SOUND_TS.write_text(text[:end] + ('' if MARKER in text else MARKER) + added + text[end:])
    print(f'{"Checked" if args.check else "Imported"} {count} sound streams of {len(found)} fx.lua sounds; {len(missing)} entries '
          f'{"missing" if args.check else "added"}')
    for path, reason in skipped:
        print(f'  not imported: {path}: {reason}')


if __name__ == '__main__':
    main()
