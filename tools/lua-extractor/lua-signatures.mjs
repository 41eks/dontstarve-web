import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LuaFactory } from 'wasmoon';

/**
 * Declarations of the Lua scripts a scaffold can reach. Component methods, EntityScript methods and the root scripts'
 * global functions are read by name from their source without running it: a parameter list tells how many arguments the
 * callee names and what it calls them; Lua has no declared types. Constants come from running the scripts that define
 * them, because most are calculated from others.
 */

const METHOD = /^function ([A-Za-z_]\w*)[:.]([A-Za-z_]\w*)\s*\(([^)]*)\)/gm;
const GLOBAL = /^function ([A-Za-z_]\w*)\s*\(([^)]*)\)/gm;
/** The scripts run for their constants, in load order. A script they require that is not listed is not run. */
const CONSTANT_SCRIPTS = ['class', 'util', 'techtree', 'constants', 'tuning', 'actions'];
/**
 * A table field, and a global assigned a scalar in a statement. A field ends in a comma or its table's brace, and a
 * table on the right is more often a nested field, such as `ACTIONS =` in strings.lua.
 */
const FIELD = /^\s+([A-Z][A-Z0-9_]*)\s*=/gm;
const ASSIGNMENT = /^\s*([A-Z][A-Z0-9_]*)[ \t]*=(?!=)(?![ \t]*(?:\{|--|\r?$))(?![^\n]*[,}]\s*(?:--[^\n]*)?$)/gm;

const parameters = text =>
  text
    .split(',')
    .map(name => name.trim())
    .filter(Boolean);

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

  /**
   * The constant a dotted path such as `TUNING.SMOTHER_DAMAGE` names: its `type`, the `value` of a number, string or
   * boolean, and `setting` when a world setting can replace it. Undefined until loadLuaConstants has run the scripts.
   */
  constant(path) {
    return this.constants?.get(path);
  }

  async loadConstants() {
    if (this.constants) {
      return;
    }
    const lua = await new LuaFactory().createEngine();
    let text;
    try {
      lua.global.set('readSource', path => this.read(path) || undefined);
      lua.global.set('runtimeSource', readFileSync(new URL('./runtime/constants.lua', import.meta.url), 'utf8'));
      lua.global.set('scriptNames', CONSTANT_SCRIPTS.join(' '));
      text = await lua.doString(`
        local scripts = {}
        for name in scriptNames:gmatch("%S+") do scripts[#scripts + 1] = name end
        return assert(load(runtimeSource, "@runtime/constants.lua"))()(readSource, scripts)
      `);
    } finally {
      lua.global.close();
    }
    const settings = new Set([...this.read('worldsettings_overrides.lua').matchAll(FIELD)].map(([, name]) => name));
    const reassigned = this.reassignedGlobals();
    const constants = new Map();
    for (const line of text ? text.split('\x1e') : []) {
      const [path, type, value] = line.split('\x1f');
      const [root, field] = path.split('.');
      if (reassigned.has(root)) {
        continue;
      }
      constants.set(path, {
        type,
        ...(type === 'number'
          ? { value: Number(value) }
          : type === 'boolean'
            ? { value: value === 'true' }
            : type === 'string'
              ? { value }
              : {}),
        ...(root === 'TUNING' && settings.has(field) ? { setting: true } : {}),
      });
    }
    this.constants = constants;
  }

  /** Globals another root script assigns again, such as the active event: they hold the running game's state. */
  reassignedGlobals() {
    const names = new Set();
    const files = existsSync(this.root) ? readdirSync(this.root) : [];
    for (const file of files.filter(name => name.endsWith('.lua') && !CONSTANT_SCRIPTS.includes(name.slice(0, -4)))) {
      for (const [, name] of this.read(file).matchAll(ASSIGNMENT)) {
        names.add(name);
      }
    }
    return names;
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

/** Run the scripts that define constants, so that `luaSignatures(root).constant` answers. Repeated calls run once. */
export async function loadLuaConstants(root) {
  await luaSignatures(root)?.loadConstants();
}
