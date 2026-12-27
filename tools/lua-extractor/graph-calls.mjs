/**
 * What a stategraph callback does with its own graph, as code: `inst.sg:GoToState("idle")` is `inst.sg.goToState("idle")` and
 * `inst.sg.statemem.target = target` is `inst.sg.statemem.target = target`. The callback's entity has `graph: 'inst.sg'` in its
 * binding (state-scaffold.mjs); another entity's `sg` is the optional one of PrefabInstance (entity-calls.mjs).
 */
import { nodeKind } from './node-types.mjs';
import { knownArgument } from './entity-calls.mjs';
import { SG_METHODS } from './lua-api-types.mjs';

/** The TS parameters of each graph method that a statement calls; the last `optional` ones may be left out. */
const CALLS = new Map([
  ['GoToState', { types: ['StateName', undefined], required: 1 }],
  ['AddStateTag', { types: ['string'], required: 1 }],
  ['RemoveStateTag', { types: ['string'], required: 1 }],
  ['SetTimeout', { types: ['number'], required: 1 }],
  ['PushEvent', { types: ['string', undefined], required: 1 }],
]);

/** The TS name of the graph that `x.sg` is, where `x` is the entity of a graph's callback. */
export function graphOf(node, bindingOf) {
  return node?.type === 'MemberExpression' && node.indexer === '.' && node.identifier.name === 'sg'
    ? bindingOf(node.base)?.graph
    : undefined;
}

/** The binding of `x.sg.statemem.target` or `x.sg.mem.target`: a value of any type, which a condition cannot test. */
export function graphMemory(node, bindingOf) {
  const { base } = node;
  const isMemory =
    node.type === 'MemberExpression' &&
    node.indexer === '.' &&
    base.type === 'MemberExpression' &&
    base.indexer === '.' &&
    ['statemem', 'mem'].includes(base.identifier.name);
  const graph = isMemory ? graphOf(base.base, bindingOf) : undefined;
  return (
    graph && {
      name: `${graph}.${base.identifier.name}.${node.identifier.name}`,
      type: 'unknown',
      optional: true,
      isMemory: true,
    }
  );
}

/**
 * `{ code, open }` of a call statement on the graph or of a write to its memory. `context` is that of entityCall, and
 * `functionName(node, parameters)` gives the TS name of a function. Undefined for any other statement.
 */
export function graphStatement(statement, context, functionName) {
  const { bindingOf, hole } = context;
  let open = false;
  const unknown = (node, type) => {
    open = true;
    return hole(node.loc.start.line, type);
  };
  const value = (node, type) => {
    const known = knownArgument(node, type === 'StateName' ? 'string' : type, context);
    // A state is named by a literal: the type of any other string does not say which.
    if (known !== undefined && (type !== 'StateName' || node.type === 'StringLiteral')) {
      return known;
    }
    if (type === 'number' || (type === undefined && nodeKind(node) === 'number')) {
      const number = hole.number(node);
      if (number.named || number.literal) {
        open ||= !!number.open;
        return number.code;
      }
    }
    if (type === undefined) {
      const written = functionName(node, Infinity) ?? hole.query(node) ?? negated(node);
      if (written !== undefined) {
        return written;
      }
    }
    return unknown(node, type ?? 'unknown');
  };
  const negated = node => {
    const test = node.type === 'UnaryExpression' && node.operator === 'not' ? hole.test(node.argument) : undefined;
    return test && `!(${test})`;
  };

  if (statement.type === 'CallStatement') {
    const call = statement.expression;
    const method = call.type === 'CallExpression' && call.base.indexer === ':' ? call.base.identifier.name : undefined;
    const declared = CALLS.get(method);
    const graph = declared && graphOf(call.base.base, bindingOf);
    const { arguments: args } = call;
    if (!graph || args.length < declared.required || args.length > declared.types.length) {
      return undefined;
    }
    const written = args.map((arg, index) => value(arg, declared.types[index]));
    return { code: `${graph}.${SG_METHODS.get(method).name}(${written.join(', ')});`, open };
  }
  if (statement.type !== 'AssignmentStatement' || statement.variables.length !== 1 || statement.init.length !== 1) {
    return undefined;
  }
  const memory = graphMemory(statement.variables[0], bindingOf);
  return memory && { code: `${memory.name} = ${value(statement.init[0], undefined)};`, open };
}
