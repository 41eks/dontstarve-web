// The globals the DST scripts define at top level, and what calling one returns: a class's instance, or the return
// type of a global function, read from the type table of the module that defines it.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { indexDeclarations } from './declarations.mjs';

const definitionIndex = new Map();
/**
 * Each global defined at top level in the scripts under `sourceRoot`: `function Name(` or `Name =` at the start of a
 * line, as behaviourtree.lua defines BehaviourNode and strings.lua STRINGS. Name → { module, kind }, with kind
 * `class` for `Name = Class(`, `function` or `value`. A name more than one module defines is left out, and so are
 * prefab and stategraph files, which are not modules.
 */
function globalDefinitions(sourceRoot) {
  if (!definitionIndex.has(sourceRoot)) {
    const found = new Map();
    for (const file of readdirSync(sourceRoot, { recursive: true })) {
      const path = file.split('\\').join('/');
      if (!path.endsWith('.lua') || /^(prefabs|stategraphs)\//.test(path)) {
        continue;
      }
      const module = path.slice(0, -'.lua'.length);
      const text = readFileSync(join(sourceRoot, file), 'utf8');
      for (const match of text.matchAll(
        /^(?:function\s+([A-Za-z_]\w*)\s*\(|([A-Za-z_]\w*)\s*=[^=](\s*Class\s*\()?)/gm,
      )) {
        const name = match[1] ?? match[2];
        const kind = match[1] ? 'function' : match[3] ? 'class' : 'value';
        const known = found.get(name);
        found.set(name, known === undefined || known?.module === module ? { module, kind } : null);
      }
    }
    definitionIndex.set(sourceRoot, new Map([...found].filter(([, definition]) => definition)));
  }
  return definitionIndex.get(sourceRoot);
}

/** The module that defines each global (see globalDefinitions). */
export function globalModules(sourceRoot) {
  return new Map([...globalDefinitions(sourceRoot)].map(([name, { module }]) => [name, module]));
}

const results = new Map();
const pending = new Set();
/**
 * The type text of what calling the global `name` returns first: `class:<Name>` for a class (`Vector3` for vector3's),
 * or the first return type of a global function from its module's type table (`merge` is table.mjs mergeTables).
 * Undefined when nothing defines it, or while that module's own table is being solved.
 */
export function globalResult(sourceRoot, name, merge) {
  const definition = globalDefinitions(sourceRoot).get(name);
  if (definition?.kind === 'class') {
    return name === 'Vector3' ? 'Vector3' : `class:${name}`;
  }
  if (definition?.kind !== 'function') {
    return undefined;
  }
  const { module } = definition;
  const key = join(sourceRoot, module);
  if (!results.has(key)) {
    if (pending.has(key)) {
      return undefined;
    }
    pending.add(key);
    try {
      const file = `${module}.lua`;
      const functions = indexDeclarations(file, readFileSync(join(sourceRoot, file), 'utf8'), { sourceRoot }).functions;
      const topLevel = merge(functions, [], { sourceRoot, componentDepth: 0 }).filter(fn => !fn.parentId && !fn.owner);
      results.set(key, new Map(topLevel.map(fn => [fn.name, fn])));
    } finally {
      pending.delete(key);
    }
  }
  const fn = results.get(key).get(name);
  const [first] = fn?.returns ?? [];
  return first && first !== 'unknown' ? first : undefined;
}
