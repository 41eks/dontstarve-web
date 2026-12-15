/**
 * The return types of the functions a scaffold writes. A function whose returns are all known returns their type; any
 * other returns a type of its own, `type CommonfnTypeUnknown = unknown`, which its callers name: replacing it types them.
 */
import { luaParameterNames, walkLua } from './lua-source.mjs';
import { uniqueIdentifier } from './stickhead-signatures.mjs';
import { valueKind } from './scaffold-types.mjs';
import { groupOf, variableOf } from './type-solver.mjs';

const UNDEFINED = / \| undefined$/;
const NUMBER_FUNCTIONS = new Set(['abs', 'ceil', 'cos', 'floor', 'max', 'min', 'random', 'sin', 'sqrt']);
const COMPARISONS = new Set(['==', '~=', '<', '>', '<=', '>=']);
const KIND_TYPES = { string: 'string', boolean: 'boolean', number: 'number', vector: 'Vector3' };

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

/**
 * What one `return value` gives: `{ type, optional, binding }`, with `alias` for another function's own type, or
 * undefined. `bindingOf` finds what is known of a node, `isProven` whether a binding has a value here, `isQuery` a call
 * that returns a boolean and `returnOf` the return type of a scaffolded function that a call calls.
 */
export function returnedValue(value, { bindingOf, isProven, isQuery, returnOf }) {
  const known = (type, binding) => ({ type, optional: false, binding });
  const ofKind = kind => known(KIND_TYPES[kind], { kind, type: KIND_TYPES[kind], optional: false });
  switch (value.type) {
    case 'NilLiteral':
      return { optional: true };
    case 'StringLiteral':
      return ofKind('string');
    case 'NumericLiteral':
      return ofKind('number');
    case 'BooleanLiteral':
      return ofKind('boolean');
    case 'UnaryExpression':
    case 'BinaryExpression': {
      if (value.operator === 'not' || COMPARISONS.has(value.operator)) {
        return ofKind('boolean');
      }
      if (value.operator === '..') {
        return ofKind('string');
      }
      const kind = valueKind(value, bindingOf);
      return kind === 'number' || kind === 'vector' ? ofKind(kind) : undefined;
    }
    case 'LogicalExpression': {
      const sides = [value.left, value.right].map(side =>
        returnedValue(side, { bindingOf, isProven, isQuery, returnOf }),
      );
      return sides.every(side => side?.type === 'boolean' && !side.optional) ? sides[0] : undefined;
    }
    case 'CallExpression': {
      const { base } = value;
      const called = returnOf(value);
      if (called) {
        return called.open
          ? { type: called.type, optional: false, alias: true }
          : { type: called.type?.replace(UNDEFINED, ''), optional: called.optional, binding: called.binding };
      }
      if (base.type === 'MemberExpression' && base.base.name === 'math' && !base.base.isLocal) {
        return NUMBER_FUNCTIONS.has(base.identifier.name) ? ofKind('number') : undefined;
      }
      if (['Vector3', 'Point'].includes(base.name) && !base.isLocal) {
        return ofKind('vector');
      }
      if (isQuery(value)) {
        return ofKind('boolean');
      }
      break;
    }
    default:
  }
  const binding = bindingOf(value);
  if (binding?.alias) {
    return { type: binding.typeName, optional: false, alias: true };
  }
  const type = binding?.kind && !binding.typeName ? (binding.type ?? KIND_TYPES[binding.kind]) : undefined;
  if (!type) {
    return undefined;
  }
  const optional = (binding.optional || UNDEFINED.test(type)) && !isProven(binding);
  return { type: type.replace(UNDEFINED, ''), optional, binding };
}

/** The return type that all `returns` of a function give together; `name` is its own type when they leave it open. */
export function mergeReturns(returns, name) {
  // A recursive call returns what the other statements do.
  const values = returns.filter(value => !(value?.alias && value.type === name));
  if (!values.length || values.includes(undefined)) {
    return openReturn(name);
  }
  const optional = values.some(value => value.optional);
  const types = new Map(values.filter(({ type }) => type).map(value => [value.type, value]));
  const type = [...types.keys(), ...(optional ? ['undefined'] : [])].join(' | ');
  if (values.some(({ alias }) => alias)) {
    return openReturn(name, type);
  }
  const [only] = types.size === 1 ? types.values() : [];
  return {
    type,
    optional,
    binding: only ? { ...only.binding, type, optional } : { type, optional },
  };
}

/**
 * Renders functions until their return types are settled: `render(returns)` writes them all for a Map of function → its
 * return type and gives a Map of function → the merged type its statements have. `names` is function → own type name.
 */
export function settleReturns(names, render) {
  const initial = () => new Map([...names].map(([fn, name]) => [fn, openReturn(name)]));
  const text = types =>
    [...types.values()].map(({ open, type, definition }) => [open, type, definition].join()).join('\n');
  let returns = initial();
  for (let round = 0; round < 8; round++) {
    const next = render(returns);
    if (text(next) === text(returns)) {
      return returns;
    }
    returns = next;
  }
  returns = initial();
  render(returns);
  return returns;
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
