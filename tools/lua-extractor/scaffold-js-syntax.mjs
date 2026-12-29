/**
 * Lua syntax as JS: the language-level half of a scaffold's `// JS draft:` notes. Operators, literals, concatenation,
 * `and` / `or`, names and fields, conditions, loops and statements translate here by their syntax alone; what a
 * call, a field or an operator on a DST value means in this project comes from the API mapping a drafter is created
 * with (scaffold-js-api.mjs), so that this file knows no Lua library or DST API.
 *
 * The api object answers, each hook getting the drafter so that it can draft the sub-expressions it maps:
 * - `isBooleanCall(call)`: whether a call always returns a boolean.
 * - `isOptionalField(node)`: whether a field is optional in TS, so a draft that reads through it writes `!`.
 * - Optional `draftName(node)`: the JS form of a Lua global with another name, undefined for any other name.
 * - `draftReference(node, self, drafter)`: a mapped reference, undefined for syntax fallback, null to omit.
 * - Optional `isBoolean(node)` and `draftLogical(node, self, drafter)` use inferred types and guarded values.
 * - Optional `valueTypes(node)`: the members of a value's TS type, `['number', 'undefined']`, when they are known. They say
 *   how TS writes Lua's nil and whether a condition has to test for it: 0 and "" are true in Lua.
 * - Optional `isBooleanOrNil(node)`: whether inferred types say so of a value.
 * - Optional `mayBeNil(node)`: whether the `value` of `cond and value or default` may be nil, which gives the default.
 * - Optional `allowTest(node)` vetoes an `and` or `or` whose value is only tested, in place of `allowExpression`.
 * - Optional `allowExpression(node)` vetoes unsafe subexpressions before syntax fallback.
 * - `draftCall(call, self, drafter)`: the mapped form of a call; undefined for a call it does not map, null for one it
 *   knows to have no draft.
 * - `draftBinary(node, self, drafter)` / `draftUnary(node, self, drafter)`: the mapped form of an operator on mapped
 *   values (vectors); null when the operands are not, undefined for a mapped form with no draft.
 * - `draftCallStatement(call, self, drafter)`: a whole `// JS draft:` note for a call statement, or undefined.
 */
import { isLocalSelf } from './lua-bindings.mjs';
import { childNodes, stringValue } from './lua-eval.mjs';
import { uniqueIdentifier } from './stickhead-signatures.mjs';

export const EQUALITY_OPERATORS = new Map([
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
export const jsName = name => (JS_RESERVED.has(name) ? `_${name}` : name);

// Operators whose JS form is the same: arithmetic and comparisons. Lua `%` (floored) and `^` differ, so they get no draft.
const SAME_OPERATORS = new Set(['+', '-', '*', '/', '<', '>', '<=', '>=']);

/** A global name, not shadowed by a local: `math`, `Vector3`. */
export function isGlobal(node, name) {
  return node.type === 'Identifier' && node.name === name && !node.isLocal;
}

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
 * Infers which names of a function hold a kind of value, scope by scope: each function (`fn` and every function inside
 * it) collects only its own assignments and marks only its own name nodes. A nested function inherits the names of the
 * function around it, except those it declares or assigns itself. `seed(fn)` gives the parameters a registration
 * fixes; `holds(value, names)` says whether an assigned value is of the kind; `mark` receives each name node.
 */
export function markScopedNames(fn, { seed = () => [], holds, keep = () => true }, mark, inherited = new Set()) {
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

/** The table of a `for ... in pairs(t)` or `ipairs(t)` over the global `name`, or undefined for any other iterator. */
function iteratedTable({ iterators }, name) {
  const [iterator] = iterators;
  return iterators.length === 1 &&
    iterator.type === 'CallExpression' &&
    isGlobal(iterator.base, name) &&
    iterator.arguments.length === 1
    ? iterator.arguments[0]
    : undefined;
}

/** One node over adjacent expressions of a loop header, for the Lua comment and the hints above the loop. */
function headerNode(expressions, first = expressions[0]) {
  const last = expressions.at(-1);
  return {
    type: 'LoopHeader',
    expressions,
    loc: { start: first.loc.start, end: last.loc.end },
    range: [first.range[0], last.range[1]],
  };
}

/**
 * The `[target, value]` pairs of an assignment, by Lua's rule: a target without a value gets nil. Undefined where the
 * last call or `...` may give several of them, for a value without a target, and where a target is found through what an
 * earlier one writes (`i, t[i] = 1, 2`): Lua finds every target before it writes, JS as it writes.
 */
export function assignmentPairs({ variables, init }) {
  const isOpen = ['CallExpression', 'StringCallExpression', 'TableCallExpression', 'VarargLiteral'].includes(
    init.at(-1).type,
  );
  if (init.length > variables.length || (init.length < variables.length && isOpen)) {
    return undefined;
  }
  const place = node =>
    ({ Identifier: node.name, MemberExpression: `.${node.identifier?.name}`, IndexExpression: '[]' })[node.type];
  const written = new Set();
  const reads = node => written.has(place(node)) || childNodes(node).some(reads);
  for (const target of variables) {
    if ([target.base, target.index].some(node => node && reads(node))) {
      return undefined;
    }
    written.add(place(target));
  }
  return variables.map((target, index) => [target, init[index] ?? { type: 'NilLiteral', value: null, raw: 'nil' }]);
}

/**
 * The JS of an assignment from the write of each pair: `{ place, value }`, or `{ call }` for one that a method does.
 * Several are one destructuring, `[a, b] = [b, a]`, which has every value before it writes, as Lua does. A method call
 * cannot be part of it.
 */
export function assignmentCode(writes) {
  if (!writes?.every(Boolean)) {
    return undefined;
  }
  if (writes.length === 1) {
    const [{ call, place, value }] = writes;
    return call ?? `${place} = ${value}`;
  }
  return writes.some(({ call }) => call)
    ? undefined
    : `[${writes.map(({ place }) => place).join(', ')}] = [${writes.map(({ value }) => value).join(', ')}]`;
}

/** The names a loop body reads and those it assigns. */
function bodyNames(statement) {
  const read = new Set();
  const assigned = new Set();
  const visit = node => {
    if (node.type === 'Identifier') {
      read.add(node.name);
    }
    if (node.type === 'AssignmentStatement') {
      node.variables.forEach(variable => assigned.add(variable.name));
    }
    childNodes(node).forEach(visit);
  };
  statement.body.forEach(visit);
  return { read, assigned };
}

const isScalarType = type => /^(?:number|string|["'`-]|\d)/.test(type);
const isFalseType = type => type === 'boolean' || type === 'false';
const isBooleanType = type => /^(?:boolean|true|false)$/.test(type);

/** What an empty value of these types is compared with, and how: null, undefined or, with `!= null`, both. */
function emptyOf(types = []) {
  const isNull = types.includes('null');
  return { empty: isNull ? 'null' : 'undefined', loose: isNull && types.includes('undefined') };
}

/** `text` compared with the nil of its types: `x !== undefined`, or `x === null` without `present`. */
function nilTest(text, types, present) {
  const { empty, loose } = emptyOf(types);
  return `${text} ${present ? '!' : '='}=${loose ? '' : '='} ${empty}`;
}

/** The value of a number literal, also a negative one. */
function literalNumber(node) {
  if (node.type === 'UnaryExpression' && node.operator === '-' && node.argument.type === 'NumericLiteral') {
    return -node.argument.value;
  }
  return node.type === 'NumericLiteral' ? node.value : undefined;
}

const REFERENCE = /^[\w$]+!?(?:\.[\w$]+(?:(?:\?\.)?\(\))?!?)*$/;

/** Comparison operators, whose JS form keeps both operands apart. */
const COMPARISONS = new Map([...EQUALITY_OPERATORS, ...['<', '>', '<=', '>='].map(operator => [operator, operator])]);

/**
 * The drafter of a scaffold's JS notes over one API mapping (see the file comment).
 *
 * `self` is how a draft writes the Lua `self`: `'this'` in a class body, `'self'` where the scaffold keeps it a
 * parameter, and null or undefined where it has no JS form, which leaves any draft that uses it out. A `local self`
 * keeps its name in all of them. A state scaffold
 * passes a scope instead, `{ self, names, members }`: `names` maps a Lua name to its JS form and `members` a `name.field`.
 * A listener can supply `identifier(node)`
 * for references to a specific lexical binding.
 */
export function createJsDrafter(api) {
  /**
   * Whether a Lua expression is always a boolean: a comparison, `not`, a boolean literal, a call the API says returns
   * one, or `and` / `or` of those.
   */
  function isBoolean(node) {
    if (api.isBoolean?.(node)) {
      return true;
    }
    switch (node.type) {
      case 'BooleanLiteral':
        return true;
      case 'UnaryExpression':
        return node.operator === 'not';
      case 'BinaryExpression':
        return EQUALITY_OPERATORS.has(node.operator) || ['<', '>', '<=', '>='].includes(node.operator);
      case 'LogicalExpression':
        return isBoolean(node.left) && isBoolean(node.right);
      case 'CallExpression':
        return api.isBooleanCall(node);
      default:
        return false;
    }
  }

  /**
   * Whether a Lua expression is only ever a boolean or nil: a boolean, nil, `a and b` with such a `b` (`a` stops it
   * only when nil or false), or `a or b` of two such values.
   */
  function isBooleanOrNil(node) {
    if (isBoolean(node) || node.type === 'NilLiteral' || api.isBooleanOrNil?.(node)) {
      return true;
    }
    if (node.type !== 'LogicalExpression') {
      return false;
    }
    return node.operator === 'and'
      ? isBooleanOrNil(node.right)
      : isBooleanOrNil(node.left) && isBooleanOrNil(node.right);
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

  /** A name, field or index as JS (see createJsDrafter for `self`). */
  function draftReference(node, self) {
    if (api.allowExpression && !api.allowExpression(node)) {
      return undefined;
    }
    const scope = self !== null && typeof self === 'object' ? self : undefined;
    if (node.type === 'Identifier') {
      const identifier = scope?.identifier?.(node);
      if (identifier !== undefined) {
        return identifier;
      }
      if (scope?.names?.has(node.name)) {
        return scope.names.get(node.name);
      }
      const ownSelf = scope ? scope.self : self;
      return node.name === 'self' && !isLocalSelf(node)
        ? (ownSelf ?? undefined)
        : (api.draftName?.(node) ?? jsName(node.name));
    }
    const member =
      node.type === 'MemberExpression' && node.base.type === 'Identifier'
        ? scope?.members?.get(`${node.base.name}.${node.identifier.name}`)
        : undefined;
    if (member !== undefined) {
      return member;
    }
    const mapped = api.draftReference(node, self, drafter);
    if (mapped !== undefined) {
      return mapped ?? undefined;
    }
    if (node.type === 'MemberExpression') {
      const base = draftReference(node.base, self);
      if (base !== undefined) {
        return `${base}${api.isOptionalField(node.base) ? '!' : ''}.${node.identifier.name}`;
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
   * `a or b`, which keeps `a` unless it is nil or false: `??` for a value that is not false, and `||` for one whose only
   * false forms in JS are Lua's. `cond and value or default` is the Lua ternary, unless `value` is a boolean or nil. A
   * stopped `cond and value` may be false, so in a chain such as `c1 and v1 or c2 and v2 or d` the rest is its default.
   */
  function draftDefault(node, self, rest) {
    const { left, right } = node;
    const fallback = rest ?? draftExpression(right, self);
    if (fallback === undefined) {
      return undefined;
    }
    // Only a guarded value inside the chain needs the rest of the chain in its place.
    if (left.type === 'LogicalExpression' && left.operator === 'or' && isGuarded(left.right)) {
      return draftDefault(left, self, joinDefault(left.right, fallback, self));
    }
    return joinDefault(left, fallback, self);
  }

  /** `cond and value`, whose `value` is not only a boolean or nil. */
  const isGuarded = node => node.type === 'LogicalExpression' && node.operator === 'and' && !isBooleanOrNil(node.right);
  /** Whether a value is what a guard stops with, false or nil, when no choice in it has another. */
  const endsGuarded = node =>
    isGuarded(node) || (node.type === 'LogicalExpression' && node.operator === 'or' && endsGuarded(node.right));
  /** A value that endsGuarded with undefined for the false of its guard. */
  function draftOrNil(node, self) {
    return node.operator === 'and'
      ? joinDefault(node, 'undefined', self)
      : draftDefault(node, self, draftOrNil(node.right, self));
  }

  /** `side or rest`, where `rest` is drafted. */
  function joinDefault(side, rest, self) {
    if (rest === undefined) {
      return undefined;
    }
    if (isGuarded(side)) {
      const isOpen = endsGuarded(side.right);
      const test = draftTest(side.left, self);
      const value = (isOpen ? draftOrNil : draftExpression)(side.right, self);
      if (test === undefined || value === undefined) {
        return undefined;
      }
      // Undefined needs no default of undefined; null does.
      const isDone = rest === 'undefined' && !api.valueTypes?.(side.right)?.includes('null');
      return !isDone && (isOpen || api.mayBeNil?.(side.right))
        ? `((${test} ? ${value} : undefined) ?? ${rest})`
        : `(${test} ? ${value} : ${rest})`;
    }
    const value = draftExpression(side, self);
    if (value === undefined) {
      return undefined;
    }
    const types = isBooleanOrNil(side) ? [] : (api.valueTypes?.(side) ?? ['unknown']);
    if (types.some(isScalarType) && types.some(isFalseType)) {
      return `(${draftTest(side, self)} ? ${value} : ${rest})`;
    }
    return `(${value} ${types.length && !types.some(isFalseType) ? '??' : '||'} ${rest})`;
  }

  /**
   * These are syntax drafts for unresolved expressions. Keep the TODO until the receiver and arguments are ported.
   * Lua truthiness differs from JS (0 and "" are true, only nil and false are false): draftTest writes the conditions
   * of values with known types, and any other is as it is in Lua. The value forms assume the
   * idioms: `a and b or c` drafts `(a ? b : c)`, which differs when `b` is nil or false, and `a or b` drafts `(a ?? b)`,
   * which differs when `a` is false.
   */
  function draftExpression(node, self) {
    if (api.allowExpression && !api.allowExpression(node)) {
      return undefined;
    }
    switch (node.type) {
      case 'BinaryExpression': {
        if (node.operator === '..') {
          return draftConcat(node, self);
        }
        const mapped = api.draftBinary(node, self, drafter);
        if (mapped !== null) {
          return mapped;
        }
        const operator =
          EQUALITY_OPERATORS.get(node.operator) ?? (SAME_OPERATORS.has(node.operator) ? node.operator : undefined);
        if (operator === undefined) {
          return undefined;
        }
        const [left, right] = [
          [node.left, node.right],
          [node.right, node.left],
        ].map(([side, other]) => api.draftLimit?.(side, other, node.operator) ?? draftExpression(side, self));
        if (left === undefined || right === undefined) {
          return undefined;
        }
        if (EQUALITY_OPERATORS.has(node.operator) && node.right.type === 'NilLiteral') {
          return `(${nilTest(left, api.valueTypes?.(node.left), node.operator === '~=')})`;
        }
        return `(${left} ${operator} ${right})`;
      }
      case 'LogicalExpression': {
        const mapped = api.draftLogical?.(node, self, drafter);
        if (mapped !== undefined) {
          return mapped ?? undefined;
        }
        if (node.operator === 'or') {
          return draftDefault(node, self);
        }
        const left = draftExpression(node.left, self);
        const right = draftExpression(node.right, self);
        // A number or string guard is nil, not 0 or "", when it stops an `and`.
        if (scalarTypes(node.left)) {
          const test = draftTest(node.left, self);
          return test !== undefined && right !== undefined ? `(${test} ? ${right} : undefined)` : undefined;
        }
        return left !== undefined && right !== undefined ? `(${left} && ${right})` : undefined;
      }
      case 'UnaryExpression': {
        const mapped = api.draftUnary(node, self, drafter);
        if (mapped !== null) {
          return mapped;
        }
        if (node.operator === 'not') {
          const types = scalarTypes(node.argument);
          const value = types && !types.some(isBooleanType) ? draftExpression(node.argument, self) : undefined;
          if (value !== undefined) {
            return `(${nilTest(value, types, false)})`;
          }
        }
        const argument = (node.operator === 'not' ? draftTest : draftExpression)(node.argument, self);
        if (argument === undefined || (node.operator !== 'not' && node.operator !== '-')) {
          return undefined;
        }
        // `- -x` must not draft as the decrement `--x`.
        return node.operator === 'not' ? `!${argument}` : argument.startsWith('-') ? `-(${argument})` : `-${argument}`;
      }
      case 'CallExpression': {
        const mapped = api.draftCall(node, self, drafter);
        if (mapped !== undefined) {
          return mapped ?? undefined;
        }
        const callee = draftReference(node.base, self);
        const args = node.arguments.map(arg => draftExpression(arg, self));
        return callee !== undefined && args.every(arg => arg !== undefined)
          ? `${callee}(${args.join(', ')})`
          : undefined;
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

  /**
   * A Lua value as a JS condition. A number or string is tested for nil, as Lua takes 0 and "" for true; any other
   * value has no false form but nil and false, so it stays as it is.
   */
  function draftTest(node, self) {
    if (node.type === 'LogicalExpression' && (!api.allowTest || api.allowTest(node))) {
      const mapped = api.draftLogical?.(node, self, drafter);
      if (mapped === undefined) {
        const [left, right] = [node.left, node.right].map(side => draftTest(side, self));
        const operator = node.operator === 'and' ? '&&' : '||';
        return left !== undefined && right !== undefined ? `(${left} ${operator} ${right})` : undefined;
      }
    }
    const text = draftExpression(node, self);
    const types = text === undefined ? undefined : scalarTypes(node);
    if (!types) {
      return text;
    }
    const test = nilTest(text, types, true);
    return types.some(isBooleanType) ? `(${test} && ${text} !== false)` : `(${test})`;
  }

  /** The types of a value that may be a number or a string, or undefined. */
  function scalarTypes(node) {
    const types = api.valueTypes?.(node);
    return types?.some(isScalarType) ? types : undefined;
  }

  function draftTestNote(expression, self) {
    const draft = draftTest(expression, self);
    return draft ? `// JS draft: ${draft}\n` : '';
  }

  function draftNote(expression, self, prefix = '', suffix = '') {
    const draft = draftExpression(expression, self);
    return draft ? `// JS draft: ${prefix}${draft}${suffix}\n` : '';
  }

  /**
   * A comparison with its operator as code and each computed operand as its own hole: `TODO<number>(5) <= 0`. The draft
   * covers the whole comparison, or else the operands that have one, and is left out once the code has no hole.
   * Equality needs no type, so `hole` may answer an operand with the name in scope it is: `attacker === undefined`. A
   * component compared with nil has the type `hole.component(node)` gives: `TODO<Sanity | undefined>(5) !== undefined`,
   * and an entity the one `hole.entity(node)` gives, with the nil it is compared with.
   * Undefined for any other expression, and for operands the API maps to another form (vectors compare with `equals`).
   */
  function renderComparison(expression, hole, self) {
    const operator = expression.type === 'BinaryExpression' ? COMPARISONS.get(expression.operator) : undefined;
    if (operator === undefined || api.draftBinary(expression, self, drafter) !== null) {
      return undefined;
    }
    const ordered = !EQUALITY_OPERATORS.has(expression.operator);
    const isNil = expression.right.type === 'NilLiteral' && !ordered;
    const nullable = isNil ? hole.nullable?.(expression.left) : undefined;
    if (nullable) {
      return { note: '', code: `${nullable} ${operator} null` };
    }
    const whole = draftNote(expression, self);
    // The nil of a field that TS empties with null.
    const { empty, loose } = emptyOf(isNil ? api.valueTypes?.(expression.left) : undefined);
    const nilType = loose ? 'null | undefined' : empty;
    const comparedWithNil = node => {
      const entity = hole.entity?.(node);
      return hole.component(node) ?? (entity && `${entity} | ${nilType}`);
    };
    const operand = (node, other) => {
      const limit = ordered ? hole.limit?.(node, other) : undefined;
      if (limit !== undefined) {
        return { code: limit, note: '', literal: true };
      }
      const literal = ['NilLiteral', 'BooleanLiteral', 'NumericLiteral', 'StringLiteral'].includes(node.type)
        ? isNil && node.type === 'NilLiteral'
          ? empty
          : draftExpression(node, self)
        : hole.constant?.(node)?.name;
      if (literal !== undefined) {
        return { code: literal, note: '', literal: true };
      }
      const line = node.loc.start.line;
      if (ordered) {
        const { code, open } = hole.number(node, hole.limit?.(other, node) === undefined ? expression : node);
        // `??` binds looser than a comparison.
        const operand = code.includes(' ?? ') ? `(${code})` : code;
        return { code: operand, open, note: whole || !open ? '' : draftNote(node, self) };
      }
      const code = hole(line, (other.type === 'NilLiteral' && comparedWithNil(node)) || 'unknown', node);
      const named = REFERENCE.test(code);
      return { code, named, open: !named, note: whole || named ? '' : draftNote(node, self) };
    };
    const [left, right] = [operand(expression.left, expression.right), operand(expression.right, expression.left)];
    // TS finds no overlap between two type parameters, or between a constrained name and a literal of another type.
    const literalKinds = { StringLiteral: 'string', NumericLiteral: 'number', BooleanLiteral: 'boolean' };
    const apart = (node, other) => {
      if (other.type === 'NilLiteral') {
        return false;
      }
      const allowed = !ordered && hole.literals?.(node);
      if (allowed && literalKinds[other.type]) {
        return !allowed.includes(other.type === 'StringLiteral' ? stringValue(other) : other.value);
      }
      return hole.kind(node) !== (literalKinds[other.type] ?? hole.constant?.(other)?.kind);
    };
    const kind = hole.kind(expression.left);
    const restricted = !ordered && hole.literals?.(expression.left) && hole.literals?.(expression.right);
    const alike = !restricted && (kind === 'number' || kind === 'string') && kind === hole.kind(expression.right);
    const cast =
      !alike &&
      ((left.named && right.named) ||
        (left.named && !right.open && hole.kind(expression.left) && apart(expression.left, expression.right)) ||
        (right.named && !left.open && hole.kind(expression.right) && apart(expression.right, expression.left)));
    // Nor between two different literals, one of them a constant: `4 === 0`.
    const literalType =
      left.literal && right.literal
        ? (hole.constant?.(expression.left) ?? hole.constant?.(expression.right))?.kind
        : undefined;
    const first = literalType ? `(${left.code} as ${literalType})` : cast ? `(${left.code} as unknown)` : left.code;
    const note = left.open || right.open ? whole || `${left.note}${right.note}` : '';
    return { note, code: `${first} ${loose ? operator.slice(0, -1) : operator} ${right.code}` };
  }

  /**
   * `self` is how the drafts write the Lua `self`, as for draftReference. `hole.test(node)` writes a condition that needs
   * no hole, and `hole.assuming(condition, truth, write)` writes what runs only when `condition` is `truth`.
   */
  function renderDraftCondition(condition, hole, self, group = false) {
    if (condition.type === 'LogicalExpression') {
      const op = condition.operator === 'and' ? '&&' : '||';
      const left = renderDraftCondition(condition.left, hole, self, true);
      const right = hole.assuming(condition.left, op === '&&', () =>
        renderDraftCondition(condition.right, hole, self, true),
      );
      const expression = `${left} ${op}\n${right}`;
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
    const known = hole.test(condition);
    if (known !== undefined) {
      return known;
    }
    const component = hole.component(condition);
    if (component !== undefined) {
      return `${draftNote(condition, self)}${hole(condition.loc.start.line, component)} !== undefined`;
    }
    const comparison = renderComparison(condition, hole, self);
    return comparison
      ? `${comparison.note}${comparison.code}`
      : `${draftTestNote(condition, self)}${hole(condition.loc.start.line, 'boolean')}`;
  }

  /**
   * A `for ... in`: any iterator becomes a `for … of` whose iterable is the hole. `pairs` and `ipairs` over a table get a
   * draft; an `ipairs` whose index the body does not use iterates the values alone.
   */
  function draftGenericLoop(statement, names, hole, self, elements) {
    const { variables, iterators } = statement;
    const line = iterators[0].loc.start.line;
    const header = iterators.length === 1 ? iterators[0] : headerNode(iterators);
    const list = iteratedTable(statement, 'ipairs');
    if (list && variables.length === 2 && !bodyNames(statement).read.has(variables[0].name)) {
      const note = draftNote(list, self, `for (let ${names[1]} of `, ') {');
      const opening = `${note}for (let ${names[1]} of ${hole(line, `Iterable<${elements[1] ?? 'unknown'}>`)}) {`;
      return { header, opening, unused: `void [${names[1]}];`, closing: '}' };
    }
    const bindings = names.join(', ');
    const table = iteratedTable(statement, 'pairs');
    const note = table
      ? draftNote(table, self, `for (let [${bindings}] of Object.entries(`, ')) {')
      : list
        ? `// ${names[0]} counts from 1, as in Lua.\n` +
          draftNote(list, self, `for (let [${bindings}] of Array.from(`, ', (value, index) => [index + 1, value])) {')
        : '';
    const types = variables
      .map((_, index) => (list && index === 0 ? 'number' : (elements[index] ?? 'unknown')))
      .join(', ');
    const opening = `${note}for (let [${bindings}] of ${hole(line, `Iterable<[${types}]>`)}) {`;
    return { header, opening, unused: `void [${bindings}];`, closing: '}' };
  }

  /** `for i = start, end, step do`: Lua evaluates the bounds once, so a computed one is kept beside the counter. */
  function draftNumericLoop(statement, variable, used, hole, self) {
    const { start, end, step } = statement;
    const bounds = [start, end, step].filter(Boolean);
    const { read, assigned } = bodyNames(statement);
    const taken = new Set([...used, ...[...read].map(jsName)]);
    // Assigning the loop variable does not change Lua's iteration: such a body gets a copy of the counter.
    const copied = assigned.has(statement.variable.name);
    const name = copied ? uniqueIdentifier('counter', taken) : variable;
    const init = [];
    let open = false;
    const bound = (node, local) => {
      const literal = literalNumber(node);
      // The counter hides an outer name it shares while the bounds are evaluated.
      const known = literal === undefined ? hole.number(node) : undefined;
      const value =
        literal ?? (known.code.split(/[^\w$]+/).includes(name) ? hole(node.loc.start.line, 'number') : known.code);
      open ||= literal === undefined && (known.open || value !== known.code);
      if (local === undefined || literal !== undefined) {
        return String(value);
      }
      const kept = uniqueIdentifier(local, taken);
      init.push(`${kept} = ${value}`);
      return kept;
    };
    init.push(`${name} = ${bound(start)}`);
    const last = bound(end, 'last');
    const by = step ? bound(step, 'step') : '1';
    const direction = step ? literalNumber(step) : 1;
    const loop = (initializer, limit, increment) => {
      const test =
        direction === undefined
          ? `${increment} > 0 ? ${name} <= ${limit} : ${name} >= ${limit}`
          : `${name} ${direction < 0 ? '>=' : '<='} ${limit}`;
      const advance =
        direction === 1
          ? `${name}++`
          : direction === -1
            ? `${name}--`
            : direction < 0
              ? `${name} -= ${-direction}`
              : `${name} += ${increment}`;
      return `for (let ${initializer}; ${test}; ${advance}) {`;
    };
    const opening = loop(init.join(', '), last, by);
    // Literal bounds are already the code; a draft shows the computed ones.
    const drafts = bounds.map(node => draftExpression(node, self));
    const computed = bounds.some(node => literalNumber(node) === undefined);
    const note =
      open && computed && direction !== undefined && drafts.every(draft => draft !== undefined)
        ? `// JS draft: ${loop(`${name} = ${drafts[0]}`, drafts[1], drafts[2])}\n`
        : '';
    return {
      header: headerNode(bounds, statement),
      opening: `${note}${opening}${copied ? `\nlet ${variable} = ${name};` : ''}`,
      unused: `void [${variable}];`,
      closing: '}',
    };
  }

  /**
   * A loop or `do` block as JS around its body, which the scaffold renders statement by statement: the Lua `header` to
   * quote above it, `opening`, the `unused` mark of its variables and `closing`. `variables` are their TS names and `elements` the types known for them. `condition(node)` writes a `while` /
   * `until` condition with its Lua comment. Undefined for any other statement.
   */
  function draftLoop(statement, todo, hole, self, condition, elements) {
    const used = new Set([todo, 'eval', 'arguments']);
    switch (statement.type) {
      case 'ForGenericStatement': {
        const names = statement.variables.map(variable => uniqueIdentifier(variable.name, used));
        return { ...draftGenericLoop(statement, names, hole, self, elements), variables: names };
      }
      case 'ForNumericStatement': {
        const name = uniqueIdentifier(statement.variable.name, used);
        return { ...draftNumericLoop(statement, name, used, hole, self), variables: [name] };
      }
      case 'WhileStatement':
        return { opening: `while (\n${condition(statement.condition)}\n) {`, closing: '}' };
      case 'RepeatStatement': {
        // Lua's `until` condition sees the body's locals; a JS `while` condition does not.
        const declared = statement.body
          .filter(({ type }) => type === 'LocalStatement')
          .flatMap(({ variables }) => variables.map(({ name }) => name));
        const { read } = bodyNames({ body: [statement.condition] });
        const locals = [...new Set(declared)].filter(name => read.has(name)).map(jsName);
        const note = locals.length
          ? `// \`until\` reads the body's ${locals.join(', ')}: declare ${locals.length > 1 ? 'them' : 'it'} before the loop.\n`
          : '';
        return { opening: `${note}do {`, closing: () => `} while (!(\n${condition(statement.condition)}\n));` };
      }
      case 'DoStatement':
        return { opening: '{', closing: '}' };
      default:
        return undefined;
    }
  }

  /** Return the JS draft for a statement, if it has a translation or a syntax note. */
  function renderDraftStatement(statement, hole, returnType, self) {
    if (statement.type === 'BreakStatement') {
      return 'break;';
    }
    if (statement.type === 'ReturnStatement' && statement.arguments.length === 1) {
      const [value] = statement.arguments;
      if (value.type === 'BooleanLiteral' || value.type === 'NilLiteral') {
        return `return ${draftExpression(value, self)};`;
      }
      const query = hole.query(value);
      if (query !== undefined) {
        return `return ${query};`;
      }
      const note = draftNote(value, self, 'return ', ';');
      const comparison = renderComparison(value, hole, self);
      return comparison
        ? `${comparison.note && (note || comparison.note)}return ${comparison.code};`
        : `${note}return ${hole(statement.loc.start.line, returnType)};`;
    }
    let note = '';
    if (statement.type === 'CallStatement') {
      note =
        api.draftCallStatement(statement.expression, self, drafter) ?? draftNote(statement.expression, self, '', ';');
    }
    if (statement.type === 'AssignmentStatement') {
      const writes = assignmentPairs(statement)?.map(([target, rhs]) => {
        const place = draftReference(target, self);
        const value = place && draftExpression(rhs, self);
        return value && { place, value };
      });
      const code = assignmentCode(writes);
      note = code ? `// JS draft: ${code};\n` : '';
    }
    // `local x = value`: a `let`, since Lua may assign the local again.
    if (statement.type === 'LocalStatement' && statement.variables.length === 1 && statement.init.length === 1) {
      note = draftNote(statement.init[0], self, `let ${jsName(statement.variables[0].name)} = `, ';');
    }
    return note ? `${note}${hole(statement.loc.start.line)};` : undefined;
  }

  const drafter = {
    draftExpression,
    draftReference,
    renderDraftCondition,
    draftLoop,
    renderDraftStatement,
  };
  return drafter;
}
