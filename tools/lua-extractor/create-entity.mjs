/**
 * Lua's `local inst = CreateEntity()` and `local inst = common(false)` in a prefab file as code, with the type of the
 * prefab that the function makes.
 */
import { stringValue } from './lua-eval.mjs';
import { walkLua } from './lua-source.mjs';
import { knownArgument } from './entity-calls.mjs';
import { variableOf } from './lua-bindings.mjs';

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
 * are the TS types of the Lua ones, undefined for a type parameter without a constraint. `worldUsers` collects those
 * whose code reads `world`, TheWorld's services, which they take as a first parameter that the Lua does not have.
 */
export function createEntityFunctions(chunk, functions, worldUsers = new Set()) {
  const changed = new Set();
  // `inst._create_base_fn = CreateBase`: whoever calls the field has the Lua arguments only.
  const stored = new Set();
  walkLua(chunk, node => {
    if (node.type === 'AssignmentStatement') {
      node.variables.forEach(variable => changed.add(variableOf(variable)));
      node.init.filter(value => value.type === 'Identifier').forEach(value => stored.add(variableOf(value)));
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
  const argument = (node, type, context) =>
    knownArgument(node, type, context) ??
    (type === undefined ? byVariable.get(variableOf(node))?.exportName : undefined) ??
    context.hole(node.loc.start.line, type ?? 'unknown');

  const hasWorldName = fn => {
    let found = functions.some(({ exportName }) => exportName === 'world');
    // A function inside may have the name: what it reads is its own.
    const isWorld = node => node.type === 'Identifier' && node.name === 'world';
    found ||= fn.parameters.some(isWorld);
    const inner = [];
    walkLua(fn, node => {
      if (node !== fn && node.type === 'FunctionDeclaration') {
        inner.push(node.range);
      }
    });
    walkLua(fn, node => {
      found ||=
        isWorld(node) && node.isLocal === true && !inner.some(([a, b]) => a <= node.range[0] && node.range[1] <= b);
    });
    return found;
  };

  return {
    /** Whether the code of the function has been given its `world` parameter. */
    takesWorld: fn => worldUsers.has(fn),
    /** The `world` parameter of a function that makes an entity, which may be inside another; undefined for another, or where the Lua has the name. */
    world(fn) {
      const entry = functions.find(candidate => candidate.fn === fn);
      const isStored = entry?.variable !== undefined && stored.has(entry.variable);
      if (!(entry ? makes(entry) : madeBy(fn)) || isStored || hasWorldName(fn)) {
        return undefined;
      }
      worldUsers.add(fn);
      return 'world';
    },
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
      if (worldUsers.has(entry.fn)) {
        args.unshift(
          context.world() ??
            (context.entityWorld() ? `${context.entityWorld()} as PrefabWorld` : context.hole(line, 'PrefabWorld')),
        );
      }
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
 * item or a prefab with a class is made by that class's constructor, which the port calls in the hole. Either gets the
 * world whose code `worldOf()` gives at once: `bind` is the statement that a constructor needs for it. The binding is `unbound`: the
 * manager gives the entity its position after the prefab's fn returns, and the fn reads `world` itself.
 */
export function createdEntity(fn, target, value, instanceOf, hole, worldOf) {
  if (!isCreateEntity(value)) {
    return undefined;
  }
  const world = worldOf();
  const instance = instanceOf(target);
  const item = !instance && addsInventoryItem(fn, variableOf(target));
  const type = instance?.type ?? (item ? 'ItemEntity' : 'PrefabInstance');
  const binding = entityBinding(type, instance);
  if (item || instance?.members.some(member => member.from || member.item)) {
    return {
      code: hole(value.loc.start.line, type),
      binding,
      bare: !world,
      bind: world && (name => `${name}.BindWorld(${world});`),
    };
  }
  return { code: `CreateEntity(${world ?? ''})${instance ? ` as ${type}` : ''}`, binding, bare: !world };
}
