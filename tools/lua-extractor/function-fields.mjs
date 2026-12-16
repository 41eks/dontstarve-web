/**
 * Fields of an entity that hold a list, or a function: the slots PrefabInstance declares, such as OnSave, and the fields a prefab
 * without a TS class gives its entity, `inst._onremove = function(...) ... end`, which its interface declares.
 */
import { LIST_FIELD, listFields } from './list-fields.mjs';
import { returnsValue, walkLua } from './lua-source.mjs';
import { isInstance } from './scaffold-types.mjs';
import { fieldOwners, fieldWrites } from './spawn-prefab.mjs';
import { entityMemberNames, entitySlots } from './ts-components.mjs';
import { memberOf, variableOf } from './type-solver.mjs';

/** `(inst: A, data: unknown): void` of a field that holds any of `functions`. */
function signatureOf(functions, parametersOf) {
  const lists = functions.map(parametersOf);
  const longest = lists.reduce((a, b) => (b.length > a.length ? b : a));
  const parameters = longest.map(({ name, type }, index) => {
    const isSame = lists.every(list => !list[index] || list[index].type === type);
    return `${name}: ${isSame ? (type ?? 'unknown') : 'unknown'}`;
  });
  return {
    text: `(${parameters.join(', ')}): ${functions.some(fn => returnsValue(fn.body)) ? 'unknown' : 'void'}`,
    parameters: parameters.length,
  };
}

/**
 * Declares the fields of unported prefabs that only ever hold a function of the file or nil: adds their TS method
 * signatures as `functions` to the members of the callbacks' instances, and to `fields` of the instances.
 * `parametersOf(fn)` gives `{ name, type }` of each parameter, without a type for an unknown one.
 */
export function declareFunctionFields(chunk, callbacks, parametersOf) {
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
    signatures.set(name, signatureOf(values, parametersOf));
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
      ...shared.map(([name, { parameters }]) => [
        name,
        { type: `${type}["${name}"]`, optional: true, isFunction: true, parameters },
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

/** The binding of a slot that PrefabInstance declares, without its name. */
export function slotField(entity, name) {
  const parameters = isInstance(entity) ? entitySlots().get(name) : undefined;
  return parameters === undefined
    ? undefined
    : { type: `PrefabInstance["${name}"]`, optional: true, isFunction: true, isSlot: true, parameters };
}
