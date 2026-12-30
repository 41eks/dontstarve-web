/**
 * The API half of a scaffold's `// JS draft:` notes: what Lua library and DST calls, fields and values become in this
 * project, as lua-api-map.md and lua-api-types.mjs give them. EntityScript and StateGraphInstance methods, `math`,
 * `assert`, vector3.lua's Vector3, `Transform` positions, `SpawnPrefab` at an entity, optional component fields, and
 * which names of a function hold entities or vectors. scaffold-js-syntax.mjs drafts the rest of the syntax and calls
 * these through DST_API; each hook gets that drafter for the sub-expressions it maps.
 */
import { CALLBACK_VALUE_PARAMETERS, ENTITY_METHODS, SG_METHODS, worldStateType } from './lua-api-types.mjs';
import { childNodes, parseLua, stringValue } from './lua-eval.mjs';
import { walkLua } from './lua-source.mjs';
import { EQUALITY_OPERATORS, isGlobal, markScopedNames } from './scaffold-js-syntax.mjs';
import { uniqueIdentifier } from './stickhead-signatures.mjs';

// Lua's math functions that JS Math has under the same name and meaning; math.max / math.min take any count in both.
// math.random has integer forms that JS lacks: see randomNumber.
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

/** constants.lua's angle constants in TS. ANGLE_MODULE exports those that are not of Math. */
const ANGLE_CONSTANTS = new Map([
  ['DEGREES', 'DEGREES'],
  ['RADIANS', 'RADIANS'],
  ['PI', 'Math.PI'],
  ['PI2', 'PI2'],
  ['TWOPI', 'PI2'],
]);
const ANGLE_MODULE = 'packages/behaviours/src/simutil.ts';
const ANGLE_EXPORTS = [...new Set(ANGLE_CONSTANTS.values())].filter(name => !name.includes('.'));
/** The TS form of a Lua global that is an angle constant, or undefined for another node. */
export const angleConstant = node =>
  node.type === 'Identifier' && isGlobal(node, node.name) ? ANGLE_CONSTANTS.get(node.name) : undefined;

/** mainfunctions.lua's clock, which CLOCK_MODULE exports under the same names. */
const CLOCK_FUNCTIONS = ['GetTime', 'GetTick', 'GetTickTime'];
const CLOCK_MODULE = 'packages/signals/src/gameTimeScheduler.ts';
/** What of the clock is TheSim's own: mainfunctions.lua's GetTick() is TheSim:GetTick(). */
const SIM_CLOCK_METHODS = ['GetTick', 'GetTickTime'];
/** `GetTime()`, `GetTick()` or `GetTickTime()` as TS code, also for `TheSim:GetTick()`; undefined for another node. */
export function clockCall(node) {
  if (node.type !== 'CallExpression' || node.arguments.length > 0) {
    return undefined;
  }
  const name =
    CLOCK_FUNCTIONS.find(name => isGlobal(node.base, name)) ??
    SIM_CLOCK_METHODS.find(name => methodName(node) === name && isGlobal(node.base.base, 'TheSim'));
  return name && `${name}()`;
}

/** The queries of `TheWorld.Map` that TurfMap has under the Lua name: their arguments, least and most, and result. */
const MAP_QUERIES = new Map([
  ['GetTile', { arity: [2, 2], type: 'number' }],
  ['GetTileAtPoint', { arity: [3, 3], type: 'number' }],
  ['IsAboveGroundAtPoint', { arity: [3, 4], type: 'boolean' }],
  ['IsLandTileAtPoint', { arity: [3, 3], type: 'boolean' }],
  ['IsOceanAtPoint', { arity: [3, 4], type: 'boolean' }],
  ['IsOceanTileAtPoint', { arity: [3, 3], type: 'boolean' }],
  ['IsPassableAtPoint', { arity: [3, 5], type: 'boolean' }],
  ['IsVisualGroundAtPoint', { arity: [3, 3], type: 'boolean' }],
]);
/**
 * `TheWorld.Map:GetTileAtPoint(x, y, z)` and the other MAP_QUERIES as `{ code, type }`, undefined for another node or
 * an argument `argument(arg, method)` gives no code for. `vector` gives the code of the `v` in a lone `v:Get()`.
 */
export function mapQuery(node, argument, vector) {
  const method = node.type === 'CallExpression' ? methodName(node) : undefined;
  const query = MAP_QUERIES.get(method);
  const map = query && node.base.base;
  if (map?.type !== 'MemberExpression' || map.identifier.name !== 'Map' || !isGlobal(map.base, 'TheWorld')) {
    return undefined;
  }
  const [first] = node.arguments;
  const position = method !== 'GetTile' && node.arguments.length === 1 ? coordinatesOf(first) : undefined;
  let args;
  if (position) {
    const code = vector(position);
    args = code === undefined ? undefined : ['x', 'y', 'z'].map(axis => `${code}.${axis}`);
  } else if (node.arguments.length >= query.arity[0] && node.arguments.length <= query.arity[1]) {
    args = node.arguments.map(arg => argument(arg, method));
  }
  return args && !args.includes(undefined)
    ? { code: `TheWorld.Map.${method}(${args.join(', ')})`, type: query.type }
    : undefined;
}

/** worldstate.lua's variables that `TheWorld.state` of TheWorld.ts has as a signal. The others have no source yet. */
export const WORLD_STATE_SIGNALS = new Set(
  `cycles phase isday isdusk isnight moonphase iswaxingmoon isfullmoon isnewmoon cavephase iscaveday iscavedusk iscavenight
  cavemoonphase iscavewaxingmoon iscavefullmoon iscavenewmoon nightmarephase season isautumn iswinter isspring issummer
  precipitation israining issnowing isacidraining issnowcovered iswet temperature moisture moistureceil
  precipitationrate snowlevel wetness`.split(/\s+/),
);
/** `TheWorld.state.isnight` as `{ name, type, code }`, without `code` for a state TS has no signal of; else undefined. */
export function worldStateRead(node) {
  const state = node.type === 'MemberExpression' && node.indexer === '.' ? node.base : undefined;
  if (state?.type !== 'MemberExpression' || state.identifier.name !== 'state' || !isGlobal(state.base, 'TheWorld')) {
    return undefined;
  }
  const { name } = node.identifier;
  const code = WORLD_STATE_SIGNALS.has(name) ? `TheWorld.state.${name}.value` : undefined;
  return { name, type: worldStateType(name), ...(code ? { code } : {}) };
}

const GLOBAL_EXPORTS = new Map([
  ...ANGLE_EXPORTS.map(name => [name, ANGLE_MODULE]),
  ...CLOCK_FUNCTIONS.map(name => [name, CLOCK_MODULE]),
  ['SpawnPrefab', 'packages/prefab/src/SpawnPrefab.ts'],
  ['SpawnSaveRecord', 'packages/prefab/src/SpawnSaveRecord.ts'],
  ['TheSim', 'packages/prefab/src/TheSim.ts'],
  ['TheWorld', 'packages/prefab/src/TheWorld.ts'],
]);
/** `[name, module]` of the angle constants, clock functions, SpawnPrefab, SpawnSaveRecord, TheSim and TheWorld that TS code reads, outside its comments. */
export const globalExportsIn = text => {
  const code = text.replace(/^\s*\/\/.*$/gm, '');
  return [...GLOBAL_EXPORTS].filter(([name]) => new RegExp(`(?<![\\w$.])${name}(?![\\w$])`).test(code));
};

/** A method call's name (`x:Name(...)`), or undefined for another call. */
function methodName(call) {
  const { base } = call;
  return base.type === 'MemberExpression' && base.indexer === ':' ? base.identifier.name : undefined;
}

/** Whether a call is of a method lua-api-types.mjs marks returnsBoolean (HasTag, IsValid, HasStateTag), by its name. */
function isBooleanCall(call) {
  const name = methodName(call);
  return (
    name !== undefined &&
    (ENTITY_METHODS.get(name)?.returnsBoolean === true || SG_METHODS.get(name)?.returnsBoolean === true)
  );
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

/** The table of `#t`. */
const lengthOf = node => (node.type === 'UnaryExpression' && node.operator === '#' ? node.argument : undefined);
/** Whether a node calls `table.insert` or another function of Lua's `table`. */
const callsTable = ({ type, base }, name) =>
  type === 'CallExpression' &&
  base.type === 'MemberExpression' &&
  isGlobal(base.base, 'table') &&
  base.identifier.name === name;

/** `{ list, position, value }` of `table.insert(list, value)` or `table.insert(list, position, value)`. */
export function tableInsert(node) {
  const { arguments: args } = node;
  return callsTable(node, 'insert') && [2, 3].includes(args.length)
    ? { list: args[0], position: args.length === 3 ? args[1] : undefined, value: args.at(-1) }
    : undefined;
}

/** `{ list, position }` of `table.remove(list)` or `table.remove(list, position)`. */
export function tableRemove(node) {
  const { arguments: args } = node;
  return callsTable(node, 'remove') && [1, 2].includes(args.length) ? { list: args[0], position: args[1] } : undefined;
}

const RANDOM_POSITION = /^\(?(Math\.floor\(Math\.random\(\) \* [\w$.!]+\)) \+ 1\)?$/;
/** The TS index, which counts from 0, of the Lua index that the code `position` gives. */
function indexFrom0(position) {
  if (/^[1-9]\d*$/.test(position)) {
    return String(position - 1);
  }
  return RANDOM_POSITION.exec(position)?.[1] ?? `${position} - 1`;
}

/** The call that removes the element at the Lua index `position`, or the last one; `isValue` when its result is read. */
export function removal(list, position, isValue) {
  return position === undefined || position === `${list}.length`
    ? `${list}.pop()`
    : `${list}.splice(${indexFrom0(position)}, 1)${isValue ? '[0]' : ''}`;
}

/** `table.remove(list, i)` as `list.splice(i - 1, 1)`, with `[0]` when its result is read. */
export function draftTableRemove(node, self, drafter, isValue = true) {
  const removed = tableRemove(node);
  if (!removed) {
    return undefined;
  }
  const list = drafter.draftReference(removed.list, self);
  const position = removed.position && drafter.draftExpression(removed.position, self);
  return !list || (removed.position && !position) ? null : removal(list, position, isValue);
}

/** The call that inserts `value` before the Lua index `position`, or at the end: TS counts from 0. */
export function insertion(list, value, position) {
  if (position === undefined) {
    return `${list}.push(${value})`;
  }
  return `${list}.splice(${indexFrom0(position)}, 0, ${value})`;
}

/** `table.insert(list, value)` as `list.push(value)`. */
export function draftTableInsert(node, self, drafter) {
  const insert = tableInsert(node);
  if (!insert) {
    return undefined;
  }
  const list = drafter.draftReference(insert.list, self);
  const [value, position] = [insert.value, insert.position].map(part => part && drafter.draftExpression(part, self));
  return [list, value, insert.position && (position ?? null)].some(part => part === null) || !list || !value
    ? null
    : insertion(list, value, position);
}

/** Whether an index is calculated from a length. An element read inside it is a value of its own. */
const hasLength = node =>
  lengthOf(node) !== undefined || (node.type !== 'IndexExpression' && childNodes(node).some(hasLength));

/** The index of `t[#t]`, `t[#t + 1]` or `t[#t - n]` in TS, which counts from 0: `t.length - 1`. Undefined for another. */
function draftLastIndex(node, self, drafter) {
  const isOffset =
    node.type === 'BinaryExpression' && ['+', '-'].includes(node.operator) && node.right.type === 'NumericLiteral';
  const count = isOffset ? node.left : node;
  const offset = isOffset ? (node.operator === '+' ? node.right.value : -node.right.value) - 1 : -1;
  const length = lengthOf(count) && drafter.draftExpression(count, self);
  return length && (offset === 0 ? length : `${length} ${offset < 0 ? '-' : '+'} ${Math.abs(offset)}`);
}

/**
 * `math.pi` and `math.huge` as JS values, and a random element, `t[math.random(#t)]`, whose index counts from 0 in TS.
 */
function draftReference(node, self, drafter) {
  const state = worldStateRead(node);
  if (state) {
    return state.code ?? null;
  }
  const parent = draftGetParent(node, self, drafter);
  if (parent !== undefined) {
    // What follows a reference needs it to be there.
    return parent && `${parent}!`;
  }
  if (isChoice(node)) {
    return drafter.draftExpression(node, self) ?? null;
  }
  const pick = node.type === 'IndexExpression' && isRandom(node.index) ? node.index.arguments : [];
  const counted = pick.length === 1 || (pick.length === 2 && pick[0].value === 1) ? lengthOf(pick.at(-1)) : undefined;
  if (counted) {
    const [table, list] = [node.base, counted].map(part => drafter.draftReference(part, self));
    return table === undefined || list === undefined ? null : `${table}[Math.floor(Math.random() * ${list}.length)]`;
  }
  if (node.type === 'IndexExpression' && hasLength(node.index)) {
    const [table, index] = [drafter.draftReference(node.base, self), draftLastIndex(node.index, self, drafter)];
    return table === undefined || index === undefined ? null : `${table}[${index}]`;
  }
  return node.type === 'MemberExpression' && isGlobal(node.base, 'math')
    ? MATH_CONSTANTS.get(node.identifier.name)
    : undefined;
}

/** The entity `x` of `x.entity:GetParent()`, which is `x.entityParent`, or undefined for another node. */
export function childOfGetParent(node) {
  const handle =
    node.type === 'CallExpression' && node.arguments.length === 0 && methodName(node) === 'GetParent'
      ? node.base.base
      : undefined;
  return handle?.type === 'MemberExpression' && handle.indexer === '.' && handle.identifier.name === 'entity'
    ? handle.base
    : undefined;
}

/** Whether a node is `a or b` of two values that may be receivers, such as `(target or inst).Transform`. */
export function isChoice(node) {
  return (
    node.type === 'LogicalExpression' &&
    node.operator === 'or' &&
    (['Identifier', 'MemberExpression'].includes(node.right.type) || childOfGetParent(node.right) !== undefined)
  );
}

/** The entity `x` of `x.Transform:GetRotation()`, which is `x.rotation` in degrees, or undefined for another node. */
export function entityOfGetRotation(node) {
  const handle =
    node.type === 'CallExpression' && node.arguments.length === 0 && methodName(node) === 'GetRotation'
      ? node.base.base
      : undefined;
  return handle?.type === 'MemberExpression' && handle.indexer === '.' && handle.identifier.name === 'Transform'
    ? handle.base
    : undefined;
}

/** `x.Transform:GetRotation()` as `x.rotation`, and `x.Transform:SetRotation(angle)` as `x.setRotation(angle)`. */
function draftRotation(node, self, drafter) {
  const method = methodName(node);
  const handle = ['GetRotation', 'SetRotation'].includes(method) ? node.base.base : undefined;
  if (
    handle?.type !== 'MemberExpression' ||
    handle.indexer !== '.' ||
    handle.identifier.name !== 'Transform' ||
    node.arguments.length !== (method === 'SetRotation' ? 1 : 0)
  ) {
    return undefined;
  }
  const entity = drafter.draftReference(handle.base, self);
  if (entity === undefined || method === 'GetRotation') {
    return entity === undefined ? null : `${entity}.rotation`;
  }
  const angle = drafter.draftExpression(node.arguments[0], self);
  return angle === undefined ? null : `${entity}.setRotation(${angle})`;
}

/** `x.entity:GetParent()` as `x.entityParent`. */
function draftGetParent(node, self, drafter) {
  const child = childOfGetParent(node);
  if (!child) {
    return undefined;
  }
  const entity = drafter.draftReference(child, self);
  return entity === undefined ? null : `${entity}.entityParent`;
}

/** Whether a node is a call of Lua's `math.random`. */
export function isRandom(node) {
  const { base } = node;
  return (
    node.type === 'CallExpression' &&
    base.type === 'MemberExpression' &&
    isGlobal(base.base, 'math') &&
    base.identifier.name === 'random' &&
    node.arguments.length <= 2
  );
}

/**
 * `math.random(...)` as `{ code, compound }` for its arguments' code: a number in [0, 1), an integer from 1 to `n`, or
 * one from `m` to `n`. Undefined when `m`, which is written twice, is more than a name, a field or a number.
 */
export function randomNumber(node, args) {
  if (!args.length) {
    return { code: 'Math.random()', compound: false };
  }
  const [low, high] = (args.length === 1 ? ['1', args[0]] : args).map(arg => arg.replace(/^\((-[\d.]+)\)$/, '$1'));
  if (!/^-?[\w$.]+$/.test(low)) {
    return undefined;
  }
  const isNumber = text => text.trim() !== '' && Number.isFinite(Number(text));
  const span = low === '1' ? high : isNumber(low) && isNumber(high) ? String(high - low + 1) : `(${high} - ${low} + 1)`;
  if (low === '0') {
    return { code: `Math.floor(Math.random() * ${isNumber(high) ? span : `(${high} + 1)`})`, compound: false };
  }
  return { code: `Math.floor(Math.random() * ${span}) + ${low}`.replace('+ -', '- '), compound: true };
}

/** The JS Math function a call of Lua's `math` is, `math.atan(y, x)` as `Math.atan2`. Undefined for another call. */
export function mathFunction(node) {
  const { base } = node;
  if (base.type !== 'MemberExpression' || !isGlobal(base.base, 'math')) {
    return undefined;
  }
  const name = base.identifier.name;
  return name === 'atan' && node.arguments.length === 2
    ? 'Math.atan2'
    : MATH_FUNCTIONS.has(name) && (name !== 'log' || node.arguments.length === 1)
      ? `Math.${name}`
      : undefined;
}

/** A `math` call as the JS one (see mathFunction and randomNumber). Undefined for another call. */
export function draftMathCall(node, self, drafter) {
  if (isRandom(node)) {
    const args = node.arguments.map(arg => {
      return drafter.draftExpression(arg, self);
    });
    const written = args.includes(undefined) ? undefined : randomNumber(node, args);
    return written ? (written.compound ? `(${written.code})` : written.code) : null;
  }
  const callee = mathFunction(node);
  if (callee === undefined) {
    return undefined;
  }
  const args = node.arguments.map(arg => drafter.draftExpression(arg, self));
  return args.every(arg => arg !== undefined) ? `${callee}(${args.join(', ')})` : null;
}

/** The global `assert(cond, message)` as a throw, with Lua's default message when it has none. */
function draftCallStatement(call, self, drafter) {
  const removed = draftTableRemove(call, self, drafter, false);
  if (removed) {
    return `// JS draft: ${removed};\n`;
  }
  const { base, arguments: args } = call;
  if (base?.type !== 'Identifier' || base.name !== 'assert' || base.isLocal || !args.length || args.length > 2) {
    return undefined;
  }
  const condition = drafter.draftExpression(args[0], self);
  const message = args[1] ? drafter.draftExpression(args[1], self) : "'assertion failed!'";
  return condition !== undefined && message !== undefined
    ? `// JS draft: if (!${condition}) { throw new Error(${message}); }\n`
    : undefined;
}

/**
 * `SpawnPrefab(id).Transform:SetPosition(x.Transform:GetWorldPosition())`, spawning a prefab at an entity:
 * `SpawnPrefab(id, x.getPosition())`. Three coordinates keep the chain,
 * `SpawnPrefab(id).setPosition(x, y, z)`, and `v:Get()` is `.copyPosition(v)`, as no entity leads to the world. Undefined for another call.
 */
export function draftSpawnAt(node, self, drafter) {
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
    ![1, 3].includes(args.length)
  ) {
    return undefined;
  }
  if (args.length === 3) {
    const [id, ...parts] = [...call.arguments, ...args].map(arg => drafter.draftExpression(arg, self));
    return id === undefined || parts.includes(undefined)
      ? undefined
      : `SpawnPrefab(${id}).setPosition(${parts.join(', ')})`;
  }
  const [position] = args;
  const vector = coordinatesOf(position);
  if (vector) {
    const [id, from] = [call.arguments[0], vector].map(arg => drafter.draftExpression(arg, self));
    return id === undefined || from === undefined ? undefined : `SpawnPrefab(${id}).copyPosition(${from})`;
  }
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
  const entity = at && isEntityReceiver(at) ? drafter.draftReference(at, self) : undefined;
  const [prefab] = call.arguments;
  const id = drafter.draftExpression(prefab, self);
  if (entity === undefined || id === undefined) {
    return undefined;
  }
  return `SpawnPrefab(${id}, ${entity}.getPosition())`;
}

/**
 * vector3.lua Vector3 values, drafted as three.js `Vector3`s. A function's locals every assignment of which is a vector
 * (`Vector3(...)`, `x:GetPosition()`, vector arithmetic or another vector local) are vectors: markVectorLocals records
 * their name nodes here, so that `pos - pos0` drafts `pos.clone().sub(pos0)` rather than JS arithmetic on objects.
 */
const VECTOR_NAMES = new WeakSet();
/** Those of them that only their uses make vectors: no assignment here gives one a position that an entity owns. */
const USED_AS_VECTOR = new WeakSet();
/** Each `v:Get()` that is the last argument of a call → whether the call is an entity method that takes a point in TS. */
const COORDINATE_ARGUMENTS = new WeakMap();
const TAKES_POINT = new Set(['GetDistanceSqToPoint', 'GetAngleToPoint', 'ForceFacePoint', 'FacePoint']);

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

/**
 * `v` of a `v:Get()` that gives the three coordinates of a position: a name or a field, whose type need not be known, as
 * only a vector's Get gives three values, or a vector expression.
 */
export function coordinatesOf(node) {
  if (
    node.type !== 'CallExpression' ||
    node.arguments.length !== 0 ||
    node.base.type !== 'MemberExpression' ||
    node.base.indexer !== ':' ||
    node.base.identifier.name !== 'Get'
  ) {
    return undefined;
  }
  const vector = node.base.base;
  return ['Identifier', 'MemberExpression'].includes(vector.type) || isVector(vector) ? vector : undefined;
}

/** Whether a Lua expression is a Vector3 value. */
export function isVector(node, names) {
  switch (node.type) {
    case 'Identifier':
      return names ? names.has(node.name) : VECTOR_NAMES.has(node);
    case 'MemberExpression':
      return VECTOR_NAMES.has(node);
    case 'CallExpression': {
      const { base } = node;
      if (VECTOR_NAMES.has(node)) {
        return true;
      }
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
 * Marks the vector locals of a function (see VECTOR_NAMES): a name is one when every value assigned to it is a vector,
 * found again until no name is added, as `diff = pos - pos0` needs `pos` and `pos0` first. So is any name, field or call
 * whose uses make it one, which `nodeKind` (node-types.mjs) says.
 */
export function markVectorLocals(fn, kindOf) {
  markScopedNames(fn, { holds: isVector }, node => VECTOR_NAMES.add(node));
  walkLua(fn, node => {
    if (['Identifier', 'MemberExpression', 'CallExpression'].includes(node.type) && kindOf(node) === 'vector') {
      if (!VECTOR_NAMES.has(node)) {
        USED_AS_VECTOR.add(node);
      }
      VECTOR_NAMES.add(node);
    }
    const last = node.type === 'CallExpression' ? node.arguments.at(-1) : undefined;
    if (last && coordinatesOf(last)) {
      COORDINATE_ARGUMENTS.set(last, node.arguments.length === 1 && TAKES_POINT.has(methodName(node)));
    }
  });
}

/**
 * `a + b`, `a - b` between vectors, `v * s`, `s * v` and `v / s` as three.js calls on a copy: Lua's Vector3 operators
 * return a new vector. null for arithmetic without a vector; undefined for a vector form with no draft (`v * w`).
 */
function draftBinary(node, self, drafter) {
  if (EQUALITY_OPERATORS.has(node.operator) && isVector(node.left) && isVector(node.right)) {
    // vector3.lua __eq compares the components.
    const a = drafter.draftExpression(node.left, self);
    const b = drafter.draftExpression(node.right, self);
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
  const a = drafter.draftExpression(node.left, self);
  const b = drafter.draftExpression(node.right, self);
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

/** `#t` as `t.length`, and `-v` of a vector as a negated copy; null for another operand. */
function draftUnary(node, self, drafter) {
  const list = lengthOf(node);
  if (list) {
    const drafted = ['Identifier', 'MemberExpression', 'IndexExpression', 'CallExpression'].includes(list.type)
      ? drafter.draftExpression(list, self)
      : undefined;
    return drafted && `${drafted}.length`;
  }
  if (node.operator !== '-' || !isVector(node.argument)) {
    return null;
  }
  const argument = drafter.draftExpression(node.argument, self);
  if (argument === undefined) {
    return undefined;
  }
  return `${isNewVector(node.argument) ? argument : `${argument}.clone()`}.negate()`;
}

/**
 * `Vector3(x, y, z)` as `new Vector3(x, y, z)`, `Vector3(x.Transform:GetWorldPosition())` and `x:GetPosition()` as
 * `x.getPosition()` (the entity's own vector, which a draft only reads: every vector form above copies first), and the
 * VECTOR_METHODS of a vector. `x.Transform:GetWorldPosition()` anywhere else has no draft (null). Undefined for
 * another call.
 */
function draftVectorCall(node, self, drafter) {
  const { base, arguments: args } = node;
  if (worldPositionOf(node) !== undefined) {
    return null;
  }
  if (isGlobal(base, 'Vector3') || isGlobal(base, 'Point')) {
    const entity = args.length === 1 ? worldPositionOf(args[0]) : undefined;
    if (entity !== undefined) {
      const drafted = drafter.draftReference(entity, self);
      return drafted === undefined ? undefined : `${drafted}.getPosition()`;
    }
    // Vector3() or Vector3(x, y, z): one call argument may return several values (Physics:GetVelocity()).
    const drafted = args.map(arg => drafter.draftExpression(arg, self));
    if ((args.length !== 0 && args.length !== 3) || drafted.some(arg => arg === undefined)) {
      return null;
    }
    return `new Vector3(${drafted.join(', ')})`;
  }
  if (base.type !== 'MemberExpression' || base.indexer !== ':') {
    return undefined;
  }
  if (base.identifier.name === 'GetPosition' && args.length === 0 && isEntityReceiver(base.base)) {
    const drafted = drafter.draftReference(base.base, self);
    return drafted === undefined ? undefined : `${drafted}.getPosition()`;
  }
  if (!isVector(base.base)) {
    return undefined;
  }
  // Normalize changes the vector in place, which a draft of a position the entity owns must not. Get gives the last
  // arguments of a call; anywhere else it and GetNormalizedAndLength return several values.
  const name = base.identifier.name;
  const method =
    name === 'Normalize' && USED_AS_VECTOR.has(base.base)
      ? { draft: v => `${v}.normalize()` }
      : name === 'Get' && COORDINATE_ARGUMENTS.has(node)
        ? { draft: v => (COORDINATE_ARGUMENTS.get(node) ? v : `...${v}.toArray()`) }
        : VECTOR_METHODS.get(name);
  if (!method || args.length !== (method.args ?? 0)) {
    return null;
  }
  const receiver = drafter.draftExpression(base.base, self);
  const drafted = args.map(arg => drafter.draftExpression(arg, self));
  return receiver === undefined || drafted.some(arg => arg === undefined)
    ? undefined
    : method.draft(receiver, ...drafted);
}

/**
 * `x.Transform:SetPosition(...)` on an entity, in its lua-api-map form: `x.copyPosition(v)` for `v:Get()` of a vector
 * (coordinatesOf) or for `y.Transform:GetWorldPosition()` (`y.getPosition()`), `x.setPosition(a, b, c)` for three values.
 */
function draftSetPosition(node, self, drafter) {
  const { base, arguments: args } = node;
  if (
    base.type !== 'MemberExpression' ||
    base.indexer !== ':' ||
    base.identifier.name !== 'SetPosition' ||
    base.base.type !== 'MemberExpression' ||
    base.base.indexer !== '.' ||
    base.base.identifier.name !== 'Transform' ||
    // Only an entity has a Transform, so a field with one is an entity.
    !(isEntityReceiver(base.base.base) || base.base.base.type === 'MemberExpression')
  ) {
    return undefined;
  }
  const entity = drafter.draftReference(base.base.base, self);
  if (entity === undefined) {
    return undefined;
  }
  if (args.length === 1) {
    const [arg] = args;
    const from = worldPositionOf(arg);
    if (from !== undefined) {
      const drafted = drafter.draftReference(from, self);
      return drafted === undefined ? undefined : `${entity}.copyPosition(${drafted}.getPosition())`;
    }
    const got = coordinatesOf(arg);
    const vector = got && drafter.draftExpression(got, self);
    return vector === undefined ? undefined : `${entity}.copyPosition(${vector})`;
  }
  const drafted = args.map(arg => drafter.draftExpression(arg, self));
  return args.length === 3 && drafted.every(arg => arg !== undefined)
    ? `${entity}.setPosition(${drafted.join(', ')})`
    : undefined;
}

/**
 * A receiver drafted as an entity: a name such as `inst` or `target` (not `self` or `TheWorld`), an `.inst` field,
 * the parent of one, or a choice that ends in one.
 * DST names entities this way and the entity methods (HasTag, Remove, IsValid) belong almost only to entities, so a name
 * is one unless markNonEntityLocals found it holds something else; then its methods keep their Lua names.
 */
function isEntityReceiver(node) {
  if (childOfGetParent(node)) {
    return true;
  }
  if (isChoice(node)) {
    return isEntityReceiver(node.right);
  }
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
export function draftEntityCall(node, self, drafter, isKnown = false) {
  const { base } = node;
  const method = base.type === 'MemberExpression' && base.indexer === ':' && ENTITY_METHODS.get(base.identifier.name);
  if (!method || !(isKnown || isEntityReceiver(base.base))) {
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
  const receiver = drafter.draftReference(base.base, self);
  const drafted = args.map(arg => drafter.draftExpression(arg, self));
  if (receiver === undefined || drafted.some(arg => arg === undefined)) {
    return undefined;
  }
  if (method.task) {
    const fn = args[1];
    // `inst:DoTaskInTime(0, inst.Remove)`: an EntityScript method by reference is called as a method of the task's inst.
    const entityMethod =
      fn?.type === 'MemberExpression' &&
      fn.indexer === '.' &&
      (ENTITY_METHODS.has(fn.identifier.name) || drafter.draftReference(fn.base, self) === receiver)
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
function draftStateGraphCall(node, self, drafter) {
  const { base } = node;
  const method = base.type === 'MemberExpression' && base.indexer === ':' && SG_METHODS.get(base.identifier.name);
  if (!method || base.base.type !== 'MemberExpression' || base.base.identifier.name !== 'sg') {
    return undefined;
  }
  const receiver = drafter.draftReference(base.base, self);
  const drafted = node.arguments.map(arg => drafter.draftExpression(arg, self));
  if (receiver === undefined || drafted.some(arg => arg === undefined)) {
    return undefined;
  }
  return `${receiver}.${method.name}(${drafted.join(', ')})`;
}

/** The entity `x` of `x.AnimState:Method(...)`, or undefined. */
function animStateOwner(node, method) {
  const handle = methodName(node) === method ? node.base.base : undefined;
  return handle?.type === 'MemberExpression' && handle.indexer === '.' && handle.identifier.name === 'AnimState'
    ? handle.base
    : undefined;
}

/** Whether two nodes are the same name, or the same field of one. */
const isSamePath = (a, b) =>
  a.type === b.type &&
  (a.type === 'Identifier'
    ? a.name === b.name
    : a.type === 'MemberExpression' && a.identifier.name === b.identifier.name && isSamePath(a.base, b.base));

/**
 * Whether `x.AnimState:SetFrame(...)` draws a random frame of x's clip, `math.random(x.AnimState:GetCurrentAnimationNumFrames()) - 1`,
 * which the sprite takes as a fraction: it has no frame count before its art has loaded.
 */
export function isRandomFrame(node) {
  const owner = animStateOwner(node, 'SetFrame');
  const [frame] = node.arguments;
  if (!owner || frame?.type !== 'BinaryExpression' || frame.operator !== '-' || frame.right.value !== 1) {
    return false;
  }
  const count = isRandom(frame.left) && frame.left.arguments.length === 1 ? frame.left.arguments[0] : undefined;
  const counted = count?.type === 'CallExpression' && animStateOwner(count, 'GetCurrentAnimationNumFrames');
  return Boolean(counted) && isSamePath(counted, owner);
}

/**
 * The AnimState calls that the entity's sprite has: `x.sprite.setFrame(n)`, `x.sprite.setFrameAt(Math.random())` for a
 * random frame, and `x.sprite.numFrames`. `entityOf` writes the entity.
 */
export function draftSpriteCall(node, self, drafter, entityOf = drafter.draftReference) {
  const counted = node.arguments.length === 0 ? animStateOwner(node, 'GetCurrentAnimationNumFrames') : undefined;
  const owner = counted ?? (node.arguments.length === 1 ? animStateOwner(node, 'SetFrame') : undefined);
  if (!owner) {
    return undefined;
  }
  const entity = entityOf(owner, self);
  if (!entity) {
    return null;
  }
  if (counted) {
    return `${entity}.sprite.numFrames /* 0 until drawn */`;
  }
  if (isRandomFrame(node)) {
    return `${entity}.sprite.setFrameAt(Math.random())`;
  }
  const frame = drafter.draftExpression(node.arguments[0], self);
  return frame === undefined ? null : `${entity}.sprite.setFrame(${frame})`;
}

/** The mapped forms of a call, tried in turn; the first that is not undefined wins (null: the call has no draft). */
const CALL_DRAFTS = [
  clockCall,
  draftTableInsert,
  (node, self, drafter) => draftTableRemove(node, self, drafter),
  // `(a or b)(self)` calls one of two functions: as a JS method it would lose its `this`.
  node => (isChoice(node.base) ? null : undefined),
  draftGetParent,
  draftSpriteCall,
  draftEntityCall,
  draftStateGraphCall,
  draftSpawnAt,
  draftVectorCall,
  draftSetPosition,
  draftRotation,
  draftMathCall,
];

function draftCall(node, self, drafter) {
  for (const draft of CALL_DRAFTS) {
    const drafted = draft(node, self, drafter);
    if (drafted !== undefined) {
      return drafted;
    }
  }
  return undefined;
}

/** The DST API mapping scaffold-js-syntax.mjs createJsDrafter takes. */
export const DST_API = Object.freeze({
  isBooleanCall,
  isOptionalField,
  draftName: angleConstant,
  draftReference,
  draftCall,
  draftBinary,
  draftUnary,
  draftCallStatement,
});
