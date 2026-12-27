// The schema of each prefab's own save data (save-data.mjs), as JSON Schema, and the TS and Python types generated
// from it. `pnpm save:schema` writes the three files; `--check` fails when one differs from what it would write.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { componentNames, recordedSaveData, savedPrefabData, staticSaveData } from './save-data.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const OUTPUTS = {
  schema: 'packages/prefab/src/generated/save-data.schema.json',
  ts: 'packages/prefab/src/generated/saveData.ts',
  python: 'scripts/saveconvert/dst_save_data.py',
};
const CLUSTER = 'public/saves/Cluster_65';
const SNAPSHOTS = 'tools/profile/snapshots';
const MAX_EXAMPLES = 5;

// A shape gathers the evidence of one value: the JSON types it was seen or written as, an object's properties with
// how many of its samples had each, an array's items, string examples and where the evidence came from.
const newShape = () => ({
  types: new Set(),
  properties: new Map(),
  objects: 0,
  examples: new Set(),
  sources: new Set(),
});

function addValue(shape, value, source) {
  shape.sources.add(source);
  if (value === null || value === undefined) {
    return;
  }
  // An empty Lua table is a list and a record alike: the readers of each language may read it as either.
  if (typeof value === 'object' && !Object.keys(value).length) {
    shape.types.add('array');
    shape.types.add('object');
    shape.objects++;
    return;
  }
  if (Array.isArray(value)) {
    shape.types.add('array');
    shape.items ??= newShape();
    value.forEach(item => addValue(shape.items, item, source));
    return;
  }
  if (typeof value === 'object') {
    addObject(shape, value, source);
    return;
  }
  const type = { number: 'number', string: 'string', boolean: 'boolean' }[typeof value];
  if (type) {
    shape.types.add(type);
  }
  if (typeof value === 'string' && shape.examples.size < MAX_EXAMPLES) {
    shape.examples.add(value);
  }
}

function addObject(shape, value, source) {
  shape.types.add('object');
  shape.objects++;
  for (const [key, item] of Object.entries(value)) {
    const property = shape.properties.get(key) ?? { shape: newShape(), present: 0, optional: false };
    shape.properties.set(key, property);
    property.present++;
    addValue(property.shape, item, source);
  }
}

/** A type of the type table (types.mjs) as evidence: only what a save can hold; an entity, a function or an unknown value adds nothing. */
function addLuaType(shape, type, source) {
  shape.sources.add(source);
  for (const atom of type.atoms) {
    if (['number', 'string'].includes(atom)) {
      shape.types.add(atom);
    } else if (['boolean', 'true', 'false'].includes(atom)) {
      shape.types.add('boolean');
    } else if (atom === '{}' && type.shape) {
      const { fields, optional = [], items } = type.shape;
      if (items) {
        shape.types.add('array');
        shape.items ??= newShape();
        addLuaType(shape.items, items, source);
      }
      if (Object.keys(fields ?? {}).length) {
        shape.types.add('object');
        for (const [key, field] of Object.entries(fields)) {
          const property = shape.properties.get(key) ?? { shape: newShape(), present: 0, optional: false };
          shape.properties.set(key, property);
          property.optional ||= optional.includes(key) || field.atoms.includes('nil');
          addLuaType(property.shape, field, source);
        }
      }
    }
  }
}

/** Each prefab's own data: prefab → { shape, lua: field → 'file:line' }. */
export function collectSaveData(sourceRoot, { cluster = join(root, CLUSTER), snapshots = join(root, SNAPSHOTS) } = {}) {
  const prefabs = new Map();
  const entry = prefab => {
    if (!prefabs.has(prefab)) {
      prefabs.set(prefab, { shape: newShape(), static: new Map(), samples: 0, lua: new Map() });
    }
    return prefabs.get(prefab);
  };
  const evidence = [
    ['runtime', recordedSaveData(readSnapshots(snapshots))],
    ['save', savedPrefabData(cluster, componentNames(sourceRoot))],
  ];
  /** The fields the samples of a prefab have. */
  const sampled = prefab =>
    new Set(evidence.flatMap(([, found]) => (found.get(prefab) ?? []).flatMap(record => Object.keys(record))));
  for (const file of prefabFiles(sourceRoot)) {
    const source = readFileSync(join(sourceRoot, file), 'utf8');
    if (!/\.On(?:Save|Load|PreLoad)\s*=/.test(source)) {
      continue;
    }
    for (const callback of staticSaveData(file, source, sourceRoot)) {
      // A callback the code does not tie to a prefab saves those of its file whose samples have a field it names.
      const prefabs =
        callback.prefabs ??
        callback.filePrefabs.filter(prefab => [...sampled(prefab)].some(name => callback.fields.has(name)));
      for (const prefab of prefabs) {
        const own = entry(prefab);
        for (const [name, field] of callback.fields) {
          const known = own.static.get(name) ?? { optional: false, written: false };
          own.static.set(name, known);
          if (callback.slot === 'OnSave') {
            known.optional ||= field.optional;
            known.written = true;
          }
          const property = own.shape.properties.get(name) ?? { shape: newShape(), present: 0, optional: false };
          own.shape.properties.set(name, property);
          addLuaType(property.shape, field.type, 'static');
          if (!own.lua.has(name)) {
            own.lua.set(name, `${file}:${field.line}`);
          }
        }
        if (callback.fields.size) {
          own.shape.types.add('object');
        }
      }
    }
  }
  for (const [source, found] of evidence) {
    for (const [prefab, records] of found) {
      for (const record of records) {
        const own = entry(prefab);
        own.samples++;
        addObject(own.shape, record, source);
      }
    }
  }
  for (const [prefab, own] of prefabs) {
    if (!own.shape.properties.size) {
      prefabs.delete(prefab);
      continue;
    }
    // Static evidence says whether a field may be left out; samples say whether one was.
    for (const [name, property] of own.shape.properties) {
      const fromCode = own.static.get(name);
      // A field only the loading code reads is one the save may lack.
      property.optional ||= fromCode ? fromCode.optional || !fromCode.written : !own.samples;
    }
  }
  return new Map([...prefabs].sort(([a], [b]) => a.localeCompare(b)));
}

function prefabFiles(sourceRoot) {
  const found = [];
  const visit = folder => {
    for (const entry of readdirSync(join(sourceRoot, folder), { withFileTypes: true })) {
      const path = `${folder}/${entry.name}`;
      if (entry.isDirectory()) {
        visit(path);
      } else if (entry.name.endsWith('.lua')) {
        found.push(path);
      }
    }
  };
  visit('prefabs');
  return found.sort();
}

function readSnapshots(folder) {
  return existsSync(folder)
    ? readdirSync(folder)
        .filter(name => name.endsWith('.json'))
        .sort()
        .map(name => JSON.parse(readFileSync(join(folder, name), 'utf8')))
    : [];
}

const pascal = id => id.replace(/(?:^|[_\-\s]+)([a-z0-9])/gi, (_, char) => char.toUpperCase()).replace(/\W/g, '');
export const saveTypeName = prefab => `${/^\d/.test(pascal(prefab)) ? '_' : ''}${pascal(prefab)}SaveData`;

/** A shape as JSON Schema. */
function schemaOf(shape) {
  const types = [...shape.types].sort();
  if (!types.length) {
    return {};
  }
  const schema = { type: types.length === 1 ? types[0] : types };
  if (shape.types.has('object')) {
    schema.properties = Object.fromEntries(
      [...shape.properties]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, { shape: inner }]) => [key, schemaOf(inner)]),
    );
    // A property some sampled object lacked may be left out, at any depth.
    const required = [...shape.properties]
      .filter(([, property]) => !property.optional && property.present >= shape.objects)
      .map(([key]) => key)
      .sort();
    if (required.length) {
      schema.required = required;
    }
  }
  if (shape.items) {
    schema.items = schemaOf(shape.items);
  }
  if (shape.examples.size) {
    schema.examples = [...shape.examples].sort();
  }
  return schema;
}

/** The JSON Schema document: one definition per prefab under `$defs`, keyed by prefab ID. */
export function saveSchema(prefabs, components) {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: 'dontstarve-web/prefab-save-data',
    description:
      "Each prefab's own save data: the fields inst.OnSave writes beside its components' records. Generated by pnpm save:schema; do not edit.",
    'x-dst-component-keys': [...components, 'add_component_if_missing'].sort(),
    $defs: Object.fromEntries(
      [...prefabs].map(([prefab, own]) => {
        const schema = { title: saveTypeName(prefab), ...schemaOf(own.shape), additionalProperties: false };
        for (const [name, property] of Object.entries(schema.properties ?? {})) {
          const known = own.shape.properties.get(name);
          property['x-dst-sources'] = [...known.shape.sources].sort();
          if (own.lua.has(name)) {
            property['x-dst-lua'] = own.lua.get(name);
          }
        }
        return [prefab, schema];
      }),
    ),
  };
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

function tsType(schema) {
  const types = [schema.type ?? []].flat();
  if (!types.length) {
    return 'unknown';
  }
  return types
    .map(type => {
      if (type === 'array') {
        const item = tsType(schema.items ?? {});
        return /[ |]/.test(item) ? `(${item})[]` : `${item}[]`;
      }
      if (type === 'object') {
        const required = new Set(schema.required ?? []);
        const fields = Object.entries(schema.properties ?? {}).map(
          ([key, inner]) =>
            `${IDENTIFIER.test(key) ? key : JSON.stringify(key)}${required.has(key) ? '' : '?'}: ${tsType(inner)}`,
        );
        return fields.length ? `{ ${fields.join('; ')} }` : 'Record<string, unknown>';
      }
      return type;
    })
    .join(' | ');
}

/** The TS module: an interface per prefab, and PrefabSaveData that maps each prefab ID to it. */
export function tsModule(schema) {
  const lines = [
    `// Generated by pnpm save:schema from ${OUTPUTS.schema}; do not edit.`,
    "// Each prefab's own save data: the fields inst.OnSave writes beside its components' records.",
    '',
  ];
  for (const [prefab, def] of Object.entries(schema.$defs)) {
    const required = new Set(def.required ?? []);
    lines.push(`/** ${prefab}. */`, `export interface ${def.title} {`);
    for (const [key, inner] of Object.entries(def.properties ?? {})) {
      const lua = inner['x-dst-lua'] ? ` ${inner['x-dst-lua']}.` : '';
      lines.push(`  /** ${inner['x-dst-sources'].join(', ')}.${lua} */`);
      if (key === 'scene') {
        // A save field's name is the Lua's; vault_statue's `scene` is a cutscene index, not the display's scene.
        lines.push('  // conventions-allow scene: a field name of the DST save data');
      }
      lines.push(
        `  ${IDENTIFIER.test(key) ? key : JSON.stringify(key)}${required.has(key) ? '' : '?'}: ${tsType(inner)};`,
      );
    }
    lines.push('}', '');
  }
  lines.push('/** The own save data of each prefab that has any. */', 'export interface PrefabSaveData {');
  for (const [prefab, def] of Object.entries(schema.$defs)) {
    lines.push(`  ${IDENTIFIER.test(prefab) ? prefab : JSON.stringify(prefab)}: ${def.title};`);
  }
  lines.push('}', '');
  return lines.join('\n');
}

/** The Python module: a TypedDict per prefab (and per nested object), PREFAB_SAVE_DATA and the component keys. */
export function pythonModule(schema) {
  const defs = [];
  const pyType = (inner, name) => {
    const types = [inner.type ?? []].flat();
    if (!types.length) {
      return 'JsonValue';
    }
    return types
      .map(type => {
        if (type === 'array') {
          return `list[${pyType(inner.items ?? {}, `${name}Item`)}]`;
        }
        if (type === 'object') {
          return Object.keys(inner.properties ?? {}).length ? typedDict(name, inner) : 'dict[str, JsonValue]';
        }
        return { number: 'Number', string: 'str', boolean: 'StrictBool' }[type];
      })
      .join(' | ');
  };
  const typedDict = (name, def) => {
    const required = new Set(def.required ?? []);
    const fields = Object.entries(def.properties ?? {}).map(([key, inner]) => {
      const type = pyType(inner, `${name}_${pascal(key)}`);
      return `    ${JSON.stringify(key)}: ${required.has(key) ? type : `NotRequired[${type}]`},`;
    });
    defs.push(`${name} = with_config(STRICT)(TypedDict(${JSON.stringify(name)}, {\n${fields.join('\n')}\n}))`);
    return name;
  };
  for (const def of Object.values(schema.$defs)) {
    typedDict(def.title, def);
  }
  return [
    `"""Generated by pnpm save:schema from ${OUTPUTS.schema}; do not edit.`,
    '',
    "Each prefab's own save data: the fields inst.OnSave writes beside its components' records.",
    '"""',
    '',
    'from pydantic import ConfigDict, FiniteFloat, JsonValue, StrictBool, StrictInt, with_config',
    'from typing_extensions import NotRequired, TypedDict',
    '',
    'Number = StrictInt | FiniteFloat',
    "STRICT = ConfigDict(extra='forbid', strict=True)",
    '',
    "# The keys of a saved record that are its components' records, or that EntityScript:GetPersistData adds.",
    `COMPONENT_KEYS = frozenset({\n${schema['x-dst-component-keys'].map(key => `    ${JSON.stringify(key)},`).join('\n')}\n})`,
    '',
    ...defs.flatMap(def => [def, '']),
    'PREFAB_SAVE_DATA = {',
    ...Object.entries(schema.$defs).map(([prefab, def]) => `    ${JSON.stringify(prefab)}: ${def.title},`),
    '}',
    '',
  ].join('\n');
}

function main() {
  const { values } = parseArgs({
    options: {
      check: { type: 'boolean', default: false },
      'source-root': { type: 'string', default: process.env.DST_LUA_ROOT },
    },
  });
  const sourceRoot = values['source-root'];
  if (!sourceRoot) {
    throw new Error('Pass --source-root <DST scripts directory> or set DST_LUA_ROOT');
  }
  const prefabs = collectSaveData(sourceRoot);
  const schema = saveSchema(prefabs, componentNames(sourceRoot));
  const outputs = {
    [OUTPUTS.schema]: JSON.stringify(schema, null, 2) + '\n',
    [OUTPUTS.ts]: tsModule(schema),
    [OUTPUTS.python]: pythonModule(schema),
  };
  let stale = 0;
  for (const [path, text] of Object.entries(outputs)) {
    const full = join(root, path);
    const current = existsSync(full) ? readFileSync(full, 'utf8') : undefined;
    if (values.check) {
      if (current !== text) {
        console.error(`${relative(root, full)} differs from what pnpm save:schema writes`);
        stale++;
      }
    } else if (current !== text) {
      writeFileSync(full, text);
    }
  }
  const fields = [...prefabs.values()].reduce((sum, own) => sum + own.shape.properties.size, 0);
  console.log(`${prefabs.size} prefabs, ${fields} fields${values.check ? (stale ? '' : ': up to date') : ''}`);
  if (stale) {
    process.exitCode = 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
