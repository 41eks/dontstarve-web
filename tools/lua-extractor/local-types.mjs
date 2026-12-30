// The TS type of a local whose value a scaffold leaves as a hole, where scaffold-types.mjs inferBinding has none: what the
// type table (lua-types) knows of it as a TS type with its imports, or what the form of the value says by itself.
import { stringValue } from './lua-eval.mjs';
import { variableOf } from './lua-bindings.mjs';
import { walkLua } from './lua-source.mjs';
import { nodeType } from './node-types.mjs';
import { componentModule, componentType } from './ts-components.mjs';
import { exportingModules } from './ts-exports.mjs';

/** Types that every scaffold has, or that typeImports imports. */
const AT_HAND = new Set(['Vector3', 'PrefabInstance', 'ItemEntity']);
const BUILT_IN = new Set(['ReadonlySet', 'Set', 'ReadonlyMap', 'Map', 'Record', 'Readonly', 'Partial', 'Array']);
const PRIMITIVES = new Map([
  ['number', 'number'],
  ['string', 'string'],
  ['boolean', 'boolean'],
  ['false', 'false'],
  ['true', 'true'],
  ['nil', 'undefined'],
  // A hole gives Lua's nil, whatever TS empties the field with.
  ['null', 'undefined'],
  ['undefined', 'undefined'],
  ['EntityScript', 'PrefabInstance'],
]);
/** How deep a table's own tables are written out. */
const DEPTH = 2;

/**
 * `localType(variable, value, body, position)` for the Lua `file`: `{ type, kind, imports }` of a local that is `value` or, of a
 * call with several results, the one at `position`. `body` is the block that
 * the local is visible in. `kind` is set where the code may use the value as such, and
 * `imports` are `[name, module]`. `declaredNames` are the names the scaffold itself declares.
 */
export function createLocalTypes(file, declaredNames, constantOf) {
  const imported = (name, path, imports) => {
    if (declaredNames.has(name)) {
      return false;
    }
    imports.push([name, componentModule(path, file)]);
    return true;
  };

  /** The class of a component by its Lua name, with the arguments that its type parameters need. */
  const component = name => {
    const found = componentType(name);
    const imports = [];
    // The class that the scaffold of the component itself declares has no type parameters.
    const args =
      found?.typeArguments.length && file !== `components/${name}.lua` ? `<${found.typeArguments.join(', ')}>` : '';
    return found && imported(found.className, found.path, imports)
      ? { type: found.className + args, imports }
      : undefined;
  };

  /** A declared TS type, when each name in it is a type that one module exports. */
  const declared = (text, imports) => {
    if (/=>|["'`]|\bthis\b|\bimport\b/.test(text)) {
      return undefined;
    }
    // Not the name of a field or method, `{ home: Home; getPosition(): Vector3 }`.
    for (const [name] of text.matchAll(/(?<![\w$.])[A-Za-z_$][\w$]*(?![\w$]|\s*\??[:(])/g)) {
      if (
        AT_HAND.has(name) ||
        (BUILT_IN.has(name) && text.includes(`${name}<`)) ||
        PRIMITIVES.has(name) ||
        ['unknown', 'readonly'].includes(name)
      ) {
        continue;
      }
      const own = component(name);
      if (own?.type.startsWith(name) && !text.includes(`${name}<`)) {
        if (own.type !== name) {
          return undefined;
        }
        imports.push(...own.imports);
        continue;
      }
      const modules = exportingModules(name).filter(({ kind }) =>
        ['class', 'type', 'interface', 'enum'].includes(kind),
      );
      const [module] = modules;
      if (
        modules.length !== 1 ||
        (module.isGeneric && !text.includes(`${name}<`)) ||
        !imported(name, module.path, imports)
      ) {
        return undefined;
      }
    }
    return text.replace(/\bEntityScript\b/g, 'PrefabInstance').replace(/\bnull\b/g, 'undefined');
  };

  const shapeText = (shape, imports, depth) => {
    const inner = type => tableText(type, imports, depth - 1) ?? 'unknown';
    const names = Object.keys(shape?.fields ?? {});
    if (shape?.items && !names.length && !shape.keys) {
      const item = inner(shape.items);
      return /[|&]/.test(item) ? `(${item})[]` : `${item}[]`;
    }
    if (depth <= 0) {
      return undefined;
    }
    if (!names.length) {
      const key = shape?.keys && inner(shape.keys);
      const value = shape?.values ? inner(shape.values) : 'unknown';
      return key === undefined || key === 'unknown' ? undefined : keyed(key, value);
    }
    const fields = names.map(
      name =>
        `${/^[A-Za-z_]\w*$/.test(name) ? name : JSON.stringify(name)}${shape.optional.includes(name) ? '?' : ''}: ${inner(shape.fields[name])}`,
    );
    return `{ ${fields.join('; ')} }`;
  };

  /** A type of the table (lua-types/types.mjs) as TS, undefined for one with a part that TS cannot name. */
  function tableText(type, imports, depth = DEPTH) {
    if (!type?.atoms.length || type.atoms.includes('unknown')) {
      return undefined;
    }
    const parts = type.atoms
      .filter(atom => !(atom === 'false' && type.atoms.includes('boolean')))
      .map(
        atom =>
          PRIMITIVES.get(atom) ??
          (/^function\b/.test(atom) ? '((...args: never[]) => unknown)' : undefined) ??
          (atom === '{}' ? shapeText(type.shape, imports, depth) : declared(atom.replace(/^class:/, ''), imports)),
      );
    if (parts.includes(undefined)) {
      return undefined;
    }
    const known = [...new Set(parts)].filter(part => part !== 'undefined');
    return known.length ? [...known, ...(parts.includes('undefined') ? ['undefined'] : [])].join(' | ') : undefined;
  }

  const ofTable = type => {
    const imports = [];
    const text = tableText(type, imports);
    return text && { type: text, imports };
  };

  /** The component of `x.components.name` or of `inst:AddComponent("name")`. */
  const componentOf = value => {
    if (
      value.type === 'MemberExpression' &&
      value.base.type === 'MemberExpression' &&
      value.base.identifier.name === 'components'
    ) {
      return component(value.identifier.name);
    }
    const added = isMethod(value, 'AddComponent') && value.arguments[0];
    return added?.type === 'StringLiteral' ? component(stringValue(added)) : undefined;
  };

  /** The `or` and `and` of a value as the values it may give, with whether nil is one of them. */
  const choices = value => {
    if (value.type !== 'LogicalExpression') {
      return value.type === 'NilLiteral' ? [] : [value];
    }
    return value.operator === 'and' ? choices(value.right) : [...choices(value.left), ...choices(value.right)];
  };

  /** What the form of a value says: its component, its default, a coordinate, or a function of the packages. */
  const ofForm = (value, position) => {
    if (value.type === 'LogicalExpression') {
      const components = choices(value).map(componentOf);
      if (components.length && !components.includes(undefined)) {
        const types = [...new Set(components.map(({ type }) => type))];
        return { type: [...types, 'undefined'].join(' | '), imports: components.flatMap(({ imports }) => imports) };
      }
      // `data.bank or "hammer"`: a default is of the type of what it stands in for. A boolean one may only say no.
      const fallback = value.operator === 'or' ? value.right : undefined;
      const kind = fallback && (constantOf(fallback)?.kind ?? LITERALS[fallback.type]);
      if (kind === 'number' || kind === 'string') {
        return { type: kind, kind, imports: [] };
      }
      const table = fallback?.type === 'TableConstructorExpression' && fallback.fields.length;
      return table ? ofTable(nodeType(fallback)) : undefined;
    }
    const own = position === 0 ? componentOf(value) : undefined;
    if (own) {
      return isMethod(value, 'AddComponent') ? own : { ...own, type: `${own.type} | undefined` };
    }
    if (value.type === 'Identifier' && !value.isLocal && value.name === 'ThePlayer') {
      return { type: 'PrefabInstance | undefined', imports: [] };
    }
    if (isCoordinate(value)) {
      return { type: 'number', imports: [] };
    }
    if (value.type === 'MemberExpression' && value.base.type === 'Identifier' && value.base.name === 'math') {
      return typeof Math[value.identifier.name] === 'function'
        ? { type: `typeof Math.${value.identifier.name}`, imports: [] }
        : undefined;
    }
    const called =
      value.type === 'CallExpression' && value.base.type === 'Identifier' && !value.base.isLocal && value.base.name;
    const functions = called && position === 0 ? exportingModules(called) : [];
    const imports = [];
    return functions.length === 1 &&
      ['function', 'class'].includes(functions[0].kind) &&
      !functions[0].isGeneric &&
      imported(called, functions[0].path, imports)
      ? { type: functions[0].kind === 'class' ? called : `ReturnType<typeof ${called}>`, imports }
      : undefined;
  };

  /** What the keys that `body` gives the empty table `variable` say of it: `hit[target] = true` is a Map. */
  const ofKeys = (variable, body) => {
    const id = variableOf(variable);
    const keys = new Set();
    const imports = [];
    walkLua(body, node => {
      if (node.type === 'IndexExpression' && id !== undefined && variableOf(node.base) === id) {
        keys.add(tableText(nodeType(node.index), imports)?.replace(/ \| undefined$/, ''));
      } else if (node.type === 'MemberExpression' && node.indexer === '.' && variableOf(node.base) === id) {
        keys.add('string');
      }
    });
    const [key] = keys;
    return keys.size === 1 && key !== undefined ? { type: keyed(key, 'unknown'), imports } : undefined;
  };

  /** The component that every assignment in `body` gives a local that starts as nil. */
  const ofAssignments = (variable, body) => {
    const id = variableOf(variable);
    const values = [];
    walkLua(body, node => {
      if (node.type === 'AssignmentStatement') {
        node.variables.forEach((target, index) => {
          if (id !== undefined && variableOf(target) === id) {
            values.push(...(node.init[index] ? choices(node.init[index]) : [node.init.at(-1)]));
          }
        });
      }
    });
    const components = values.map(componentOf);
    const [first] = components;
    return first && components.every(found => found?.type === first.type)
      ? { ...first, type: `${first.type} | undefined` }
      : undefined;
  };

  return (variable, value, body, position = 0) =>
    ofTable(nodeType(variable)) ??
    (!value || value.type === 'NilLiteral' ? ofAssignments(variable, body) : undefined) ??
    (value?.type === 'TableConstructorExpression' && !value.fields.length
      ? ofKeys(variable, body)
      : value && ofForm(value, position));
}

/** A table by its keys: a Lua table takes any, and a JS object only names and numbers. */
const keyed = (key, value) =>
  ['string', 'number'].includes(key) ? `Record<${key}, ${value}>` : `Map<${key}, ${value}>`;
const LITERALS = { NumericLiteral: 'number', StringLiteral: 'string' };
const isMethod = (node, name) =>
  node.type === 'CallExpression' &&
  node.base.type === 'MemberExpression' &&
  node.base.indexer === ':' &&
  node.base.identifier.name === name;

/** `v.x`, or arithmetic with one: a vector has no part that is a vector. */
function isCoordinate(node) {
  if (node.type === 'BinaryExpression') {
    return ['+', '-', '*', '/'].includes(node.operator) && [node.left, node.right].some(isCoordinate);
  }
  return node.type === 'MemberExpression' && node.indexer === '.' && ['x', 'y', 'z'].includes(node.identifier.name);
}
