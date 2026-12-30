#!/usr/bin/env python3
"""Compare packages/prefab/src/sound.ts with the FEV events it names, and write the event properties into it.

Each entry `'<project>/<event>'` takes from `<project>.fev` (fev-events.py --properties):
  volume         the event's volume (omitted at 1)
  pitchOctaves   the event's pitch in octaves (omitted at 0)
  fadeOut        the event's fade-out in seconds, which stop() fades over (omitted at 0)
  spawn          on the entry or the layer whose bank and streams are the sounddef's waveforms: the sounddef's spawn
                 time and maximum spawned sounds, when it spawns
  streams        check that the entry and each of its layers play one FEV playlist, a different one each: a game update
                 renumbers a bank's streams, and the FEV names them. FEV playlists no layer plays are listed and left
                 alone, since a sounddef may cover only a range of the event's parameter; add those that sound at 0
  playMode       when declared on a layer, check its mode and ordered streams against the FEV playlist

--check exits 1 when an entry differs; --write rewrites event parameters, then run prettier on sound.ts. Fix a
reported playlist difference in the sound declaration. Entries
whose event is missing from the FEV, or a spawning sounddef no layer matches, are reported and left alone.
"""
import argparse
import math
import re
import runpy
import sys
from pathlib import Path

SCRIPT = Path(__file__).resolve()
SOUND_TS = SCRIPT.parents[1] / 'src/sound.ts'
SOURCE = Path('/data/copy/AssetArchive-Dev/data/DST/data/sound')
FIELD = re.compile(r'^(\s*)(volume|pitchOctaves|fadeOut|spawn): [^\n]*,\n', re.M)


def entries(text):
    """The `sounds` table's top-level entries: path -> (start, end) of the value `{ ... }`."""
    body_start = text.index('const sounds = {')
    body_end = text.index('} as const;', body_start)
    found = {}
    for m in re.finditer(r"^  '([^']+)': \{", text[body_start:body_end], re.M):
        start = body_start + m.end() - 1
        depth = 0
        for i in range(start, body_end):
            depth += {'{': 1, '}': -1}.get(text[i], 0)
            if depth == 0:
                found[m[1]] = (start, i + 1)
                break
    return found


def layers(value):
    """The entry's own bank / streams, then each layer's, with each object's span inside `value`."""
    objects = []
    depth = 0
    starts = []
    for i, ch in enumerate(value):
        if ch == '{':
            starts.append(i)
            depth += 1
        elif ch == '}':
            depth -= 1
            start = starts.pop()
            if depth <= 1:
                objects.append((start, i + 1))
    result = []
    for start, end in sorted(objects):
        obj = value[start:end]
        own = obj if start == 0 else obj
        if start == 0:
            # The entry's own bank / streams, outside its nested objects.
            own = re.sub(r'\[\s*\{.*\}\s*\]', '[]', obj, flags=re.S)
        bank = re.search(r"bank: '([^']+)'", own)
        streams = re.search(r'streams: \[([^\]]*)\]', own)
        if bank and streams:
            result.append((start, end, bank[1], tuple(int(s) for s in streams[1].split(',') if s.strip())))
    return result


VALUE = r'[-0-9.e /*()]+?'


def number(value, key):
    """A numeric field, which may be a literal arithmetic expression such as `-1 / 6`."""
    m = re.search(rf'(?:^\s*|[{{,] ){key}: ({VALUE})(?=,|\s*\}}|\s*$)', value, re.M)
    if not m or not re.fullmatch(r'[-0-9.e /*()]+', m[1]):
        return None
    return float(eval(m[1], {'__builtins__': {}}))


def spawn_literal(spawn):
    return (f"spawn: {{ minSeconds: {spawn['min_ms'] / 1000:g}, maxSeconds: {spawn['max_ms'] / 1000:g}, "
            f"maxSpawned: {spawn['max_spawned']} }}")


def expected(path, events, props):
    project, event = path.split('/', 1)
    if project not in events:
        fev = SOURCE / f'{project}.fev'
        parse = runpy.run_path(str(SCRIPT.with_name('fev-events.py')))['parse']
        events[project] = parse(fev) if fev.is_file() else {}
        props[project] = parse(fev, event_properties=True) if fev.is_file() else {}
    if event not in props[project]:
        return None
    p = props[project][event]
    spawns = []
    for (definition, files), spawn in zip(events[project][event], p['spawn']):
        if spawn['min_ms'] or spawn['max_ms']:
            waveforms = {(bank, index + 1) for _, bank, index, _ in files}
            spawns.append((definition, waveforms, spawn))
    return {
        'volume': p['volume'],
        'pitchOctaves': p['pitch_octaves'],
        'fadeOut': p['fade_out_ms'] / 1000,
        'spawns': spawns,
        'playlists': [
            (mode, tuple((bank, index + 1) for _, bank, index, _ in files))
            for (_, files), mode in zip(events[project][event], p['play_modes'], strict=True)
        ],
    }


def playlist_differences(value, want):
    """Check layers whose FEV play mode has been ported, including the order of their streams."""
    for start, end, bank, streams in layers(value):
        obj = value[start:end] if start else re.sub(r'layers: \[.*\]', 'layers: []', value, flags=re.S)
        mode = re.search(r"playMode: '([^']+)'", obj)
        if mode and (mode[1], tuple((bank, stream) for stream in streams)) not in want['playlists']:
            yield f"{bank} streams {list(streams)} with playMode {mode[1]} do not match any ordered FEV playlist"


def stream_differences(value, want):
    """The layers that play no FEV playlist of the event, or one another layer plays, and the FEV playlists left over."""
    unplayed = [tuple(sorted(files)) for _, files in want['playlists']]
    unknown = []
    for _, _, bank, streams in layers(value):
        playlist = tuple(sorted((bank, stream) for stream in streams))
        if playlist in unplayed:
            unplayed.remove(playlist)
        else:
            unknown.append(f'{bank} streams {list(streams)} are not a FEV playlist of their own')
    return unknown, unplayed


def update(value, want):
    """The entry with the expected fields, and its differences."""
    diffs = []
    objs = layers(value)
    edits = []  # (start, end, replacement) inside value, applied from the end
    # Spawns: each spawning sounddef on the object whose waveforms are exactly its own.
    spawn_for = {}
    for definition, waveforms, spawn in want['spawns']:
        match = [i for i, (_, _, bank, streams) in enumerate(objs)
                 if {(bank, s) for s in streams} == waveforms]
        if not match:
            diffs.append(f'sounddef {definition} spawns {spawn} but no layer plays only its waveforms')
            continue
        for i in match:
            spawn_for[i] = spawn
    for i, (start, end, _, _) in enumerate(objs):
        obj = value[start:end]
        top = obj if i else re.sub(r'layers: \[.*\]', 'layers: []', obj, flags=re.S)
        current = re.search(r'spawn: \{[^}]*\}', top)
        literal = spawn_literal(spawn_for[i]) if i in spawn_for else None
        if (current[0] if current else None) != literal:
            diffs.append(f"{'entry' if i == 0 else f'layer {i}'} spawn {current[0] if current else None} -> {literal}")
            if i:
                body = re.sub(r',?\s*spawn: \{[^}]*\}', '', obj[:-1]).rstrip().rstrip(',')
                edits.append((start, end, body + (f', {literal} }}' if literal else ' }')))
    if any(start for start, _, _ in edits):
        for start, end, replacement in sorted(edits, reverse=True):
            value = value[:start] + replacement + value[end:]
    # The entry's own fields, placed after `loop`.
    own = {}
    for key, default in (('volume', 1.0), ('pitchOctaves', 0.0), ('fadeOut', 0.0)):
        have = number(re.sub(r'layers: \[.*\]', '', value, flags=re.S), key)
        target = want[key]
        if not math.isclose(have if have is not None else default, target, rel_tol=1e-6, abs_tol=1e-6):
            diffs.append(f'{key} {have} -> {target:.10g}')
        if have is not None or not math.isclose(target, default, abs_tol=1e-9):
            own[key] = repr(target) if key != 'fadeOut' else f'{target:g}'
    if 0 in spawn_for:
        own['spawn'] = spawn_literal(spawn_for[0])[len('spawn: '):]
    # Rebuild the entry's own fields: drop the old ones, then add the wanted after `loop: …`.
    head_end = value.find('layers:') if 'layers:' in value else len(value)
    head, tail = value[:head_end], value[head_end:]
    head = re.sub(rf',?\s*(volume|pitchOctaves|fadeOut): {VALUE}(?=,|\s*\}}|\s*$)', '', head, flags=re.M)
    head = re.sub(r',?\s*spawn: \{[^}]*\}', '', head)
    fields = ''.join(f', {key}: {literal}' for key, literal in own.items())
    head = re.sub(r'(loop: (?:true|false))', lambda m: m[1] + fields, head, count=1)
    return head + tail, diffs


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--write', action='store_true')
    args = parser.parse_args()
    text = SOUND_TS.read_text()
    events, props = {}, {}
    changed = []
    invalid_playlists = False
    out = text
    for path, (start, end) in sorted(entries(text).items(), key=lambda item: -item[1][0]):
        want = expected(path, events, props)
        if want is None:
            print(f'{path}: no FEV event; left alone')
            continue
        value = text[start:end]
        new, diffs = update(value, want)
        unmatched = [d for d in diffs if 'no layer plays' in d]
        for d in unmatched:
            print(f'{path}: {d}; left alone')
        diffs = [d for d in diffs if d not in unmatched]
        if diffs:
            out = out[:start] + new + out[end:]
        unknown, unplayed = stream_differences(value, want)
        if unplayed:
            print(f'{path}: no layer plays FEV playlists {unplayed}; left alone')
        playlist_diffs = [*unknown, *playlist_differences(value, want)]
        invalid_playlists |= bool(playlist_diffs)
        if diffs or playlist_diffs:
            changed.append((path, diffs + playlist_diffs))
    for path, diffs in sorted(changed):
        print(f'{path}: ' + '; '.join(diffs))
    print(f'{len(changed)} of {len(entries(text))} entries differ from their FEV events')
    if args.write:
        SOUND_TS.write_text(out)
    if invalid_playlists or (changed and not args.write):
        sys.exit(1)


if __name__ == '__main__':
    main()
