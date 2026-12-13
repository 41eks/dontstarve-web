import { stringValue } from './lua-eval.mjs';
import { walkLua } from './lua-source.mjs';
import { uniqueIdentifier } from './stickhead-signatures.mjs';
import { unitHints } from './unit-hints.mjs';

const EQUALITY_OPERATORS = new Map([
  ['==', '==='],
  ['~=', '!=='],
]);
const ARITHMETIC_OPERATORS = new Set(['+', '-', '*', '/']);

function draftReference(node) {
  if (node.type === 'Identifier') {
    return node.name;
  }
  if (node.type === 'MemberExpression') {
    const base = draftReference(node.base);
    if (base !== undefined) {
      return `${base}.${node.identifier.name}`;
    }
  }
  if (node.type === 'IndexExpression') {
    const base = draftReference(node.base);
    const index = draftExpression(node.index);
    if (base !== undefined && index !== undefined) {
      return `${base}[${index}]`;
    }
  }
  return undefined;
}

// These are syntax drafts for unresolved expressions. Keep the TODO until the receiver and arguments are ported.
function draftExpression(node) {
  switch (node.type) {
    case 'BinaryExpression': {
      const operator =
        EQUALITY_OPERATORS.get(node.operator) ?? (ARITHMETIC_OPERATORS.has(node.operator) ? node.operator : undefined);
      if (operator === undefined) {
        return undefined;
      }
      const left = draftExpression(node.left);
      const right = draftExpression(node.right);
      return left !== undefined && right !== undefined ? `(${left} ${operator} ${right})` : undefined;
    }
    case 'CallExpression': {
      const base = node.base;
      let callee = draftReference(base);
      if ((callee === 'math.max' || callee === 'math.min') && base.indexer === '.' && !base.base.isLocal) {
        callee = `Math.${base.identifier.name}`;
      }
      const args = node.arguments.map(draftExpression);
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
      return draftReference(node);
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

function draftNote(expression, prefix = '', suffix = '') {
  const draft = draftExpression(expression);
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

export function renderDraftCondition(condition, hole, group = false) {
  if (condition.type === 'LogicalExpression') {
    const op = condition.operator === 'and' ? '&&' : '||';
    const expression = `${renderDraftCondition(condition.left, hole, true)} ${op}\n${renderDraftCondition(condition.right, hole, true)}`;
    return group ? `(\n${expression}\n)` : expression;
  }
  if (condition.type === 'UnaryExpression' && condition.operator === 'not') {
    return `!(\n${renderDraftCondition(condition.argument, hole)}\n)`;
  }
  if (condition.type === 'BooleanLiteral') {
    return String(condition.value);
  }
  if (condition.type === 'NilLiteral') {
    return 'false';
  }
  const comparison = renderNilComparison(condition, hole);
  return `${draftNote(condition)}${comparison ?? hole(condition.loc.start.line, 'boolean')}`;
}

export function draftPairsLoop(statement, todo, hole) {
  const iterator = pairsIterator(statement);
  if (!iterator) {
    return undefined;
  }
  const used = new Set([todo, 'eval', 'arguments']);
  const names = statement.variables.map(variable => uniqueIdentifier(variable.name, used)).join(', ');
  const note = draftNote(iterator.arguments[0], `for (let [${names}] of Object.entries(`, ')) {');
  const entries = hole(iterator.loc.start.line, 'Iterable<[unknown, unknown]>');
  return { iterator, opening: `${note}for (let [${names}] of ${entries}) {`, unused: `void [${names}];` };
}

/** Return the JS draft for a statement, if it has a translation or a syntax note. */
export function renderDraftStatement(statement, hole, returnType) {
  if (statement.type === 'BreakStatement') {
    return 'break;';
  }
  if (statement.type === 'ReturnStatement' && statement.arguments.length === 1) {
    const [value] = statement.arguments;
    if (value.type === 'BooleanLiteral' || value.type === 'NilLiteral') {
      return `return ${draftExpression(value)};`;
    }
    const note = draftNote(value, 'return ', ';');
    const comparison = renderNilComparison(value, hole);
    return `${note}return ${comparison ?? hole(statement.loc.start.line, returnType)};`;
  }
  let note = statement.type === 'CallStatement' ? draftNote(statement.expression, '', ';') : '';
  if (statement.type === 'AssignmentStatement' && statement.variables.length === 1 && statement.init.length === 1) {
    const target = draftReference(statement.variables[0]);
    if (target !== undefined) {
      note = draftNote(statement.init[0], `${target} = `, ';');
    }
  }
  return note ? `${note}${hole(statement.loc.start.line)};` : undefined;
}

/** Keep constructor assignments in Lua source order. Class declarations only provide their TypeScript types. */
export function draftComponentConstructor(source, ctor, { plainClass, memberNames }) {
  const fields = new Set();
  const statements = new Map();
  let useFields = plainClass && ctor.parameters[0]?.name === 'self';
  walkLua(ctor, node => {
    if (node.variables?.some(variable => variable.type === 'Identifier' && variable.name === 'self')) {
      useFields = false;
    }
  });
  const occupied = new Set(['constructor', '__proto__', ...memberNames]);

  for (const statement of ctor.body) {
    if (statement.type === 'CallStatement' && statement.expression.type === 'CallExpression') {
      const { base, arguments: args } = statement.expression;
      if (base?.indexer === ':' && base.base.type === 'Identifier' && base.base.name === 'inst') {
        const name = base.identifier.name;
        const method =
          name === 'AddTag' && args.length === 1
            ? 'addTag'
            : name === 'ListenForEvent' && args.length === 2
              ? name
              : undefined;
        if (method) {
          const drafted = args.map(draftExpression);
          if (drafted.every(arg => arg !== undefined)) {
            statements.set(statement, { draft: `// JS draft: inst.${method}(${drafted.join(', ')});\n` });
          }
        }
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
      const literal = draftExpression(value);
      if (literal !== undefined && unitHints(source, statement).length === 0) {
        fields.add(name);
        statements.set(statement, { code: `this.${name} = ${literal};` });
      }
    }
  }
  return { fields, statements };
}
