import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Declarations of the Lua scripts a call in a scaffold can reach, read by name from their source without running it:
 * component methods, EntityScript methods, the root scripts' global functions and TUNING constants. A parameter list
 * tells how many arguments the callee names and what it calls them; Lua has no declared types.
 */

const METHOD = /^function ([A-Za-z_]\w*)[:.]([A-Za-z_]\w*)\s*\(([^)]*)\)/gm;
const GLOBAL = /^function ([A-Za-z_]\w*)\s*\(([^)]*)\)/gm;
/** tuning.lua writes each constant at the first level of the table, indented by two tabs or eight spaces. */
const TUNING = /^(?: {8}|\t\t)([A-Z]\w*)\s*=\s*(.+)$/gm;

const parameters = text =>
  text
    .split(',')
    .map(name => name.trim())
    .filter(Boolean);

/** The type of a constant's source expression, when its text alone gives it. */
function constantType(text) {
  const value = text.replace(/--.*$/, '').trim().replace(/,$/, '').trim();
  if (value.startsWith('{')) {
    return 'table';
  }
  if (value === 'true' || value === 'false') {
    return 'boolean';
  }
  if (/^(?:"[^"]*"|'[^']*')$/.test(value)) {
    return 'string';
  }
  // Arithmetic over numbers and the file's numeric locals, such as `total_day_time * 2` or `-.5`.
  return /^[\w\s.+*/()-]+$/.test(value) && /\d|[*/+-]/.test(value) ? 'number' : undefined;
}

class LuaSignatures {
  constructor(root) {
    this.root = root;
    this.components = new Map();
  }

  read(path) {
    const file = join(this.root, path);
    return existsSync(file) ? readFileSync(file, 'utf8') : '';
  }

  methods(source) {
    return new Map([...source.matchAll(METHOD)].map(([, , method, params]) => [method, parameters(params)]));
  }

  /** Parameters of `function <Component>:<method>(...)`, without self. */
  componentMethod(owner, method) {
    const id = (owner ?? '').toLowerCase();
    if (!this.components.has(id)) {
      this.components.set(id, /^\w+$/.test(id) ? this.methods(this.read(`components/${id}.lua`)) : new Map());
    }
    return this.components.get(id).get(method);
  }

  entityMethod(method) {
    this.entity ??= this.methods(this.read('entityscript.lua'));
    return this.entity.get(method);
  }

  /** A global function of a root script. A name several scripts declare with different parameters has none. */
  globalFunction(name) {
    if (!this.globals) {
      this.globals = new Map();
      const files = existsSync(this.root) ? readdirSync(this.root).filter(file => file.endsWith('.lua')) : [];
      for (const file of files) {
        for (const [, global, params] of this.read(file).matchAll(GLOBAL)) {
          const next = parameters(params);
          const same = !this.globals.has(global) || String(this.globals.get(global)) === String(next);
          this.globals.set(global, same ? next : undefined);
        }
      }
    }
    return this.globals.get(name);
  }

  tuningType(name) {
    if (!this.tuning) {
      this.tuning = new Map();
      for (const [, key, value] of this.read('tuning.lua').matchAll(TUNING)) {
        const type = constantType(value);
        this.tuning.set(key, !this.tuning.has(key) || this.tuning.get(key) === type ? type : undefined);
      }
    }
    return this.tuning.get(name);
  }
}

const roots = new Map();
/** The declarations under a scripts directory, read once per root; undefined without one. */
export function luaSignatures(root) {
  if (root === undefined) {
    return undefined;
  }
  if (!roots.has(root)) {
    roots.set(root, new LuaSignatures(root));
  }
  return roots.get(root);
}
