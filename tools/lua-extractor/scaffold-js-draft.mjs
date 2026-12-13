import { ENTITY_METHODS } from './lua-api-types.mjs';
import { stringValue } from './lua-eval.mjs';
import { walkLua } from './lua-source.mjs';
import { uniqueIdentifier } from './stickhead-signatures.mjs';
import { unitHints } from './unit-hints.mjs';

const EQUALITY_OPERATORS = new Map([
  ['==', '==='],
  ['~=', '!=='],
]);
const ARITHMETIC_OPERATORS = new Set(['+', '-', '*', '/']);

// `self` is how a draft writes the Lua `self`: `'this'` in a class body, `'self'` where the scaffold keeps it a
// parameter, and null or undefined where it has no JS form, which leaves any draft that uses it out.
function draftReference(node, self) {
  if (node.type === 'Identifier') {
    return node.name === 'self' ? (self ?? undefined) : node.name;
  }
  if (node.type === 'MemberExpression') {
    const base = draftReference(node.base, self);
    if (base !== undefined) {
      return `${base}.${node.identifier.name}`;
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
  // A single tags argument that is not a literal may already hold a table: pass it through.
  const asArray = method.tags && (tagTable || args.length !== 1 || first.type === 'StringLiteral');
  return `${receiver}.${method.name}(${asArray ? `[${drafted.join(', ')}]` : drafted.join(', ')})`;
}

// These are syntax drafts for unresolved expressions. Keep the TODO until the receiver and arguments are ported.
function draftExpression(node, self) {
  switch (node.type) {
    case 'BinaryExpression': {
      const operator =
        EQUALITY_OPERATORS.get(node.operator) ?? (ARITHMETIC_OPERATORS.has(node.operator) ? node.operator : undefined);
      if (operator === undefined) {
        return undefined;
      }
      const left = draftExpression(node.left, self);
      const right = draftExpression(node.right, self);
      return left !== undefined && right !== undefined ? `(${left} ${operator} ${right})` : undefined;
    }
    case 'CallExpression': {
      const entityCall = draftEntityCall(node, self);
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
  let note = statement.type === 'CallStatement' ? draftNote(statement.expression, self, '', ';') : '';
  if (statement.type === 'AssignmentStatement' && statement.variables.length === 1 && statement.init.length === 1) {
    const target = draftReference(statement.variables[0], self);
    if (target !== undefined) {
      note = draftNote(statement.init[0], self, `${target} = `, ';');
    }
  }
  return note ? `${note}${hole(statement.loc.start.line)};` : undefined;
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
