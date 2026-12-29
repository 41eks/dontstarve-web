/**
 * Who is who in a Lua file, apart from what type anything is (lua-types and node-types.mjs say that): the lexical
 * variable each name reads, the functions only ever registered as event listeners and the entity that pushes their
 * events, and groups of names that hold one value (`b = a`, `a - b`, `x < y`, `x or 0`), whose open TS type parameters
 * the scaffolds share. `bindLua` walks a file once; run it after `typeChunk`, whose kinds rule out a listener whose
 * first parameter the code uses as something other than an entity.
 */
import { eventPayload } from './event-types.mjs';
import { childNodes, stringValue } from './lua-eval.mjs';
import { onlyOwner } from './method-owners.mjs';
import { nodeKind } from './node-types.mjs';
import { childOfGetParent } from './scaffold-js-api.mjs';

/** Lua node → the bindings of its file and its variable there. */
const bound = new WeakMap();

/** Kinds that leave no room for an entity or a table (a payload, a component). */
const PLAIN = new Set(['number', 'string', 'vector', 'arithmetic']);

/**
 * Binds the names of `chunk`, and returns each listener function with the variables of the sources it is registered on
 * (`inst:ListenForEvent("e", fn, source)`).
 */
export function bindLua(chunk) {
  const parent = [];
  const called = [];
  const create = () => {
    parent.push(parent.length);
    called.push([]);
    return parent.length - 1;
  };
  const find = variable => {
    while (parent[variable] !== variable) {
      parent[variable] = parent[parent[variable]];
      variable = parent[variable];
    }
    return variable;
  };
  const same = (left, right) => {
    const [a, b] = [find(left), find(right)];
    if (a !== b) {
      parent[b] = a;
      called[a].push(...called[b]);
    }
    return left;
  };
  const locals = new Set();
  const bindings = { chunk, locals, group: find, called: variable => called[find(variable)] };

  // Lexical variables, not groups: holding one value does not make two callbacks identical.
  const listeners = new Map();
  const listener = fn => ({ fn, events: new Set(), sources: new Set(), handles: false });
  const reassigned = new Set();
  const fields = new Map();
  const declare = (node, scope) => {
    const variable = create();
    scope.set(node.name, variable);
    bound.set(node, { bindings, variable });
    return variable;
  };
  const value = (node, scope, listenerUse = false) => {
    const variable = evaluate(node, scope);
    if (node.type === 'Identifier' && !listenerUse) {
      // Calls, aliases and other uses may supply a different payload.
      listeners.delete(variable);
    } else if (node.type === 'FunctionDeclaration' && listenerUse) {
      listeners.set(variable, listener(node));
    }
    bound.set(node, { bindings, variable });
    return variable;
  };

  function evaluate(node, scope) {
    switch (node.type) {
      case 'Identifier':
        return scope.get(node.name) ?? create();
      case 'TableConstructorExpression':
        node.fields.forEach(field => childNodes(field).forEach(child => value(child, scope)));
        return create();
      case 'FunctionDeclaration':
        functionBody(node, scope);
        return create();
      case 'UnaryExpression': {
        const argument = value(node.argument, scope);
        return node.operator === '-' ? argument : create();
      }
      case 'LogicalExpression': {
        const left = value(node.left, scope);
        const right = value(node.right, scope);
        // `x or 0` holds what its default does; `target or pos` either, and `x or nil` says nothing.
        const isDefault =
          node.operator === 'or' &&
          node.left.type !== 'LogicalExpression' &&
          ['NumericLiteral', 'StringLiteral', 'BinaryExpression', 'TableConstructorExpression'].includes(
            node.right.type,
          );
        return isDefault ? same(left, right) : create();
      }
      case 'BinaryExpression': {
        const left = value(node.left, scope);
        const right = value(node.right, scope);
        if (['+', '-'].includes(node.operator)) {
          return same(left, right);
        }
        if (['*', '/', '%', '^'].includes(node.operator)) {
          return left;
        }
        if (['<', '>', '<=', '>='].includes(node.operator)) {
          same(left, right);
        }
        return create();
      }
      case 'CallExpression':
        return call(node, scope);
      case 'MemberExpression': {
        value(node.base, scope);
        if (node.base.type === 'Identifier' && node.base.name === 'self') {
          const { name } = node.identifier;
          if (!fields.has(name)) {
            fields.set(name, create());
          }
          return fields.get(name);
        }
        return create();
      }
      default:
        childNodes(node).forEach(child => value(child, scope));
        return create();
    }
  }

  function call(node, scope) {
    const method =
      node.base.type === 'MemberExpression' && node.base.indexer === ':' ? node.base.identifier.name : undefined;
    const listen = method === 'ListenForEvent' && [2, 3].includes(node.arguments.length);
    // A stategraph's `EventHandler("e", fn)` calls fn(inst, data) too, with the graph's entity.
    const handler =
      node.base.type === 'Identifier' &&
      node.base.name === 'EventHandler' &&
      !scope.has('EventHandler') &&
      node.arguments.length === 2 &&
      stringValue(node.arguments[0]) !== undefined;
    const callback = listen || handler || method === 'RemoveEventCallback';
    const args = node.arguments.map((argument, index) => value(argument, scope, callback && index === 1));
    if (!method) {
      const handled = handler && listeners.get(args[1]);
      if (handled) {
        handled.events.add(stringValue(node.arguments[0]));
        handled.handles = true;
      }
      value(node.base, scope);
      return create();
    }
    const receiver = value(node.base.base, scope);
    const registration = listen && listeners.get(args[1]);
    if (registration) {
      // EntityScript dispatches fn(source or self, data). Keep the lexical source independent
      // of the event name, even if the payload is unknown or the callback accepts only one argument.
      const source = node.arguments[2];
      const own = !source || source.type === 'NilLiteral';
      registration.sources.add(variableOf(own ? node.base.base : source));
      registration.events.add(stringValue(node.arguments[0]));
    }
    if (!childOfGetParent(node)) {
      called[find(receiver)].push(method);
    }
    return create();
  }

  function functionBody(node, outer) {
    const scope = new Map(outer);
    if (node.identifier?.type === 'MemberExpression' && node.identifier.indexer === ':') {
      scope.set('self', create());
    }
    node.parameters.forEach(parameter => parameter.type === 'Identifier' && declare(parameter, scope));
    block(node.body, scope);
  }

  function block(statements, outer) {
    const scope = new Map(outer);
    statements.forEach(statement => visit(statement, scope));
    return scope;
  }

  function assign(variables, init) {
    variables.forEach((variable, index) => {
      const given = init[index];
      if (given && given.node.type !== 'NilLiteral') {
        same(variable, given.variable);
      }
    });
  }

  function visit(statement, scope) {
    switch (statement.type) {
      case 'LocalStatement': {
        const init = statement.init.map(node => ({ node, variable: value(node, scope) }));
        assign(
          statement.variables.map((variable, index) => {
            const id = declare(variable, scope);
            locals.add(id);
            const fn = init[index]?.node;
            if (fn?.type === 'FunctionDeclaration') {
              listeners.set(id, listener(fn));
            }
            return id;
          }),
          init,
        );
        break;
      }
      case 'AssignmentStatement': {
        const init = statement.init.map(node => ({ node, variable: value(node, scope) }));
        assign(
          statement.variables.map(variable => {
            const id = value(variable, scope);
            reassigned.add(id);
            return id;
          }),
          init,
        );
        break;
      }
      case 'FunctionDeclaration':
        if (statement.isLocal) {
          const id = declare(statement.identifier, scope);
          listeners.set(id, listener(statement));
        } else if (statement.identifier.type === 'Identifier') {
          reassigned.add(value(statement.identifier, scope));
        } else {
          value(statement.identifier.base, scope);
        }
        functionBody(statement, scope);
        break;
      case 'IfStatement':
        for (const { condition, body } of statement.clauses) {
          if (condition) {
            value(condition, scope);
          }
          block(body, scope);
        }
        break;
      case 'WhileStatement':
        value(statement.condition, scope);
        block(statement.body, scope);
        break;
      case 'RepeatStatement':
        value(statement.condition, block(statement.body, scope));
        break;
      case 'DoStatement':
        block(statement.body, scope);
        break;
      case 'ForNumericStatement': {
        [statement.start, statement.end, statement.step].filter(Boolean).forEach(bound => value(bound, scope));
        const inner = new Map(scope);
        declare(statement.variable, inner);
        block(statement.body, inner);
        break;
      }
      case 'ForGenericStatement': {
        statement.iterators.forEach(iterator => value(iterator, scope));
        const inner = new Map(scope);
        statement.variables.forEach(variable => declare(variable, inner));
        block(statement.body, inner);
        break;
      }
      default:
        childNodes(statement).forEach(node => value(node, scope));
    }
  }

  block(chunk.body, new Map());
  const listenerSources = new Map();
  for (const { fn, events, sources, handles } of listeners.values()) {
    if (!sources.size && !handles) {
      continue;
    }
    const [inst, data] = fn.parameters;
    const instance = inst && bound.get(inst);
    // The code may use the first parameter as something else (its kind in the type table), or assign it.
    const kind = inst && nodeKind(inst);
    if (instance && !handles && !reassigned.has(instance.variable) && (kind === undefined || kind === 'entity')) {
      listenerSources.set(fn, sources);
      // Only a single stable lexical binding can also stand for a captured outer variable.
      const [source] = sources;
      instance.listener = { source: sources.size === 1 && !reassigned.has(source) ? source : undefined };
    }
    const payload = data && bound.get(data);
    if (payload && !reassigned.has(payload.variable) && !PLAIN.has(nodeKind(data)) && nodeKind(data) !== 'entity') {
      payload.payload = eventPayload(events);
    }
  }
  return listenerSources;
}

/** Set on a function only ever registered as a listener: its first argument is the entity that pushed the event. */
export function listenerOf(fn) {
  return bound.get(fn.parameters?.[0])?.listener;
}

/** The event payload proven for this parameter declaration alone. */
export function payloadOf(node) {
  return bound.get(node)?.payload;
}

/** The file a node was bound in. */
export const chunkOf = node => bound.get(node)?.bindings.chunk;

/** Lexical identity. Equal types do not imply equal callback or entity identities. */
export function variableOf(node) {
  return node?.type === 'Identifier' ? bound.get(node)?.variable : undefined;
}

/** Whether a name reads a `local self = ...`, which is a variable like any other and not the function's receiver. */
export function isLocalSelf(node) {
  const found = node?.type === 'Identifier' && node.name === 'self' ? bound.get(node) : undefined;
  return found !== undefined && found.bindings.locals.has(found.variable);
}

/** What `variableOf` is to a local, to the function `fns.OnAttacked` of a local table. */
export function memberOf(node) {
  const variable = node?.type === 'MemberExpression' ? variableOf(node.base) : undefined;
  return variable === undefined ? undefined : `${variable}.${node.identifier.name}`;
}

/** An identity shared by the nodes of a file that hold one value: an assignment, `a - b`, `x < y`, `x or 0`. */
export function groupOf(node) {
  const found = bound.get(node);
  return found && found.bindings.group(found.variable);
}

/** The component class a name is an instance of, when only one class of the Lua scripts has a method called on it. */
export function componentOf(node, root) {
  const found = bound.get(node);
  const kind = nodeKind(node);
  if (!found || PLAIN.has(kind) || kind === 'entity') {
    return undefined;
  }
  const classes = new Map();
  for (const method of found.bindings.called(found.variable)) {
    const owner = onlyOwner(method, root);
    if (owner?.file.startsWith('components/')) {
      classes.set(`${owner.file} ${owner.name}`, { ...owner, method });
    }
  }
  return classes.size === 1 ? [...classes.values()][0] : undefined;
}
