/**
 * What kind of value each name, `self` field and expression of a Lua file holds, narrowed by every use of it. A kind is
 * a set of bits that starts full and only loses bits: `a:HasTag(x)` leaves `a` an entity, `a - b` leaves both a number or
 * a vector, and leaves them the same one. Values that must be of the same kind share one set (a union-find), so a use of
 * one narrows all of them, in either direction: `(self.pos - pos):LengthSq()` makes `pos` and `self.pos` vectors. An
 * empty set means that the uses disagree, as when Lua gives a variable values of several kinds, and settles nothing.
 * `nil` is not a kind: whether a name may be nil is up to the code that tests it (scaffold-types.mjs `optional`).
 */
import { isGlobal } from './scaffold-js-syntax.mjs';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { ENTITY_METHODS } from './lua-api-types.mjs';
import { childNodes, stringValue } from './lua-eval.mjs';
import { eventPayload } from './event-types.mjs';
import {
  childOfGetParent,
  angleConstant,
  entityOfGetRotation,
  isChoice,
  isRandom,
  isVector,
  mathFunction,
  tableInsert,
  tableRemove,
} from './scaffold-js-api.mjs';

const NUMBER = 1;
const VECTOR = 2;
const STRING = 4;
const ENTITY = 8;
/** Booleans, functions, plain tables, and instances of any other class. */
const OTHER = 16;
const ANY = 31;
const KINDS = new Map([
  [NUMBER, 'number'],
  [VECTOR, 'vector'],
  [STRING, 'string'],
  [ENTITY, 'entity'],
  [NUMBER | VECTOR, 'arithmetic'],
]);

/** vector3.lua's methods; the values are the kind of their result. */
const VECTOR_METHODS = new Map([
  ['Dot', NUMBER],
  ['DistSq', NUMBER],
  ['Dist', NUMBER],
  ['LengthSq', NUMBER],
  ['Length', NUMBER],
  ['Cross', VECTOR],
  ['Normalize', VECTOR],
  ['GetNormalized', VECTOR],
  ['GetNormalizedAndLength', ANY],
  ['Get', ANY],
  ['IsVector3', ANY],
]);
/** Methods of vector3.lua that no other class or engine object has. */
const ONLY_VECTOR = new Set(['LengthSq', 'GetNormalized', 'GetNormalizedAndLength', 'IsVector3']);
/**
 * Methods that take a position as three coordinates. `Get` alone does not tell a vector, as Stackable and
 * SourceModifierList have one too, but only that of a vector gives three values.
 */
const TAKES_COORDINATES =
  /^(?:SetPosition|Teleport|AddWall|RemoveWall|WorldToLocalSpace)$|(?:AtPoint|ToPoint|FacePoint)$/;
const STRING_METHODS = new Set([
  'byte',
  'find',
  'format',
  'gmatch',
  'gsub',
  'len',
  'lower',
  'match',
  'rep',
  'reverse',
  'sub',
  'upper',
]);
/** EntityScript methods another class has too: BufferedAction:IsValid, Sleeper:IsAsleep, Brain:PushEvent, SourceModifierList:Remove. */
const SHARED_METHODS = new Set(['IsValid', 'IsAsleep', 'PushEvent', 'Remove']);
/** Fields only an entity has. */
const ENTITY_FIELDS = new Set(['components', 'replica', 'AnimState', 'SoundEmitter', 'Transform']);

/** Owners of a method name that are not a class of a Lua file. */
const ENGINE = 'engine';
const FIELD = 'field';

const owners = new Map();

/**
 * Which classes of the Lua scripts define each method: name → Set of `file Class`, with ENGINE for a method called on
 * an engine object (`inst.Transform:SetPosition`), which no Lua file defines, and FIELD for a field of that name. Undefined without the scripts.
 */
export function methodOwners(root) {
  if (root === undefined) {
    return undefined;
  }
  if (!owners.has(root)) {
    const found = new Map();
    const add = (method, owner) => {
      found.set(method, (found.get(method) ?? new Set()).add(owner));
    };
    const files = readdirSync(root, { recursive: true }).filter(file => file.endsWith('.lua'));
    for (const file of files) {
      const source = readFileSync(join(root, file), 'utf8');
      // `function X:M`, `X.M = function`, and any other `X.M = value`, which may put a function there too.
      for (const [, a, b, owner = a, method = b, init] of source.matchAll(
        /\bfunction\s+(\w+)[:.](\w+)\s*\(|\b(\w+)\.(\w+)\s*=(?!=)\s*(function\b)?/g,
      )) {
        add(method, a || init ? `${file} ${owner}` : FIELD);
      }
      for (const [, method] of source.matchAll(/\.(?:entity|[A-Z]\w*):(\w+)/g)) {
        add(method, ENGINE);
      }
    }
    owners.set(root, found);
  }
  return owners.get(root);
}

/** The one class that defines a method, as `{ file, name }`. */
function onlyOwner(method, root) {
  const found = methodOwners(root)?.get(method);
  if (found?.size !== 1 || found.has(ENGINE) || found.has(FIELD)) {
    return undefined;
  }
  const [file, name] = [...found][0].split(' ');
  return { file, name };
}

/** Lua node → the solution it belongs to and its variable there. */
const solved = new WeakMap();

/** Narrow values and return each listener's source bindings. The scripts in `root` identify more method owners. */
export function solveTypes(chunk, root) {
  const parent = [];
  const masks = [];
  /** Methods called on each variable. */
  const called = [];
  /** Whether `#` is taken of each variable or a value inserted into it or removed, and whether the code may hold a string in it too. */
  const counted = [];
  const textual = [];
  const create = (mask = ANY) => {
    parent.push(parent.length);
    masks.push(mask);
    called.push([]);
    counted.push(false);
    textual.push(false);
    return parent.length - 1;
  };
  const find = variable => {
    while (parent[variable] !== variable) {
      parent[variable] = parent[parent[variable]];
      variable = parent[variable];
    }
    return variable;
  };
  const narrow = (variable, mask) => {
    masks[find(variable)] &= mask;
  };
  /** Narrows a value that has a field or method of an entity, and both sides of `(target or inst)`. */
  const narrowEntity = node => {
    narrow(solved.get(node).variable, ENTITY);
    if (isChoice(node)) {
      const { left, right } = node;
      narrowEntity(left.type === 'LogicalExpression' && left.operator === 'and' ? left.right : left);
      narrowEntity(right);
    }
  };
  const same = (left, right) => {
    const [a, b] = [find(left), find(right)];
    if (a !== b) {
      parent[b] = a;
      masks[a] &= masks[b];
      called[a].push(...called[b]);
      counted[a] ||= counted[b];
      textual[a] ||= textual[b];
    }
    return left;
  };
  const solution = {
    chunk,
    mask: variable => masks[find(variable)],
    group: find,
    called: variable => called[find(variable)],
    counted: variable => counted[find(variable)] && !textual[find(variable)],
  };

  /** Calls whose result is of a known kind once the receiver is a vector: `{ receiver, result, kind }`. */
  let vectorCalls = [];
  /**
   * Gives the result of each call on a vector its kind, again as long as that makes another receiver a vector. It runs
   * after the walk, so that a use counts wherever it is written. Each round takes calls off the list, so it ends.
   */
  const settle = () => {
    for (;;) {
      const ready = vectorCalls.filter(({ receiver }) => solution.mask(receiver) === VECTOR);
      if (!ready.length) {
        return;
      }
      vectorCalls = vectorCalls.filter(call => !ready.includes(call));
      ready.forEach(({ result, kind }) => narrow(result, kind));
    }
  };

  // Use lexical variables, not union-find groups: sharing a kind does not make two callbacks identical.
  const listeners = new Map();
  const listener = fn => ({ fn, events: new Set(), sources: new Set() });
  const reassigned = new Set();
  const fields = new Map();
  const declare = (node, scope, mask) => {
    const variable = create(mask);
    scope.set(node.name, variable);
    solved.set(node, { solution, variable });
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
    solved.set(node, { solution, variable });
    return variable;
  };

  function evaluate(node, scope) {
    switch (node.type) {
      case 'Identifier':
        return scope.get(node.name) ?? create(angleConstant(node) ? NUMBER : ANY);
      case 'NumericLiteral':
        return create(NUMBER);
      case 'StringLiteral':
        return create(STRING);
      case 'BooleanLiteral':
        return create(OTHER);
      case 'TableConstructorExpression':
        node.fields.forEach(field => childNodes(field).forEach(child => value(child, scope)));
        return create(OTHER);
      case 'FunctionDeclaration':
        functionBody(node, scope);
        return create(OTHER);
      case 'UnaryExpression': {
        const argument = value(node.argument, scope);
        if (node.operator === '-') {
          narrow(argument, NUMBER | VECTOR);
          return argument;
        }
        if (node.operator === '#') {
          narrow(argument, STRING | OTHER);
          counted[find(argument)] = true;
          return create(NUMBER);
        }
        return create(OTHER);
      }
      case 'LogicalExpression': {
        const left = value(node.left, scope);
        const right = value(node.right, scope);
        // `x or 0` is of the kind of its default; `target or pos` may be of either, and `x or nil` says nothing.
        const isDefault =
          node.operator === 'or' &&
          node.left.type !== 'LogicalExpression' &&
          ['NumericLiteral', 'StringLiteral', 'BinaryExpression', 'TableConstructorExpression'].includes(
            node.right.type,
          );
        return isDefault ? same(left, right) : create();
      }
      case 'BinaryExpression':
        return binary(node.operator, value(node.left, scope), value(node.right, scope));
      case 'CallExpression':
        return call(node, scope);
      case 'StringCallExpression':
      case 'TableCallExpression':
        childNodes(node).forEach(child => value(child, scope));
        return create();
      case 'MemberExpression': {
        const base = value(node.base, scope);
        if (ENTITY_FIELDS.has(node.identifier.name)) {
          narrowEntity(node.base);
        } else {
          narrow(base, VECTOR | ENTITY | OTHER);
        }
        if (node.base.type === 'Identifier' && node.base.name === 'self') {
          const { name } = node.identifier;
          if (!fields.has(name)) {
            fields.set(name, create());
          }
          return fields.get(name);
        }
        return create(node.identifier.name === 'entity' ? OTHER : ANY);
      }
      case 'IndexExpression':
        narrow(value(node.base, scope), VECTOR | ENTITY | OTHER);
        value(node.index, scope);
        return create();
      default:
        childNodes(node).forEach(child => value(child, scope));
        return create();
    }
  }

  /** Lua's operators, with vector3.lua's metamethods: `v * n` and `v / n` take the vector first, or index a number. */
  function binary(operator, left, right) {
    switch (operator) {
      case '+':
      case '-':
        narrow(same(left, right), NUMBER | VECTOR);
        return left;
      case '*':
      case '/':
        narrow(left, NUMBER | VECTOR);
        narrow(right, NUMBER);
        return left;
      case '%':
      case '^':
        narrow(left, NUMBER);
        narrow(right, NUMBER);
        return left;
      case '<':
      case '>':
      case '<=':
      case '>=':
        narrow(same(left, right), NUMBER | STRING);
        return create(OTHER);
      case '..':
        narrow(left, NUMBER | STRING);
        narrow(right, NUMBER | STRING);
        return create(STRING);
      default:
        return create(OTHER);
    }
  }

  function call(node, scope) {
    const method =
      node.base.type === 'MemberExpression' && node.base.indexer === ':' ? node.base.identifier.name : undefined;
    const listen = method === 'ListenForEvent' && [2, 3].includes(node.arguments.length);
    const callback = listen || method === 'RemoveEventCallback';
    const args = node.arguments.map((argument, index) => value(argument, scope, callback && index === 1));
    if (mathFunction(node) || isRandom(node)) {
      args.forEach(argument => narrow(argument, NUMBER));
      return create(NUMBER);
    }
    if (method ? TAKES_COORDINATES.test(method) : isVector(node)) {
      narrowCoordinates(node.arguments.at(-1));
    }
    if (!method) {
      // `type(x) == "table"` and `string.len(x)`.
      const isText = isGlobal(node.base, 'type') || (node.base.base && isGlobal(node.base.base, 'string'));
      if (isText && args.length) {
        textual[find(args[0])] = true;
      }
      const changed = tableInsert(node) ?? tableRemove(node);
      if (changed) {
        narrow(args[0], OTHER);
        counted[find(args[0])] = true;
        if (changed.position) {
          narrow(args[1], NUMBER);
        }
      }
      value(node.base, scope);
      return create(isVector(node) ? VECTOR : ANY);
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
    // Only an entity pushes events, TheWorld too, which a port reaches in another way.
    if (callback && args.length === 3 && !isWorld(node.arguments[2])) {
      narrow(args[2], ENTITY);
    }
    const child = childOfGetParent(node);
    if (child) {
      narrowEntity(child);
      return create(ENTITY);
    }
    called[find(receiver)].push(method);
    if (entityOfGetRotation(node)) {
      return create(NUMBER);
    }
    const entity = ENTITY_METHODS.get(method);
    const owner = onlyOwner(method, root);
    if ((entity && !SHARED_METHODS.has(method)) || owner?.file === 'entityscript.lua') {
      narrowEntity(node.base.base);
    } else if (ONLY_VECTOR.has(method)) {
      narrow(receiver, VECTOR);
    } else {
      narrow(
        receiver,
        ENTITY | OTHER | (VECTOR_METHODS.has(method) ? VECTOR : 0) | (STRING_METHODS.has(method) ? STRING : 0),
      );
    }
    if (entity && /Tags?$/.test(method)) {
      // A lone argument of a tag list method may be the list itself; AddOrRemoveTag's second is its condition.
      const tags = entity.tags ? (args.length > 1 ? args : []) : args.slice(0, 1);
      tags.forEach(tag => narrow(tag, STRING));
    }
    const result = create(isVector(node) ? VECTOR : ANY);
    const kind = VECTOR_METHODS.get(method) ?? ANY;
    if (kind !== ANY) {
      vectorCalls.push({ receiver, result, kind });
    }
    return result;
  }

  /** Narrows `v` of a `v:Get()` whose three values are used. */
  function narrowCoordinates(node) {
    if (
      node?.type === 'CallExpression' &&
      node.arguments.length === 0 &&
      node.base.type === 'MemberExpression' &&
      node.base.indexer === ':' &&
      node.base.identifier.name === 'Get'
    ) {
      narrow(solved.get(node.base.base).variable, VECTOR);
    }
  }

  function assign(variables, init) {
    if (variables.length > init.length) {
      narrowCoordinates(init.at(-1)?.node);
    }
    variables.forEach((variable, index) => {
      const given = init[index];
      // The last call or `...` may give several values, whose kinds are not known.
      if (given && given.node.type !== 'NilLiteral') {
        same(variable, given.variable);
      }
    });
  }

  function functionBody(node, outer) {
    const scope = new Map(outer);
    if (node.identifier?.type === 'MemberExpression' && node.identifier.indexer === ':') {
      scope.set('self', create(ENTITY | OTHER));
    }
    node.parameters.forEach(parameter => parameter.type === 'Identifier' && declare(parameter, scope));
    block(node.body, scope);
  }

  function block(statements, outer) {
    const scope = new Map(outer);
    statements.forEach(statement => visit(statement, scope));
    return scope;
  }

  function visit(statement, scope) {
    switch (statement.type) {
      case 'LocalStatement': {
        const init = statement.init.map(node => ({ node, variable: value(node, scope) }));
        assign(
          statement.variables.map((variable, index) => {
            const id = declare(variable, scope);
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
          const id = declare(statement.identifier, scope, OTHER);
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
        for (const bound of [statement.start, statement.end, statement.step].filter(Boolean)) {
          narrow(value(bound, scope), NUMBER);
        }
        const inner = new Map(scope);
        declare(statement.variable, inner, NUMBER);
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
  settle();
  const listenerSources = new Map();
  for (const { fn, events, sources } of listeners.values()) {
    if (!sources.size) {
      continue;
    }
    const [inst, data] = fn.parameters.map(parameter => solved.get(parameter));
    if (inst && !reassigned.has(inst.variable) && solution.mask(inst.variable) & ENTITY) {
      narrow(inst.variable, ENTITY);
      listenerSources.set(fn, sources);
      // Only a single stable lexical binding can also stand for a captured outer variable.
      const [source] = sources;
      inst.listener = { source: sources.size === 1 && !reassigned.has(source) ? source : undefined };
    }
    if (data && !reassigned.has(data.variable) && solution.mask(data.variable) & OTHER) {
      data.payload = eventPayload(events);
    }
  }
  return listenerSources;
}

/**
 * The kind a node of a solved file is narrowed to: `number`, `vector`, `string`, `entity`, or `arithmetic` for a number
 * or a vector, or `list` for a table whose length is taken or that
 * table.insert or table.remove changes. Undefined when its uses leave more, or disagree.
 */
export function kindOf(node) {
  const found = solved.get(node);
  if (!found) {
    return undefined;
  }
  const { solution, variable } = found;
  const mask = solution.mask(variable);
  // Lua takes `#` of a string too, whose other uses would say so; a table with methods is an object.
  const isList = solution.counted(variable) && (mask & ~STRING) === OTHER && !solution.called(variable).length;
  return isList ? 'list' : KINDS.get(mask);
}

/** Set on a function only ever registered as a listener: its first argument is the entity that pushed the event. */
export function listenerOf(fn) {
  return solved.get(fn.parameters?.[0])?.listener;
}

/** The event payload proven for this parameter declaration alone. */
export function payloadOf(node) {
  return solved.get(node)?.payload;
}

/** The file a node was solved in. */
export const chunkOf = node => solved.get(node)?.solution.chunk;

/** Lexical identity before unification. Equal kinds do not imply equal callback or entity identities. */
export function variableOf(node) {
  return node?.type === 'Identifier' ? solved.get(node)?.variable : undefined;
}

/** Whether an event source starts at a global, such as `TheWorld` or `TheWorld.net`, or at a local named for it. */
export function isWorld(node) {
  return node.type === 'Identifier' ? !node.isLocal || node.name === 'world' : !!node.base && isWorld(node.base);
}

/** What `variableOf` is to a local, to the function `fns.OnAttacked` of a local table. */
export function memberOf(node) {
  const variable = node?.type === 'MemberExpression' ? variableOf(node.base) : undefined;
  return variable === undefined ? undefined : `${variable}.${node.identifier.name}`;
}

/** An identity shared by the nodes of a file that hold the same kind of value. */
export function groupOf(node) {
  const found = solved.get(node);
  return found && found.solution.group(found.variable);
}

/** The component class a name is an instance of, when only one class of the Lua scripts has a method called on it. */
export function componentOf(node, root) {
  const found = solved.get(node);
  if (!found || !(found.solution.mask(found.variable) & OTHER)) {
    return undefined;
  }
  const classes = new Map();
  for (const method of found.solution.called(found.variable)) {
    const owner = onlyOwner(method, root);
    if (owner?.file.startsWith('components/')) {
      classes.set(`${owner.file} ${owner.name}`, { ...owner, method });
    }
  }
  return classes.size === 1 ? [...classes.values()][0] : undefined;
}
