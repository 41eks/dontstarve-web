import { ENTITY_METHODS, SG_METHODS, WORLD_FX_PREFABS } from './lua-api-types.mjs';
import { stringValue } from './lua-eval.mjs';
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
    .replaceAll(' ', '\\u2028')
    .replaceAll(' ', '\\u2029');
}

/** Whether a Lua expression is always a boolean: a comparison, `not`, a boolean literal, or `and` / `or` of those. */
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
    default:
      return false;
  }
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
      return `${base}[${index}]`;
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

/** A receiver drafted as an entity: a name such as `inst` or `target` (not `self` or `TheWorld`), or an `.inst` field. */
function isEntityReceiver(node) {
  if (node.type === 'Identifier') {
    return node.name !== 'self' && node.name !== 'TheWorld';
  }
  return node.type === 'MemberExpression' && node.identifier.name === 'inst';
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
    const parameter = ['inst', 'entity', 'taskInst'].find(
      name => !extra.some(arg => new RegExp(`\\b${name}\\b`).test(arg)),
    );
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
      // `value or default` keeps `value` unless it is nil; between booleans `or` is `||`.
      const operator = node.operator === 'and' ? '&&' : isBoolean(node.left) ? '||' : '??';
      return left !== undefined && right !== undefined ? `(${left} ${operator} ${right})` : undefined;
    }
    case 'UnaryExpression': {
      const argument = draftExpression(node.argument, self);
      if (argument === undefined || (node.operator !== 'not' && node.operator !== '-')) {
        return undefined;
      }
      // `- -x` must not draft as the decrement `--x`.
      return node.operator === 'not' ? `!${argument}` : argument.startsWith('-') ? `-(${argument})` : `-${argument}`;
    }
    case 'CallExpression': {
      const entityCall = draftEntityCall(node, self) ?? draftStateGraphCall(node, self) ?? draftSpawnAt(node, self);
      if (entityCall !== undefined) {
        return entityCall;
      }
      const base = node.base;
      let callee = draftReference(base, self);
      if ((callee === 'math.max' || callee === 'math.min') && base.indexer === '.' && !base.base.isLocal) {
        callee = `Math.${base.identifier.name}`;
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
      statements.set(statement, { code: `delete this.${name};` });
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
