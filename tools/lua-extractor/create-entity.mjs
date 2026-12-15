/**
 * Lua's `local inst = CreateEntity()` and `local inst = common(false)` in a prefab file as code, with the type of the
 * prefab that the function makes.
 */
import { stringValue } from './lua-eval.mjs';
import { walkLua } from './lua-source.mjs';
import { isInstance } from './scaffold-types.mjs';
import { variableOf } from './type-solver.mjs';

const isCreateEntity = node =>
  node.type === 'CallExpression' &&
  node.base.type === 'Identifier' &&
  node.base.name === 'CreateEntity' &&
  !node.base.isLocal &&
  node.arguments.length === 0;

/** Whether the function adds inventoryitem to the entity, and nothing that makes it a heavy object. */
function addsInventoryItem(fn, variable) {
  const added = new Set();
  walkLua(fn, node => {
    if (
      node.type === 'CallExpression' &&
      node.base.indexer === ':' &&
      node.base.identifier.name === 'AddComponent' &&
      variableOf(node.base.base) === variable
    ) {
      added.add(stringValue(node.arguments[0]));
    }
  });
  return added.has('inventoryitem') && !added.has('heavyobstaclephysics');
}

const entityBinding = (type, instance) => ({
  kind: 'entity',
  type,
  members: instance?.members,
  fields: instance?.fields,
  optional: false,
  unbound: true,
});

/**
 * The local functions of a file that make an entity and return it, as `common` in `local inst = common(false)`.
 * `functions` lists the module functions of the scaffold: `{ variable, fn, exportName, parameters }`, whose `parameters`
 * are the TS types of the Lua ones, undefined for a type parameter without a constraint.
 */
export function createEntityFunctions(chunk, functions) {
  const changed = new Set();
  walkLua(chunk, node => {
    if (node.type === 'AssignmentStatement') {
      node.variables.forEach(variable => changed.add(variableOf(variable)));
    }
  });
  const byVariable = new Map(
    functions.filter(({ variable }) => variable !== undefined && !changed.has(variable)).map(f => [f.variable, f]),
  );
  const calledBy = node => (node?.type === 'CallExpression' ? byVariable.get(variableOf(node.base)) : undefined);
  const results = new Map();
  /** `{ item }` of the entity the function makes, `item` when it is an item; undefined when it makes none. */
  const makes = entry => {
    if (!results.has(entry)) {
      results.set(entry, undefined); // A recursive call makes nothing known.
      results.set(entry, madeBy(entry.fn));
    }
    return results.get(entry);
  };
  const madeBy = fn => {
    const last = fn.body.at(-1);
    const result = last?.type === 'ReturnStatement' ? last.arguments[0] : undefined;
    const direct = calledBy(result);
    if (direct) {
      return makes(direct);
    }
    const variable = variableOf(result);
    const local = fn.body.find(
      node => node.type === 'LocalStatement' && variable !== undefined && variableOf(node.variables[0]) === variable,
    );
    const [init] = local?.init ?? [];
    const inner = calledBy(init);
    const made = inner ? makes(inner) : init && isCreateEntity(init) && {};
    return made ? { item: made.item || addsInventoryItem(fn, variable) } : undefined;
  };

  /** An argument as code for a parameter of type `type`: a literal, a name or a function of the file, else a hole. */
  const argument = (node, type, { bindingOf, hole }) => {
    const types = type?.split(' | ');
    const takes = name => !types || types.includes('unknown') || types.includes(name);
    const negative = node.type === 'UnaryExpression' && node.operator === '-' ? node.argument : undefined;
    if (node.type === 'StringLiteral' && stringValue(node) !== undefined && takes('string')) {
      return JSON.stringify(stringValue(node));
    }
    if (node.type === 'NumericLiteral' && takes('number')) {
      return String(node.value);
    }
    if (negative?.type === 'NumericLiteral' && takes('number')) {
      return `-${negative.value}`;
    }
    if (node.type === 'BooleanLiteral' && takes('boolean')) {
      return String(node.value);
    }
    if (node.type === 'NilLiteral' && takes('undefined')) {
      return 'undefined';
    }
    const binding = bindingOf(node);
    const isSame =
      binding &&
      (takes(undefined) ||
        (type === 'PrefabInstance' && isInstance(binding)) ||
        binding.type?.split(' | ').every(name => takes(name)));
    if (isSame && !(binding.optional && !takes('undefined'))) {
      return binding.name;
    }
    const named = byVariable.get(variableOf(node));
    return named && takes(undefined) ? named.exportName : hole(node.loc.start.line, type ?? 'unknown');
  };

  return {
    /**
     * `common(false)` as `{ code, item }` when the function it calls makes an entity, with the arguments that the Lua
     * omits as undefined. `names` are the TS names that hide a module function where the call is.
     */
    call(node, names, context) {
      const entry = calledBy(node);
      const made = entry && !names.has(entry.exportName) ? makes(entry) : undefined;
      if (!made) {
        return undefined;
      }
      const line = node.loc.start.line;
      const isOpen = type => type === undefined || /\b(?:undefined|unknown)\b/.test(type);
      const args = entry.parameters.map((type, index) =>
        node.arguments[index]
          ? argument(node.arguments[index], type, context)
          : isOpen(type)
            ? 'undefined'
            : context.hole(line, type),
      );
      return { ...made, code: `${entry.exportName}(${args.join(', ')})` };
    },
    /** `{ code, binding }` of `local target = common(false)`, as createdEntity. */
    local(target, value, instanceOf, names, context) {
      const call = this.call(value, new Set([...names, target.name]), context);
      if (!call) {
        return undefined;
      }
      const instance = instanceOf(target);
      const type = instance?.type ?? (call.item ? 'ItemEntity' : 'PrefabInstance');
      return { code: `${call.code} as ${type}`, binding: entityBinding(type, instance) };
    },
  };
}

/**
 * `{ code, binding }` of the entity that `value` creates for the local `target` of `fn`, or undefined for another value.
 * `instanceOf(target)` is the type of its prefabs (prefab-callbacks.mjs), if known. CreateEntity() makes a plain PrefabInstance: an
 * item or a prefab with a class is made by that class's constructor, which the port calls in the hole. The binding is
 * `unbound`: the manager gives the entity its world and position after the prefab's fn returns.
 */
export function createdEntity(fn, target, value, instanceOf, hole) {
  if (!isCreateEntity(value)) {
    return undefined;
  }
  const instance = instanceOf(target);
  const item = !instance && addsInventoryItem(fn, variableOf(target));
  const type = instance?.type ?? (item ? 'ItemEntity' : 'PrefabInstance');
  const binding = entityBinding(type, instance);
  if (item || instance?.members.some(member => member.from || member.item)) {
    return { code: hole(value.loc.start.line, type), binding };
  }
  return { code: `CreateEntity()${instance ? ` as ${type}` : ''}`, binding };
}
