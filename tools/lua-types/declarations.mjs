import { childNodes, parseLua } from '../lua-extractor/lua-eval.mjs';
import { luaFunctionName, luaFunctionNames, luaText, walkLua } from '../lua-extractor/lua-source.mjs';

import { applyContracts, markOmitted } from './contracts.mjs';
import { collectFlow } from './flow.mjs';
import { markEntityUses } from './uses.mjs';

function position(node) {
  return { line: node.loc.start.line, column: node.loc.start.column };
}

function localNames(node) {
  switch (node.type) {
    case 'LocalStatement':
    case 'ForGenericStatement':
      return node.variables;
    case 'ForNumericStatement':
      return [node.variable];
    case 'FunctionDeclaration':
      return node.isLocal ? [node.identifier] : [];
    default:
      return [];
  }
}

/**
 * A Lua debug local has a name and a stack position. Both are reused by sibling blocks. Give repeated names
 * distinct debug names in the type run only. The same lexical walk resolves class receivers and captures.
 * A local initializer reads the outer scope. A local function can also see its own name.
 */
function resolveBindings(chunk, functions, slots, edits) {
  const bindings = new Map();
  function bind(node, scope, value) {
    const slot = slots.get(node);
    const name = slot && slot.debugName !== node.name ? slot.debugName : undefined;
    const binding = { debugName: name, slot, value };
    bindings.set(node, binding);
    scope.set(node.name, { binding });
    if (name) {
      edits.push({ range: node.range, text: name });
    }
  }

  function visit(node, scope) {
    const read = child => visit(child, scope);
    switch (node.type) {
      case 'Identifier': {
        const binding = scope.get(node.name)?.binding;
        bindings.set(node, binding);
        const name = binding?.debugName;
        if (name) {
          edits.push({ range: node.range, text: name });
        }
        return;
      }
      case 'MemberExpression':
        return read(node.base);
      case 'TableKeyString':
        return read(node.value);
      case 'LocalStatement':
      case 'AssignmentStatement':
        node.init.forEach(read);
        node.variables.forEach((variable, i) => {
          if (node.type === 'LocalStatement') {
            bind(variable, scope, node.init[i]);
          } else {
            read(variable);
          }
          if (variable.type !== 'Identifier') {
            return;
          }
          const value = node.init[i];
          const isClass = value?.type === 'CallExpression' && value.base.name === 'Class' && !value.base.isLocal;
          const binding = scope.get(variable.name)?.binding;
          if (binding && node.type === 'AssignmentStatement') {
            binding.modified = true;
          }
          scope.set(variable.name, { binding, isClass });
          if (isClass) {
            const ctor = value.arguments.find(arg => arg.type === 'FunctionDeclaration');
            if (ctor?.parameters[0]?.name === 'self') {
              const fn = functions.get(ctor);
              fn.owner = variable.name;
              fn.selfType = `class:${fn.owner}`;
            }
          }
        });
        return;
      case 'FunctionDeclaration': {
        if (node.isLocal) {
          bind(node.identifier, scope, node);
        } else if (node.identifier) {
          read(node.identifier);
          const binding = bindings.get(node.identifier);
          if (binding) {
            binding.modified = true;
          }
        }
        const inner = new Map(scope);
        if (node.identifier?.indexer === ':') {
          const fn = functions.get(node);
          if (scope.get(fn.owner)?.isClass) {
            fn.selfType = `class:${fn.owner}`;
          }
          inner.delete('self');
        }
        node.parameters.forEach(param => bind(param, inner, param));
        node.body.forEach(statement => visit(statement, inner));
        return;
      }
      case 'ForNumericStatement':
      case 'ForGenericStatement': {
        (node.iterators ?? [node.start, node.end, node.step]).filter(Boolean).forEach(read);
        const inner = new Map(scope);
        localNames(node).forEach(variable => bind(variable, inner));
        node.body.forEach(statement => visit(statement, inner));
        return;
      }
      case 'RepeatStatement': {
        const inner = new Map(scope);
        node.body.forEach(statement => visit(statement, inner));
        visit(node.condition, inner);
        return;
      }
      default: {
        const inner = node.body ? new Map(scope) : scope;
        childNodes(node).forEach(child => visit(child, inner));
      }
    }
  }
  visit(chunk, new Map());
  return bindings;
}

/** Index original locations before recording. The instrumented copy has exactly the same line numbers. */
/**
 * `sourceRoot`, the DST scripts, lets the uses (uses.mjs) tell methods only an entity has; it is optional.
 */
export function indexDeclarations(file, source, { sourceRoot } = {}) {
  const chunk = parseLua(source);
  const names = luaFunctionNames(source, chunk);
  const functions = new Map();
  const edits = [];
  const slots = new Map();
  const declarations = new Map();
  walkLua(chunk, (node, within) => {
    if (within) {
      declarations.get(within).push(...localNames(node));
    }
    if (node.type !== 'FunctionDeclaration') {
      return;
    }
    const { line, column } = position(node);
    const id = `${file}:${line}:${column}`;
    const method = node.identifier?.indexer === ':';
    const params = node.parameters.filter(p => p.type === 'Identifier').map(p => ({ name: p.name, ...position(p) }));
    if (method) {
      params.unshift({ name: 'self', ...position(node.identifier.base) });
    }
    const entry = {
      id,
      file,
      line,
      column,
      last: node.loc.end.line,
      endColumn: node.loc.end.column,
      name: luaFunctionName(source, node, names),
      ...(within ? { parentId: functions.get(within).id } : {}),
      ...(method ? { owner: luaText(source, node.identifier.base) } : {}),
      params,
      variadic: node.parameters.at(-1)?.type === 'VarargLiteral',
      locals: [],
    };
    functions.set(node, entry);
    declarations.set(node, []);
    // debug.getinfo exposes only start and end lines. Two anonymous functions can share both.
    // In an empty function the insertion point is immediately before the final `end`.
    const start = node.body[0]?.range[0] ?? node.range[1] - 3;
    edits.push({ range: [start, start], text: `__profileEnter(${JSON.stringify(id)}); ` });
  });
  let prefix = '__profileLocal_';
  while (source.includes(prefix)) {
    prefix += '_';
  }
  for (const [fn, entry] of functions) {
    const locals = declarations.get(fn);
    const counts = new Map();
    for (const { name } of locals) {
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    for (const local of locals) {
      const { name } = local;
      const { line, column } = position(local);
      const duplicate = counts.get(name) > 1;
      const key = duplicate ? `${name}@${line}:${column}` : name;
      const debugName = duplicate ? `${prefix}${local.range[0]}` : name;
      const slot = { name, line, column, key, debugName };
      slots.set(local, slot);
      entry.locals.push(slot);
    }
  }
  const bindings = resolveBindings(chunk, functions, slots, edits);
  markEntityUses(chunk, bindings, sourceRoot);
  applyContracts(chunk, functions, bindings);
  const describe = collectFlow(chunk, functions, bindings, source, sourceRoot);
  markOmitted([...functions.values()]);
  edits.sort((a, b) => a.range[0] - b.range[0] || a.range[1] - b.range[1]);
  // Replay loads one assignment from actions.lua, using offsets in the original file.
  const instrument = (start = 0, end = source.length) => {
    let cursor = start;
    let result = '';
    for (const edit of edits) {
      const [from, to] = edit.range;
      if (from >= start && from < end) {
        result += source.slice(cursor, from) + edit.text;
        cursor = to;
      }
    }
    return result + source.slice(cursor, end);
  };
  return { functions: [...functions.values()], instrument, chunk, describe };
}
