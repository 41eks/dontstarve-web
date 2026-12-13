import {
  localFunctionNodes,
  luaFunctionName,
  luaFunctionNames,
  luaParameterNames,
  parseLuaSource,
  returnsValue,
} from './lua-source.mjs';
import { prefabFunctionNames, uniqueIdentifier } from './stickhead-signatures.mjs';
import { apiHints } from './lua-api-types.mjs';
import { stringValue } from './lua-eval.mjs';
import { UNIT_IMPORT, unitHints } from './unit-hints.mjs';

function alwaysReturns(statements) {
  const last = statements.at(-1);
  if (last?.type === 'ReturnStatement') {
    return true;
  }
  return (
    last?.type === 'IfStatement' &&
    last.clauses.at(-1).type === 'ElseClause' &&
    last.clauses.every(clause => alwaysReturns(clause.body))
  );
}

export function luaComment(source, { loc, range }) {
  const first = loc.start.line;
  const last = loc.end.line;
  const label = first === last ? first : `${first}-${last}`;
  return source
    .slice(...range)
    .split(/\r\n|\n\r|[\n\r\u2028\u2029]/)
    .map((line, index) => (index === 0 ? `// Lua ${label}: ${line.trim()}` : `//   ${line.trim()}`))
    .join('\n');
}

function regionLabel({ kind, clause, name, startLine, endLine }) {
  const lines = startLine === endLine ? `${startLine}` : `${startLine}-${endLine}`;
  return `Lua ${lines} (${kind === 'branch' ? clause : kind === 'function' ? `function ${name}` : 'loop body'})`;
}

function regionNote(region) {
  return region.indeterminate
    ? `// ${regionLabel(region)}: shares its line with the condition, so line coverage cannot tell whether it ran.`
    : `// ${regionLabel(region)}: no recorded scenario runs it; port it from the Lua source.`;
}

/**
 * `unexecuted` is the snapshot's list of Lua regions no recorded scenario ran: the scaffold lists those inside the
 * function in its header and marks each such branch where its body starts.
 */
export function emitStickHeadScaffold(
  source,
  file,
  selector,
  { schema = 'stickheads', typeImports, unexecuted = [] } = {},
) {
  const parsed = parseLuaSource(source);
  const nodes = localFunctionNodes(parsed);
  const topLevel = new Set(parsed.find(node => node.type === 'Chunk').body);
  const names = prefabFunctionNames(
    nodes.map(node => ({
      name: node.identifier.name,
      parameters: luaParameterNames(node),
      topLevel: topLevel.has(node),
      startLine: node.loc.start.line,
      startColumn: node.loc.start.column,
    })),
    typeImports,
  );
  const index = names.findIndex(({ exportName }) => exportName === selector);
  if (index === -1) {
    throw new Error(
      `No local function named ${selector}. Available: ${names.map(({ exportName }) => exportName).join(', ')}`,
    );
  }

  const { exportName, parameterNames } = names[index];
  const signature = `import type { ${exportName} as LuaSignature } from './${schema}.schema';`;
  return emitFunctionScaffold(source, file, nodes[index], exportName, parameterNames, signature, { unexecuted });
}

/**
 * Lua sources `--scaffold <file>#<selector>` reads by name or position: stategraphs, brains, behaviours, components,
 * and EntityScript's own entityscript.lua / entityreplica.lua.
 */
const SOURCE_SCAFFOLD_FILE =
  /^(?:(?:stategraphs|brains|behaviours|components)\/(?:[\w-]+\/)*[\w-]+|stategraph|brain|behaviourtree|entityscript|entityreplica)\.lua$/;

/**
 * Splits `--scaffold <file>#<name or @line:column>`; undefined when the value names no source file selector. `sources`
 * are further modules a prefab's replays trace (`replay.sources`), such as ocean_util.lua.
 */
export function parseSourceScaffold(value, sources = []) {
  if (!value.includes('#')) {
    return undefined;
  }
  const [file, selector, ...extra] = value.split('#');
  if (!(SOURCE_SCAFFOLD_FILE.test(file) || sources.includes(file)) || !selector || extra.length) {
    throw new Error(
      'Expected --scaffold <SG, brain, behaviour, component, EntityScript or replay.sources file>.lua#<name or @line:column>',
    );
  }
  return { file, selector };
}

/**
 * The TS signature of an SG, brain, behaviour or component function: its Lua parameters as `unknown`, with `self` first
 * for a method, returning `unknown` when it returns a value and `void` otherwise.
 */
export function sourceFunctionSignature(node, name = 'LuaSignature') {
  const hasReceiver = node.identifier?.indexer === ':';
  const parameters = hasReceiver ? [{ type: 'Identifier', name: 'self' }, ...node.parameters] : node.parameters;
  const { loc } = node;
  const [{ exportName, parameterNames }] = prefabFunctionNames(
    [{ name, parameters: luaParameterNames({ parameters }), startLine: loc.start.line, startColumn: loc.start.column }],
    [['LuaSignature']],
  );
  const args = parameterNames.map((name, i) =>
    parameters[i].type === 'VarargLiteral' ? `...${name}: unknown[]` : `${name}: unknown`,
  );
  return {
    parameters,
    exportName,
    parameterNames,
    signature: `type LuaSignature = (${args.join(', ')}) => ${returnsValue(node.body) ? 'unknown' : 'void'};`,
  };
}

/**
 * A scaffold for an SG, brain, behaviour or component function identified by name or source position. `unexecuted`
 * lists the regions of the file no replay ran (a snapshot's `declarations.unexecuted`); those inside the function are
 * marked as in the prefab scaffold.
 */
export function emitSourceScaffold(source, file, selector, unexecuted = []) {
  const parsed = parseLuaSource(source);
  const nodes = parsed.filter(node => node.type === 'FunctionDeclaration');
  const names = luaFunctionNames(
    source,
    parsed.find(node => node.type === 'Chunk'),
  );
  const location = /^@(\d+)(?::(\d+))?$/.exec(selector);
  const matches = nodes.filter(node => {
    if (!location) {
      return luaFunctionName(source, node, names) === selector;
    }
    const { line, column } = node.loc.start;
    return line === Number(location[1]) && (!location[2] || column + 1 === Number(location[2]));
  });
  if (matches.length !== 1) {
    const positions = matches.map(({ loc: { start } }) => `@${start.line}:${start.column + 1}`).join(', ');
    throw new Error(
      matches.length
        ? `Ambiguous callback ${file}#${selector}: use ${positions}`
        : `No callback ${file}#${selector}. Use its Lua name or @line:column.`,
    );
  }
  const [node] = matches;
  const { loc } = node;
  const name = location ? `callback_L${loc.start.line}C${loc.start.column + 1}` : selector.replace(/[^\w]/g, '_');
  const { parameters, exportName, parameterNames, signature } = sourceFunctionSignature(node, name);
  return emitFunctionScaffold(source, file, { ...node, parameters }, exportName, parameterNames, signature, {
    unexecuted: unexecuted.filter(region => region.file === file),
    jsDraft: true,
  });
}

function emitFunctionScaffold(source, file, node, exportName, parameterNames, signature, { unexecuted, jsDraft }) {
  const { parameters, loc } = node;
  const occupiedNames = new Set([exportName, ...parameterNames]);
  let todo = 'TODO';
  while (occupiedNames.has(todo)) {
    todo = '_' + todo;
  }
  const { header, statements, hasTodo } = scaffoldFunctionBody(source, node, {
    todo,
    returnType: 'ReturnType<LuaSignature>',
    unexecuted,
    jsDraft,
  });
  const helper = hasTodo ? todoHelper(todo, file) : '';
  const args = parameterNames.map((name, index) => (parameters[index].type === 'VarargLiteral' ? '...' + name : name));
  const unused = parameterNames.length ? `void [${parameterNames.join(', ')}];\n` : '';
  return `// Scaffold from ${file}:${loc.start.line}.${header.length ? '\n' + header.join('\n') : ''}
${signature}

${helper}
export const ${exportName}: LuaSignature = (${args.join(', ')}) => {
${unused}${statements}
};
`;
}

/** The placeholder every hole calls: it throws with the Lua location so unfilled code fails when it runs. */
export function todoHelper(todo, file) {
  return `function ${todo}<T>(line: number): T {\n  throw new Error(${JSON.stringify('Fill ' + file + ':')} + line);\n}\n`;
}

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

/**
 * The TS statements of a Lua function body with its Lua source and TODOs for unresolved code. Source function
 * scaffolds can include JS syntax drafts and preserve the boolean structure of conditions around the TODOs.
 * `header` notes the `unexecuted` regions. `moved` maps statements ported elsewhere to the note that replaces them.
 */
export function scaffoldFunctionBody(
  source,
  node,
  { todo, returnType, unexecuted = [], moved = new Map(), jsDraft = false },
) {
  const { body, loc } = node;
  let hasTodo = false;
  let hasUnits = false;
  // The Lua source of a hole, followed by the DST lengths it writes (see unit-hints.mjs) and the lua-api-map form of
  // the shared registrations it makes (see lua-api-types.mjs).
  const commented = luaNode => {
    const hints = unitHints(source, luaNode);
    hasUnits ||= hints.length > 0;
    return [luaComment(source, luaNode), ...hints, ...apiHints(luaNode)].join('\n');
  };
  const hole = (line, type = 'void') => {
    hasTodo = true;
    return `${todo}<${type}>(${line})`;
  };
  const draftNote = (expression, prefix = '', suffix = '') => {
    const draft = jsDraft && draftExpression(expression);
    return draft ? `// JS draft: ${prefix}${draft}${suffix}\n` : '';
  };
  const renderNilComparison = expression => {
    if (!jsDraft || expression.type !== 'BinaryExpression') {
      return undefined;
    }
    const { left, right } = expression;
    const operator = EQUALITY_OPERATORS.get(expression.operator);
    if (!operator || (left.type !== 'NilLiteral' && right.type !== 'NilLiteral')) {
      return undefined;
    }
    const operand = value => (value.type === 'NilLiteral' ? 'undefined' : hole(value.loc.start.line, 'unknown'));
    return `${operand(left)} ${operator} ${operand(right)}`;
  };
  const renderCondition = (condition, group = false) => {
    if (jsDraft) {
      if (condition.type === 'LogicalExpression') {
        const op = condition.operator === 'and' ? '&&' : '||';
        const expression = `${renderCondition(condition.left, true)} ${op}\n${renderCondition(condition.right, true)}`;
        return group ? `(\n${expression}\n)` : expression;
      }
      if (condition.type === 'UnaryExpression' && condition.operator === 'not') {
        return `!(\n${renderCondition(condition.argument)}\n)`;
      }
      if (condition.type === 'BooleanLiteral') {
        return String(condition.value);
      }
      if (condition.type === 'NilLiteral') {
        return 'false';
      }
    }
    const comparison = renderNilComparison(condition);
    return `${draftNote(condition)}${comparison ?? hole(condition.loc.start.line, 'boolean')}`;
  };

  const inside = unexecuted.filter(
    region => region.startLine >= loc.start.line && region.endLine <= loc.end.line && region.kind !== 'function',
  );
  const self = unexecuted.find(region => region.kind === 'function' && region.startLine === loc.start.line);
  const header = [
    ...(self ? [`// No recorded scenario runs this function: every line below comes from the Lua source alone.`] : []),
    ...inside.map(regionNote),
  ];
  const marked = (node, regionKind = 'branch') => {
    const region = inside.find(({ kind, startLine }) => kind === regionKind && startLine === node.loc.start.line);
    return region ? `${regionNote(region)}\n` : '';
  };
  const render = statements =>
    statements
      .map(statement => {
        if (moved.has(statement)) {
          return `// Lua ${lineLabel(statement)}: ${moved.get(statement)}`;
        }
        if (statement.type === 'IfStatement') {
          const branches = statement.clauses.map((clause, index) => {
            if (clause.type === 'ElseClause') {
              return `} else {\n${marked(clause)}${render(clause.body)}`;
            }
            const keyword = index === 0 ? 'if' : '} else if';
            const condition = clause.condition;
            return `${keyword} (\n${commented(condition)}\n${renderCondition(condition)}\n) {\n${marked(clause)}${render(clause.body)}`;
          });
          return `${branches.join('\n')}\n}`;
        }
        const iterator = jsDraft && pairsIterator(statement);
        if (iterator) {
          const used = new Set([todo, 'eval', 'arguments']);
          const names = statement.variables.map(variable => uniqueIdentifier(variable.name, used)).join(', ');
          const note = draftNote(iterator.arguments[0], `for (let [${names}] of Object.entries(`, ')) {');
          const entries = hole(iterator.loc.start.line, 'Iterable<[unknown, unknown]>');
          return `${commented(iterator)}\n${note}for (let [${names}] of ${entries}) {\n${marked(statement, 'loop')}void [${names}];\n${render(statement.body)}\n}`;
        }
        const comment = commented(statement);
        const line = statement.loc.start.line;
        if (jsDraft && statement.type === 'BreakStatement') {
          return `${comment}\nbreak;`;
        }
        if (statement.type === 'ReturnStatement') {
          const [value] = statement.arguments;
          if (!value) {
            return `${comment}\nreturn;`;
          }
          if (
            jsDraft &&
            statement.arguments.length === 1 &&
            (value.type === 'BooleanLiteral' || value.type === 'NilLiteral')
          ) {
            return `${comment}\nreturn ${draftExpression(value)};`;
          }
          const note = statement.arguments.length === 1 ? draftNote(value, 'return ', ';') : '';
          const comparison = statement.arguments.length === 1 ? renderNilComparison(value) : undefined;
          return `${comment}\n${note}return ${comparison ?? hole(line, returnType)};`;
        }
        let note = statement.type === 'CallStatement' ? draftNote(statement.expression, '', ';') : '';
        if (
          jsDraft &&
          statement.type === 'AssignmentStatement' &&
          statement.variables.length === 1 &&
          statement.init.length === 1
        ) {
          const target = draftReference(statement.variables[0]);
          if (target !== undefined) {
            note = draftNote(statement.init[0], `${target} = `, ';');
          }
        }
        return `${comment}\n${note}${hole(line)};`;
      })
      .join('\n');

  const statements = render(body);
  const fallthrough =
    returnsValue(body) && !alwaysReturns(body)
      ? `\n// Lua ${loc.end.line}: fill the fallthrough return.\nreturn ${hole(loc.end.line, returnType)};`
      : '';
  if (hasUnits) {
    header.push(`// Lengths and speeds marked "Units" are in DST units; convert them with ${UNIT_IMPORT}`);
  }
  return { header, statements: statements + fallthrough, hasTodo };
}

/** `12` or `12-15`: the Lua lines a node spans. */
export function lineLabel({ loc: { start, end } }) {
  return start.line === end.line ? `${start.line}` : `${start.line}-${end.line}`;
}
