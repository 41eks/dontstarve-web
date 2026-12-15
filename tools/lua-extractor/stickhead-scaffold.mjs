import {
  localFunctionNodes,
  luaFunctionName,
  luaFunctionNames,
  luaParameterNames,
  parseLuaSource,
  returnsValue,
} from './lua-source.mjs';
import { prefabFunctionNames, uniqueIdentifier } from './stickhead-signatures.mjs';
import { scaffoldState } from './state-analysis.mjs';
import { apiHints } from './lua-api-types.mjs';
import {
  draftLoop,
  markNonEntityLocals,
  markVectorLocals,
  renderDraftCondition,
  renderDraftStatement,
} from './scaffold-js-draft.mjs';
import { createStateDrafter } from './state-draft.mjs';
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
  { schema = 'stickheads', typeImports, unexecuted = [], stateHints, stateDrafts, luaRoot } = {},
) {
  const parsed = parseLuaSource(source);
  const nodes = localFunctionNodes(parsed);
  const chunk = parsed.find(node => node.type === 'Chunk');
  const topLevel = new Set(chunk.body);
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
  return emitFunctionScaffold(source, file, nodes[index], exportName, parameterNames, signature, {
    unexecuted,
    jsDraft: stateDrafts,
    stateHints: scaffoldState(source, file, chunk, { stateHints, stateDrafts, luaRoot }),
  });
}

/**
 * Lua sources `--scaffold <file>#<selector>` reads by name or position: stategraphs, brains, behaviours, components,
 * and EntityScript's own entityscript.lua / entityreplica.lua.
 */
const SOURCE_SCAFFOLD_FILE =
  /^(?:(?:stategraphs|brains|behaviours|components)\/(?:[\w-]+\/)*[\w-]+|stategraph|brain|behaviourtree|entityscript|entityreplica|physics|standardcomponents|componentutil|worldtiledefs|worldsettingsutil)\.lua$/;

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
 * The TS parameters of a Lua function. Only their types are unknown, so with `generic` each has a type parameter of its
 * own (`attacker: AttackerTypeUnknown`) that the port constrains or replaces in one place. A constructor cannot declare
 * any, and `self` is the component, so those stay `unknown`.
 */
export function parameterList(parameters, names, { generic = true } = {}) {
  const used = new Set(names);
  const types = [];
  const list = names.map((name, i) => {
    if (parameters[i].type === 'VarargLiteral') {
      return `...${name}: unknown[]`;
    }
    if (!generic || name === 'self') {
      return `${name}: unknown`;
    }
    const words = name.split('_').filter(Boolean);
    const type = uniqueIdentifier(
      `${words.map(word => word[0].toUpperCase() + word.slice(1)).join('') || 'Unused'}TypeUnknown`.replace(
        /^(?=\d)/,
        '_',
      ),
      used,
    );
    types.push(type);
    return `${name}: ${type}`;
  });
  return { typeParameters: types.length ? `<${types.join(', ')}>` : '', list };
}

/** The names a function's body starts with: Lua parameter → TS name. */
export function parameterScope(parameters, names) {
  return new Map(names.flatMap((name, i) => (parameters[i].type === 'Identifier' ? [[parameters[i].name, name]] : [])));
}

/**
 * The TS signature of an SG, brain, behaviour or component function: its Lua parameters as `unknown` or type parameters
 * (`generic`), with `self` first for a method, returning `unknown` when it returns a value and `void` otherwise.
 */
export function sourceFunctionSignature(node, name = 'LuaSignature', { generic = false } = {}) {
  const hasReceiver = node.identifier?.indexer === ':';
  const parameters = hasReceiver ? [{ type: 'Identifier', name: 'self' }, ...node.parameters] : node.parameters;
  const { loc } = node;
  const [{ exportName, parameterNames }] = prefabFunctionNames(
    [{ name, parameters: luaParameterNames({ parameters }), startLine: loc.start.line, startColumn: loc.start.column }],
    [['LuaSignature']],
  );
  const { typeParameters, list } = parameterList(parameters, parameterNames, { generic });
  return {
    parameters,
    exportName,
    parameterNames,
    signature: `type LuaSignature = ${typeParameters}(${list.join(', ')}) => ${returnsValue(node.body) ? 'unknown' : 'void'};`,
  };
}

/**
 * A scaffold for an SG, brain, behaviour or component function identified by name or source position. `unexecuted`
 * lists the regions of the file no replay ran (a snapshot's `declarations.unexecuted`); those inside the function are
 * marked as in the prefab scaffold. `extension(todo, hints)` may return hooks a file kind adds (state-scaffold.mjs for SG
 * files): `renderReturn(statement)` writes a return statement or returns undefined, `hasTodo` reports its holes and
 * `preamble()` the imports and types they need.
 */
export function emitSourceScaffold(source, file, selector, unexecuted = [], options = {}) {
  const { extension, stateHints, stateDrafts, luaRoot } =
    typeof options === 'function' ? { extension: options } : options;
  const parsed = parseLuaSource(source);
  const nodes = parsed.filter(node => node.type === 'FunctionDeclaration');
  const chunk = parsed.find(node => node.type === 'Chunk');
  const names = luaFunctionNames(source, chunk);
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
  const { parameters, exportName, parameterNames, signature } = sourceFunctionSignature(node, name, { generic: true });
  return emitFunctionScaffold(source, file, { ...node, parameters }, exportName, parameterNames, signature, {
    unexecuted: unexecuted.filter(region => region.file === file),
    jsDraft: true,
    stateHints: scaffoldState(source, file, chunk, { stateHints, stateDrafts, luaRoot }),
    extension,
  });
}

function emitFunctionScaffold(
  source,
  file,
  node,
  exportName,
  parameterNames,
  signature,
  { unexecuted, jsDraft, extension, stateHints },
) {
  const { parameters, loc } = node;
  const occupiedNames = new Set([exportName, ...parameterNames]);
  let todo = 'TODO';
  while (occupiedNames.has(todo)) {
    todo = '_' + todo;
  }
  const hooks = extension?.(todo, stateHints);
  const { header, statements, hasTodo } = scaffoldFunctionBody(source, node, {
    todo,
    returnType: 'ReturnType<LuaSignature>',
    unexecuted,
    jsDraft,
    stateHints,
    renderReturn: hooks?.renderReturn,
    scope: parameterScope(parameters, parameterNames),
  });
  const helper = hasTodo || hooks?.hasTodo ? todoHelper(todo, file) : '';
  const preamble = hooks?.preamble() ?? '';
  const args = parameterNames.map((name, index) => (parameters[index].type === 'VarargLiteral' ? '...' + name : name));
  const unused = parameterNames.length ? `void [${parameterNames.join(', ')}];\n` : '';
  return `// Scaffold from ${file}:${loc.start.line}.${header.length ? '\n' + header.join('\n') : ''}
${preamble}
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

/**
 * The TS statements of a Lua function body with its Lua source and TODOs for unresolved code. Source function
 * scaffolds can include JS syntax drafts and preserve the boolean structure of conditions around the TODOs.
 * `header` notes the `unexecuted` regions. `moved` maps statements ported elsewhere to the note that replaces them.
 * `prepared` maps whole-component constructor statements to their translation or draft note. With `jsDraft`, `self`
 * is how the drafts write the Lua `self` (see scaffold-js-syntax.mjs createJsDrafter): 'this' in a class body, null where it has none.
 * `scope` maps the Lua names the body starts with to TS names, which need no hole (see `hole`).
 * `renderReturn(statement)` may write a return statement itself (an SG builder's `return EventHandler(...)`).
 */
export function scaffoldFunctionBody(
  source,
  node,
  {
    todo,
    returnType,
    unexecuted = [],
    moved = new Map(),
    prepared,
    jsDraft = false,
    self = 'self',
    renderReturn,
    stateHints,
    scope = new Map(),
  },
) {
  const { body, loc } = node;
  const drafts = stateHints?.strict
    ? createStateDrafter(stateHints, node)
    : { renderDraftCondition, draftLoop, renderDraftStatement };
  if (jsDraft) {
    markNonEntityLocals(source, node);
    markVectorLocals(node);
  }
  let hasTodo = false;
  let hasUnits = false;
  // The Lua source of a hole, followed by the DST lengths it writes (see unit-hints.mjs) and the lua-api-map form of
  // the shared registrations it makes (see lua-api-types.mjs).
  const commented = luaNode => {
    const hints = unitHints(source, luaNode);
    hasUnits ||= hints.length > 0;
    return [luaComment(source, luaNode), ...hints, ...apiHints(luaNode), ...(stateHints?.hints(luaNode) ?? [])].join(
      '\n',
    );
  };
  // The Lua names the code at this point can use: parameters and loop variables. A Lua `local` is declared by its hole
  // only, so from there on it hides a name instead of adding one.
  let names = scope;
  const inBlock = (bindings, write) => {
    const outer = names;
    names = new Map([...outer, ...bindings]);
    const text = write();
    names = outer;
    return text;
  };
  const hide = statement => {
    const declared =
      statement.type === 'LocalStatement'
        ? statement.variables
        : statement.type === 'FunctionDeclaration' && statement.isLocal
          ? [statement.identifier]
          : [];
    declared.forEach(({ name }) => names.delete(name));
  };
  /** A numbered hole, or the name in scope when `node` is one. */
  const hole = (line, type = 'void', node = undefined) => {
    const known = node?.type === 'Identifier' ? names.get(node.name) : undefined;
    if (known !== undefined) {
      return known;
    }
    hasTodo = true;
    return `${todo}<${type}>(${line})`;
  };

  const inside = unexecuted.filter(
    region => region.startLine >= loc.start.line && region.endLine <= loc.end.line && region.kind !== 'function',
  );
  const unreached = unexecuted.find(region => region.kind === 'function' && region.startLine === loc.start.line);
  const header = [
    ...(unreached
      ? [`// No recorded scenario runs this function: every line below comes from the Lua source alone.`]
      : []),
    ...inside.map(regionNote),
  ];
  const marked = (node, regionKind = 'branch') => {
    const region = inside.find(({ kind, startLine }) => kind === regionKind && startLine === node.loc.start.line);
    return region ? `${regionNote(region)}\n` : '';
  };
  const render = (statements, bindings = [], after = () => '') =>
    inBlock(bindings, () => {
      const lines = statements.map(statement => {
        const text = renderStatement(statement);
        hide(statement);
        return text;
      });
      return [...lines, after()].filter(Boolean).join('\n');
    });
  const renderStatement = statement => {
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
        const comment = commented(condition);
        const test = jsDraft
          ? drafts.renderDraftCondition(condition, hole, self)
          : hole(condition.loc.start.line, 'boolean');
        return `${keyword} (\n${comment}\n${test}\n) {\n${marked(clause)}${render(clause.body)}`;
      });
      return `${branches.join('\n')}\n}`;
    }
    const written = statement.type === 'ReturnStatement' ? renderReturn?.(statement) : undefined;
    if (written !== undefined) {
      return written;
    }
    const loop = jsDraft
      ? drafts.draftLoop(
          statement,
          todo,
          hole,
          self,
          condition => `${commented(condition)}\n${drafts.renderDraftCondition(condition, hole, self)}`,
        )
      : undefined;
    if (loop) {
      const luaNames = statement.variables ?? (statement.variable ? [statement.variable] : []);
      // An `until` is written after the body it ends, whose locals it sees.
      const body = render(
        statement.body,
        luaNames.map(({ name }, index) => [name, loop.variables[index]]),
        typeof loop.closing === 'function' ? loop.closing : undefined,
      );
      return [
        ...(loop.header ? [commented(loop.header)] : []),
        loop.opening,
        `${marked(statement, 'loop')}${loop.unused ?? ''}`,
        body,
        typeof loop.closing === 'function' ? '' : loop.closing,
      ]
        .filter(Boolean)
        .join('\n');
    }
    const comment = commented(statement);
    const line = statement.loc.start.line;
    const initializer = prepared?.get(statement);
    if (initializer) {
      return `${comment}\n${initializer.code ?? `${initializer.draft}${hole(line)};`}`;
    }
    const draft = jsDraft ? drafts.renderDraftStatement(statement, hole, returnType, self) : undefined;
    if (draft !== undefined) {
      return `${comment}\n${draft}`;
    }
    if (statement.type === 'ReturnStatement') {
      return statement.arguments.length ? `${comment}\nreturn ${hole(line, returnType)};` : `${comment}\nreturn;`;
    }
    return `${comment}\n${hole(line)};`;
  };

  const statements = render(body);
  const fallthrough =
    returnsValue(body) && !alwaysReturns(body)
      ? `\n// Lua ${loc.end.line}: fill the fallthrough return.\nreturn ${hole(loc.end.line, returnType)};`
      : '';
  if (hasUnits || (stateHints?.strict && statements.includes('dstUnitsToWorld('))) {
    header.push(`// Lengths and speeds marked "Units" are in DST units; convert them with ${UNIT_IMPORT}`);
  }
  return { header, statements: statements + fallthrough, hasTodo };
}

/** `12` or `12-15`: the Lua lines a node spans. */
export function lineLabel({ loc: { start, end } }) {
  return start.line === end.line ? `${start.line}` : `${start.line}-${end.line}`;
}
