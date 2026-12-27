// Which classes of the DST scripts define each method name: what tells that a receiver is an entity
// (lua-types/uses.mjs) or an instance of one component class (lua-bindings.mjs componentOf).
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** Owners of a method name that are not a class of a Lua file. */
const ENGINE = 'engine';
const FIELD = 'field';

const owners = new Map();

/**
 * Which classes of the Lua scripts define each method: name → Set of `file Class`, with ENGINE for a method called on
 * an engine object (`inst.Transform:SetPosition`), which no Lua file defines, and FIELD for a field of that name.
 * Undefined without the scripts.
 */
export function methodOwners(root) {
  if (root === undefined) {
    return undefined;
  }
  if (!owners.has(root)) {
    const found = new Map();
    const add = (method, owner) => {
      found.set(method, (found.get(method) ?? new Set()).add(owner));
    };
    const files = readdirSync(root, { recursive: true }).filter(file => file.endsWith('.lua'));
    for (const file of files) {
      const source = readFileSync(join(root, file), 'utf8');
      // `function X:M`, `X.M = function`, and any other `X.M = value`, which may put a function there too.
      for (const [, a, b, owner = a, method = b, init] of source.matchAll(
        /\bfunction\s+(\w+)[:.](\w+)\s*\(|\b(\w+)\.(\w+)\s*=(?!=)\s*(function\b)?/g,
      )) {
        add(method, a || init ? `${file} ${owner}` : FIELD);
      }
      for (const [, method] of source.matchAll(/\.(?:entity|[A-Z]\w*):(\w+)/g)) {
        add(method, ENGINE);
      }
    }
    owners.set(root, found);
  }
  return owners.get(root);
}

/** The one class that defines a method, as `{ file, name }`. */
export function onlyOwner(method, root) {
  const found = methodOwners(root)?.get(method);
  if (found?.size !== 1 || found.has(ENGINE) || found.has(FIELD)) {
    return undefined;
  }
  const [file, name] = [...found][0].split(' ');
  return { file, name };
}
