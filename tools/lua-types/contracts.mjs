import ts from 'typescript';

import { isTypedEvent } from '../lua-extractor/event-types.mjs';
import {
  eventDataType,
  PUBLIC_FUNCTIONS,
  registrationParameters,
  unionParameters,
  worldStateType,
} from '../lua-extractor/lua-api-types.mjs';
import { stringValue } from '../lua-extractor/lua-eval.mjs';
import { walkLua } from '../lua-extractor/lua-source.mjs';
import { stateAPI } from '../lua-extractor/state-api.mjs';
import { prefabFunctionNames } from '../lua-extractor/stickhead-signatures.mjs';
import {
  componentMethod,
  entityField,
  exportedReturnType,
  interfaceMethod,
  ownerMember,
  worldFieldClass,
} from '../lua-extractor/ts-components.mjs';

import { callbackParameters, slotParameters } from './callback-contracts.mjs';
import { engineResults, isPredicateCall } from './engine-results.mjs';
import { usedAsEntity } from './uses.mjs';

const instance = 'PrefabInstance';
const SCHEDULER = 'packages/signals/src/gameTimeScheduler.ts';
/**
 * Global functions and what TS declares their results as, besides those PUBLIC_FUNCTIONS records as `same` (the module
 * exports them under their Lua name): the module that exports each, and with `arity` how many arguments Lua passes for
 * this result, where TS takes others.
 */
const globals = new Map([
  ['CreateEntity', 'packages/prefab/src/prefabInstance.ts'],
  ['GetTime', SCHEDULER],
  ['GetTick', SCHEDULER],
  ['GetTickTime', SCHEDULER],
  // Only SpawnPrefab(name): Lua's other arguments are a skin, skin id and creator, the port's a position and a skin.
  ['SpawnPrefab', { module: 'packages/prefab/src/SpawnPrefab.ts', arity: 1 }],
]);

/** What TS declares a global function to return for `arity` arguments, the first being the string `first` if known. */
function globalResult(name, arity, first) {
  const declared = globals.get(name);
  if (typeof declared === 'object') {
    return arity === declared.arity ? exportedReturnType(declared.module, name, first) : undefined;
  }
  const fn = PUBLIC_FUNCTIONS.get(name);
  const module = declared ?? (fn?.port === 'same' ? fn.module : undefined);
  // A function of Lua's own parameters takes the arguments Lua passes; one the table names takes none.
  const type = module && (declared === undefined || !arity) ? exportedReturnType(module, name, first) : undefined;
  // A tuple is several Lua results (`[number, number, number]` for x, y, z), which one position cannot hold.
  return type?.startsWith('[') ? undefined : type === 'void' ? 'undefined' : type;
}
/**
 * Engine globals and what TS declares their methods as: the methods of an interface, such as the EntityQuery of
 * the global `TheSim`, and methods that a module exports as functions. mainfunctions.lua's GetTick() and
 * GetTickTime() are TheSim:GetTick() and TheSim:GetTickTime(), which the scheduler exports.
 */
const engineGlobals = new Map([
  [
    'TheSim',
    {
      methods: ['packages/prefab/src/TheSim.ts', 'EntityQuery'],
      functions: new Map([
        ['GetTick', SCHEDULER],
        ['GetTickTime', SCHEDULER],
      ]),
    },
  ],
]);

// Only follow a lexical binding with a single initializer. Writes through a closure invalidate it too.
export function initializer(node, bindings) {
  while (node?.type === 'Identifier' && node.isLocal) {
    const binding = bindings.get(node);
    if (!binding || binding.modified) {
      return undefined;
    }
    if (binding.value === node) {
      break;
    }
    node = binding.value;
  }
  return node;
}

export function entity(node, bindings) {
  // Its uses make it an entity, as `target:HasTag(x)` does (uses.mjs).
  if (usedAsEntity(node, bindings)) {
    return true;
  }
  const value = initializer(node, bindings);
  if (value?.type === 'Identifier') {
    return value.name === 'inst' || (!value.isLocal && value.name === 'TheWorld');
  }
  return (
    (value?.type === 'MemberExpression' && value.base.name === 'self' && value.identifier.name === 'inst') ||
    (value?.type === 'CallExpression' && !value.base.isLocal && value.base.name === 'CreateEntity')
  );
}

function registration(call, bindings) {
  const { base, arguments: args } = call;
  const key = stringValue(args[0]);
  const handler = base.name === 'EventHandler' && !base.isLocal;
  if (!handler && (base.indexer !== ':' || !entity(base.base, bindings))) {
    return undefined;
  }
  const name = handler ? 'EventHandler' : base.identifier.name;
  if (handler || name === 'ListenForEvent') {
    // With an explicit source the callback receives the sender, which can differ from the listener.
    const source = args[2] ?? base.base;
    const sender =
      handler || (entity(source, bindings) && initializer(source, bindings)?.name !== 'TheWorld')
        ? instance
        : 'unknown';
    return [sender, key && isTypedEvent(key) ? eventDataType(key) : 'unknown'];
  }
  return registrationParameters(name, key, args.length, instance);
}

/**
 * A declared type with each type parameter in it read as its default, or else its constraint: what any use can rely on.
 * Undefined where one has neither.
 */
export function withBounds(type, typeParameters = []) {
  // The constraint of one can name those before it.
  for (const { name, bound } of typeParameters.toReversed()) {
    const named = new RegExp(`\\b${name}\\b`);
    if (named.test(type)) {
      if (!bound || named.test(bound)) {
        return undefined;
      }
      type = type.replace(new RegExp(named.source, 'g'), /[|&]/.test(bound) ? `(${bound})` : bound);
    }
  }
  return type;
}

/**
 * A component method's declared result as one Lua value: a predicate is a boolean and `void` is nil. Undefined for an
 * unannotated method, a call its arity does not fit, and a result that depends on the call: a tuple (several Lua
 * values), `this`, or a type parameter of the method or its class with no default or constraint.
 */
function declaredResult(member, arity) {
  if (!member.returnType || arity < member.required || arity > member.accepted) {
    return undefined;
  }
  const type = withBounds(member.returnType, member.typeParameters);
  if (!type || /^\[|\bthis\b/.test(type)) {
    return undefined;
  }
  if (/^asserts\b|\bis\b/.test(type)) {
    return /^asserts\b/.test(type) ? undefined : 'boolean';
  }
  return type === 'void' ? 'undefined' : type;
}

const isWorld = value => value?.type === 'Identifier' && !value.isLocal && value.name === 'TheWorld';

/** The class of `TheWorld.Map` and what else TheWorld.ts declares, also through a local that holds the world. */
export function worldFieldResult(node, bindings) {
  return node?.type === 'MemberExpression' && node.indexer === '.' && isWorld(initializer(node.base, bindings))
    ? worldFieldClass(node.identifier.name)
    : undefined;
}

/** The results of a method that the class of a field of TheWorld has under its Lua name: a tuple is several. */
function worldFieldMethod(className, method) {
  const member = /^[A-Z]/.test(method) ? ownerMember(`${className}.${method}`) : undefined;
  const type = member?.private ? undefined : member?.returnType;
  // `[col: number, row: number]`.
  const parts = /^\[(.*)\]$/.exec(type ?? '')?.[1].split(',');
  if (parts) {
    const types = parts.map(part => /^(?:\w+: )?(\w+)$/.exec(part.trim())?.[1]);
    return types.includes(undefined) ? undefined : types;
  }
  // Lua may pass a position as `v:Get()`, so the count of arguments says nothing.
  const result = member && !member.private && declaredResult(member, member.required);
  return result ? [result] : undefined;
}

/** The type of `TheWorld.state.<name>` (worldstate.lua), also through a local that holds the world or its state. */
export function worldStateResult(node, bindings) {
  const state = node.indexer === '.' ? initializer(node.base, bindings) : undefined;
  if (isWorld(state) && ['ismastersim', 'ismastershard'].includes(node.identifier.name)) {
    return 'boolean';
  }
  if (state?.type !== 'MemberExpression' || state.indexer !== '.' || state.identifier.name !== 'state') {
    return undefined;
  }
  const world = initializer(state.base, bindings);
  return isWorld(world) ? worldStateType(node.identifier.name) : undefined;
}

/** The types of a call's Lua results: what TS declares, or what engine-results.mjs lists. */
export function apiResults(call, bindings) {
  if (call?.type !== 'CallExpression') {
    return undefined;
  }
  const receiver = initializer(call.base.base, bindings);
  return (
    declaredResults(call, bindings) ?? (isPredicateCall(call, receiver) ? ['boolean'] : engineResults(call, receiver))
  );
}

/** Map a TS return annotation to Lua result positions, preserving the vector/triple distinction. */
function declaredResults(call, bindings) {
  const { base, arguments: args } = call;
  if (base.type === 'Identifier' && !base.isLocal) {
    const type = globalResult(base.name, args.length, stringValue(initializer(args[0], bindings)));
    return type ? [type] : undefined;
  }
  if (base.indexer !== ':') {
    return undefined;
  }
  const engine = base.base.type === 'Identifier' && !base.base.isLocal && engineGlobals.get(base.base.name);
  if (engine) {
    const name = base.identifier.name;
    const exported = engine.functions.get(name);
    if (exported) {
      const type = !args.length && exportedReturnType(exported, name);
      return type ? [type] : undefined;
    }
    // Lua passes a position as x, y, z where TS takes one vector, so the arities differ: the result does not depend on it.
    const member = interfaceMethod(...engine.methods, name);
    const type = member && declaredResult(member, member.required);
    return type && [type];
  }
  const target = initializer(base.base, bindings);
  const method = base.identifier.name;
  const ofWorld = worldFieldResult(target, bindings);
  if (ofWorld) {
    return worldFieldMethod(ofWorld, method);
  }
  let receiver;
  // The receiver as written, which its uses can make an entity (`tool:HasTag(x)`), or the value it holds.
  if (entity(base.base, bindings) || entity(target, bindings)) {
    receiver = 'EntityScript';
    if (method === 'GetBufferedAction' && !args.length) {
      const field = entityField('bufferedaction');
      return field && [field.type + (field.optional ? ' | undefined' : '')];
    }
  } else if (target?.type === 'MemberExpression' && entity(target.base, bindings)) {
    receiver = target.identifier.name;
  } else if (target?.type === 'MemberExpression' && target.base.identifier?.name === 'components') {
    // Only an entity has a `components` table, whatever names it.
    const member = componentMethod(target.identifier.name, method);
    const type = member && !member.private && declaredResult(member, args.length);
    if (type) {
      return [type];
    }
  }
  return receiver && receiverResults(receiver, method, args.length);
}

/**
 * What a method of an entity (`receiver` 'EntityScript') or of one of its engine objects (`receiver` 'Transform',
 * 'AnimState', ...) gives, by its TS declaration, when called with `count` arguments; undefined for one the project
 * does not map.
 */
export function receiverResults(receiver, method, count) {
  const api = stateAPI(receiver, method);
  if (!api?.result || !api.tsOwner) {
    return undefined;
  }
  const member = ownerMember(api.tsOwner);
  const type = member?.returnType ?? member?.type;
  if (!type || member.private || (api.draft?.arity !== undefined && count !== api.draft.arity)) {
    return undefined;
  }
  if (api.result.arity === 3 && ['Vector3', 'ReadonlyVector3'].includes(type)) {
    return ['number', 'number', 'number'];
  }
  return [type.includes(' is ') ? 'boolean' : type];
}

/** The component a method is called on: `inst.components.c:M()`, `local c = inst.components.c`, `inst:AddComponent("c")`. */
export function componentOf(receiver, bindings) {
  const target = initializer(receiver, bindings);
  if (target?.type === 'MemberExpression' && target.base.identifier?.name === 'components') {
    return target.identifier.name;
  }
  const isAdd =
    target?.type === 'CallExpression' &&
    target.base.indexer === ':' &&
    target.base.identifier.name === 'AddComponent' &&
    entity(target.base.base, bindings);
  return isAdd ? stringValue(target.arguments[0]) : undefined;
}

/**
 * The file in components/ whose class a method is called on, without `.lua`: the component's own, or for
 * `inst.replica.c` its client copy, c_replica (entityreplica.lua ReplicateComponent).
 */
export function componentFileOf(receiver, bindings) {
  const target = initializer(receiver, bindings);
  return target?.type === 'MemberExpression' && target.indexer === '.' && target.base.identifier?.name === 'replica'
    ? `${target.identifier.name}_replica`
    : componentOf(receiver, bindings);
}

export function applyContracts(chunk, functions, bindings) {
  const registrations = new Map();
  const returns = new Map();
  const register = (callback, parameters) => {
    const lists = registrations.get(callback) ?? [];
    lists.push(parameters);
    registrations.set(callback, lists);
  };
  walkLua(chunk, (node, within) => {
    if (node.type === 'CallExpression') {
      const callback = functions.get(initializer(node.arguments[1], bindings));
      const parameters = callback && registration(node, bindings);
      if (parameters) {
        register(callback, parameters);
      }
      // A function a ported component keeps and calls back gets the parameters its TS type declares.
      const component = node.base.indexer === ':' ? componentOf(node.base.base, bindings) : undefined;
      const method = component && componentMethod(component, node.base.identifier.name);
      node.arguments.forEach((argument, index) => {
        const fn = method && functions.get(initializer(argument, bindings));
        const declared = fn && callbackParameters(method.path, method.className, node.base.identifier.name, index);
        if (declared) {
          register(fn, declared);
        }
      });
    }
    // A function stored in an entity slot that PrefabInstance calls (`inst.OnEntitySleep = fn`).
    if (node.type === 'AssignmentStatement') {
      node.variables.forEach((target, index) => {
        const fn = functions.get(initializer(node.init[index], bindings));
        const isSlot =
          fn && target.type === 'MemberExpression' && target.indexer === '.' && entity(target.base, bindings);
        const declared = isSlot && slotParameters(target.identifier.name);
        if (declared) {
          register(fn, declared);
        }
      });
    }
    if (node.type === 'LocalStatement' && within) {
      node.init.forEach((value, i) => {
        const types = apiResults(value, bindings);
        // Lua expands only a final unparenthesized call.
        const expand = value.range[1] === node.range[1];
        types?.forEach((type, offset) => {
          const binding = bindings.get(node.variables[i + offset]);
          if ((expand || !offset) && binding?.slot && !binding.modified) {
            binding.slot.declaredType = type;
          }
        });
      });
    }
    if (node.type === 'ReturnStatement' && within) {
      returns.set(within, returns.has(within) ? undefined : node);
    }
  });
  for (const [callback, lists] of registrations) {
    unionParameters(lists).forEach((type, i) => {
      if (callback.params[i] && type !== 'unknown') {
        callback.params[i].declaredType = type;
      }
    });
  }
  for (const [fn, statement] of returns) {
    if (statement && statement === fn.body.at(-1) && statement.arguments.length === 1) {
      const [value] = statement.arguments;
      const types = apiResults(value, bindings);
      if (types) {
        functions.get(fn).declaredReturns = value.range[1] === statement.range[1] ? types : types.slice(0, 1);
      }
    }
  }
}

/**
 * Mark the parameters that a direct call in the file leaves out or passes a literal nil: `StopBusy()` of a function that
 * is also a DoTaskInTime callback. A contract tells what its registration passes, not what the other calls do. A
 * final call or `...` can give the later arguments, so those stay as they are. `functions` have their `flow`.
 */
export function markOmitted(functions) {
  const byId = new Map(functions.map(fn => [fn.id, fn]));
  for (const { callee, args, multi } of functions.flatMap(fn => fn.flow.calls)) {
    byId.get(callee.fn)?.params.forEach((param, i) => {
      if (i < args.length ? args[i]?.atom === 'nil' : !multi) {
        param.omitted = true;
      }
    });
  }
}

/** What a contract declares parameter `i` of `fn` to be, also nil where a call leaves it out; undefined for none. */
export function declaredParameter(fn, i) {
  if (i === 0 && fn.selfType) {
    return fn.selfType;
  }
  const { declaredType: type, omitted } = fn.params[i] ?? {};
  if (!type || !omitted || /^(?:unknown|any)$|\bundefined$/.test(type)) {
    return type;
  }
  return `${type.includes('=>') ? `(${type})` : type} | undefined`;
}

// Read the very same TS aliases as the scaffold, generated from the current snapshot. Some profiles emit
// only a subset of the file's functions, so never zip the emitted statements with the declaration index.
export function applyProfileSignatures(snapshot, typeImports, signatures) {
  const source = ts.createSourceFile('schema.ts', signatures, ts.ScriptTarget.Latest, true);
  const aliases = new Map(source.statements.filter(ts.isTypeAliasDeclaration).map(node => [node.name.text, node.type]));
  const names = prefabFunctionNames(snapshot.localFunctions, typeImports);
  const functions = new Map(snapshot.typeDeclarations.map(fn => [fn.id, fn]));
  snapshot.localFunctions.forEach(({ file, startLine, startColumn }, index) => {
    const fn = functions.get(`${file}:${startLine}:${startColumn}`);
    const signature = aliases.get(names[index].exportName);
    if (
      !fn ||
      !signature ||
      !ts.isFunctionTypeNode(signature) ||
      signature.parameters.length !== fn.params.length + Number(fn.variadic)
    ) {
      return;
    }
    fn.params.forEach((param, i) => {
      const type = signature.parameters[i].type?.getText();
      // The generated EventData aliases only cover recorded registrations, including untyped keys.
      // Use the source registrations above for these, including callbacks shared across events.
      if (!type || ['unknown', 'any'].includes(type) || type.includes('EventData<')) {
        return;
      }
      if (!param.declaredType || param.declaredType === instance) {
        param.declaredType = type;
      }
    });
    const result = signature.type.getText();
    if (!['unknown', 'any', 'void'].includes(result)) {
      fn.declaredReturns ??= [result];
    }
  });
}
