// What a prefab's own save data holds: the fields `inst.OnSave(inst, data)` writes beside the components' records,
// which `inst.OnLoad` and `inst.OnPreLoad` read back. Three kinds of evidence, each per prefab ID:
//   static   the writes and reads in the Lua of every prefab file, with the type table's types of their values;
//   runtime  the tables OnSave returned in the profiles' recordings (their `{ save: true }` steps);
//   save     the records of real DST snapshots, without the components' and the engine's keys.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import luaparse from 'luaparse';

import { entityFlow } from '../lua-extractor/entity-flow.mjs';
import { bindLua, variableOf } from '../lua-extractor/lua-bindings.mjs';
import { parseLuaSource, walkLua } from '../lua-extractor/lua-source.mjs';
import { typeChunk } from '../lua-extractor/node-types.mjs';
import { constructPrefabs } from '../lua-extractor/prefab-construction.mjs';
import { fileTypes } from './file-types.mjs';
import { typeOf, union } from './types.mjs';

/** The entity fields whose functions EntityScript calls with the save data. */
export const SAVE_SLOTS = ['OnSave', 'OnLoad', 'OnPreLoad'];

/** Keys of a saved record's data that are not the prefab's: EntityScript:GetPersistData adds them. */
const ENGINE_KEYS = new Set(['add_component_if_missing']);

/** The function a value of `inst.OnSave = value` is: written there, or the local function a name holds. */
function functionOf(value, functions) {
  return value?.type === 'FunctionDeclaration' ? value : functions.get(variableOf(value));
}

/** Whether `node` is `data.<name>` of the variable `data`, and the name. */
const fieldOf = (node, data) =>
  node?.type === 'MemberExpression' && node.indexer === '.' && variableOf(node.base) === data
    ? node.identifier.name
    : undefined;

/**
 * The save callbacks of a prefab file: `[{ slot, name, line, prefabs, filePrefabs, fields }]`, where `prefabs` are the
 * IDs whose entities get the callback (those of a file of one prefab; undefined when the file does not tell) and
 * `filePrefabs` all those the file makes, and `fields` map each `data.<name>` the callback
 * writes (OnSave) or reads (OnLoad, OnPreLoad) to `{ type, optional, line }`. A write under a condition, or of a value
 * that may be nil, is optional, as is every read.
 */
export function staticSaveData(file, source, sourceRoot) {
  const chunk = parseLuaSource(source).find(node => node.type === 'Chunk');
  typeChunk(chunk, file, source, sourceRoot);
  bindLua(chunk);
  const types = fileTypes(file, source, sourceRoot);
  const functions = new Map();
  walkLua(chunk, node => {
    if (node.type === 'FunctionDeclaration' && node.identifier?.type === 'Identifier' && node.isLocal) {
      functions.set(variableOf(node.identifier), node);
    }
    if (node.type === 'LocalStatement') {
      node.init.forEach((init, index) => {
        if (init?.type === 'FunctionDeclaration') {
          functions.set(variableOf(node.variables[index]), init);
        }
      });
    }
  });
  const assigned = [];
  walkLua(chunk, node => {
    if (node.type !== 'AssignmentStatement') {
      return;
    }
    node.variables.forEach((target, index) => {
      const fn = functionOf(node.init[index], functions);
      if (target.type === 'MemberExpression' && SAVE_SLOTS.includes(target.identifier.name) && fn) {
        assigned.push({ slot: target.identifier.name, fn, receiver: target.base });
      }
    });
  });
  const constructed = constructPrefabs(chunk, sourceRoot);
  // A file of one prefab saves it, whichever function the callback is in.
  const only = constructed.size === 1 ? [...constructed.keys()] : undefined;
  if (!assigned.length) {
    return [];
  }
  const flow = entityFlow(chunk, { slots: new Set(SAVE_SLOTS), luaRoot: sourceRoot, prefabs: constructed });
  const seen = new Map();
  for (const { slot, fn, receiver } of assigned) {
    const key = `${slot}\0${fn.range}`;
    const prefabs = flow.prefabsOf(variableOf(fn.parameters[0])) ?? flow.prefabsOf(variableOf(receiver)) ?? only;
    if (seen.has(key)) {
      const known = seen.get(key);
      known.prefabs = known.prefabs && prefabs ? [...new Set([...known.prefabs, ...prefabs])] : undefined;
      continue;
    }
    seen.set(key, { slot, fn, prefabs });
  }
  return [...seen.values()].map(({ slot, fn, prefabs }) => ({
    slot,
    filePrefabs: [...constructed.keys()],
    name: luaName(fn, source),
    line: fn.loc.start.line,
    prefabs,
    fields: callbackFields(slot, fn, types),
  }));
}

const luaName = (fn, source) =>
  fn.identifier ? source.slice(...fn.identifier.range) : `function@${fn.loc.start.line}`;

function callbackFields(slot, fn, types) {
  const data = variableOf(fn.parameters[1]);
  const fields = new Map();
  if (data === undefined) {
    return fields;
  }
  const add = (name, type, optional, line) => {
    const known = fields.get(name);
    fields.set(name, {
      type: known ? union(known.type, type) : type,
      optional: (known?.optional ?? false) || optional,
      line: known?.line ?? line,
    });
  };
  /** Statements under a condition or loop of the callback write optionally; one in a nested function does not count. */
  const visit = (node, conditional) => {
    if (!node || typeof node !== 'object') {
      return;
    }
    if (Array.isArray(node)) {
      node.forEach(child => visit(child, conditional));
      return;
    }
    if (node.type === 'FunctionDeclaration' && node !== fn) {
      return;
    }
    if (slot === 'OnSave' && node.type === 'AssignmentStatement') {
      node.variables.forEach((target, index) => {
        const name = fieldOf(target, data);
        const value = node.init[index];
        if (name && value) {
          const type = types.typeOf(value) ?? typeOf('unknown');
          add(name, type, conditional || type.atoms.includes('nil'), node.loc.start.line);
        }
      });
    }
    if (slot !== 'OnSave' && node.type === 'MemberExpression') {
      const name = fieldOf(node, data);
      if (name) {
        add(name, types.typeOf(node) ?? typeOf('unknown'), true, node.loc.start.line);
      }
    }
    const inner =
      conditional ||
      [
        'IfClause',
        'ElseifClause',
        'ElseClause',
        'WhileStatement',
        'RepeatStatement',
        'ForNumericStatement',
        'ForGenericStatement',
      ].includes(node.type);
    for (const [key, child] of Object.entries(node)) {
      if (key !== 'loc' && key !== 'range' && key !== 'scope' && child && typeof child === 'object') {
        visit(child, inner);
      }
    }
  };
  visit(fn.body, false);
  return fields;
}

/** The JS value of a Lua literal: a table with keys 1..n is an array; anything else than a literal is undefined. */
function literalValue(node) {
  switch (node?.type) {
    case 'NumericLiteral':
    case 'BooleanLiteral':
      return node.value;
    case 'StringLiteral':
      return luaString(node);
    case 'NilLiteral':
      return null;
    case 'UnaryExpression':
      return node.operator === '-' && node.argument.type === 'NumericLiteral' ? -node.argument.value : undefined;
    case 'TableConstructorExpression': {
      const entries = [];
      let next = 1;
      for (const field of node.fields) {
        const key =
          field.type === 'TableValue'
            ? next++
            : field.type === 'TableKeyString'
              ? field.key.name
              : literalValue(field.key);
        entries.push([key, literalValue(field.value)]);
      }
      const isList = entries.length > 0 && entries.every(([key], index) => key === index + 1);
      return isList ? entries.map(([, value]) => value) : Object.fromEntries(entries.map(([k, v]) => [String(k), v]));
    }
    default:
      return undefined;
  }
}

const ESCAPES = { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', f: '\f', v: '\v' };
/** A Lua string literal of a file read byte by byte (latin1): its escapes decoded, its bytes read as UTF-8. */
function luaString(node) {
  const body = node.raw
    .slice(1, -1)
    .replace(/\\(\d{1,3}|.)/gs, (_, escape) =>
      /^\d/.test(escape) ? String.fromCharCode(Number(escape)) : (ESCAPES[escape] ?? escape),
    );
  return Buffer.from(body, 'latin1').toString('utf8');
}

/**
 * The data of the records of each prefab in the DST snapshot files under `cluster`: prefab ID → [data], with the
 * keys of the components the save names (`components`) and those the engine adds left out. The snapshots are read as
 * literals, never run, as scripts/saveconvert/dst-save-literal.py reads them.
 */
export function savedPrefabData(cluster, components) {
  const found = new Map();
  for (const path of snapshotFiles(cluster)) {
    const text = readFileSync(path, 'latin1');
    for (const match of text.matchAll(/tablefunctions\["ents_(\w+)_fn"\]\s*=\s*function\(\)\s*return\s+/g)) {
      const prefab = match[1];
      const end = text.indexOf('\nend\n', match.index);
      const records = literalValue(
        luaparse.parse(`return ${text.slice(match.index + match[0].length, end)}`, {
          luaVersion: '5.1',
          encodingMode: 'pseudo-latin1',
        }).body[0].arguments[0],
      );
      const list = found.get(prefab) ?? [];
      found.set(prefab, list);
      for (const record of Array.isArray(records) ? records : []) {
        const own = Object.entries(record?.data ?? {}).filter(([key]) => !components.has(key) && !ENGINE_KEYS.has(key));
        if (own.length) {
          list.push(Object.fromEntries(own));
        }
      }
    }
  }
  return found;
}

/** The world snapshots of a cluster: numbered files in each shard's session folders. */
function snapshotFiles(cluster) {
  const files = [];
  for (const shard of ['Master', 'Caves']) {
    const sessions = join(cluster, shard, 'save', 'session');
    if (!existsSync(sessions)) {
      continue;
    }
    for (const session of readdirSync(sessions)) {
      for (const name of readdirSync(join(sessions, session))) {
        if (/^\d{10}$/.test(name)) {
          files.push(join(sessions, session, name));
        }
      }
    }
  }
  return files.sort();
}

/** The component names of the DST scripts: a saved record keys a component's data by them. */
export function componentNames(sourceRoot) {
  return new Set(
    readdirSync(join(sourceRoot, 'components'))
      .filter(name => name.endsWith('.lua'))
      .map(name => basename(name, '.lua')),
  );
}

/** The tables the profiles' recorded OnSave calls returned: prefab ID → [data]. */
export function recordedSaveData(snapshots) {
  const found = new Map();
  for (const { prefab, recordings } of snapshots) {
    for (const { operations } of recordings ?? []) {
      for (const operation of operations ?? []) {
        if (operation.kind === 'return' && operation.name === 'OnSave' && operation.target === 'inst') {
          const data = operation.args?.[0];
          if (data && typeof data === 'object') {
            const list = found.get(prefab) ?? [];
            found.set(prefab, list);
            list.push(data);
          }
        }
      }
    }
  }
  return found;
}
