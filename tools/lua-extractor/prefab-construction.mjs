/**
 * Runs each `Prefab("id", fn)` of a Lua file abstractly, as the server does, to learn which components and tags its
 * entity gets and which statements it never reaches. `common(true)` and `common(false)` are separate runs, so `if not moonbeast`
 * takes one side in each. A condition that is not known takes every side: what only some of them add is optional.
 * Callbacks do not run. The global helpers of HELPER_FILES, such as MakeHauntablePanic, do. The game mode is survival.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { parseLua, stringValue } from './lua-eval.mjs';
import { walkLua } from './lua-source.mjs';
import { bindLua, variableOf } from './lua-bindings.mjs';

/** The value of an expression that is not known. Known ones are `{ constant }`, `{ fn }` and `{ entity }`. */
const UNKNOWN = {};
const NIL = { constant: null };
const TRUE = { constant: true };
const FALSE = { constant: false };

/** Lua truth, or undefined. */
const truth = value =>
  value.fn || value.entity
    ? true
    : 'constant' in value
      ? value.constant !== null && value.constant !== false
      : undefined;

const HELPER_FILES = ['standardcomponents.lua', 'prefabutil.lua', 'worldsettingsutil.lua'];
const helpers = new Map();
/** The global functions of the files that define the `Make...` helpers. */
function globalHelpers(root) {
  if (!helpers.has(root)) {
    const found = new Map();
    for (const name of root === undefined ? [] : HELPER_FILES) {
      const path = join(root, name);
      if (existsSync(path)) {
        const source = readFileSync(path, 'utf8');
        const chunk = parseLua(source);
        bindLua(chunk);
        const file = scopeOf(chunk);
        for (const node of chunk.body) {
          if (node.type === 'FunctionDeclaration' && !node.isLocal && node.identifier.type === 'Identifier') {
            found.set(node.identifier.name, { fn: node, file });
          }
        }
      }
    }
    helpers.set(root, found);
  }
  return helpers.get(root);
}

/** The functions a file's variables name, and the variables it assigns, whose values are not followed. */
function scopeOf(chunk) {
  const functions = new Map();
  const reassigned = new Set();
  walkLua(chunk, node => {
    if (node.type === 'FunctionDeclaration' && node.isLocal) {
      functions.set(variableOf(node.identifier), node);
    } else if (node.type === 'FunctionDeclaration' && node.identifier) {
      reassigned.add(variableOf(node.identifier));
    } else if (node.type === 'AssignmentStatement') {
      node.variables.forEach(target => reassigned.add(variableOf(target)));
    }
  });
  const constants = new Map();
  for (const node of chunk.body) {
    if (node.type === 'LocalStatement') {
      node.variables.forEach((variable, index) => {
        const init = node.init[index];
        if (init?.type === 'FunctionDeclaration') {
          functions.set(variableOf(variable), init);
        } else if (init && /^(?:Nil|Boolean|Numeric|String)Literal$/.test(init.type)) {
          constants.set(variableOf(variable), literal(init));
        }
      });
    }
  }
  return { functions, reassigned, constants };
}

function literal(node) {
  switch (node.type) {
    case 'NilLiteral':
      return NIL;
    case 'StringLiteral':
      return { constant: stringValue(node) };
    default:
      return { constant: node.value };
  }
}

/** entity → component → 'always' or 'maybe' on the paths that led here; `entity.tags` → tag likewise */
const copy = state => new Map([...state].map(([entity, components]) => [entity, new Map(components)]));

/** What holds on either of several paths. `assumed` marks a component a path only tests for. */
function merge(states) {
  const [first, ...rest] = states;
  if (!rest.length) {
    return first;
  }
  const merged = new Map();
  for (const entity of new Set(states.flatMap(state => [...state.keys()]))) {
    const paths = states.map(state => state.get(entity)).filter(Boolean);
    const components = new Map();
    for (const name of new Set(paths.flatMap(path => [...path.keys()]))) {
      const found = paths.map(path => path.get(name));
      if (found.some(value => value === 'always' || value === 'maybe')) {
        components.set(name, found.every(value => value === 'always' || value === 'assumed') ? 'always' : 'maybe');
      }
    }
    merged.set(entity, components);
  }
  return merged;
}

/** Runs one factory. Undefined unless it always returns the same entity it creates. */
function construct(factory, file, globals, calls) {
  let state = new Map();
  const reached = new Set();
  const walked = new Set();
  const active = new Set();

  function invoke(fn, args, scope) {
    if (active.has(fn) || active.size > 12) {
      return UNKNOWN;
    }
    active.add(fn);
    walked.add(fn);
    const frame = { scope, env: new Map(args.env), exits: [] };
    fn.parameters.forEach((parameter, index) => {
      if (parameter.type === 'Identifier') {
        frame.env.set(variableOf(parameter), args.values[index] ?? NIL);
      }
    });
    if (block(fn.body, frame)) {
      frame.exits.push({ state, value: NIL });
    }
    state = merge(frame.exits.map(exit => exit.state));
    active.delete(fn);
    const [{ value }] = frame.exits;
    return frame.exits.every(exit => exit.value === value) ? value : UNKNOWN;
  }

  /** Runs statements in order; false when none of their paths gets to the end. */
  function block(statements, frame) {
    return statements.every(statement => {
      reached.add(statement);
      return run(statement, frame);
    });
  }

  function run(statement, frame) {
    switch (statement.type) {
      case 'LocalStatement': {
        const values = statement.init.map(node => evaluate(node, frame));
        const open = ['CallExpression', 'VarargLiteral'].includes(statement.init.at(-1)?.type);
        statement.variables.forEach((variable, index) => {
          frame.env.set(variableOf(variable), values[index] ?? (open ? UNKNOWN : NIL));
        });
        return true;
      }
      case 'ReturnStatement': {
        const [value = NIL] = statement.arguments.map(node => evaluate(node, frame));
        frame.exits.push({ state, value });
        return false;
      }
      case 'BreakStatement':
      case 'GotoStatement':
        return true;
      case 'FunctionDeclaration':
        return true;
      case 'CallStatement':
        evaluate(statement.expression, frame);
        return true;
      case 'AssignmentStatement':
        [...statement.init, ...statement.variables].forEach(node => evaluate(node, frame));
        return true;
      case 'DoStatement':
        return block(statement.body, frame);
      case 'IfStatement':
        return branches(statement.clauses, frame);
      case 'WhileStatement':
      case 'RepeatStatement':
      case 'ForNumericStatement':
      case 'ForGenericStatement': {
        const before = copy(state);
        const after = block(statement.body, frame) ? [state] : [];
        state = merge([before, ...after]);
        return true;
      }
      default:
        return true;
    }
  }

  function branches(clauses, frame) {
    const ends = [];
    let open = true;
    for (const { condition, body } of clauses) {
      const known = condition ? truth(evaluate(condition, frame)) : true;
      if (known === false) {
        continue;
      }
      const other = copy(state);
      if (block(body, frame)) {
        ends.push(state);
      }
      state = other;
      if (known) {
        open = false;
        break;
      }
      assume(condition, frame);
    }
    if (open) {
      ends.push(state);
    }
    if (!ends.length) {
      return false;
    }
    state = merge(ends);
    return true;
  }

  /** Past `if not inst.components.x then`, the entity has x. */
  function assume(condition, frame) {
    const isNil = node => node.type === 'NilLiteral';
    let tested;
    if (condition.type === 'UnaryExpression' && condition.operator === 'not') {
      tested = condition.argument;
    } else if (condition.type === 'BinaryExpression' && condition.operator === '==' && isNil(condition.right)) {
      tested = condition.left;
    }
    const components = tested && componentsOf(tested.base, frame);
    if (components && !components.has(tested.identifier.name)) {
      components.set(tested.identifier.name, 'assumed');
    }
  }

  /** The components of the entity in `inst.components`. */
  function componentsOf(node, frame) {
    return node?.type === 'MemberExpression' && node.identifier.name === 'components'
      ? state.get(evaluate(node.base, frame).entity)
      : undefined;
  }

  function evaluate(node, frame) {
    switch (node.type) {
      case 'NilLiteral':
      case 'BooleanLiteral':
      case 'NumericLiteral':
      case 'StringLiteral':
        return literal(node);
      case 'FunctionDeclaration':
        return { fn: node, scope: frame.scope, env: frame.env };
      case 'Identifier': {
        const variable = variableOf(node);
        const { functions, reassigned, constants } = frame.scope;
        if (variable === undefined || reassigned.has(variable)) {
          return UNKNOWN;
        }
        const fn = functions.get(variable);
        return (
          frame.env.get(variable) ??
          (fn ? { fn, scope: frame.scope, env: frame.env } : (constants.get(variable) ?? UNKNOWN))
        );
      }
      case 'MemberExpression': {
        if (
          node.base.type === 'Identifier' &&
          node.base.name === 'TheWorld' &&
          node.identifier.name === 'ismastersim'
        ) {
          return TRUE;
        }
        const components = componentsOf(node.base, frame);
        if (components) {
          return components.get(node.identifier.name) === 'always' ? TRUE : UNKNOWN;
        }
        const { entity } = evaluate(node.base, frame);
        return entity?.network && node.identifier.name === 'Network' ? TRUE : UNKNOWN;
      }
      case 'UnaryExpression': {
        const known = truth(evaluate(node.argument, frame));
        return node.operator === 'not' && known !== undefined ? (known ? FALSE : TRUE) : UNKNOWN;
      }
      case 'LogicalExpression': {
        const left = evaluate(node.left, frame);
        const known = truth(left);
        if (known !== undefined) {
          return known === (node.operator === 'and') ? evaluate(node.right, frame) : left;
        }
        const before = copy(state);
        const right = truth(evaluate(node.right, frame));
        state = merge([before, state]);
        // `x and false` is false whatever x is.
        return right === (node.operator === 'or') ? (right ? TRUE : FALSE) : UNKNOWN;
      }
      case 'BinaryExpression': {
        const left = evaluate(node.left, frame);
        const right = evaluate(node.right, frame);
        if (!['==', '~='].includes(node.operator)) {
          return UNKNOWN;
        }
        const isNil = value => value.constant === null;
        const same =
          'constant' in left && 'constant' in right
            ? left.constant === right.constant
            : (isNil(left) && truth(right)) || (isNil(right) && truth(left))
              ? false
              : undefined;
        return same === undefined ? UNKNOWN : same === (node.operator === '==') ? TRUE : FALSE;
      }
      case 'CallExpression':
        return call(node, frame);
      case 'TableConstructorExpression':
        node.fields.forEach(field => evaluate(field.value, frame));
        return UNKNOWN;
      case 'IndexExpression':
        evaluate(node.base, frame);
        evaluate(node.index, frame);
        return UNKNOWN;
      default:
        return UNKNOWN;
    }
  }

  function call(node, frame) {
    calls.add(node);
    const { base } = node;
    const method = base.type === 'MemberExpression' && base.indexer === ':' ? base.identifier.name : undefined;
    const callee = evaluate(method ? base.base : base, frame);
    const values = node.arguments.map(argument => evaluate(argument, frame));
    if (method === 'GetServerGameMode') {
      return { constant: 'survival' };
    }
    if (method === 'AddNetwork' && base.base.type === 'MemberExpression') {
      const { entity } = evaluate(base.base.base, frame);
      if (entity) {
        entity.network = true;
      }
      return UNKNOWN;
    }
    if (method) {
      const components = state.get(callee.entity);
      const tags = state.get(callee.entity?.tags);
      const name = values[0]?.constant;
      if (tags && typeof name === 'string') {
        if (method === 'AddTag') {
          tags.set(name, 'always');
        } else if (method === 'AddOrRemoveTag') {
          tags.set(name, 'maybe');
        } else if (method === 'RemoveTag') {
          tags.delete(name);
        }
      }
      if (components && typeof name === 'string') {
        if (method === 'AddComponent') {
          components.set(name, 'always');
        } else if (method === 'RemoveComponent') {
          components.delete(name);
        }
      }
      return UNKNOWN;
    }
    if (callee.fn) {
      return invoke(callee.fn, { values, env: callee.env }, callee.scope);
    }
    const isGlobal = base.type === 'Identifier' && !base.isLocal;
    if (isGlobal && base.name === 'CreateEntity') {
      const entity = { tags: {} };
      state.set(entity, new Map());
      state.set(entity.tags, new Map());
      return { entity };
    }
    const given = values.filter(value => value.entity);
    const helper = isGlobal ? globals.get(base.name) : undefined;
    if (helper && given.length) {
      return invoke(helper.fn, { values, env: new Map() }, helper.file);
    }
    // A function that is not followed may add anything to the entities it gets.
    given.forEach(value => (value.entity.open = true));
    return UNKNOWN;
  }

  const { entity } = invoke(factory, { values: [UNKNOWN], env: new Map() }, file);
  return {
    components: entity && state.get(entity),
    tags: entity && state.get(entity.tags),
    open: !!entity?.open,
    reached,
    walked,
  };
}

/** Whether a node calls the global function `name`. */
export const isGlobalCall = (node, name) =>
  node.type === 'CallExpression' && node.base.type === 'Identifier' && !node.base.isLocal && node.base.name === name;
const isPrefab = node => isGlobalCall(node, 'Prefab');

/**
 * Per prefab ID: `components` and `tags`, Maps of name → 'always' or 'maybe', or undefined when the entity is not
 * known; `open`, whether a function that is not followed gets the entity too; and `skips(node)`, whether its construction runs the code around a node without ever reaching the node.
 */
export function constructPrefabs(chunk, luaRoot) {
  const file = scopeOf(chunk);
  const globals = globalHelpers(luaRoot);
  const calls = new Set();
  const runs = new Map();
  const parents = new Map();
  const uses = new Map();
  walkLua(chunk, (node, within, parent) => {
    parents.set(node, parent);
    const fn = file.functions.get(variableOf(node));
    if (fn && parent.identifier !== node && !(parent.type === 'LocalStatement' && parent.variables.includes(node))) {
      uses.set(fn, [...(uses.get(fn) ?? []), parent]);
    }
    if (isPrefab(node) && node.arguments[0]?.type === 'StringLiteral') {
      const id = literal(node.arguments[0]).constant;
      const value = node.arguments[1];
      const factory = value?.type === 'FunctionDeclaration' ? value : file.functions.get(variableOf(value));
      const known = factory && !file.reassigned.has(variableOf(value)) && !runs.has(id);
      runs.set(id, known ? construct(factory, file, globals, calls) : { reached: new Set(), walked: new Set() });
      calls.add(node);
    }
  });
  // A function that also runs outside construction, or is passed on, may take its other branches there.
  const named = new Set(file.functions.values());
  const isRun = (use, fn) =>
    calls.has(use) &&
    (file.functions.get(variableOf(use.base)) === fn ? !use.arguments.some(isItself(fn)) : isPrefab(use));
  const isItself = fn => node => file.functions.get(variableOf(node)) === fn;
  const onlyConstructs = fn => named.has(fn) && (uses.get(fn) ?? []).every(use => isRun(use, fn));

  return new Map(
    [...runs].map(([id, { components, tags, open, reached, walked }]) => [
      id,
      {
        components,
        tags,
        open: !!open,
        walked,
        skips(node) {
          for (let inner = node, outer = parents.get(node); outer; inner = outer, outer = parents.get(outer)) {
            const isStatement = Array.isArray(outer.body) && outer.body.includes(inner);
            if (isStatement && !reached.has(inner)) {
              let fn = outer;
              while (fn && fn.type !== 'FunctionDeclaration') {
                fn = parents.get(fn);
              }
              if (walked.has(fn) && onlyConstructs(fn)) {
                return true;
              }
            }
          }
          return false;
        },
      },
    ]),
  );
}
