/**
 * The module-level `local PIG_TOKEN_PREFAB = "pig_token"` of a Lua file, which a scaffold declares as a `const` of the
 * same name so that its functions can use it. A number may be a DST length, which the port converts, so it counts only
 * when every use of it says that it is none: `#list > MAX_RECENT_HONEY`, `for i = 1, MAX`, `inst:DoTaskInTime(PERIOD, fn)`.
 */
import { namesLength } from './component-calls.mjs';
import { stringValue } from './lua-eval.mjs';
import { walkLua } from './lua-source.mjs';
import { isGlobal, jsName } from './scaffold-js-syntax.mjs';
import { luaComment } from './stickhead-scaffold.mjs';
import { variableOf } from './lua-bindings.mjs';

/** Arguments that are no length, by the name of the call: seconds, counts, colours and ratios. */
const PLAIN_ARGUMENTS = new Map([
  ['DoTaskInTime', [0]],
  ['DoPeriodicTask', [0, 2]],
  ['DoStaticTaskInTime', [0]],
  ['DoStaticPeriodicTask', [0, 2]],
  ['PushEventInTime', [0]],
  ['StartTimer', [1]],
  ['SetTimeLeft', [1]],
  ['SetTimeout', [0]],
  ['SetWorkLeft', [0]],
  ['SetMaxHealth', [0]],
  ['SetMultColour', [0, 1, 2, 3]],
  ['SetAddColour', [0, 1, 2, 3]],
  ['SetLightOverride', [0]],
  ['SetIntensity', [0]],
  ['SetFalloff', [0]],
]);
const COMPARISONS = new Set(['<', '<=', '>', '>=', '==', '~=']);
/** Functions of math whose result has the unit of their arguments. */
const SAME_UNIT = new Set(['random', 'min', 'max', 'floor', 'ceil', 'abs']);

const isCallOf = (node, name) => node.type === 'CallExpression' && isGlobal(node.base, name);
/** A value that is itself a count or a time: `#list`, `GetTime()`. */
const isPlainValue = node => (node.type === 'UnaryExpression' && node.operator === '#') || isCallOf(node, 'GetTime');
/** A factor without a unit of length. A product with any other may be `distance / speed`. */
const isPlainFactor = node =>
  node.type === 'NumericLiteral' || isGlobal(node, 'FRAMES') || (isMathCall(node) && !node.arguments.length);
const isMathCall = node =>
  node.type === 'CallExpression' && node.base.type === 'MemberExpression' && isGlobal(node.base.base, 'math');

/** Whether the code around a number says that it is no length. */
function isPlainUse(node, parents) {
  const parent = parents.get(node);
  switch (parent?.type) {
    case 'BinaryExpression': {
      const other = parent.left === node ? parent.right : parent.left;
      if (COMPARISONS.has(parent.operator)) {
        return isPlainValue(other);
      }
      if (parent.operator === '+' || parent.operator === '-') {
        return isPlainValue(other) || isPlainUse(parent, parents);
      }
      return ['*', '/'].includes(parent.operator) && isPlainFactor(other) && isPlainUse(parent, parents);
    }
    case 'UnaryExpression':
      return parent.operator === '-' && isPlainUse(parent, parents);
    case 'ForNumericStatement':
      return true;
    case 'IndexExpression':
      return parent.index === node;
    case 'CallExpression': {
      if (isMathCall(parent)) {
        return SAME_UNIT.has(parent.base.identifier.name) && isPlainUse(parent, parents);
      }
      const name = parent.base.indexer === ':' ? parent.base.identifier.name : undefined;
      return !!PLAIN_ARGUMENTS.get(name)?.includes(parent.arguments.indexOf(node));
    }
    default:
      return false;
  }
}

/** A number as it is written in TS, undefined for any other node. */
function numberText(node) {
  if (node?.type === 'UnaryExpression' && node.operator === '-' && node.argument.type === 'NumericLiteral') {
    return `-${node.argument.value}`;
  }
  return node?.type === 'NumericLiteral' && Number.isFinite(node.value) ? String(node.value) : undefined;
}

/** Constants of a solved chunk by variable: `{ name, kind, value, statement }`. `taken` are the names declared in TS. */
export function moduleConstants(chunk, taken) {
  const found = new Map();
  const declared = new Map();
  for (const statement of chunk.body) {
    if (statement.type !== 'LocalStatement') {
      continue;
    }
    statement.variables.forEach((variable, index) => {
      const { name } = variable;
      declared.set(name, (declared.get(name) ?? 0) + 1);
      const string = stringValue(statement.init[index]);
      const number = namesLength(name) ? undefined : numberText(statement.init[index]);
      const value = string === undefined ? number : JSON.stringify(string);
      if (value !== undefined && jsName(name) === name && !taken.has(name)) {
        const kind = string === undefined ? 'number' : 'string';
        found.set(variableOf(variable), { name, kind, type: kind, value, statement });
      }
    });
  }
  const parents = new Map();
  const uses = [];
  walkLua(chunk, (node, within, parent) => {
    parents.set(node, parent);
    if (node.type === 'AssignmentStatement') {
      node.variables.forEach(target => found.delete(variableOf(target)));
    }
    const isDeclaration = parent?.type === 'LocalStatement' && parent.variables.includes(node);
    if (!isDeclaration && found.get(variableOf(node))?.kind === 'number') {
      uses.push(node);
    }
  });
  uses.filter(node => !isPlainUse(node, parents)).forEach(node => found.delete(variableOf(node)));
  return new Map([...found].filter(([, { name }]) => declared.get(name) === 1));
}

/**
 * The declarations of the constants that the code in `texts` reads, and the Lua statements they port completely. The
 * type is `string` or `number`, as TS would reject comparing two different literals.
 */
export function constantDeclarations(source, constants, texts) {
  const words = new Set(
    texts
      .join('\n')
      .replace(/^\s*\/\/.*$/gm, '')
      .match(/[\w$]+/g),
  );
  const used = [...constants.values()].filter(({ name }) => words.has(name));
  const ported = new Set(used.map(({ statement }) => statement).filter(({ variables }) => variables.length === 1));
  const text = used
    .map(({ name, kind, value, statement }) => {
      const declaration = `const ${name}: ${kind} = ${value};`;
      return `${luaComment(source, statement)}\n${declaration}`;
    })
    .join('\n');
  return { text, ported };
}
