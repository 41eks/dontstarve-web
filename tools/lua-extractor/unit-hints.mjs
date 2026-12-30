/**
 * Notes for the lengths a scaffolded Lua statement writes in DST units. The project's positions, physics and
 * TheSim.FindEntities and CountEntities radii are world units (`WORLD_SCALE` per DST unit), so the port converts each such value with
 * `dstUnitsToWorld` from `@dontstarve-web/animation/units`. The scan reads the statement's AST only: a TUNING constant
 * named as a distance or speed, an argument in a known length position, a speed field assignment, a number written
 * to a field or local named as a length, or a squared distance compared against a value.
 */

import { globalPath, readsConstant } from './constant-values.mjs';

export const UNIT_IMPORT = "import { dstUnitsToWorld } from '@dontstarve-web/animation/units';";

/** TUNING constants named as a distance, radius, range or speed. */
const TUNING_LENGTH = /(?:^|_)(?:DIST|DISTANCE|DISTSQ|RANGE|RADIUS|RAD|SPEED|RUNSPEED|WALKSPEED)(?:_|$)/;

/**
 * Calls whose arguments at these positions are lengths, counted after the implicit `self` of a `:` call. Constructors
 * of behaviours count from their `inst` argument, as written in the Lua.
 */
const LENGTH_ARGUMENTS = new Map([
  ['FindEntities', [3]],
  ['CountEntities', [3]],
  ['FindEntity', [1]],
  ['FindClosestPlayerToInst', [1]],
  ['FindClosestPlayerInRange', [3]],
  ['FindClosestPlayer', []],
  ['FindPlayersInRange', [3]],
  ['IsAnyPlayerInRange', [3]],
  ['IsNear', [1]],
  ['IsNearPlayer', [0]],
  ['FindWalkableOffset', [2]],
  ['FindSwimmableOffset', [2]],
  ['FindValidPositionByFan', [1]],
  ['FindNearbyLand', [1]],
  ['RunAway', [2, 3]],
  ['Wander', [2]],
  ['Follow', [2, 3, 4]],
  ['Leash', [2, 3]],
  ['ChaseAndAttack', [2]],
  ['SetDist', [0, 1]],
  ['SetRange', [0, 1]],
  ['SetWalkSpeed', [0]],
  ['SetRunSpeed', [0]],
]);

/**
 * Calls whose TS takes these lengths and speeds in DST units, as the Lua writes them: PhysicsState keeps the sizes of a
 * collider, which PhysicsBinding scales, and physics.ts those of a launch.
 */
const DST_ARGUMENTS = new Map([
  ['SetCapsule', [0, 1]],
  ['SetCylinder', [0, 1]],
  ['SetSphere', [0]],
  ...['Character', 'FlyingCharacter', 'TinyFlyingCharacter', 'GiantCharacter', 'FlyingGiantCharacter'].map(size => [
    `Make${size}Physics`,
    [2],
  ]),
  ...['Inventory', 'Ghost', 'TinyGhost'].map(size => [`Make${size}Physics`, [2]]),
  ...['', 'Water', 'Small', 'Heavy', 'SmallHeavy'].map(size => [`Make${size}ObstaclePhysics`, [1, 2]]),
  ['MakePondPhysics', [1, 2]],
  ['MakeHauntableLaunch', [2]],
  ['MakeHauntableLaunchAndIgnite', [3]],
  ['MakeHauntableLaunchAndPerish', [3]],
  ['MakeHauntableLaunchAndDropFirstItem', [3]],
  ['Launch', [2]],
  ['Launch2', [2, 4, 5, 6]],
  ['LaunchAt', [4, 5]],
]);

/** The argument positions of a call whose TS takes DST units. */
export function dstArguments(name) {
  return DST_ARGUMENTS.get(name) ?? [];
}

/** Fields holding a speed in DST units per second. */
export const SPEED_FIELDS = new Set(['walkspeed', 'runspeed']);

/** Fields and locals named as a length (`attackrange`, `hitdist`, `MAX_RADIUS`), and as a squared one (`attackrangesq`). */
const LENGTH_NAME = /(?:range|radius|dist|distance|(?:^|_)rad)$/i;
const SQUARED_LENGTH_NAME = /(?:range|radius|dist|distance|(?:^|_)rad)_?sq$/i;

/** Whether a function named as a length returns a bare number, which is then one in DST units. */
export function returnsLength(fn, value) {
  const name = fn.identifier && variableName(fn.identifier);
  return (
    (isLengthLiteral(value) || readsConstant(value)) &&
    (LENGTH_NAME.test(name ?? '') || SQUARED_LENGTH_NAME.test(name ?? ''))
  );
}

/** A number literal, negated or not, other than zero. */
function isLengthLiteral(node) {
  const value = node.type === 'UnaryExpression' && node.operator === '-' ? node.argument : node;
  return value.type === 'NumericLiteral' && value.value !== 0;
}

/** The name a field or local is written or read by. */
function variableName(node) {
  if (node.type === 'Identifier') {
    return node.name;
  }
  if (node.type === 'MemberExpression') {
    return node.identifier.name;
  }
  return undefined;
}

/** Calls returning a squared distance. */
const SQUARED_DISTANCE = new Set([
  'GetDistanceSqToInst',
  'GetDistanceSqToPoint',
  'distsq',
  'DistSq',
  'LengthSq',
  'VecUtil_DistSq',
]);
/** Vector3 methods that return a length. */
const DISTANCE = new Set(['Dist', 'Length']);

const COMPARISONS = new Set(['<', '<=', '>', '>=']);

/** Whether a call gives a squared distance, by its name. */
export const isSquaredDistance = node => node.type === 'CallExpression' && SQUARED_DISTANCE.has(calleeName(node.base));

/**
 * A squared length in DST units as one in world units: `dstUnitsToWorld(x) ** 2` for `x * x`, and any other, such as
 * `r * r + 1`, times the square of a unit. `write(node)` gives the code of a number, or undefined.
 */
export function squaredWorldLength(node, write) {
  if (node.type === 'BinaryExpression' && node.operator === '*') {
    const [left, right] = [node.left, node.right].map(write);
    if (left !== undefined && left === right) {
      return `dstUnitsToWorld(${left}) ** 2`;
    }
  }
  const code = write(node);
  if (code === undefined) {
    return undefined;
  }
  const isBare = node.type !== 'BinaryExpression' || /^\([^()]*\)$/.test(code);
  return `${isBare ? code : `(${code})`} * dstUnitsToWorld(1) ** 2`;
}

const text = (source, node) => source.slice(...node.range).replace(/\s+/g, ' ');

function calleeName(base) {
  if (base.type === 'Identifier') {
    return base.name;
  }
  if (base.type === 'MemberExpression') {
    return base.identifier.name;
  }
  return undefined;
}

/** A literal that needs no conversion: nil, a boolean, a string, or zero. */
function isUnitless(node) {
  return (
    node.type === 'NilLiteral' ||
    node.type === 'BooleanLiteral' ||
    node.type === 'StringLiteral' ||
    (node.type === 'NumericLiteral' && node.value === 0)
  );
}

/** Whether `node` is a function or names one the file defines (`local function f`, `function f`, `f = function`). */
function namesFunction(source, node) {
  if (node.type === 'FunctionDeclaration') {
    return true;
  }
  if (node.type !== 'Identifier') {
    return false;
  }
  const name = node.name.replace(/[$()*+.?[\\\]^{|}]/g, '\\$&');
  return new RegExp(`(?:\\bfunction\\s+${name}\\s*\\(|\\b${name}\\s*=\\s*function\\b)`).test(source);
}

/** Each AST node below `node`, without descending into nested function bodies. */
function* walk(node) {
  if (!node || typeof node.type !== 'string') {
    return;
  }
  yield node;
  for (const [key, value] of Object.entries(node)) {
    if (key === 'loc' || key === 'range' || (node.type === 'FunctionDeclaration' && key === 'body')) {
      continue;
    }
    for (const child of Array.isArray(value) ? value : [value]) {
      if (child && typeof child === 'object' && typeof child.type === 'string') {
        yield* walk(child);
      }
    }
  }
}

/**
 * The unit notes for one scaffold hole: `// Units: ...` lines naming each DST length in `node` and how the port
 * writes it. Empty when the statement has none.
 */
export function unitHints(source, node) {
  const notes = new Map();
  const note = (key, message) => {
    if (!notes.has(key)) {
      notes.set(key, `// Units: ${message}`);
    }
  };
  const kept = new Set();
  for (const child of walk(node)) {
    if (child.type === 'CallExpression') {
      for (const index of dstArguments(calleeName(child.base))) {
        [...walk(child.arguments[index])].forEach(part => kept.add(part));
      }
    }
    if (
      !kept.has(child) &&
      child.type === 'MemberExpression' &&
      /^TUNING(?:\.|$)/.test(globalPath(child.base) ?? '') &&
      TUNING_LENGTH.test(child.identifier.name)
    ) {
      const value = text(source, child);
      note(value, `${value} is in DST units; write dstUnitsToWorld(${value}).`);
    } else if (child.type === 'CallExpression') {
      const name = calleeName(child.base);
      for (const index of LENGTH_ARGUMENTS.get(name) ?? []) {
        const argument = child.arguments[index];
        if (argument && !isUnitless(argument)) {
          const value = text(source, argument);
          const where = `${value} (${name} argument ${index + 1})`;
          note(
            value,
            namesFunction(source, argument)
              ? `${where} returns a length in DST units; return dstUnitsToWorld(...) from it.`
              : `${where} is in DST units; write dstUnitsToWorld(${value}).`,
          );
        }
      }
    } else if (child.type === 'AssignmentStatement' || child.type === 'LocalStatement') {
      child.variables.forEach((variable, index) => {
        const init = child.init[index];
        const name = variableName(variable);
        if (!init || name === undefined) {
          return;
        }
        const value = text(source, init);
        if (variable.type === 'MemberExpression' && SPEED_FIELDS.has(name)) {
          note(value, `${name} ${value} is in DST units per second; write dstUnitsToWorld(${value}).`);
        } else if ((isLengthLiteral(init) || readsConstant(init)) && SQUARED_LENGTH_NAME.test(name)) {
          note(`sq ${value}`, `${name} ${value} is a squared length in DST units; write dstUnitsToWorld(d) ** 2.`);
        } else if ((isLengthLiteral(init) || readsConstant(init)) && LENGTH_NAME.test(name)) {
          note(value, `${name} ${value} is a length in DST units; write dstUnitsToWorld(${value}).`);
        }
      });
    } else if (child.type === 'BinaryExpression' && COMPARISONS.has(child.operator)) {
      const measured = side => side.type === 'CallExpression' && DISTANCE.has(calleeName(side.base));
      const limit = measured(child.left) ? child.right : measured(child.right) ? child.left : undefined;
      if (limit && !isUnitless(limit)) {
        const value = text(source, limit);
        note(value, `${value} is compared with a distance in DST units; write dstUnitsToWorld(${value}).`);
      }
      // A variable named as a squared length only marks a number it is compared with.
      const squaredName = side => SQUARED_LENGTH_NAME.test(variableName(side) ?? '');
      const other = isSquaredDistance(child.left)
        ? child.right
        : isSquaredDistance(child.right)
          ? child.left
          : squaredName(child.left) && isLengthLiteral(child.right)
            ? child.right
            : squaredName(child.right) && isLengthLiteral(child.left)
              ? child.left
              : undefined;
      if (other && !isUnitless(other)) {
        const value = text(source, other);
        note(
          `sq ${value}`,
          `${value} is compared with a squared distance; write it from DST lengths as dstUnitsToWorld(d) ** 2.`,
        );
      }
    }
  }
  return [...notes.values()];
}
