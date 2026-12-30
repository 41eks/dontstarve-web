import { basename } from 'node:path';
import { declaredTypes, fieldTypes as typesOfField, logicalTypes, typesOfValue, unionTypes } from './field-types.mjs';
import { childNodes, parseLua, stringValue } from './lua-eval.mjs';
import { bindLua, listenerOf, payloadOf } from './lua-bindings.mjs';
import { ENTITY_TYPE, nodeKind, nodeType, typeChunk } from './node-types.mjs';
import { setterKind } from './lua-setters.mjs';
import { commonField, instanceField, prefabMember } from './prefab-callbacks.mjs';
import { entityQueries, testedComponents } from './query-prefabs.mjs';
import { luaSignatures } from './lua-signatures.mjs';
import {
  componentClass,
  componentMethod,
  entityField,
  holdsEntity,
  isPortedComponent,
  lacksComponentMethod,
  ownerMember,
  subclassMethod,
} from './ts-components.mjs';
import { luaFunctionName, luaFunctionNames, luaText, walkLua } from './lua-source.mjs';
import { worldStateRead } from './scaffold-js-api.mjs';
import {
  componentName,
  derivedRead,
  isEngineField,
  luaModule,
  luaModuleFunction,
  networkReceiver,
  receiverAPI,
  recordField,
  stateField,
} from './state-api.mjs';

const entity = { receiver: 'EntityScript' };
const unknown = { kind: 'unknown' };
const nil = { kind: 'temporary' };
/** What `local x` holds until something is assigned to it: nil, though it reads as unknown. */
const unset = { kind: 'unknown' };
const temporary = { kind: 'temporary' };
/** A function value: a local function, or a function expression. */
const luaFunction = { kind: 'temporary', valueType: 'function' };
const component = owner => ({ receiver: 'component', owner });
function inputs(values) {
  const names = [...new Set(values.flatMap(value => value.inputs ?? (value.owner ? [value.owner] : [])))];
  return names.length ? { inputs: names } : {};
}
const isNil = value => value === nil || value === unset;
const typesOf = value => (isNil(value) ? ['undefined'] : typesOfValue(value));
/**
 * What a local holds after a branch that may assign `next` to it: a component or entity when nil is the only other value,
 * as in `local saddler = nil; if x then saddler = y.components.saddler end`, else unknown. The types of the local keep the nil.
 */
function afterBranch(before, next) {
  if (isNil(next)) {
    return before;
  }
  if (!['component', 'EntityScript'].includes(next.receiver)) {
    return unknown;
  }
  if (isNil(before) || before === next) {
    return next;
  }
  const isSame = before.receiver === next.receiver && before.owner === next.owner;
  return isSame ? (next.receiver === 'component' ? component(next.owner) : entity) : unknown;
}
const snapshot = owner => ({ kind: 'snapshot', owner });
function typeOf(value) {
  const { valueType, unit } = value ?? {};
  return { ...(valueType ? { valueType } : {}), ...(unit ? { unit } : {}) };
}
const numeric = { valueType: 'number' };
const boolean = { valueType: 'boolean' };
function operatorType(op, left, right) {
  if (['==', '~=', '<', '>', '<=', '>=', 'not'].includes(op)) {
    return boolean;
  }
  if (op === '..') {
    return { valueType: 'string' };
  }
  if (left.valueType !== 'number' || (right && right.valueType !== 'number')) {
    return {};
  }
  const a = left.unit,
    b = right?.unit;
  if (!right) {
    return typeOf(left);
  }
  if (!a && !b) {
    return numeric;
  }
  if (op === '*' && a === b && ['dst', 'world'].includes(a)) {
    return { ...numeric, unit: a + '²' };
  }
  if (['+', '-'].includes(op) && a === b) {
    return typeOf(left);
  }
  if (op === '*' && (!a || !b)) {
    return { ...numeric, unit: a ?? b };
  }
  if (op === '/' && !b) {
    return typeOf(left);
  }
  if (op === '/' && a === b) {
    return numeric;
  }
  return numeric;
}
/** How a hint names what a property setter does; packages/componets/AGENTS.md says how to port each. */
const SETTER_LABELS = { tags: 'tags only', replica: 'replica only', effects: 'side effects' };

/** Units of time and angle: their type counts, but a hint for each use would only repeat a familiar number. */
const UNIT_CONSTANTS = new Set(['FRAMES', 'PI', 'PI2', 'TWOPI', 'DEGREES', 'RADIANS']);

/** Functions of Lua itself and the class constructor, whose calls need no signature. */
const STANDARD = new Set(
  'Class assert error getmetatable ipairs next pairs pcall print rawget rawset require select setmetatable tonumber tostring type unpack xpcall'.split(
    ' ',
  ),
);
const STANDARD_TABLES = new Set(['math', 'string', 'table', 'os', 'io', 'debug', 'coroutine']);

/** `a | b`, each once; a side that is itself unknown leaves the whole value unknown. */
function union(types) {
  const all = [...new Set(types.flatMap(type => type.split(' | ')))];
  return all.includes('unknown') ? 'unknown' : all.join(' | ');
}

/** A constant's value after its name. A long fraction is rounded and marked so that nobody copies it as exact. */
function constantText(value) {
  if (typeof value !== 'number') {
    return '= ' + JSON.stringify(value);
  }
  const rounded = Number(value.toPrecision(6));
  return Number.isInteger(value) || Math.abs(value - rounded) <= Math.abs(value) * 1e-12
    ? '= ' + Number(value.toPrecision(12))
    : '≈ ' + rounded;
}

/**
 * The type table's types (lua-types types.mjs) of a field's reads and writes as a hint names them: each once, an entity
 * as `EntityScript`, a list or other table as `table`, a function as `function`. Empty when one of them is unknown.
 */
function hintTypes(types) {
  const atoms = types.flatMap(type => type?.atoms ?? ['unknown']);
  const names = atoms.map(atom =>
    ['nil', 'number', 'string', 'boolean', 'Vector3'].includes(atom)
      ? atom
      : ENTITY_TYPE.test(atom)
        ? 'EntityScript'
        : atom.startsWith('function')
          ? 'function'
          : atom.startsWith('{') || atom.endsWith('[]')
            ? 'table'
            : atom.startsWith('class:')
              ? atom.slice('class:'.length)
              : 'unknown',
  );
  return names.includes('unknown') ? [] : [...new Set(names)];
}

/**
 * What a call gives by the type table, as a hint names it (`boolean | nil`): undefined for one it leaves unknown, or
 * gives only as nil. The table types the first value; `more` says that the code takes later ones too, which print as
 * `...`. A position's three numbers are known.
 */
function returnHint(node, more) {
  const type = nodeType(node);
  const atomOf = atom => (atom === 'true' || atom === 'false' ? 'boolean' : atom === 'null' ? 'nil' : atom);
  const names = type ? hintTypes([{ atoms: type.atoms.map(atomOf) }]) : [];
  const values = names.filter(name => name !== 'nil');
  if (!values.length) {
    return undefined;
  }
  const first = [...values, ...(values.length < names.length ? ['nil'] : [])].join(' | ');
  const { base } = node;
  const method = base?.indexer === ':' ? base.identifier.name : undefined;
  const isVector = () => nodeType(base.base)?.atoms.includes('Vector3');
  if (first === 'number' && (method === 'GetWorldPosition' || (method === 'Get' && isVector()))) {
    return 'number, number, number';
  }
  return more ? `${first}, ...` : first;
}

/** Whether a hint's type of a value (`"idle"`, `number (seconds)`, `{ x: number }`) is of the kind of `type`. */
const covers = (known, type) =>
  known === type ||
  known.startsWith(type + ' ') ||
  (type === 'string' && known.startsWith('"')) ||
  (type === 'table' && known.startsWith('{')) ||
  (type === 'function' && known.startsWith('function'));

/** The type of a field whose values have these types: each once, long tables and string lists by their kind. */
function fieldType(types) {
  let all = [...new Set(types.flatMap(type => (type.startsWith('{') ? 'table' : type).split(' | ')))];
  const literals = all.filter(type => type.startsWith('"'));
  if (literals.length && (literals.length > 4 || all.includes('string'))) {
    all = [...new Set(all.map(type => (type.startsWith('"') ? 'string' : type)))];
  }
  if (all.filter(type => type.startsWith('function(')).length > 1) {
    all = [...new Set(all.map(type => (type.startsWith('function(') ? 'function' : type)))];
  }
  // A nil that only clears the field reads last.
  return [...all.filter(type => type !== 'nil'), ...all.filter(type => type === 'nil')].join(' | ');
}
/** Entity fields the engine or a world prefab sets, whose type no assignment in the scripts shows. */
const ENTITY_FIELDS = new Map([
  ['GUID', 'number'],
  ['ismastersim', 'boolean'],
  ['ismastershard', 'boolean'],
]);
const isNumber = type => type.split(' | ').every(part => part === 'nil' || /^number(?: \(|$)/.test(part));

/** The fields another component's file gives a type or a setter, by component id; each file is analysed once. */
const componentFields = new WeakMap();
function foreignFields(lua, owner) {
  const id = owner.toLowerCase();
  if (!componentFields.has(lua)) {
    componentFields.set(lua, new Map());
  }
  const known = componentFields.get(lua);
  if (!known.has(id)) {
    const source = /^\w+$/.test(id) ? lua.read(`components/${id}.lua`) : '';
    known.set(id, source ? analyzeState(source, `components/${id}.lua`, undefined, lua.root, false).field : () => ({}));
  }
  return known.get(id);
}

/** An entity of a query, and what the prefabs it may be declare (query-prefabs.mjs). */
const foundEntity = found =>
  found ? { ...entity, found, members: found.map(({ file, id }) => prefabMember(file, id)) } : entity;

/** How many candidates of a query a hint names. */
const MAX_NAMED = 10;
const candidateNames = found => {
  const names = found.map(({ file, id }) => id ?? file);
  const rest = names.length - MAX_NAMED;
  return names.slice(0, MAX_NAMED).join(', ') + (rest > 0 ? ` and ${rest} more` : '');
};

const entityNames = new Set([
  'inst',
  'deployer',
  'smotherer',
  'target',
  'doer',
  'source',
  'owner',
  'player',
  'attacker',
  'fx',
]);

/** The TS type of a field that holds what DoTaskInTime or DoPeriodicTask returns. */
const TASK_TYPE = /^EntityTask(?: \| undefined)?$/;

/**
 * Static use sites, in source order. Keep the node index separate from the serializable report. `callbacks` is what a
 * prefab file knows of the entities its functions take (prefab-callbacks.mjs).
 */
export function analyzeState(
  source,
  file,
  chunk = undefined,
  luaRoot = undefined,
  readOthers = true,
  callbacks = new Map(),
) {
  // Scaffolds pass their solved AST. A standalone state report starts from the source.
  if (!chunk) {
    chunk = parseLua(source);
    typeChunk(chunk, file, source, luaRoot);
    bindLua(chunk);
  }
  const lua = luaSignatures(luaRoot);
  const names = luaFunctionNames(source, chunk);
  const candidatesOf = entityQueries(chunk, luaRoot);
  let className = file.startsWith('components/')
    ? basename(file, '.lua').replace(/(^|_)(\w)/g, (_, prefix, letter) => letter.toUpperCase())
    : undefined;
  const constructors = new Map();
  const setters = new Map();
  for (const statement of chunk.body) {
    const call = statement.init?.[0] ?? statement.arguments?.[0];
    if (call?.type === 'CallExpression' && call.base.name === 'Class') {
      const ctor = call.arguments.find(arg => arg.type === 'FunctionDeclaration');
      if (ctor) {
        const declared = statement.variables?.[0]?.name;
        // Keep helper parameters and inst.components.<id> on the same owner as AOECharging etc.
        if (declared && className && declared.replaceAll('_', '').toLowerCase() === className.toLowerCase()) {
          className = declared;
        }
        constructors.set(ctor, declared ?? className);
        const props = call.arguments[call.arguments.indexOf(ctor) + 2];
        for (const { type, key, value } of props?.type === 'TableConstructorExpression' ? props.fields : []) {
          if (type === 'TableKeyString') {
            const fn = chunk.body.findLast(
              ({ type: kind, identifier }) =>
                kind === 'FunctionDeclaration' && identifier?.name === value.name && value.type === 'Identifier',
            );
            setters.set(`${declared ?? className}.${key.name}`, {
              ...(value.type === 'Identifier' ? { name: value.name } : {}),
              line: (fn ?? value).loc.start.line,
              does: setterKind(source, chunk, value),
            });
          }
        }
      }
    }
  }

  // Resolve component-held handles across callbacks only when the non-nil assignments agree.
  const handles = new Map();
  // What each field can hold: the types assigned to it, and those its uses require.
  const assigned = new Map();
  /** The nodes that read or write each field, whose types the type table settles. */
  const reads = new Map();
  const observe = (evidence, owner, type) => evidence.set(owner, (evidence.get(owner) ?? new Set()).add(type));
  let fieldTypes = new Map();
  let typing = false;
  let collecting = true;
  const sites = [];
  const index = new WeakMap();
  const facts = new WeakMap();
  const bindings = new WeakMap();
  // The types of every value that a local, named by the site of its declaration, is given.
  const localTypes = new WeakMap();
  // Calls that are statements, whose value nothing reads, and calls that give the later variables of an assignment.
  const discarded = new Set();
  const expanded = new Set();
  walkLua(chunk, node => {
    if (node.type === 'CallStatement') {
      discarded.add(node.expression);
    } else if (node.type === 'LocalStatement' || node.type === 'AssignmentStatement') {
      if (node.init.length && node.variables.length > node.init.length) {
        expanded.add(node.init.at(-1));
      }
    }
  });
  function record(node, scope, info) {
    if (collecting) {
      return;
    }
    const { line, column } = node.loc.start;
    const site = { line, column: column + 1, within: scope.within, expression: luaText(source, node), ...info };
    // What a call without a TS signature gives, where its value is used.
    const isUsedCall = info.access === 'call' && !info.signature && !info.tsOwner && !info.type && !discarded.has(node);
    const luaReturns = isUsedCall ? returnHint(node, expanded.has(node)) : undefined;
    if (luaReturns) {
      site.luaReturns = luaReturns;
    }
    sites.push(site);
    index.set(node, site);
    return site;
  }

  // A nested block shares outer bindings, but declarations only shadow in its own map.
  // An outer reassignment on a possible branch invalidates the alias after the branch.
  function nested(scope, fn) {
    return {
      bindings: new Map(scope.bindings),
      fn: fn ?? scope.fn,
      within: fn ? luaFunctionName(source, fn, names) : scope.within,
    };
  }
  /** `outer` is the binding of the same local in the block around, which an assignment in this one changes too. */
  function bind(scope, name, value, site, outer) {
    scope.bindings.set(name, { scope, value, site, outer });
  }
  /** Where `name` has the component, the entity of a query is none of the prefabs that lack it. */
  function narrow(scope, name, component) {
    const binding = scope.bindings.get(name);
    const kept = binding?.value.found?.filter(prefab => !prefab.lacks(component));
    if (kept?.length) {
      scope.bindings.set(name, { ...binding, value: foundEntity(kept) });
    }
  }
  function lookup(node, scope) {
    const binding = scope.bindings.get(node.name);
    if (binding) {
      if (binding.scope.fn !== scope.fn && binding.site) {
        binding.site.captured = true;
      }
      if (!collecting && binding.site) {
        bindings.set(node, binding.site);
      }
      // Where the binding itself says nothing, as for a loop variable, the uses of the name may settle an entity.
      const value = binding.value === unset ? unknown : binding.value;
      return value === unknown && nodeKind(node) === 'entity' ? entity : value;
    }
    const value = constant(node, scope);
    if (value) {
      return value;
    }
    if (node.name === 'TheWorld') {
      return entity;
    }
    if (node.name === 'TheSim' || node.name === 'TheNet') {
      return { receiver: node.name };
    }
    return unknown;
  }

  function visitFunction(fn, outer) {
    const scope = nested(outer, fn);
    const id = fn.identifier;
    const owner = constructors.get(fn) ?? id?.base?.name ?? className;
    if (id?.indexer === ':') {
      bind(scope, 'self', owner === 'EntityScript' ? entity : component(owner ?? 'self'));
    }
    // The ported method's parameter types describe this function's own parameters.
    const method = id?.indexer === ':' && owner ? componentMethod(owner, id.identifier.name) : undefined;
    const sender = listenerOf(fn) && fn.parameters[0];
    const members = callbacks.get(fn)?.instance?.members;
    for (const parameter of fn.parameters) {
      const { name } = parameter;
      if (members && parameter === fn.parameters[0]) {
        bind(scope, name, { ...entity, members });
      } else if (parameter === sender) {
        bind(scope, name, entity);
      } else if (payloadOf(parameter)?.fields) {
        bind(scope, name, { receiver: 'payload', payload: payloadOf(parameter) });
      } else if (name === 'self' && owner) {
        bind(scope, name, component(owner));
      } else if (name) {
        const declared = method?.types[fn.parameters.filter(p => p.name !== 'self').findIndex(p => p.name === name)];
        const value = entityNames.has(name) || nodeKind(parameter) === 'entity' ? entity : unknown;
        bind(scope, name, declared ? { ...value, tsType: declared, ...declaredTypes(owner, declared) } : value);
      }
    }
    block(fn.body, scope);
  }

  /** `EQUIPSLOTS.HANDS` for a chain of named fields on a global; undefined for any other expression. */
  function globalPath(node, scope) {
    if (node.type === 'Identifier') {
      return scope.bindings.has(node.name) ? undefined : node.name;
    }
    const name = node.type === 'MemberExpression' && node.indexer === '.' ? node.identifier.name : undefined;
    const base = name && globalPath(node.base, scope);
    return base && `${base}.${name}`;
  }
  /** A read of a constant the scripts define. A table has a type only; a scalar also gets a hint with its value. */
  function constant(node, scope) {
    const path = lua && globalPath(node, scope);
    const found = path && lua.constant(path);
    if (!found) {
      return UNIT_CONSTANTS.has(path) ? { ...unknown, luaType: 'number' } : undefined;
    }
    if (found.value !== undefined && !UNIT_CONSTANTS.has(path)) {
      record(node, scope, {
        kind: 'constant',
        access: 'read',
        owner: path,
        value: found.value,
        ...(found.setting ? { note: 'a world setting can change it' } : {}),
      });
    }
    return { ...unknown, luaType: found.type };
  }

  /**
   * How TS declares a field of an entity beyond PrefabInstance: by the classes of its prefabs. A task field, which the
   * Lua shows by itself, keeps its name on an entity whose prefab is not ported, and goes by the entity classes that
   * have such a field when the prefab is unknown.
   */
  function declaredField({ members, found: isQueried }, name, isTask) {
    // The candidates of a query may not be all it finds: what every entity class agrees on comes first.
    const common = isQueried && commonField(name);
    if (common) {
      return common;
    }
    const found = members && instanceField(members, name);
    if (found || !isTask) {
      return found;
    }
    if (!members) {
      return commonField(name);
    }
    const ported = members.filter(({ from }) => from);
    return ported.length === 0
      ? { type: 'EntityTask', signal: false, private: false, optional: true }
      : instanceField(ported, name);
  }

  /** A field of an event's data, as EntityEventData declares it. */
  function payloadField({ fields, optional }, name) {
    const found = fields.get(name);
    const read = { recordField: true, optionalBase: optional };
    if (found?.kind === 'entity') {
      return { ...entity, ...read };
    }
    if (!['boolean', 'number', 'string'].includes(found?.kind)) {
      return unknown;
    }
    const isOptional = found.optional || optional;
    return {
      ...temporary,
      valueType: found.kind,
      ...(isOptional ? { types: [found.kind, 'undefined'] } : {}),
      ...read,
    };
  }

  function field(node, scope, access, value, valueNode) {
    const known = access === 'read' && constant(node, scope);
    if (known) {
      return known;
    }
    const state = access === 'read' ? worldStateRead(node) : undefined;
    if (state) {
      record(node, scope, {
        kind: 'world-state',
        access,
        owner: `TheWorld.state.${state.name}`,
        type: state.type ?? 'unknown',
        ...(state.code ? { tsOwner: state.code } : { note: 'TheWorld.state has no signal of it yet' }),
      });
      return state.type ? { ...temporary, valueType: state.type } : unknown;
    }
    const base = expression(node.base, scope);
    const name = node.identifier?.name ?? stringValue(node.index);
    if (name === undefined) {
      expression(node.index, scope);
      return base.receiver === 'entities' ? foundEntity(base.found) : unknown;
    }
    if (base.receiver === 'module') {
      const fn = luaModuleFunction(base.module, name);
      return fn ? { receiver: 'module-function', module: base.module, name, fn } : unknown;
    }
    if (base.receiver === 'record') {
      const valueType = node.type === 'MemberExpression' ? recordField(base.record, name) : undefined;
      // A field of a record that may be nil reads through `?.`.
      return valueType ? { ...temporary, valueType, recordField: true, optionalBase: base.optional } : unknown;
    }
    if (base.receiver === 'payload') {
      return payloadField(base.payload, node.type === 'MemberExpression' ? name : undefined);
    }
    if (base.receiver === 'components') {
      return component(name === basename(file, '.lua') && className ? className : componentName(name));
    }
    // A named DST handle also identifies the receiver on loop variables such as v.AnimState.
    if (base.receiver === 'EntityScript' || base === unknown || base.kind === 'snapshot') {
      if (isEngineField(name) || name === 'Network' || name === 'sg') {
        return { receiver: name };
      }
      if (name === 'components') {
        return { receiver: 'components' };
      }
    }
    if (base.receiver !== 'component' && base.receiver !== 'EntityScript') {
      return unknown;
    }
    const owner = (base.owner ?? 'EntityScript') + '.' + name;
    if (typing) {
      observe(reads, owner, node);
    }
    const mapping = stateField(owner);
    const inherited = base.receiver === 'component' ? undefined : ownerMember('PrefabInstance.' + name)?.type;
    const declared =
      base.receiver === 'component' || inherited
        ? undefined
        : declaredField(base, name, !collecting && handles.get(owner)?.receiver === 'Task');
    // In the component's own file its Lua says what the field holds.
    const isOwnFile = className && base.owner?.toLowerCase() === className.toLowerCase();
    const isEntity = base.receiver === 'component' && !isOwnFile && holdsEntity(base.owner, name);
    const fullType = isEntity
      ? 'PrefabInstance'
      : base.receiver === 'component'
        ? componentClass(base.owner)?.properties.get(name)
        : (inherited ?? declared?.type);
    // An alias is spelled out only where the field is called.
    const ts = fullType?.split(' = ')[0];
    const optional =
      base.receiver === 'component' ? componentClass(base.owner)?.optional.has(name) : declared?.optional;
    const own = base.receiver !== 'component' || !className || base.owner.toLowerCase() === className.toLowerCase();
    // Of a component that is not ported, the Lua alone tells the type and the setter, also to a file of no component.
    const isUnported =
      base.receiver === 'component' && (!className || !own) && !collecting && !isPortedComponent(base.owner);
    const foreign =
      (!own || isUnported) && readOthers && lua && !collecting ? foreignFields(lua, base.owner)(name) : undefined;
    const isInst = name === 'inst' && base.receiver === 'component';
    const engineType = base.receiver === 'EntityScript' ? ENTITY_FIELDS.get(name) : undefined;
    const luaType = engineType ?? foreign?.type ?? fieldTypes.get(owner);
    const type = isInst ? 'EntityScript' : ts ? ts + (optional ? ' | undefined' : '') : luaType;
    const setter = access === 'write' ? (foreign?.setter ?? setters.get(owner)) : undefined;
    const right = access === 'write' ? typeName(valueNode, value) : undefined;
    if (typing && right && !value?.inputs?.includes(owner) && value?.owner !== owner) {
      observe(assigned, owner, right);
    }
    record(node, scope, {
      kind: 'lua-retained',
      owner,
      access,
      ...typeOf(mapping),
      type: type ?? 'unknown',
      ...(right ? { assigned: right } : {}),
      ...(setter
        ? { setter: { ...setter, ...(foreign ? { file: `components/${base.owner.toLowerCase()}.lua` } : {}) } }
        : {}),
      ...(value ? inputs([value]) : {}),
      ...(isUnported ? { note: `component ${base.owner} is not ported` } : {}),
    });
    if (name === 'inst' && base.receiver === 'component') {
      return entity;
    }
    if (collecting && access === 'write' && value !== nil) {
      const next =
        value?.receiver && (value.receiver === 'component' ? component(value.owner) : { receiver: value.receiver });
      const known = handles.get(owner);
      const agrees = !handles.has(owner) || (known?.receiver === next?.receiver && known?.owner === next?.owner);
      handles.set(owner, agrees ? next : undefined);
    }
    const handle = handles.get(owner);
    const held = typesOfField({
      component: base.receiver === 'component' ? base.owner : undefined,
      name,
      mapped: mapping?.valueType,
      declared: ts,
      optional: base.receiver === 'component' ? optional : (entityField(name) ?? declared)?.optional,
      lua: luaType,
    });
    const nilable = ts && ts + (optional && !ts.endsWith('undefined') ? ' | undefined' : '');
    // TS may hold the task as something else, such as a cancel function: the type says so to the drafter.
    if (TASK_TYPE.test(ts) || (!collecting && handle?.receiver === 'Task')) {
      return {
        receiver: 'Task',
        field: true,
        ...held,
        ...(ts ? { tsType: nilable } : {}),
        ...(declared ? { declared } : {}),
      };
    }
    // Restrict shared EntityScript field inference to confirmed network constructors.
    if (
      !collecting &&
      handle &&
      (base.receiver === 'component' || handle.receiver === 'netvar' || handle.receiver === 'net_event')
    ) {
      return { ...handle, ...held };
    }
    const tsType = fullType;
    if (isEntity) {
      return { ...snapshot(owner), ...entity, typeSource: 'ts', types: ['EntityScript', 'undefined'] };
    }
    return {
      ...snapshot(owner),
      ...held,
      ...(declared ? { declared } : {}),
      ...typeOf(mapping),
      ...(tsType ? { tsType } : {}),
      ...(luaType && luaType !== 'unknown' ? { luaType } : {}),
    };
  }

  function functionValue(node) {
    return { ...luaFunction, params: node.parameters.map(({ name }) => name ?? '...') };
  }

  /** The type of a value as a hint prints it: what Lua's text gives first, then the ported declaration it comes from. */
  function typeName(node, value = unknown) {
    switch (node?.type) {
      case 'NilLiteral':
        return 'nil';
      case 'StringLiteral':
        return JSON.stringify(stringValue(node));
      case 'VarargLiteral':
        return '...';
      case 'TableConstructorExpression':
        return tableType(node);
      case 'LogicalExpression':
        if (node.operator === 'or') {
          // `a or b` is never a's nil, and never its false unless b is boolean too.
          const left = typeName(node.left, facts.get(node.left))
            .split(' | ')
            .filter(type => type !== 'undefined' && type !== 'nil');
          return union([...left, typeName(node.right, facts.get(node.right))]);
        }
        // A false or nil guard is the result of `a and b`.
        return union([typeName(node.right, facts.get(node.right)), 'nil']);
      case 'CallExpression':
        if (node.base.type === 'Identifier' && ['Vector3', 'Point'].includes(node.base.name) && !node.base.isLocal) {
          return 'Vector3';
        }
        if (node.base.base?.name === 'math' && !node.base.base.isLocal) {
          return 'number';
        }
        break;
      case 'BinaryExpression':
        // Vectors overload arithmetic, so both operands have to be numbers.
        if (
          value.valueType === undefined &&
          [node.left, node.right].every(side => isNumber(typeName(side, facts.get(side))))
        ) {
          return 'number';
        }
        break;
      default:
    }
    if (value.valueType === 'function') {
      return `function(${(value.params ?? []).join(', ')})`;
    }
    const named = value.valueType ?? value.tsType ?? value.luaType;
    if (named) {
      return value.unit && value.unit !== 'ratio' ? `${named} (${value.unit})` : named;
    }
    if (value.receiver === 'component') {
      return value.owner;
    }
    return value.receiver === 'payload' ? 'table' : (value.receiver ?? 'unknown');
  }
  function tableType(node) {
    const fields = node.fields.map(field => {
      const type = typeName(field.value, facts.get(field.value));
      return field.type === 'TableKeyString'
        ? `${field.key.name}: ${type}`
        : field.type === 'TableKey'
          ? `[${typeName(field.key, facts.get(field.key))}]: ${type}`
          : type;
    });
    // A list of one type prints it once with its length.
    const list = fields.length > 1 && node.fields.every(field => field.type === 'TableValue');
    if (list && new Set(fields).size === 1) {
      return `{ ${fields[0]} × ${fields.length} }`;
    }
    return fields.length ? `{ ${fields.join(', ')} }` : '{}';
  }
  /** The argument types in order. A final call or `...` expands: a known multi-value read takes its places. */
  function argumentsOf(args, values) {
    const types = args.filter(Boolean).flatMap((arg, i) => {
      const value = values[i] ?? unknown;
      if (i === args.length - 1 && value.arity) {
        return Array.from({ length: value.arity }, () =>
          typeName(undefined, { valueType: 'number', unit: value.unit }),
        );
      }
      const type = typeName(arg, value);
      // An unknown final call, such as `pos:Get()`, can return several values.
      return [i === args.length - 1 && type === 'unknown' && /Call/.test(arg.type) ? '...unknown' : type];
    });
    return { args: types };
  }
  /** The callee's declaration: the ported TS signature, or the Lua parameter names when there is none. */
  function calleeOf(base, method, tsOwner, arity) {
    const ts = base.receiver === 'component' ? componentMethod(base.owner, method) : ownerMember(tsOwner, arity);
    if (ts?.signature) {
      // A differently named project method takes its own arguments, so only a namesake's count is comparable.
      const namesake = base.receiver === 'component' || tsOwner.toLowerCase().endsWith('.' + method.toLowerCase());
      return {
        signature: ts.signature,
        ...(namesake ? { accepts: [ts.required, Number.isFinite(ts.accepted) ? ts.accepted : null] } : {}),
      };
    }
    const params =
      base.receiver === 'component'
        ? lua?.componentMethod(base.owner, method)
        : base.receiver === 'EntityScript'
          ? lua?.entityMethod(method)
          : undefined;
    return params ? { luaParams: params } : {};
  }
  /** `fn(...)`, `self.onfn(...)`: a call of a function value, which has no receiver to look up. */
  function recordFunctionCall(node, scope, base, args, values) {
    const callee = node.base;
    const root = callee.type === 'Identifier' ? callee.name : callee.base?.name;
    const standard = callee.type === 'Identifier' ? STANDARD : STANDARD_TABLES;
    if (standard.has(root) && !scope.bindings.has(root)) {
      return;
    }
    const global = callee.type === 'Identifier' && !scope.bindings.has(callee.name);
    const luaParams = base.params ?? (global ? lua?.globalFunction(callee.name) : undefined);
    record(node, scope, {
      kind: 'function',
      access: 'call',
      owner: base.owner ?? luaText(source, callee),
      ...argumentsOf(args, values),
      ...(base.tsType ? { signature: ': ' + base.tsType } : luaParams ? { luaParams } : {}),
      ...inputs(values),
    });
  }

  function call(node, scope) {
    const method = node.base.indexer === ':' ? node.base.identifier.name : undefined;
    const base = expression(method ? node.base.base : node.base, scope);
    const args = Array.isArray(node.arguments) ? node.arguments : [node.arguments ?? node.argument];
    const values = args.map(arg => expression(arg, scope));
    if (!method) {
      if (base.receiver === 'module-function') {
        const { module, name, fn } = base;
        record(node, scope, {
          kind: 'module',
          access: 'call',
          api: module + '.' + name,
          tsOwner: fn.tsName + ' (' + fn.path + ')',
          method: name,
          ...argumentsOf(args, values),
          ...inputs(values),
        });
        return {
          ...temporary,
          receiver: 'record',
          owner: module + '.' + name,
          record: fn.record,
          optional: fn.optional,
          ...inputs(values),
        };
      }
      if (
        node.base.type === 'Identifier' &&
        node.base.name === 'require' &&
        !scope.bindings.has('require') &&
        luaModule(stringValue(args[0]))
      ) {
        return { receiver: 'module', module: stringValue(args[0]) };
      }
      if (
        node.base.type === 'MemberExpression' &&
        node.base.base.name === 'math' &&
        !scope.bindings.has('math') &&
        ['min', 'max', 'abs', 'ceil', 'floor', 'sqrt'].includes(node.base.identifier.name)
      ) {
        const unit =
          node.base.identifier.name !== 'sqrt' && values.length && values.every(v => v.unit === values[0].unit)
            ? values[0].unit
            : undefined;
        return { ...temporary, ...numeric, unit, ...inputs(values) };
      }
      if (node.base.type === 'Identifier' && !scope.bindings.has(node.base.name)) {
        const receiver = networkReceiver(node.base.name);
        if (receiver) {
          return { receiver };
        }
        if (['SpawnPrefab', 'CreateEntity'].includes(node.base.name)) {
          return entity;
        }
        if (['ipairs', 'pairs'].includes(node.base.name) && values[0]?.receiver === 'entities') {
          return { receiver: 'iterator', found: values[0].found };
        }
      }
      recordFunctionCall(node, scope, base, args, values);
      return unknown;
    }
    if (base.receiver === 'TheSim' && method === 'FindEntities') {
      const found = candidatesOf(node);
      if (found) {
        record(node, scope, {
          kind: 'query',
          access: 'read',
          owner: 'TheSim.FindEntities',
          inputs: [candidateNames(found)],
        });
      }
      return { receiver: 'entities', found };
    }
    if (base.receiver === 'TheSim' && method === 'CountEntities') {
      record(node, scope, {
        kind: 'query',
        access: 'read',
        owner: 'TheSim.CountEntities',
        ...typeOf(numeric),
        ...argumentsOf(args, values),
      });
      return { ...temporary, ...numeric };
    }
    const info = receiverAPI(base, method);
    const api =
      (base.receiver === 'component' ? base.owner : (base.receiver ?? luaText(source, node.base.base))) + ':' + method;

    const { result, kind, owner, access, tsOwner, note } = info ?? unknown;
    // `inst.MakeNewHome = MakeNewHome` in this file: no method of EntityScript.
    const prefabFunction =
      !info && base.receiver === 'EntityScript' && fieldTypes.get(`EntityScript.${method}`)?.startsWith('function');
    const isMissing = !info && base.receiver === 'component' && lacksComponentMethod(base.owner, method);
    // An entity of a class of its own, as SpawnPrefab("collapse_small") gives, has the methods that class declares.
    const [held, ...rest] = nodeType(node.base.base)?.atoms.filter(atom => atom !== 'nil') ?? [];
    const own = !info && held && !rest.length ? subclassMethod(held, method) : undefined;
    const missing = isMissing && !isPortedComponent(base.owner) ? `component ${base.owner} is not ported` : undefined;
    record(node, scope, {
      kind,
      owner,
      tsOwner,
      ...(isMissing ? { noMethod: true } : {}),
      ...((note ?? missing) ? { note: note ?? missing } : {}),
      ...typeOf(result),
      method,
      ...argumentsOf(args, values),
      ...calleeOf(base, method, tsOwner, args.length),
      ...(own ? { kind: 'function', ...own } : {}),
      ...(prefabFunction
        ? { kind: 'function', owner: `EntityScript.${method}`, note: 'the function the prefab gives inst' }
        : {}),
      access: access ?? 'call',
      api,
      ...inputs(values),
    });
    if (result?.receiver) {
      return result;
    }
    if (info?.access === 'read' || result?.valueType) {
      return { ...snapshot(info.owner), ...result };
    }
    return result ?? unknown;
  }

  function expression(node, scope) {
    const value = evaluate(node, scope);
    if ((typing || !collecting) && node) {
      facts.set(node, value);
    }
    return value;
  }
  function evaluate(node, scope) {
    if (!node) {
      return unknown;
    }
    switch (node.type) {
      case 'Identifier':
        return lookup(node, scope);
      case 'NumericLiteral':
        return { ...temporary, ...numeric };
      case 'BooleanLiteral':
        return { ...temporary, ...boolean };
      case 'StringLiteral':
        return { ...temporary, valueType: 'string' };
      case 'NilLiteral':
        return nil;
      case 'BinaryExpression':
      case 'UnaryExpression': {
        const values = childNodes(node).map(child => expression(child, scope));
        return { ...temporary, ...inputs(values), ...operatorType(node.operator, ...values) };
      }
      case 'LogicalExpression': {
        const left = expression(node.left, scope);
        const right = expression(node.right, scope);
        const types = logicalTypes(node.operator, typesOf(left), typesOf(right));
        // Values of different units have no unit together; the drafter leaves such a choice out.
        const unit = node.operator === 'and' || !left.unit ? right.unit : left.unit;
        const result = {
          ...temporary,
          ...inputs([left, right]),
          ...(types ? { types } : {}),
          ...(unit ? { unit } : {}),
        };
        const read = derivedRead(node, right.owner);
        if (read) {
          return { ...temporary, ...typeOf(right), ...inputs([left, right]), read };
        }
        // `record and record.field or default`: the field unless the record or the field is nil, as `?.` and `??` read
        // it. A boolean field could be false, which `??` would keep, so only other value types qualify.
        const guarded = node.left.type === 'LogicalExpression' && left.guardedField;
        if (
          node.operator === 'or' &&
          guarded &&
          right.valueType &&
          guarded.replace(' | undefined', '') === right.valueType
        ) {
          return { ...temporary, valueType: right.valueType, ...inputs([left, right]), nilDefault: true };
        }
        if (
          node.operator === 'and' &&
          left.receiver === 'record' &&
          right.recordField &&
          !right.valueType.includes('boolean') &&
          node.left.type === 'Identifier' &&
          node.right.type === 'MemberExpression' &&
          node.right.base.type === 'Identifier' &&
          node.right.base.name === node.left.name
        ) {
          return { ...result, guardedField: right.valueType };
        }
        // Lua's guarded value: predicate and value or nil.
        if (node.operator === 'and') {
          // A guard can return false or nil, so its value need not have the RHS type.
          if (right.receiver || (right.valueType === 'boolean' && left.valueType === 'boolean')) {
            return right;
          }
          return result;
        }
        if (left.valueType === 'boolean' && right.valueType === 'boolean') {
          return { ...temporary, ...boolean, ...inputs([left, right]) };
        }
        if (
          (right === nil && left.receiver) ||
          (left.receiver && left.receiver === right.receiver && left.owner === right.owner)
        ) {
          return left;
        }
        return result;
      }
      case 'MemberExpression':
      case 'IndexExpression':
        return field(node, scope, 'read');
      case 'CallExpression':
      case 'StringCallExpression':
      case 'TableCallExpression':
        return call(node, scope);
      case 'FunctionDeclaration':
        visitFunction(node, scope);
        return functionValue(node);
      case 'TableKeyString':
        return expression(node.value, scope);
      default:
        for (const child of childNodes(node)) {
          expression(child, scope);
        }
        return temporary;
    }
  }

  function assign(node, scope) {
    // Evaluate the complete RHS before introducing locals (local inst = inst, parallel swaps).
    const values = node.init.map(value => expression(value, scope));
    node.variables.forEach((variable, i) => {
      let value = values[i] ?? (node.init.length ? unknown : unset);
      const last = node.init.at(-1);
      // A single Lua binding takes the first result. Only the final RHS expands.
      if (
        value.arity ||
        (i >= values.length && last?.type === 'CallExpression' && i - values.length + 1 < values.at(-1)?.arity)
      ) {
        value = { ...(i >= values.length ? values.at(-1) : value), valueType: 'number', arity: undefined };
      }
      if (variable.type !== 'Identifier') {
        const written = field(variable, scope, 'write', value, i < values.length ? node.init[i] : undefined);
        if (!collecting) {
          facts.set(variable, written);
        }
        return;
      }
      const local = node.type === 'LocalStatement';
      const previous = scope.bindings.get(variable.name);
      if (!local && !previous) {
        return;
      }
      const site = record(variable, scope, {
        kind: value.kind ?? 'alias',
        ...typeOf(value),
        owner: value.owner ?? value.receiver,
        ...(value.inputs ? { inputs: value.inputs } : {}),
        access: local ? 'bind' : 'assign',
      });
      const declaration = local ? site : previous.site;
      if (declaration) {
        localTypes.set(declaration, [...(localTypes.get(declaration) ?? []), typesOf(value)]);
      }
      if (!local && previous.site) {
        previous.site.reassigned = true;
        bindings.set(variable, previous.site);
      }
      if (!local && previous.scope.fn !== scope.fn && previous.site) {
        previous.site.captured = true;
      }
      const outer = local || previous.scope !== scope ? (local ? undefined : previous) : previous.outer;
      for (let around = outer; around; around = around.outer) {
        around.value = afterBranch(around.value, value);
      }
      bind(scope, variable.name, value, local ? site : previous.site, outer);
    });
  }

  function block(body, scope) {
    for (const node of body) {
      switch (node.type) {
        case 'LocalStatement':
        case 'AssignmentStatement':
          assign(node, scope);
          break;
        case 'FunctionDeclaration':
          if (node.isLocal) {
            bind(scope, node.identifier.name, functionValue(node));
          }
          visitFunction(node, scope);
          break;
        case 'IfStatement':
          for (const clause of node.clauses) {
            expression(clause.condition, scope);
            const inner = nested(scope);
            for (const [name, component] of testedComponents(clause.condition)) {
              narrow(inner, name, component);
            }
            block(clause.body, inner);
          }
          break;
        case 'ForGenericStatement':
        case 'ForNumericStatement':
        case 'WhileStatement':
        case 'RepeatStatement':
        case 'DoStatement': {
          const inner = nested(scope);
          if (node.type === 'ForGenericStatement') {
            const [iterator] = node.iterators.map(item => expression(item, scope));
            node.variables.forEach((v, i) =>
              bind(inner, v.name, i === 1 && iterator.receiver === 'iterator' ? foundEntity(iterator.found) : unknown),
            );
          } else if (node.type === 'ForNumericStatement') {
            for (const bound of [node.start, node.end, node.step]) {
              expression(bound, scope);
            }
            bind(inner, node.variable.name, temporary);
          } else if (node.type === 'WhileStatement') {
            expression(node.condition, scope);
          }
          block(node.body, inner);
          if (node.type === 'RepeatStatement') {
            expression(node.condition, inner);
          }
          break;
        }
        default:
          expression(node, scope);
      }
    }
  }
  const scan = () => block(chunk.body, { bindings: new Map(), within: 'main chunk' });
  scan();
  typing = true;
  scan();
  fieldTypes = new Map(
    [...new Set([...assigned.keys(), ...reads.keys()])].map(owner => {
      const values = [...(assigned.get(owner) ?? [])];
      // The type table settles what the assignments leave open (a value of no known type, a field that is only ever
      // nil here and set elsewhere), from the values and uses of the whole file; their text keeps literals and units.
      const open = !values.length || values.includes('unknown') || values.every(type => type === 'nil');
      const settled = values.filter(type => type !== 'unknown');
      const table = open ? hintTypes([...(reads.get(owner) ?? [])].map(nodeType)) : [];
      const added = table.filter(type => type !== 'nil' && !settled.some(known => covers(known, type)));
      return [owner, fieldType([...settled, ...(open && !added.length ? ['unknown'] : added)])];
    }),
  );
  typing = false;
  collecting = false;
  scan();
  sites.sort((a, b) => a.line - b.line || a.column - b.column);
  /** The hints of a node, without those inside the functions of `apart`, whose statements have their own. */
  function hints(node, apart = []) {
    const lines = new Set();
    const constants = new Set();
    walkLua(node, child => {
      const site = index.get(child);
      if (apart.some(fn => child !== fn && child.range[0] >= fn.range[0] && child.range[1] <= fn.range[1])) {
        return;
      }
      if (!site || (site.kind === 'temporary' && !site.inputs && !site.captured)) {
        return;
      }
      const { kind, access, owner, api, tsOwner } = site;
      const note = site.note ? ' (' + site.note + ')' : '';
      if (kind === 'constant') {
        constants.add(`${owner} ${constantText(site.value)}${note}`);
        return;
      }
      const fieldTypeText = site.type ? ': ' + site.type : '';
      const written = site.assigned && site.assigned !== site.type ? ' = ' + site.assigned : '';
      const { setter } = site;
      const setterText = setter
        ? ` (runs setter${setter.name ? ' ' + setter.name : ''}, ${setter.file ?? 'Lua'}${setter.file ? ':' : ' '}${setter.line}: ${SETTER_LABELS[setter.does]})`
        : '';
      const local = access === 'bind' || access === 'assign';
      const called = site.args ? '(' + site.args.join(', ') + ')' : '';
      const target = local ? site.expression : (owner ?? api);
      // A state owner such as Entity.tags does not name the method that reads or writes it.
      const direct = !site.method || /[.:]([^.:]+)$/.exec(target)?.[1] === site.method;
      const name = target + (direct ? called : ' via ' + site.method + called);
      const details = local && owner ? ' ← ' + owner : site.inputs ? ' ← ' + site.inputs.join(', ') : '';
      const [tsName, ...tsPath] = (tsOwner ?? '').split(' (');
      const ts = tsOwner
        ? ' → ' + tsName + (site.signature ?? '') + (tsPath.length ? ' (' + tsPath.join(' (') : '')
        : site.signature
          ? ' → ' + target + site.signature
          : '';
      const luaCall = [
        ...(site.luaParams ? ['(' + site.luaParams.join(', ') + ')'] : []),
        ...(site.luaReturns ? [site.luaReturns] : []),
      ];
      const luaCallee = luaCall.length ? ` [Lua${site.luaParams ? ' ' : ': '}${luaCall.join(': ')}]` : '';
      const [required, accepted] = site.accepts ?? [];
      const count = site.args?.length;
      const mismatch =
        site.accepts &&
        !site.args.some(type => type.startsWith('...')) &&
        (count < required || (accepted !== null && count > accepted))
          ? ` (passes ${count}, TS takes ${required === accepted ? required : `${required}-${accepted ?? 'any'}`})`
          : '';
      const capture = site.captured ? ' (captured)' : '';
      lines.add(
        `// State: ${site.noMethod ? 'no TS method' : `${kind} ${access}`} ${name}${fieldTypeText}${written}${setterText}${details}${ts}${luaCallee}${mismatch}${capture}${note}`.replace(
          /\s+/g,
          ' ',
        ),
      );
    });
    return [...lines, ...(constants.size ? [`// State: constant ${[...constants].join(', ')}`] : [])];
  }
  return {
    file,
    source,
    sites,
    /** The DST scripts directory, for drafts that read other Lua files (fx.lua's effects). */
    luaRoot,
    /** A field of this file's component: the type its Lua values give it, and its property setter. */
    field: name => ({
      type: fieldTypes.get(`${className}.${name}`),
      setter: setters.get(`${className}.${name}`),
    }),
    hints,
    site: node => index.get(node),
    fact: node => facts.get(node),
    binding: node => bindings.get(node),
    /** The types a value may have; a local that is assigned again has those of all its values. */
    types: node => {
      const declaration = bindings.get(node);
      return declaration?.reassigned ? unionTypes(localTypes.get(declaration)) : typesOf(facts.get(node));
    },
  };
}

/** The same AST nodes must be used for the scan and the per-hole lookups. */
export function scaffoldState(source, file, chunk, { stateHints, stateDrafts, luaRoot, callbacks }) {
  if (!stateHints && !stateDrafts) {
    return undefined;
  }
  return { ...analyzeState(source, file, chunk, luaRoot, true, callbacks), strict: stateDrafts };
}
