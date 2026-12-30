/**
 * Which prefabs' entities each variable of a prefab file may hold. `Prefab("pigman", normal)` makes the `inst` that
 * `normal` returns a pigman; from there it follows the calls: `SetNormalPig(inst)`, a listener or task registered on
 * it, a callback one of its components calls with `self.inst`, and back into `local inst = common(false)`.
 *
 * Every variable collects the prefab IDs of all its sources. A source that is not understood adds UNKNOWN, so a set
 * without it is complete. Variables are lexical (`variableOf`): two names of the same kind are not the same entity.
 */
import { componentCallbackEntity } from './component-callbacks.mjs';
import { fieldUses } from './field-ports.mjs';
import { stringValue } from './lua-eval.mjs';
import { walkLua } from './lua-source.mjs';
import { variableOf } from './lua-bindings.mjs';

const UNKNOWN = Symbol('unknown');
/** EntityScript methods that call `fn(self, ...)` for their second argument. */
const CALLS_WITH_SELF = new Set([
  'DoTaskInTime',
  'DoPeriodicTask',
  'DoStaticTaskInTime',
  'DoStaticPeriodicTask',
  'WatchWorldState',
]);
/** Methods that take a function only to unregister it. */
const UNREGISTERS = new Set(['RemoveEventCallback', 'StopWatchingWorldState']);

const isGlobalCall = (node, name) =>
  node?.type === 'CallExpression' && node.base.type === 'Identifier' && !node.base.isLocal && node.base.name === name;

/**
 * `slots` are the entity fields, such as OnSave, whose functions the entity is passed to. `prefabs` are the results of
 * constructPrefabs: a prefab does not flow through a statement that its construction never reaches.
 */
export function entityFlow(chunk, { slots, luaRoot, prefabs = new Map() }) {
  /** variable → the local function it names */
  const functions = new Map();
  const reassigned = new Set();
  /** variable → the function whose local it is, for `local x = CreateEntity()` and `local x = common()` */
  const built = new Map();
  walkLua(chunk, (node, within) => {
    if (node.type === 'FunctionDeclaration' && node.identifier) {
      if (node.isLocal) {
        functions.set(variableOf(node.identifier), node);
      } else {
        reassigned.add(variableOf(node.identifier));
      }
    } else if (node.type === 'LocalStatement') {
      node.variables.forEach((variable, index) => {
        const init = node.init[index];
        if (init?.type === 'FunctionDeclaration') {
          functions.set(variableOf(variable), init);
        } else if (isGlobalCall(init, 'CreateEntity') || functions.has(variableOf(init?.base))) {
          built.set(variableOf(variable), within);
        }
      });
    } else if (node.type === 'AssignmentStatement') {
      node.variables.forEach(target => reassigned.add(variableOf(target)));
    }
  });

  // Nodes of the flow are variables, and functions, which stand for the entity they return.
  const ids = new Map();
  const targets = new Map();
  const add = (to, id) => {
    const known = ids.get(to) ?? new Set();
    if (!known.has(id)) {
      ids.set(to, known.add(id));
      targets.get(to)?.forEach(edge => follow(edge, id));
    }
  };
  const follow = ({ to, at }, id) => {
    if (!at || !prefabs.get(id)?.skips(at)) {
      add(to, id);
    }
  };
  /** `at` is the node that passes the value on. */
  const flow = (from, to, at) => {
    const edge = { to, at };
    targets.set(from, [...(targets.get(from) ?? []), edge]);
    [...(ids.get(from) ?? [])].forEach(id => follow(edge, id));
  };

  const returned = fn => {
    const last = fn.body.at(-1);
    return last?.type === 'ReturnStatement' ? last.arguments[0] : undefined;
  };
  const functionOf = node => (node?.type === 'FunctionDeclaration' ? node : functions.get(variableOf(node)));
  const isResult = variable => {
    const fn = built.get(variable);
    return fn !== undefined && !reassigned.has(variable) && variableOf(returned(fn)) === variable;
  };
  /** How this file reads each field: called as a method, which passes the entity that holds it, or otherwise. */
  const methods = new Set();
  const otherReads = new Set();
  walkLua(chunk, (node, _within, parent) => {
    if (node.type === 'MemberExpression') {
      const isWritten = parent.type === 'AssignmentStatement' && parent.variables.includes(node);
      const isTested =
        parent.type === 'BinaryExpression' && [parent.left, parent.right].some(({ type }) => type === 'NilLiteral');
      if (node.indexer === ':') {
        methods.add(node.identifier.name);
      } else if (!isWritten && !isTested) {
        otherReads.add(node.identifier.name);
      }
    }
  });
  const isMethod = name => {
    const elsewhere = fieldUses(luaRoot).get(name);
    return (methods.has(name) || !!elsewhere?.method) && !otherReads.has(name) && !elsewhere?.other;
  };
  const parameters = new Map();
  const declareParameter = fn => {
    const variable = variableOf(fn.parameters[0]);
    if (variable !== undefined && !reassigned.has(variable)) {
      parameters.set(fn, variable);
    }
  };
  walkLua(chunk, node => node.type === 'FunctionDeclaration' && declareParameter(node));
  const followed = new Set(parameters.values());

  /** `fn` is called with this entity first; without a node, with something unknown. */
  const pass = (fn, node) => {
    const to = parameters.get(fn);
    if (to === undefined) {
      return;
    }
    const from = variableOf(node);
    if (from !== undefined && (followed.has(from) || isResult(from))) {
      flow(from, to, node);
    } else {
      add(to, UNKNOWN);
    }
  };

  walkLua(chunk, (node, within, parent) => {
    if (node.type === 'FunctionDeclaration' && node.identifier && !node.isLocal) {
      // A global function or a method may be called from any file.
      pass(node);
      add(node, UNKNOWN);
    }
    const fn = functionOf(node);
    const declared =
      parent?.type === 'LocalStatement' && (node.type === 'FunctionDeclaration' || parent.variables.includes(node));
    if (!fn || node.identifier || declared || parent?.identifier === node) {
      return;
    }
    if (node.type === 'Identifier' && reassigned.has(variableOf(node))) {
      pass(fn);
      add(fn, UNKNOWN);
      return;
    }
    if (isGlobalCall(parent, 'Prefab') && parent.arguments[1] === node) {
      pass(fn);
      add(fn, stringValue(parent.arguments[0]) ?? UNKNOWN);
      return;
    }
    const called = parent?.type === 'CallExpression';
    const method = called && parent.base.indexer === ':' ? parent.base.identifier.name : undefined;
    if (called && parent.base === node) {
      pass(fn, parent.arguments[0]);
      return; // Its result is followed below.
    }
    if (parent?.type === 'AssignmentStatement' && parent.variables.includes(node)) {
      return;
    }
    const argument = called ? parent.arguments.indexOf(node) : -1;
    if (UNREGISTERS.has(method) && argument === 1) {
      return;
    }
    add(fn, UNKNOWN);
    if (method === 'ListenForEvent' && argument === 1) {
      const source = parent.arguments[2];
      pass(fn, source && source.type !== 'NilLiteral' ? source : parent.base.base);
    } else if (CALLS_WITH_SELF.has(method) && argument === 1) {
      pass(fn, parent.base.base);
    } else {
      const target = parent?.type === 'AssignmentStatement' ? parent.variables[parent.init.indexOf(node)] : undefined;
      pass(
        fn,
        target?.type === 'MemberExpression' &&
          target.indexer === '.' &&
          (slots.has(target.identifier.name) || isMethod(target.identifier.name))
          ? target.base
          : parent && componentCallbackEntity(node, parent, luaRoot),
      );
    }
  });

  // What becomes of each result: `local inst = common()` and `return common()` say what common's entity is.
  walkLua(chunk, (node, within, parent) => {
    const fn = node.type === 'CallExpression' ? functions.get(variableOf(node.base)) : undefined;
    if (fn) {
      const local =
        parent.type === 'LocalStatement' ? variableOf(parent.variables[parent.init.indexOf(node)]) : undefined;
      if (local !== undefined && isResult(local)) {
        flow(local, fn);
      } else if (within && parent.type === 'ReturnStatement' && returned(within) === node) {
        flow(within, fn);
      } else {
        add(fn, UNKNOWN);
      }
    }
    if (node.type === 'FunctionDeclaration') {
      const result = variableOf(returned(node));
      if (built.get(result) === node && isResult(result)) {
        flow(node, result);
      }
    }
  });

  return {
    /** The prefab IDs the variable may hold, or undefined when a source is unknown or nothing reaches it. */
    prefabsOf(variable) {
      const found = ids.get(variable);
      return found && !found.has(UNKNOWN) ? [...found] : undefined;
    },
  };
}
