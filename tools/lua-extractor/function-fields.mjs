/**
 * Fields of an entity that hold a list, or a function: the slots PrefabInstance declares, such as OnSave, and the fields a prefab
 * without a TS class gives its entity, `inst._onremove = function(...) ... end`, which its interface declares.
 */
import { LIST_FIELD, listFields } from './list-fields.mjs';
import { returnsValue, walkLua } from './lua-source.mjs';
import { instanceField } from './prefab-callbacks.mjs';
import { isInstance } from './scaffold-types.mjs';
import { fieldOwners, fieldWrites } from './spawn-prefab.mjs';
import { entityMemberNames, entitySlots } from './ts-components.mjs';
import { memberOf, variableOf } from './lua-bindings.mjs';
import { ENTITY_TYPE, nodeType } from './node-types.mjs';
import { stringValue } from './lua-eval.mjs';

/** `(inst: A, data: unknown): void` of a field that holds any of `functions`. */
function signatureOf(functions, parametersOf, returnsOf) {
  const lists = functions.map(parametersOf);
  const longest = lists.reduce((a, b) => (b.length > a.length ? b : a));
  const parameters = longest.map(({ name, type }, index) => {
    const isSame = lists.every(list => !list[index] || list[index].type === type);
    return `${name}: ${isSame ? (type ?? 'unknown') : 'unknown'}`;
  });
  const [returns, ...others] = functions.map(returnsOf);
  const result = functions.some(fn => returnsValue(fn.body))
    ? others.every(type => type === returns)
      ? (returns ?? 'unknown')
      : 'unknown'
    : 'void';
  return {
    text: `(${parameters.join(', ')}): ${result}`,
    parameters: parameters.length,
    signature: {
      types: longest.map(({ type }, index) => (parameters[index].endsWith(': unknown') ? 'unknown' : type)),
      returns: result,
    },
  };
}

/**
 * Declares the fields of unported prefabs that only ever hold a function of the file or nil: adds their TS method
 * signatures as `functions` to the members of the callbacks' instances, and to `fields` of the instances.
 * `parametersOf(fn)` gives `{ name, type }` of each parameter, without a type for an unknown one, and `returnsOf(fn)` the
 * plain TS type of what it returns, undefined for another.
 */
export function declareFunctionFields(chunk, callbacks, parametersOf, returnsOf = () => undefined) {
  const functions = new Map();
  const changed = new Set();
  const define = (id, fn) => {
    if (id !== undefined) {
      if (functions.has(id)) {
        changed.add(id);
      }
      functions.set(id, fn);
    }
  };
  walkLua(chunk, node => {
    if (node.type === 'FunctionDeclaration' && node.identifier) {
      define(variableOf(node.identifier) ?? memberOf(node.identifier), node);
    } else if (node.type === 'LocalStatement' || node.type === 'AssignmentStatement') {
      node.variables.forEach((variable, index) => {
        const id = variableOf(variable) ?? memberOf(variable);
        if (node.init[index]?.type === 'FunctionDeclaration') {
          define(id, node.init[index]);
        } else if (node.type === 'AssignmentStatement') {
          changed.add(id);
        }
      });
    }
  });
  const functionOf = node => {
    const id = node && (variableOf(node) ?? memberOf(node));
    return node?.type === 'FunctionDeclaration' ? node : changed.has(id) ? undefined : functions.get(id);
  };
  const owners = fieldOwners(callbacks);
  const signatures = new Map();
  for (const [name, writes] of fieldWrites(chunk)) {
    const values = writes.filter(({ value }) => value?.type !== 'NilLiteral').map(({ value }) => functionOf(value));
    const isTaken = entityMemberNames().has(name);
    const isPlain = values.every(fn => fn && fn.parameters.every(({ type }) => type === 'Identifier'));
    if (isTaken || !values.length || !isPlain) {
      continue;
    }
    signatures.set(name, signatureOf(values, parametersOf, returnsOf));
    for (const { target } of writes) {
      for (const member of owners.get(variableOf(target.base))?.members ?? []) {
        (member.functions ??= new Map()).set(name, signatures.get(name).text);
      }
    }
  }
  for (const instance of owners.values()) {
    const shared = [...signatures].filter(([name]) => instance.members.every(({ functions }) => functions?.has(name)));
    const type = instance.members.length > 1 && !instance.alias ? `(${instance.type})` : instance.type;
    instance.fields = new Map([
      ...(instance.fields ?? []),
      ...shared.map(([name, { parameters, signature }]) => [
        name,
        { type: `${type}["${name}"]`, optional: true, isFunction: true, parameters, signature },
      ]),
    ]);
  }
}

/**
 * Declares the fields of unported prefabs that hold a list (see listFields). Adds them as `lists` to the members of the callbacks' instances and to their `fields`.
 */
export function declareListFields(chunk, callbacks) {
  const owners = fieldOwners(callbacks);
  const names = listFields(chunk);
  walkLua(chunk, node => {
    const name = node.type === 'MemberExpression' && node.identifier.name;
    if (names.has(name)) {
      for (const member of owners.get(variableOf(node.base))?.members ?? []) {
        if (!member.functions?.has(name) && !member.spawned?.has(name)) {
          (member.lists ??= new Set()).add(name);
        }
      }
    }
  });
  for (const instance of owners.values()) {
    const [first, ...others] = instance.members.map(({ lists }) => lists ?? new Set());
    const shared = [...first].filter(name => others.every(names => names.has(name)));
    instance.fields = new Map([...(instance.fields ?? []), ...shared.map(name => [name, LIST_FIELD])]);
  }
}

/** The TS types of the type table's atoms (lua-types types.mjs) that a plain value field can hold. */
const VALUE_ATOMS = new Map([
  ['number', 'number'],
  ['string', 'string'],
  ['boolean', 'boolean'],
  ['true', 'boolean'],
  ['false', 'boolean'],
]);
const tsOfAtom = atom => VALUE_ATOMS.get(atom) ?? (ENTITY_TYPE.test(atom) ? 'PrefabInstance' : undefined);

/**
 * Declares the other fields of unported prefabs whose values the type table settles: those the file reads or writes on
 * a callback's entity, and that every typed read and write gives a number, a string, a boolean or an entity. Reads and
 * writes it cannot type (`unknown`) do not count; a table or a function on any of them leaves the field undeclared.
 * A field is optional unless every construction of the prefab sets it (constructorFields) and nothing in the file
 * clears it. Adds them as `values` (name → `{ type, optional }`) to the members of the callbacks' instances, and to
 * their `fields`.
 */
export function declareValueFields(chunk, callbacks) {
  const owners = fieldOwners(callbacks);
  const found = new Map();
  walkLua(chunk, node => {
    if (node.type !== 'MemberExpression' || node.indexer !== '.') {
      return;
    }
    const { name } = node.identifier;
    const instance = owners.get(variableOf(node.base));
    if (!instance || entityMemberNames().has(name)) {
      return;
    }
    const field = found.get(name) ?? { types: new Set(), other: false, members: new Set() };
    found.set(name, field);
    instance.members.forEach(member => field.members.add(member));
    for (const atom of nodeType(node)?.atoms ?? []) {
      if (atom === 'nil' || atom === 'unknown') {
        continue;
      }
      const type = tsOfAtom(atom);
      if (type) {
        field.types.add(type);
      } else {
        field.other = true;
      }
    }
  });
  // A field the file ever clears may be absent; one the construction always sets otherwise is present.
  const cleared = new Set(
    [...fieldWrites(chunk)]
      .filter(([, writes]) =>
        writes.some(({ value }) => !value || value.type === 'NilLiteral' || nodeType(value)?.atoms.includes('nil')),
      )
      .map(([name]) => name),
  );
  const constructed = constructorFields(chunk);
  const declared = new Map();
  for (const [name, { types, other, members }] of found) {
    if (other || !types.size) {
      continue;
    }
    const type = [...types].sort().join(' | ');
    declared.set(name, type);
    for (const member of members) {
      if (!member.functions?.has(name) && !member.spawned?.has(name) && !member.lists?.has(name)) {
        const optional = cleared.has(name) || !constructed.get(member.id)?.has(name);
        (member.values ??= new Map()).set(name, { type, optional });
      }
    }
  }
  for (const instance of owners.values()) {
    const shared = [...declared].filter(([name]) => instance.members.every(({ values }) => values?.has(name)));
    instance.fields = new Map([
      ...(instance.fields ?? []),
      ...shared.map(([name, type]) => {
        const optional = instance.members.some(({ values }) => values.get(name).optional);
        const kind = type === 'PrefabInstance' ? 'entity' : types(type) === 1 ? type : undefined;
        return [name, kind ? { kind, type, optional, writable: true } : { type, optional }];
      }),
    ]);
  }
}

const types = type => type.split(' | ').length;

/** The local functions of a file by their variable. */
function localFunctions(chunk) {
  const functions = new Map();
  walkLua(chunk, node => {
    if (node.type === 'FunctionDeclaration' && node.isLocal && node.identifier?.type === 'Identifier') {
      functions.set(variableOf(node.identifier), node);
    } else if (node.type === 'LocalStatement') {
      node.init.forEach((init, index) => {
        if (init?.type === 'FunctionDeclaration') {
          functions.set(variableOf(node.variables[index]), init);
        }
      });
    }
  });
  return functions;
}

/**
 * The fields each prefab's construction always sets: per prefab ID, the names that a top-level statement of its
 * factory writes on the entity it makes (`local inst = CreateEntity()`, or the result of a local function that makes
 * one the same way, whose own top-level writes count too).
 */
function constructorFields(chunk) {
  const functions = localFunctions(chunk);
  const made = new Map();
  const fieldsOf = (fn, seen = new Set()) => {
    if (made.has(fn)) {
      return made.get(fn);
    }
    if (seen.has(fn)) {
      return new Set();
    }
    seen.add(fn);
    const entities = new Set();
    const names = new Set();
    for (const statement of fn.body) {
      if (statement.type === 'LocalStatement' && statement.variables.length === 1) {
        const [init] = statement.init;
        const made =
          init?.type === 'CallExpression' && init.base.type === 'Identifier'
            ? init.base.name === 'CreateEntity' && !init.base.isLocal
              ? new Set()
              : functions.has(variableOf(init.base))
                ? fieldsOf(functions.get(variableOf(init.base)), seen)
                : undefined
            : undefined;
        if (made) {
          entities.add(variableOf(statement.variables[0]));
          made.forEach(name => names.add(name));
        }
      }
      if (statement.type === 'AssignmentStatement') {
        statement.variables.forEach((target, index) => {
          const value = statement.init[index];
          if (
            target.type === 'MemberExpression' &&
            target.indexer === '.' &&
            entities.has(variableOf(target.base)) &&
            value &&
            value.type !== 'NilLiteral'
          ) {
            names.add(target.identifier.name);
          }
        });
      }
    }
    made.set(fn, names);
    return names;
  };
  const byPrefab = new Map();
  walkLua(chunk, node => {
    if (
      node.type === 'CallExpression' &&
      node.base.type === 'Identifier' &&
      node.base.name === 'Prefab' &&
      node.arguments[0]?.type === 'StringLiteral'
    ) {
      const factory = node.arguments[1];
      const fn = factory?.type === 'FunctionDeclaration' ? factory : functions.get(variableOf(factory));
      const id = stringValue(node.arguments[0]);
      if (fn && id !== undefined) {
        byPrefab.set(id, fieldsOf(fn));
      }
    }
  });
  return byPrefab;
}

/** The binding of a slot that PrefabInstance declares, without its name. */
export function slotField(entity, name) {
  const parameters = isInstance(entity) ? entitySlots().get(name) : undefined;
  return parameters === undefined
    ? undefined
    : { type: `PrefabInstance["${name}"]`, optional: true, isFunction: true, isSlot: true, parameters };
}

const PLAIN_RETURN = /^(?:(?:number|string|boolean|undefined)(?: \| |$))+$/;
/** A return type (return-types.mjs tableReturn) that a field's signature can name: of plain values only. */
export const plainReturn = ({ open, type }) => (!open && PLAIN_RETURN.test(type) ? type : undefined);

/** `(inst: X, enable: boolean) => boolean | undefined` of a class's field as `{ types, returns }`, or undefined. */
function classSignature(type) {
  const [, list, returns] = /^\(([^()<>{}]*)\) => ([^()=]+)$/.exec(type?.replace(/ \| undefined$/, '') ?? '') ?? [];
  return (
    returns && {
      types: list
        .split(', ')
        .filter(Boolean)
        .map(text => text.replace(/^\w+\??: /, '')),
      returns,
    }
  );
}

/**
 * `inst:MakeNewHome(...)` of a function that the prefab gives its entity, `inst.MakeNewHome = MakeNewHome`, as the call of
 * that field with the entity as its first argument (lua-api-map.md): `{ code, open, returns }`. The field is one that
 * declareFunctionFields declares, or that the class of a ported prefab does. A slot of PrefabInstance is not one: the
 * entity calls those itself. Undefined for another call, and for one with arguments that TS does not take.
 */
export function fieldCall(node, { bindingOf, read, hole, argument }) {
  if (node.type !== 'CallExpression' || node.base.type !== 'MemberExpression' || node.base.indexer !== ':') {
    return undefined;
  }
  const { name } = node.base.identifier;
  const entity = bindingOf(node.base.base);
  if (!isInstance(entity) || entityMemberNames().has(name)) {
    return undefined;
  }
  const field = entity.fields?.get(name);
  const declared = field ? undefined : instanceField(entity.members ?? [], name);
  const signature = field?.signature ?? (declared?.private ? undefined : classSignature(declared?.type));
  const args = node.arguments;
  if (
    !signature?.types.length ||
    args.length !== signature.types.length - 1 ||
    args.some(({ type }) => ['VarargLiteral', 'FunctionDeclaration'].includes(type))
  ) {
    return undefined;
  }
  let open = false;
  const written = args.map((arg, index) => {
    const type = signature.types[index + 1];
    const known = argument(arg, type === 'unknown' ? undefined : type);
    open ||= known === undefined;
    return known ?? hole(arg.loc.start.line, type);
  });
  const isOptional = field ? field.optional : declared.optional || / \| undefined$/.test(declared.type);
  const inst = read(entity);
  return {
    code: `${inst}.${name}${isOptional ? '!' : ''}(${[inst, ...written].join(', ')})`,
    open,
    returns: signature.returns,
  };
}
