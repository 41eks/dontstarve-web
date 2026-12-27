#!/usr/bin/env python3
# /// script
# requires-python = ">=3.11"
# dependencies = ["pydantic==2.14.4", "typing-extensions>=4.14,<5"]
# ///
"""Check the prefabs' own save data in DST snapshots against dst_save_data.py, which pnpm save:schema generates.

A record's own data is what remains of its `data` without the components' records: the fields inst.OnSave wrote.
Reports each prefab that saves data without a schema, and each record that its schema rejects.
"""
import argparse
from pathlib import Path
import re
import runpy
import sys

from pydantic import TypeAdapter, ValidationError

SCRIPTS = Path(__file__).resolve().parent
LITERALS = runpy.run_path(str(SCRIPTS / 'dst-save-literal.py'))
SAVE_DATA = runpy.run_path(str(SCRIPTS / 'dst_save_data.py'))
COMPONENT_KEYS = SAVE_DATA['COMPONENT_KEYS']
ADAPTERS = {prefab: TypeAdapter(typed) for prefab, typed in SAVE_DATA['PREFAB_SAVE_DATA'].items()}


def snapshots(cluster):
    for shard in ('Master', 'Caves'):
        for path in sorted((cluster / shard / 'save' / 'session').glob('*/*')):
            if re.fullmatch(r'[0-9]{10}', path.name):
                yield path


def own_data(record):
    data = record.get('data') if isinstance(record, dict) else None
    if not isinstance(data, dict):
        return {}
    return {key: value for key, value in data.items() if key not in COMPONENT_KEYS}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cluster', type=Path, required=True)
    args = parser.parse_args()
    unknown = {}
    rejected = []
    checked = 0
    for path in snapshots(args.cluster):
        text = path.read_text(encoding='utf-8', errors='surrogateescape')
        prefabs = re.findall(r'tablefunctions\["ents_(\w+)_fn"\]', text)
        for prefab, records in LITERALS['snapshot_entities'](text, prefabs).items():
            for index, record in enumerate(records):
                own = own_data(record)
                if not own:
                    continue
                checked += 1
                adapter = ADAPTERS.get(prefab)
                if adapter is None:
                    unknown[prefab] = unknown.get(prefab, 0) + 1
                    continue
                try:
                    adapter.validate_python(own)
                except ValidationError as error:
                    rejected.append(f'{path.relative_to(args.cluster)} {prefab}[{index}]: {error.errors()[0]["loc"]} '
                                    f'{error.errors()[0]["msg"]}')
    for prefab, count in sorted(unknown.items()):
        print(f'no schema: {prefab} ({count} records)')
    for line in rejected:
        print(f'rejected: {line}')
    print(f'{checked} records with own data, {len(rejected)} rejected, {len(unknown)} prefabs without a schema')
    return 1 if rejected or unknown else 0


if __name__ == '__main__':
    sys.exit(main())
