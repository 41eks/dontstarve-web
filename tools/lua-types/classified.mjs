// The net variables of the classified entities (prefabs/*_classified.lua) that a replica reads on a client:
// `self.classified.heavylifting:value()` is the value of inventory_classified's `inst.heavylifting = net_bool(...)`.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { NETVAR_VALUES } from './builtins.mjs';

const byRoot = new Map();

/**
 * Name → constructor of each net variable a classified prefab sets on its own entity, `inst.<name> = net_<kind>(`. A
 * name two of them set with different constructors has none.
 */
export function classifiedNetvars(sourceRoot) {
  if (!byRoot.has(sourceRoot)) {
    const found = new Map();
    const dir = join(sourceRoot, 'prefabs');
    const files = existsSync(dir) ? readdirSync(dir) : [];
    for (const file of files.filter(name => /classified\w*\.lua$/.test(name))) {
      for (const [, name, constructor] of readFileSync(join(dir, file), 'utf8').matchAll(
        /^\s*inst\.(\w+)\s*=\s*(net_\w+)\s*\(/gm,
      )) {
        const known = found.get(name);
        found.set(name, known === undefined || known === constructor ? constructor : null);
      }
    }
    byRoot.set(sourceRoot, new Map([...found].filter(([, constructor]) => NETVAR_VALUES.has(constructor))));
  }
  return byRoot.get(sourceRoot);
}

/** The name of a table a replica holds its classified entity in: `self.classified`, `inst.player_classified`. */
export const isClassified = name => name === 'classified' || /_classified$/.test(name);
