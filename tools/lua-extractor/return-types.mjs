/**
 * The return types of the functions a scaffold writes, as the type table gives them (lua-types/file-types.mjs). A
 * function whose return the table knows returns its type; any other returns a type of its own,
 * `type CommonfnTypeUnknown = unknown`, which its callers name: replacing it types them.
 */
import { alwaysReturns, luaParameterNames, walkLua } from './lua-source.mjs';
import { uniqueIdentifier } from './stickhead-signatures.mjs';
import { groupOf, variableOf } from './lua-bindings.mjs';

/** `ShouldSinkTypeUnknown` for `should_sink`. */
export function unknownTypeName(name, used) {
  const words = name.split('_').filter(Boolean);
  const type = `${words.map(word => word[0].toUpperCase() + word.slice(1)).join('') || 'Unused'}TypeUnknown`;
  return uniqueIdentifier(type.replace(/^(?=\d)/, '_'), used);
}

/** The names that the type parameters of a file's functions have, which would hide a return type of the same name. */
export function parameterTypeNames(chunk) {
  const names = new Set();
  walkLua(chunk, node => {
    if (node.type === 'FunctionDeclaration') {
      luaParameterNames(node).forEach(name => names.add(unknownTypeName(name === '...' ? 'args' : name, new Set())));
    }
  });
  return names;
}

/** An unresolved return type; `definition` names what is known of it. */
const openReturn = (name, definition = 'unknown') => ({ open: true, type: name, definition });

const PRIMITIVES = new Set(['number', 'string', 'boolean', 'Vector3']);
const ENTITIES = new Set(['EntityScript', 'PrefabInstance']);
const KINDS = { number: 'number', string: 'string', boolean: 'boolean', Vector3: 'vector' };

/** The members of a union the type table writes, split at its top level only. */
export function unionParts(text) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if ('(<{['.includes(char)) {
      depth++;
    } else if (')>}]'.includes(char)) {
      depth--;
    } else if (depth === 0 && text.startsWith(' | ', i)) {
      parts.push(text.slice(start, i));
      start = i + 3;
    }
  }
  return [...parts, text.slice(start)];
}

/** A type of the table as TS the scaffold can write without imports, or undefined. */
function tsType(part) {
  if (PRIMITIVES.has(part)) {
    return part;
  }
  if (part === 'false' || part === 'true') {
    return 'boolean';
  }
  const list = /^\((.*)\)\[\]$/.exec(part);
  if (list) {
    const elements = unionParts(list[1]);
    const [only] = elements;
    return elements.length === 1 && PRIMITIVES.has(only) ? `${only}[]` : 'unknown[]';
  }
  return undefined;
}

/**
 * The return type a scaffold writes for a function, from what the type table (lua-types/file-types.mjs) gives its first
 * return: `{ type, optional, binding }`, or, when the table leaves it unknown, names a type the scaffold cannot write or
 * gives several values, the function's own type `name`, open. An entity is `entity`, the name the scaffold gives it (entityReturns), or open
 * where there is none.
 */
export function tableReturn(returns, name, entity) {
  // Several Lua values have no TS return type a scaffold writes.
  if (returns?.length !== 1) {
    return openReturn(name);
  }
  const [text] = returns;
  const parts = unionParts(text);
  const optional = parts.includes('undefined');
  const types = new Map();
  for (const part of parts.filter(part => part !== 'undefined')) {
    if (ENTITIES.has(part)) {
      if (!entity) {
        return openReturn(name);
      }
      types.set(entity, 'entity');
      continue;
    }
    const type = tsType(part);
    if (!type) {
      return openReturn(name);
    }
    types.set(type, KINDS[type] ?? 'list');
  }
  const type = [...types.keys(), ...(optional ? ['undefined'] : [])].join(' | ');
  const [kind] = types.size === 1 ? types.values() : [];
  return { type, optional, binding: kind ? { kind, type, optional } : { type, optional } };
}

const LITERAL_TYPES = { BooleanLiteral: 'boolean', NumericLiteral: 'number', StringLiteral: 'string' };

/**
 * Where a function's own type is open and each of its returns is nil, a literal or a call of another function of the
 * scaffold whose type is open, it names theirs: replacing one types them all. `returnOf(call)` gives the return type of
 * the function of the scaffold a call calls.
 */
export function aliasReturn(fn, returned, returnOf) {
  if (!returned.open) {
    return returned;
  }
  const names = [];
  let optional = !alwaysReturns(fn.body);
  let named = false;
  for (const value of returnedValues(fn)) {
    if (!value || value.type === 'NilLiteral') {
      optional = true;
    } else if (LITERAL_TYPES[value.type]) {
      names.push(LITERAL_TYPES[value.type]);
    } else {
      const callee = value.type === 'CallExpression' ? returnOf(value) : undefined;
      if (!callee?.open) {
        return returned;
      }
      names.push(callee.type);
      named = true;
    }
  }
  return named
    ? openReturn(returned.type, [...new Set(names), ...(optional ? ['undefined'] : [])].join(' | '))
    : returned;
}

/** aliasReturn for each function of a scaffold; `calleeOf(call, fn)` gives the function a call in `fn` calls. */
export function aliasReturns(returns, calleeOf) {
  for (const [fn, returned] of returns) {
    returns.set(
      fn,
      aliasReturn(fn, returned, call => returns.get(calleeOf(call, fn))),
    );
  }
  return returns;
}

/**
 * The first value of each `return` of a function, outside the functions inside it; undefined for a bare `return`. A
 * local that only its declaration sets is the value it is set to.
 */
function returnedValues(fn) {
  const values = [];
  const initial = new Map();
  const changed = new Set();
  walkLua(fn, (node, within) => {
    if (node.type === 'LocalStatement') {
      node.variables.forEach((variable, i) => initial.set(variableOf(variable), node.init[i]));
    } else if (node.type === 'AssignmentStatement') {
      node.variables.forEach(variable => changed.add(variableOf(variable)));
    } else if (node.type === 'ReturnStatement' && within === fn) {
      values.push(node.arguments[0]);
    }
  });
  const valueOf = value => {
    const variable = value?.type === 'Identifier' ? variableOf(value) : undefined;
    return variable !== undefined && initial.has(variable) && !changed.has(variable) ? initial.get(variable) : value;
  };
  return values.map(valueOf);
}

/**
 * The name the scaffold gives the entity a function returns. `returned` maps the own type name of each function that
 * returns an entity to the TS types the code wrote for what its returns give (undefined where it wrote none), where the
 * own type name of another function stands for what that one returns. Gives `texts` with each own type name replaced,
 * by `entityType` where the code leaves it unnamed.
 */
export function entityReturns(returned, entityType, texts) {
  if (!returned.size) {
    return texts;
  }
  const resolved = new Map();
  const resolve = (name, seen) => {
    if (!resolved.has(name)) {
      const inner = new Set(seen).add(name);
      const names = (returned.get(name) ?? [undefined]).flatMap(type =>
        type === undefined
          ? [undefined]
          : unionParts(type).flatMap(part =>
              !returned.has(part) ? [part] : seen.has(part) ? [undefined] : resolve(part, inner).split(' | '),
            ),
      );
      resolved.set(name, names.length && !names.includes(undefined) ? [...new Set(names)].join(' | ') : entityType);
    }
    return resolved.get(name);
  };
  const pattern = new RegExp(`\\b(${[...returned.keys()].join('|')})\\b`, 'g');
  return texts.map(text => text.replace(pattern, name => resolve(name, new Set())));
}

/** The own types that the code in `texts` names, as declarations. Types that only name each other are unknown. */
export function returnDeclarations(returns, texts) {
  const open = new Map([...returns.values()].filter(value => value.open).map(value => [value.type, value.definition]));
  const named = definition => definition.split(' | ').filter(type => open.has(type));
  const reaches = (from, to, seen = new Set()) =>
    named(open.get(from)).some(type => type === to || (!seen.has(type) && reaches(type, to, seen.add(type))));
  const used = new Set(
    texts
      .join('\n')
      .replace(/^\s*\/\/.*$/gm, '')
      .match(/[\w$]+/g),
  );
  for (const type of used) {
    if (open.has(type)) {
      named(open.get(type)).forEach(other => used.add(other));
    }
  }
  return [...open]
    .filter(([type]) => used.has(type))
    .map(([type, definition]) => `export type ${type} = ${reaches(type, type) ? 'unknown' : definition};`)
    .join('\n');
}

/** Function → its identity for calls, for each `local function f` and `local f = function` never assigned again. */
export function calledFunctions(chunk) {
  const functions = new Map();
  walkLua(chunk, node => {
    if (node.type === 'FunctionDeclaration' && node.isLocal) {
      functions.set(variableOf(node.identifier), node);
    } else if (node.type === 'LocalStatement') {
      node.variables.forEach((variable, index) => {
        if (node.init[index]?.type === 'FunctionDeclaration') {
          functions.set(variableOf(variable), node.init[index]);
        }
      });
    }
  });
  walkLua(chunk, node => {
    const targets =
      node.type === 'AssignmentStatement'
        ? node.variables
        : node.type === 'FunctionDeclaration' && !node.isLocal && node.identifier
          ? [node.identifier]
          : [];
    targets.forEach(target => functions.delete(variableOf(target)));
  });
  functions.delete(undefined);
  return functions;
}

/** The binding of a local that holds what a scaffolded function returned; `instance` is its entity type, if known. */
export function returnedBinding(returned, target, instance) {
  if (returned.open) {
    return { typeName: returned.type, alias: true, group: groupOf(target) };
  }
  const { binding } = returned;
  if (binding.kind !== 'entity' || !instance) {
    return binding;
  }
  const { type, members, fields } = instance;
  return { ...binding, type: binding.optional ? `${type} | undefined` : type, members, fields };
}
