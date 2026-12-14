import { CALLBACK_VALUE_PARAMETERS, ENTITY_METHODS, SG_METHODS, WORLD_FX_PREFABS } from './lua-api-types.mjs';
import { childNodes, parseLua, stringValue } from './lua-eval.mjs';
import { walkLua } from './lua-source.mjs';
import { uniqueIdentifier } from './stickhead-signatures.mjs';
import { unitHints } from './unit-hints.mjs';

const EQUALITY_OPERATORS = new Map([
  ['==', '==='],
  ['~=', '!=='],
]);
// JS reserved words that are valid Lua names (`local new`, `local continue`). A draft prefixes them with `_`, as the
// scaffold's parameter names do (uniqueIdentifier).
const JS_RESERVED = new Set(
  'case catch class const continue debugger default delete enum export extends finally import instanceof let new null static super switch this throw try typeof var void with yield await implements interface package private protected public'.split(
    ' ',
  ),
);
const jsName = name => (JS_RESERVED.has(name) ? `_${name}` : name);

// Operators whose JS form is the same: arithmetic and comparisons. Lua `%` (floored) and `^` differ, so they get no draft.
const SAME_OPERATORS = new Set(['+', '-', '*', '/', '<', '>', '<=', '>=']);

/** A JS string literal's contents for a template literal: JSON escapes, plus a backtick and `${`. */
function templateText(value) {
  return JSON.stringify(value)
    .slice(1, -1)
    .replaceAll('\\"', '"')
    .replaceAll('`', '\\`')
    .replaceAll('${', '\\${')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
}

/**
 * Whether a Lua expression is always a boolean: a comparison, `not`, a boolean literal, a call of a method that returns
 * one, or `and` / `or` of those.
 */
function isBoolean(node) {
  switch (node.type) {
    case 'BooleanLiteral':
      return true;
    case 'UnaryExpression':
      return node.operator === 'not';
    case 'BinaryExpression':
      return EQUALITY_OPERATORS.has(node.operator) || ['<', '>', '<=', '>='].includes(node.operator);
    case 'LogicalExpression':
      return isBoolean(node.left) && isBoolean(node.right);
    case 'CallExpression': {
      // A method lua-api-types.mjs marks returnsBoolean (HasTag, IsValid, HasStateTag), by its name.
      const { base } = node;
      const name = base.type === 'MemberExpression' && base.indexer === ':' ? base.identifier.name : undefined;
      return (
        name !== undefined &&
        (ENTITY_METHODS.get(name)?.returnsBoolean === true || SG_METHODS.get(name)?.returnsBoolean === true)
      );
    }
    default:
      return false;
  }
}

/**
 * Whether a Lua expression is only ever a boolean or nil: a boolean, nil, `a and b` with such a `b` (`a` stops it only
 * when nil or false), or `a or b` of two such values.
 */
function isBooleanOrNil(node) {
  if (isBoolean(node) || node.type === 'NilLiteral') {
    return true;
  }
  if (node.type !== 'LogicalExpression') {
    return false;
  }
  return node.operator === 'and' ? isBooleanOrNil(node.right) : isBooleanOrNil(node.left) && isBooleanOrNil(node.right);
}

/** Lua `a .. b .. c` as one template literal: string and number operands inline, the rest as `${...}`. */
function draftConcat(node, self) {
  const operands = [];
  const collect = operand => {
    if (operand.type === 'BinaryExpression' && operand.operator === '..') {
      collect(operand.left);
      collect(operand.right);
    } else {
      operands.push(operand);
    }
  };
  collect(node);
  let text = '';
  for (const operand of operands) {
    const value = operand.type === 'StringLiteral' ? stringValue(operand) : undefined;
    if (value !== undefined) {
      text += templateText(value);
    } else if (operand.type === 'NumericLiteral' && Number.isFinite(operand.value)) {
      text += String(operand.value);
    } else {
      const drafted = draftExpression(operand, self);
      if (drafted === undefined) {
        return undefined;
      }
      text += `\${${drafted}}`;
    }
  }
  return `\`${text}\``;
}

// `self` is how a draft writes the Lua `self`: `'this'` in a class body, `'self'` where the scaffold keeps it a
// parameter, and null or undefined where it has no JS form, which leaves any draft that uses it out. A state scaffold
// passes a scope instead, `{ self, names, members }`: `names` maps a Lua name to its JS form (the callback's `inst` to
// `sg.context`) and `members` a `name.field` (`inst.sg` to `sg`).
function draftReference(node, self) {
  const scope = self !== null && typeof self === 'object' ? self : undefined;
  if (node.type === 'Identifier') {
    if (scope?.names.has(node.name)) {
      return scope.names.get(node.name);
    }
    const ownSelf = scope ? scope.self : self;
    return node.name === 'self' ? (ownSelf ?? undefined) : jsName(node.name);
  }
  const member =
    node.type === 'MemberExpression' && node.base.type === 'Identifier'
      ? scope?.members.get(`${node.base.name}.${node.identifier.name}`)
      : undefined;
  if (member !== undefined) {
    return member;
  }
  if (node.type === 'MemberExpression' && isGlobal(node.base, 'math') && MATH_CONSTANTS.has(node.identifier.name)) {
    return MATH_CONSTANTS.get(node.identifier.name);
  }
  if (node.type === 'MemberExpression') {
    const base = draftReference(node.base, self);
    if (base !== undefined) {
      return `${base}${isOptionalField(node.base) ? '!' : ''}.${node.identifier.name}`;
    }
  }
  if (node.type === 'IndexExpression') {
    const base = draftReference(node.base, self);
    const index = draftExpression(node.index, self);
    if (base !== undefined && index !== undefined) {
      // A Lua sequence counts from 1: a TS array needs index - 1, a table keyed by numbers keeps it.
      const sequence =
        node.index.type === 'NumericLiteral' && Number.isInteger(node.index.value) && node.index.value > 0;
      return `${base}[${index}${sequence ? ' /* Lua 1-based */' : ''}]`;
    }
  }
  return undefined;
}

/**
 * `x.components.name` and `x.SoundEmitter`: fields the TS entity declares optional (a component exists once added, the
 * emitter once AddSoundEmitter made it). Lua errors on a nil one used further, as TS does after `!`, so a draft that
 * reads a field or calls a method through one writes `!`; the field compared with nil keeps its plain form.
 */
function isOptionalField(node) {
  return (
    node.type === 'MemberExpression' &&
    node.indexer === '.' &&
    (node.identifier.name === 'SoundEmitter' ||
      (node.base.type === 'MemberExpression' &&
        node.base.indexer === '.' &&
        node.base.identifier.name === 'components'))
  );
}

/**
 * `SpawnPrefab(id).Transform:SetPosition(x.Transform:GetWorldPosition())`, spawning a prefab at an entity, through the
 * entity's world services: `x.worldServices?.fx?.spawn(id, x.getPosition())` for a prefab world_fx.ts plays
 * (WORLD_FX_PREFABS), `x.worldServices?.spawnPrefab?.(id, x.getPosition())` for any other. Undefined for another call.
 */
function draftSpawnAt(node, self) {
  const { base, arguments: args } = node;
  const transform = base.type === 'MemberExpression' && base.indexer === ':' && base.identifier.name === 'SetPosition';
  const spawn = transform && base.base.type === 'MemberExpression' && base.base.identifier.name === 'Transform';
  const call = spawn ? base.base.base : undefined;
  if (
    call?.type !== 'CallExpression' ||
    call.base.type !== 'Identifier' ||
    call.base.name !== 'SpawnPrefab' ||
    call.base.isLocal ||
    call.arguments.length !== 1 ||
    args.length !== 1
  ) {
    return undefined;
  }
  const [position] = args;
  const at =
    position.type === 'CallExpression' &&
    position.arguments.length === 0 &&
    position.base.type === 'MemberExpression' &&
    position.base.indexer === ':' &&
    position.base.identifier.name === 'GetWorldPosition' &&
    position.base.base.type === 'MemberExpression' &&
    position.base.base.identifier.name === 'Transform'
      ? position.base.base.base
      : undefined;
  const entity = at && isEntityReceiver(at) ? draftReference(at, self) : undefined;
  const [prefab] = call.arguments;
  const id = draftExpression(prefab, self);
  if (entity === undefined || id === undefined) {
    return undefined;
  }
  const fx = prefab.type === 'StringLiteral' && WORLD_FX_PREFABS.has(stringValue(prefab));
  return fx
    ? `${entity}.worldServices?.fx?.spawn(${id}, ${entity}.getPosition())`
    : `${entity}.worldServices?.spawnPrefab?.(${id}, ${entity}.getPosition())`;
}

/** A global name, not shadowed by a local: `math`, `Vector3`. */
function isGlobal(node, name) {
  return node.type === 'Identifier' && node.name === name && !node.isLocal;
}

// Lua's math functions that JS Math has under the same name and meaning; math.max / math.min take any count in both.
// math.random is left in its Lua form: its integer forms (random(n), random(m, n)) have no JS counterpart.
const MATH_FUNCTIONS = new Set([
  'abs',
  'acos',
  'asin',
  'atan',
  'ceil',
  'cos',
  'exp',
  'floor',
  'log',
  'max',
  'min',
  'pow',
  'sin',
  'sqrt',
  'tan',
]);
const MATH_CONSTANTS = new Map([
  ['pi', 'Math.PI'],
  ['huge', 'Infinity'],
]);

/**
 * vector3.lua Vector3 values, drafted as three.js `Vector3`s. A function's locals every assignment of which is a vector
 * (`Vector3(...)`, `x:GetPosition()`, vector arithmetic or another vector local) are vectors: markVectorLocals records
 * their name nodes here, so that `pos - pos0` drafts `pos.clone().sub(pos0)` rather than JS arithmetic on objects.
 */
const VECTOR_NAMES = new WeakSet();
// Calls whose Lua form has no single-value draft: `x.Transform:GetWorldPosition()` returns three values.
const UNDRAFTED = new WeakSet();

/** vector3.lua methods that return a value, as three.js `Vector3` methods; the vector-valued ones copy first. */
const VECTOR_METHODS = new Map([
  ['LengthSq', { draft: v => `${v}.lengthSq()` }],
  ['Length', { draft: v => `${v}.length()` }],
  ['Dot', { draft: (v, o) => `${v}.dot(${o})`, args: 1 }],
  ['DistSq', { draft: (v, o) => `${v}.distanceToSquared(${o})`, args: 1 }],
  ['Dist', { draft: (v, o) => `${v}.distanceTo(${o})`, args: 1 }],
  ['Cross', { draft: (v, o) => `${v}.clone().cross(${o})`, args: 1, vector: true }],
  ['GetNormalized', { draft: v => `${v}.clone().normalize()`, vector: true }],
]);

/** `x.Transform:GetWorldPosition()` on an entity `x`, or undefined. */
function worldPositionOf(node) {
  if (
    node.type === 'CallExpression' &&
    node.arguments.length === 0 &&
    node.base.type === 'MemberExpression' &&
    node.base.indexer === ':' &&
    node.base.identifier.name === 'GetWorldPosition' &&
    node.base.base.type === 'MemberExpression' &&
    node.base.base.indexer === '.' &&
    node.base.base.identifier.name === 'Transform' &&
    isEntityReceiver(node.base.base.base)
  ) {
    return node.base.base.base;
  }
  return undefined;
}

/** Whether a Lua expression is a Vector3 value. */
function isVector(node, names) {
  switch (node.type) {
    case 'Identifier':
      return names ? names.has(node.name) : VECTOR_NAMES.has(node);
    case 'CallExpression': {
      const { base } = node;
      if (isGlobal(base, 'Vector3') || isGlobal(base, 'Point')) {
        return true;
      }
      if (base.type !== 'MemberExpression' || base.indexer !== ':') {
        return false;
      }
      if (base.identifier.name === 'GetPosition' && node.arguments.length === 0) {
        return isEntityReceiver(base.base);
      }
      return VECTOR_METHODS.get(base.identifier.name)?.vector === true && isVector(base.base, names);
    }
    case 'BinaryExpression':
      if (node.operator === '+' || node.operator === '-') {
        return isVector(node.left, names) && isVector(node.right, names);
      }
      if (node.operator === '*') {
        return isVector(node.left, names) !== isVector(node.right, names);
      }
      return node.operator === '/' && isVector(node.left, names) && !isVector(node.right, names);
    case 'UnaryExpression':
      return node.operator === '-' && isVector(node.argument, names);
    default:
      return false;
  }
}

/** A vector expression whose draft is already a new vector, which the operators above need not copy. */
function isNewVector(node) {
  if (node.type === 'CallExpression') {
    const { base } = node;
    return (
      isGlobal(base, 'Vector3') ||
      isGlobal(base, 'Point') ||
      (base.type === 'MemberExpression' && VECTOR_METHODS.get(base.identifier.name)?.vector === true)
    );
  }
  return node.type === 'BinaryExpression' || node.type === 'UnaryExpression';
}

/**
 * Infers which names of a function hold a kind of value, scope by scope: each function (`fn` and every function inside
 * it) collects only its own assignments and marks only its own name nodes. A nested function inherits the names of the
 * function around it, except those it declares or assigns itself. `seed(fn)` gives the parameters a registration
 * fixes; `holds(value, names)` says whether an assigned value is of the kind; `mark` receives each name node.
 */
function markScopedNames(fn, { seed = () => [], holds, keep = () => true }, mark, inherited = new Set()) {
  const assigned = new Map();
  const parameters = new Set(
    (fn.parameters ?? []).filter(parameter => parameter.type === 'Identifier').map(parameter => parameter.name),
  );
  const nested = [];
  const nameNodes = [];
  const visit = node => {
    if (node !== fn && node.type === 'FunctionDeclaration') {
      nested.push(node);
      if (node.identifier?.type === 'Identifier') {
        nameNodes.push(node.identifier);
      }
      return;
    }
    if (node.type === 'Identifier') {
      nameNodes.push(node);
    }
    if (node.type === 'LocalStatement' || node.type === 'AssignmentStatement') {
      node.variables.forEach((variable, index) => {
        if (variable.type === 'Identifier') {
          const values = assigned.get(variable.name) ?? [];
          values.push(node.init[index] ?? null);
          assigned.set(variable.name, values);
        }
      });
    }
    for (const child of childNodes(node)) {
      visit(child);
    }
  };
  visit(fn);
  const shadowed = name => parameters.has(name) || assigned.has(name);
  const names = new Set([...inherited].filter(name => !shadowed(name)));
  for (const name of seed(fn)) {
    names.add(name);
  }
  let added = true;
  while (added) {
    added = false;
    for (const [name, values] of assigned) {
      if (!names.has(name) && keep(name) && values.every(value => value !== null && holds(value, names))) {
        names.add(name);
        added = true;
      }
    }
  }
  for (const node of nameNodes) {
    if (names.has(node.name)) {
      mark(node);
    }
  }
  for (const inner of nested) {
    markScopedNames(inner, { seed, holds, keep }, mark, names);
  }
}

/**
 * Marks the vector locals of a function (see VECTOR_NAMES): a name is one when every value assigned to it is a vector,
 * found again until no name is added, as `diff = pos - pos0` needs `pos` and `pos0` first.
 */
export function markVectorLocals(fn) {
  markScopedNames(fn, { holds: isVector }, node => VECTOR_NAMES.add(node));
}

/**
 * `a + b`, `a - b` between vectors, `v * s`, `s * v` and `v / s` as three.js calls on a copy: Lua's Vector3 operators
 * return a new vector. null for arithmetic without a vector; undefined for a vector form with no draft (`v * w`).
 */
function draftVectorArithmetic(node, self) {
  if (EQUALITY_OPERATORS.has(node.operator) && isVector(node.left) && isVector(node.right)) {
    // vector3.lua __eq compares the components.
    const a = draftExpression(node.left, self);
    const b = draftExpression(node.right, self);
    if (a === undefined || b === undefined) {
      return undefined;
    }
    return node.operator === '==' ? `${a}.equals(${b})` : `!${a}.equals(${b})`;
  }
  if (!['+', '-', '*', '/'].includes(node.operator)) {
    return null;
  }
  const left = isVector(node.left);
  const right = isVector(node.right);
  if (!left && !right) {
    return null;
  }
  if (!isVector(node)) {
    return undefined;
  }
  const a = draftExpression(node.left, self);
  const b = draftExpression(node.right, self);
  if (a === undefined || b === undefined) {
    return undefined;
  }
  const copy = (operand, drafted) => (isNewVector(operand) ? drafted : `${drafted}.clone()`);
  switch (node.operator) {
    case '+':
      return `${copy(node.left, a)}.add(${b})`;
    case '-':
      return `${copy(node.left, a)}.sub(${b})`;
    case '*':
      return left ? `${copy(node.left, a)}.multiplyScalar(${b})` : `${copy(node.right, b)}.multiplyScalar(${a})`;
    default:
      return `${copy(node.left, a)}.divideScalar(${b})`;
  }
}

/**
 * `Vector3(x, y, z)` as `new Vector3(x, y, z)`, `Vector3(x.Transform:GetWorldPosition())` and `x:GetPosition()` as
 * `x.getPosition()` (the entity's own vector, which a draft only reads: every vector form above copies first), and the
 * VECTOR_METHODS of a vector. `x.Transform:GetWorldPosition()` anywhere else has no draft. Undefined for another call.
 */
function draftVectorCall(node, self) {
  const { base, arguments: args } = node;
  if (worldPositionOf(node) !== undefined) {
    UNDRAFTED.add(node);
    return undefined;
  }
  if (isGlobal(base, 'Vector3') || isGlobal(base, 'Point')) {
    const entity = args.length === 1 ? worldPositionOf(args[0]) : undefined;
    if (entity !== undefined) {
      const drafted = draftReference(entity, self);
      return drafted === undefined ? undefined : `${drafted}.getPosition()`;
    }
    // Vector3() or Vector3(x, y, z): one call argument may return several values (Physics:GetVelocity()).
    const drafted = args.map(arg => draftExpression(arg, self));
    if ((args.length !== 0 && args.length !== 3) || drafted.some(arg => arg === undefined)) {
      UNDRAFTED.add(node);
      return undefined;
    }
    return `new Vector3(${drafted.join(', ')})`;
  }
  if (base.type !== 'MemberExpression' || base.indexer !== ':') {
    return undefined;
  }
  if (base.identifier.name === 'GetPosition' && args.length === 0 && isEntityReceiver(base.base)) {
    const drafted = draftReference(base.base, self);
    return drafted === undefined ? undefined : `${drafted}.getPosition()`;
  }
  if (!isVector(base.base)) {
    return undefined;
  }
  // Normalize changes the vector in place, which a draft of a position the entity owns must not; Get and
  // GetNormalizedAndLength return several values.
  const method = VECTOR_METHODS.get(base.identifier.name);
  if (!method || args.length !== (method.args ?? 0)) {
    UNDRAFTED.add(node);
    return undefined;
  }
  const receiver = draftExpression(base.base, self);
  const drafted = args.map(arg => draftExpression(arg, self));
  return receiver === undefined || drafted.some(arg => arg === undefined)
    ? undefined
    : method.draft(receiver, ...drafted);
}

/**
 * `x.Transform:SetPosition(...)` on an entity, in its lua-api-map form: `x.copyPosition(v)` for `v:Get()` of a vector
 * or for `y.Transform:GetWorldPosition()` (`y.getPosition()`), `x.setPosition(a, b, c)` for three values.
 */
function draftSetPosition(node, self) {
  const { base, arguments: args } = node;
  if (
    base.type !== 'MemberExpression' ||
    base.indexer !== ':' ||
    base.identifier.name !== 'SetPosition' ||
    base.base.type !== 'MemberExpression' ||
    base.base.indexer !== '.' ||
    base.base.identifier.name !== 'Transform' ||
    !isEntityReceiver(base.base.base)
  ) {
    return undefined;
  }
  const entity = draftReference(base.base.base, self);
  if (entity === undefined) {
    return undefined;
  }
  if (args.length === 1) {
    const [arg] = args;
    const from = worldPositionOf(arg);
    if (from !== undefined) {
      const drafted = draftReference(from, self);
      return drafted === undefined ? undefined : `${entity}.copyPosition(${drafted}.getPosition())`;
    }
    const isGet =
      arg.type === 'CallExpression' &&
      arg.arguments.length === 0 &&
      arg.base.type === 'MemberExpression' &&
      arg.base.indexer === ':' &&
      arg.base.identifier.name === 'Get' &&
      isVector(arg.base.base);
    const vector = isGet ? draftExpression(arg.base.base, self) : undefined;
    return vector === undefined ? undefined : `${entity}.copyPosition(${vector})`;
  }
  const drafted = args.map(arg => draftExpression(arg, self));
  return args.length === 3 && drafted.every(arg => arg !== undefined)
    ? `${entity}.setPosition(${drafted.join(', ')})`
    : undefined;
}

/**
 * A receiver drafted as an entity: a name such as `inst` or `target` (not `self` or `TheWorld`), or an `.inst` field.
 * DST names entities this way and the entity methods (HasTag, Remove, IsValid) belong almost only to entities, so a name
 * is one unless markNonEntityLocals found it holds something else; then its methods keep their Lua names.
 */
function isEntityReceiver(node) {
  if (node.type === 'Identifier') {
    return node.name !== 'self' && node.name !== 'TheWorld' && !NON_ENTITY_NAMES.has(node);
  }
  return node.type === 'MemberExpression' && node.identifier.name === 'inst';
}

/** Name nodes markNonEntityLocals found to hold something other than an entity. */
const NON_ENTITY_NAMES = new WeakSet();
/** The source last scaffolded and its callbackParameters: one source at a time, so a batch run keeps none of the rest. */
let callbackSource;
let callbackFound;

/** The key a function node has in every parse of its source. */
const functionKey = fn => `${fn.loc.start.line}:${fn.loc.start.column}`;

/**
 * The functions a source registers where lua-api-types.mjs CALLBACK_VALUE_PARAMETERS knows the callback's arguments
 * (`ListenForEvent("e", fn)` calls `fn(inst, data)`), passed inline or by the name of the one function so named, with
 * the indices of the parameters that receive something other than an entity.
 */
function callbackParameters(source) {
  if (callbackSource === source) {
    return callbackFound;
  }
  const found = new Map();
  callbackSource = source;
  callbackFound = found;
  let chunk;
  try {
    chunk = parseLua(source);
  } catch {
    return found;
  }
  const byName = new Map();
  const name = (key, fn) => byName.set(key, byName.has(key) ? null : fn);
  const calls = [];
  walkLua(chunk, node => {
    if (node.type === 'FunctionDeclaration' && node.identifier?.type === 'Identifier') {
      name(node.identifier.name, node);
    } else if (node.type === 'LocalStatement' || node.type === 'AssignmentStatement') {
      node.variables.forEach((variable, index) => {
        if (variable.type === 'Identifier' && node.init[index]?.type === 'FunctionDeclaration') {
          name(variable.name, node.init[index]);
        }
      });
    } else if (
      node.type === 'CallExpression' &&
      node.base.type === 'MemberExpression' &&
      node.base.indexer === ':' &&
      CALLBACK_VALUE_PARAMETERS.has(node.base.identifier.name)
    ) {
      calls.push(node);
    }
  });
  for (const call of calls) {
    const { argument, values } = CALLBACK_VALUE_PARAMETERS.get(call.base.identifier.name);
    const callback = call.arguments[argument];
    const fn =
      callback?.type === 'FunctionDeclaration'
        ? callback
        : callback?.type === 'Identifier'
          ? byName.get(callback.name)
          : undefined;
    if (fn && values.length) {
      const indices = found.get(functionKey(fn)) ?? new Set();
      values.forEach(index => indices.add(index));
      found.set(functionKey(fn), indices);
    }
  }
  return found;
}

/**
 * Whether a Lua expression is something other than an entity: `TheWorld`, a literal, a table, a function, arithmetic,
 * a concatenation, a comparison, `not`, a Vector3, or a name already known to hold no entity.
 */
function isNonEntityValue(node, names) {
  switch (node.type) {
    case 'Identifier':
      return isGlobal(node, 'TheWorld') || names.has(node.name);
    case 'NumericLiteral':
    case 'StringLiteral':
    case 'BooleanLiteral':
    case 'TableConstructorExpression':
    case 'FunctionDeclaration':
      return true;
    case 'BinaryExpression':
    case 'UnaryExpression':
      return true;
    case 'CallExpression':
      return isGlobal(node.base, 'Vector3') || isGlobal(node.base, 'Point');
    default:
      return false;
  }
}

/**
 * Marks the names of a function that hold no entity (see isEntityReceiver): the parameters of it, or of a function inside
 * it, that a known registration passes a value other than an entity (callbackParameters), and the locals every value
 * assigned to which is not an entity.
 */
export function markNonEntityLocals(source, fn) {
  const registered = callbackParameters(source);
  const seed = node =>
    (node.parameters ?? [])
      .filter((parameter, index) => registered.get(functionKey(node))?.has(index) && parameter.type === 'Identifier')
      .map(parameter => parameter.name);
  markScopedNames(fn, { seed, holds: isNonEntityValue, keep: name => name !== 'inst' }, node =>
    NON_ENTITY_NAMES.add(node),
  );
}

/** The TS form lua-api-map.md gives an EntityScript method call on an entity, or undefined for any other call. */
function draftEntityCall(node, self) {
  const { base } = node;
  const method = base.type === 'MemberExpression' && base.indexer === ':' && ENTITY_METHODS.get(base.identifier.name);
  if (!method || !isEntityReceiver(base.base)) {
    return undefined;
  }
  let args = node.arguments;
  const [first] = args;
  const tagTable = method.tags && args.length === 1 && first.type === 'TableConstructorExpression';
  if (tagTable) {
    if (!first.fields.every(field => field.type === 'TableValue')) {
      return undefined;
    }
    args = first.fields.map(field => field.value);
  }
  const receiver = draftReference(base.base, self);
  const drafted = args.map(arg => draftExpression(arg, self));
  if (receiver === undefined || drafted.some(arg => arg === undefined)) {
    return undefined;
  }
  if (method.task) {
    const fn = args[1];
    // `inst:DoTaskInTime(0, inst.Remove)`: an EntityScript method by reference is called as a method of the task's inst.
    const entityMethod =
      fn?.type === 'MemberExpression' &&
      fn.indexer === '.' &&
      (ENTITY_METHODS.has(fn.identifier.name) || draftReference(fn.base, self) === receiver)
        ? (ENTITY_METHODS.get(fn.identifier.name)?.name ?? fn.identifier.name)
        : undefined;
    return `${receiver}.${method.name}(${draftTaskArguments(method.task, drafted, entityMethod).join(', ')})`;
  }
  // A single tags argument that is not a literal may already hold a table: pass it through.
  const asArray = method.tags && (tagTable || args.length !== 1 || first.type === 'StringLiteral');
  return `${receiver}.${method.name}(${asArray ? `[${drafted.join(', ')}]` : drafted.join(', ')})`;
}

/**
 * `inst:DoTaskInTime(t, fn, a, b)` → `inst.DoTaskInTime(t, inst => fn(inst, a, b))`: entityscript.lua calls the task's
 * `fn(inst, ...)` with the arguments after the fixed ones, which the TS task takes in a closure. `entityMethod` names
 * an EntityScript method passed by reference (`inst.ListenForEvent`, `inst.Remove`): Lua's `fn(inst, ...)` is then
 * `inst:Method(...)`, so the closure calls it as a method, which also keeps its `this`. A nil `initialdelay` is left
 * out (both default it to the period).
 */
function draftTaskArguments({ extraFrom, initialdelay }, drafted, entityMethod) {
  const fixed = drafted.slice(0, extraFrom);
  const extra = drafted.slice(extraFrom);
  if ((extra.length > 0 || entityMethod !== undefined) && fixed.length === extraFrom) {
    // The closure's parameter must not shadow a name an argument passes on.
    const passed = new Set(extra.flatMap(arg => arg.match(/[A-Za-z_$][\w$]*/g) ?? []));
    const parameter =
      ['inst', 'entity', 'taskInst'].find(name => !passed.has(name)) ?? uniqueIdentifier('taskInst', passed);
    fixed[1] =
      entityMethod === undefined
        ? `${parameter} => ${fixed[1]}(${[parameter, ...extra].join(', ')})`
        : `${parameter} => ${parameter}.${entityMethod}(${extra.join(', ')})`;
  }
  if (initialdelay !== undefined && fixed.length === initialdelay + 1 && fixed[initialdelay] === 'undefined') {
    fixed.pop();
  }
  return fixed;
}

/** The TS form of a StateGraphInstance method call on an `.sg` field (`inst.sg:GoToState(s)`), or undefined. */
function draftStateGraphCall(node, self) {
  const { base } = node;
  const method = base.type === 'MemberExpression' && base.indexer === ':' && SG_METHODS.get(base.identifier.name);
  if (!method || base.base.type !== 'MemberExpression' || base.base.identifier.name !== 'sg') {
    return undefined;
  }
  const receiver = draftReference(base.base, self);
  const drafted = node.arguments.map(arg => draftExpression(arg, self));
  if (receiver === undefined || drafted.some(arg => arg === undefined) || (method.property && drafted.length > 0)) {
    return undefined;
  }
  return method.property ? `${receiver}.${method.name}` : `${receiver}.${method.name}(${drafted.join(', ')})`;
}

/**
 * These are syntax drafts for unresolved expressions. Keep the TODO until the receiver and arguments are ported.
 * Lua truthiness differs from JS (0 and "" are true, only nil and false are false), and the value forms assume the
 * idioms: `a and b or c` drafts `(a ? b : c)`, which differs when `b` is nil or false, and `a or b` drafts `(a ?? b)`,
 * which differs when `a` is false.
 */
export function draftExpression(node, self) {
  switch (node.type) {
    case 'BinaryExpression': {
      if (node.operator === '..') {
        return draftConcat(node, self);
      }
      const vectorDraft = draftVectorArithmetic(node, self);
      if (vectorDraft !== null) {
        return vectorDraft;
      }
      const operator =
        EQUALITY_OPERATORS.get(node.operator) ?? (SAME_OPERATORS.has(node.operator) ? node.operator : undefined);
      if (operator === undefined) {
        return undefined;
      }
      const left = draftExpression(node.left, self);
      const right = draftExpression(node.right, self);
      return left !== undefined && right !== undefined ? `(${left} ${operator} ${right})` : undefined;
    }
    case 'LogicalExpression': {
      // `cond and value or default`, the Lua ternary, unless `value` is a boolean (then it is `||`).
      if (
        node.operator === 'or' &&
        node.left.type === 'LogicalExpression' &&
        node.left.operator === 'and' &&
        !isBoolean(node.left.right)
      ) {
        const parts = [node.left.left, node.left.right, node.right].map(part => draftExpression(part, self));
        return parts.every(part => part !== undefined) ? `(${parts[0]} ? ${parts[1]} : ${parts[2]})` : undefined;
      }
      const left = draftExpression(node.left, self);
      const right = draftExpression(node.right, self);
      // `value or default` keeps `value` unless it is nil; after a value that is only ever a boolean or nil, `or` is
      // `||`, whose false and undefined are Lua's false and nil.
      const operator = node.operator === 'and' ? '&&' : isBooleanOrNil(node.left) ? '||' : '??';
      return left !== undefined && right !== undefined ? `(${left} ${operator} ${right})` : undefined;
    }
    case 'UnaryExpression': {
      const argument = draftExpression(node.argument, self);
      if (node.operator === '-' && isVector(node.argument)) {
        if (argument === undefined) {
          return undefined;
        }
        return `${isNewVector(node.argument) ? argument : `${argument}.clone()`}.negate()`;
      }
      if (argument === undefined || (node.operator !== 'not' && node.operator !== '-')) {
        return undefined;
      }
      // `- -x` must not draft as the decrement `--x`.
      return node.operator === 'not' ? `!${argument}` : argument.startsWith('-') ? `-(${argument})` : `-${argument}`;
    }
    case 'CallExpression': {
      const entityCall =
        draftEntityCall(node, self) ??
        draftStateGraphCall(node, self) ??
        draftSpawnAt(node, self) ??
        draftVectorCall(node, self) ??
        draftSetPosition(node, self);
      if (entityCall !== undefined) {
        return entityCall;
      }
      if (UNDRAFTED.has(node)) {
        return undefined;
      }
      const base = node.base;
      let callee = draftReference(base, self);
      if (base.type === 'MemberExpression' && isGlobal(base.base, 'math')) {
        const name = base.identifier.name;
        if (name === 'atan' && node.arguments.length === 2) {
          callee = 'Math.atan2';
        } else if (MATH_FUNCTIONS.has(name) && (name !== 'log' || node.arguments.length === 1)) {
          callee = `Math.${name}`;
        }
      }
      const args = node.arguments.map(arg => draftExpression(arg, self));
      return callee !== undefined && args.every(arg => arg !== undefined) ? `${callee}(${args.join(', ')})` : undefined;
    }
    case 'StringLiteral': {
      const value = stringValue(node);
      return value === undefined
        ? undefined
        : JSON.stringify(value).replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029');
    }
    case 'BooleanLiteral':
      return String(node.value);
    case 'NilLiteral':
      return 'undefined';
    case 'NumericLiteral':
      return Number.isFinite(node.value) ? String(node.value) : undefined;
    default:
      return draftReference(node, self);
  }
}

function pairsIterator(statement) {
  if (statement.type !== 'ForGenericStatement' || statement.iterators.length !== 1 || statement.variables.length > 2) {
    return undefined;
  }
  const [iterator] = statement.iterators;
  if (
    iterator.type === 'CallExpression' &&
    iterator.base.type === 'Identifier' &&
    iterator.base.name === 'pairs' &&
    !iterator.base.isLocal &&
    iterator.arguments.length === 1
  ) {
    return iterator;
  }
  return undefined;
}

function draftNote(expression, self, prefix = '', suffix = '') {
  const draft = draftExpression(expression, self);
  return draft ? `// JS draft: ${prefix}${draft}${suffix}\n` : '';
}

function renderNilComparison(expression, hole) {
  if (expression.type !== 'BinaryExpression') {
    return undefined;
  }
  const { left, right } = expression;
  const operator = EQUALITY_OPERATORS.get(expression.operator);
  if (!operator || (left.type !== 'NilLiteral' && right.type !== 'NilLiteral')) {
    return undefined;
  }
  const operand = value => (value.type === 'NilLiteral' ? 'undefined' : hole(value.loc.start.line, 'unknown'));
  return `${operand(left)} ${operator} ${operand(right)}`;
}

/** `self` is how the drafts write the Lua `self`, as for draftReference. */
export function renderDraftCondition(condition, hole, self, group = false) {
  if (condition.type === 'LogicalExpression') {
    const op = condition.operator === 'and' ? '&&' : '||';
    const expression = `${renderDraftCondition(condition.left, hole, self, true)} ${op}\n${renderDraftCondition(condition.right, hole, self, true)}`;
    return group ? `(\n${expression}\n)` : expression;
  }
  if (condition.type === 'UnaryExpression' && condition.operator === 'not') {
    return `!(\n${renderDraftCondition(condition.argument, hole, self)}\n)`;
  }
  if (condition.type === 'BooleanLiteral') {
    return String(condition.value);
  }
  if (condition.type === 'NilLiteral') {
    return 'false';
  }
  const comparison = renderNilComparison(condition, hole);
  return `${draftNote(condition, self)}${comparison ?? hole(condition.loc.start.line, 'boolean')}`;
}

export function draftPairsLoop(statement, todo, hole, self) {
  const iterator = pairsIterator(statement);
  if (!iterator) {
    return undefined;
  }
  const used = new Set([todo, 'eval', 'arguments']);
  const names = statement.variables.map(variable => uniqueIdentifier(variable.name, used)).join(', ');
  const note = draftNote(iterator.arguments[0], self, `for (let [${names}] of Object.entries(`, ')) {');
  const entries = hole(iterator.loc.start.line, 'Iterable<[unknown, unknown]>');
  return { iterator, opening: `${note}for (let [${names}] of ${entries}) {`, unused: `void [${names}];` };
}

/** Return the JS draft for a statement, if it has a translation or a syntax note. */
export function renderDraftStatement(statement, hole, returnType, self) {
  if (statement.type === 'BreakStatement') {
    return 'break;';
  }
  if (statement.type === 'ReturnStatement' && statement.arguments.length === 1) {
    const [value] = statement.arguments;
    if (value.type === 'BooleanLiteral' || value.type === 'NilLiteral') {
      return `return ${draftExpression(value, self)};`;
    }
    const note = draftNote(value, self, 'return ', ';');
    const comparison = renderNilComparison(value, hole);
    return `${note}return ${comparison ?? hole(statement.loc.start.line, returnType)};`;
  }
  let note = '';
  if (statement.type === 'CallStatement') {
    note = draftAssert(statement.expression, self) ?? draftNote(statement.expression, self, '', ';');
  }
  if (statement.type === 'AssignmentStatement' && statement.variables.length === 1 && statement.init.length === 1) {
    const target = draftReference(statement.variables[0], self);
    if (target !== undefined) {
      note = draftNote(statement.init[0], self, `${target} = `, ';');
    }
  }
  // `local x = value`: a `let`, since Lua may assign the local again.
  if (statement.type === 'LocalStatement' && statement.variables.length === 1 && statement.init.length === 1) {
    note = draftNote(statement.init[0], self, `let ${jsName(statement.variables[0].name)} = `, ';');
  }
  return note ? `${note}${hole(statement.loc.start.line)};` : undefined;
}

/** The global `assert(cond, message)` as a throw, with Lua's default message when it has none. */
function draftAssert(call, self) {
  const { base, arguments: args } = call;
  if (base?.type !== 'Identifier' || base.name !== 'assert' || base.isLocal || !args.length || args.length > 2) {
    return undefined;
  }
  const condition = draftExpression(args[0], self);
  const message = args[1] ? draftExpression(args[1], self) : "'assertion failed!'";
  return condition !== undefined && message !== undefined
    ? `// JS draft: if (!${condition}) { throw new Error(${message}); }\n`
    : undefined;
}

/**
 * Keep constructor assignments in Lua source order. Class declarations only provide their TypeScript types. `self` is
 * how drafts in the class write the constructor's `self`: 'this', or null when the constructor reassigns it.
 */
export function draftComponentConstructor(source, ctor, { plainClass, memberNames }) {
  const fields = new Set();
  const statements = new Map();
  let selfIsThis = ctor.parameters[0]?.name === 'self';
  walkLua(ctor, node => {
    if (node.variables?.some(variable => variable.type === 'Identifier' && variable.name === 'self')) {
      selfIsThis = false;
    }
  });
  const self = selfIsThis ? 'this' : null;
  const useFields = plainClass && selfIsThis;
  const occupied = new Set(['constructor', '__proto__', ...memberNames]);

  for (const statement of ctor.body) {
    // Entity calls with a lua-api-map.md form (ENTITY_METHODS), such as AddTag and ListenForEvent.
    if (statement.type === 'CallStatement' && statement.expression.type === 'CallExpression') {
      const drafted = draftEntityCall(statement.expression, self);
      if (drafted !== undefined) {
        statements.set(statement, { draft: `// JS draft: ${drafted};\n` });
      }
    }
    if (
      !useFields ||
      statement.type !== 'AssignmentStatement' ||
      statement.variables.length !== 1 ||
      statement.init.length !== 1
    ) {
      continue;
    }
    const [target] = statement.variables;
    const [value] = statement.init;
    if (target.type !== 'MemberExpression' || target.base.type !== 'Identifier' || target.base.name !== 'self') {
      continue;
    }
    const name = target.identifier.name;
    if (occupied.has(name)) {
      continue;
    }
    if (value.type === 'TableConstructorExpression' && value.fields.length === 0) {
      statements.set(statement, { draft: `// JS draft: this.${name} = {};\n` });
    } else if (value.type === 'NilLiteral') {
      fields.add(name);
      // An own field set to undefined keeps the instance's shape; `x ~= nil` reads it as Lua does.
      statements.set(statement, { code: `this.${name} = undefined;` });
    } else if (value.type === 'BooleanLiteral' || value.type === 'NumericLiteral' || value.type === 'StringLiteral') {
      const literal = draftExpression(value, 'this');
      if (literal !== undefined && unitHints(source, statement).length === 0) {
        fields.add(name);
        statements.set(statement, { code: `this.${name} = ${literal};` });
      }
    }
  }
  return { fields, statements, self };
}
