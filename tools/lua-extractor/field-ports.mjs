/** Which fields of an entity the Lua scripts read outside the prefab, and no TS code does yet. */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { tsSources } from './event-ports.mjs';

/** An entity by one of its usual names: `inst.displaynamefn`, `self.inst.OnBuiltFn(...)`, `target:GetActivateVerb(...)`. */
const READ = /\b(?:inst|target|item|ent|guy|doer|owner|obj|prod|v)[.:](\w+)\b(?!\s*=[^=])/g;
const SELF = /\bself[.:](\w+)\b(?!\s*=[^=])/g;
const FOLDERS = ['', 'components', 'stategraphs', 'brains', 'behaviours', 'widgets', 'screens'];

const readers = new Map();
/** Field name → the Lua files that read it. */
function luaReaders(root) {
  if (!readers.has(root)) {
    const found = new Map();
    for (const folder of FOLDERS) {
      for (const file of readdirSync(join(root, folder))) {
        if (!file.endsWith('.lua')) {
          continue;
        }
        const text = readFileSync(join(root, folder, file), 'utf8').replace(/--.*/g, '');
        const matches = [...text.matchAll(READ), ...(file === 'entityscript.lua' ? text.matchAll(SELF) : [])];
        for (const [, name] of matches) {
          found.set(name, (found.get(name) ?? new Set()).add(folder ? `${folder}/${file}` : file));
        }
      }
    }
    readers.set(root, found);
  }
  return readers.get(root);
}

const uses = new Map();
/**
 * How all Lua scripts below `root` read each field name: `method` when one calls it, `x:Name(...)`, which passes the
 * entity that holds it, and `other` when one reads it in another way than to test it, as `x.Name(...)` does.
 */
export function fieldUses(root) {
  if (!uses.has(root)) {
    const found = new Map();
    for (const folder of root ? [...FOLDERS, 'prefabs'] : []) {
      const directory = join(root, folder);
      for (const file of existsSync(directory) ? readdirSync(directory) : []) {
        if (file.endsWith('.lua')) {
          const text = readFileSync(join(directory, file), 'utf8').replace(/--.*/g, '');
          for (const [, separator, name] of text.matchAll(/([.:])([A-Za-z_]\w*)\b(?!\s*(?:=[^=]|[~=]=\s*nil\b))/g)) {
            const use = found.get(name) ?? {};
            use[separator === ':' ? 'method' : 'other'] = true;
            found.set(name, use);
          }
        }
      }
    }
    uses.set(root, found);
  }
  return uses.get(root);
}

let read;
/** A note for a field that other Lua files read and no TS code does, or undefined. `root` is the Lua scripts folder. */
export function unreadField(name, root) {
  const files = root ? [...(luaReaders(root).get(name) ?? [])] : [];
  if (!files.length) {
    return undefined;
  }
  read ??= new Set(
    [...tsSources()].flatMap(text => [...text.matchAll(/[.](\w+)\b(?!\s*=[^=>])/g)].map(([, field]) => field)),
  );
  const more = files.length > 3 ? ` and ${files.length - 3} more` : '';
  return read.has(name)
    ? undefined
    : `// API map: ${files.slice(0, 3).join(', ')}${more} read${files.length > 1 ? '' : 's'} inst.${name}. No TS code does yet.`;
}
