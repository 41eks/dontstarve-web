import { stringValue } from './lua-eval.mjs';
import { luaComponents } from './construction-check.mjs';
import { angleConstant, clockCall, globalExportsIn, mapQuery, worldStateRead } from './scaffold-js-api.mjs';
import { createdEntity } from './create-entity.mjs';
import { entityCall, knownArgument, persistsAssignment, pushCall } from './entity-calls.mjs';
import { listenCall } from './listen-calls.mjs';
import { constantValue, settingNotes } from './constant-values.mjs';
import {
  UNITS_MODULE,
  componentAssignment,
  componentCall,
  componentQuery,
  componentValue,
  componentField,
  componentLifecycle,
  dstNumber,
  motorCall,
  speedAssignment,
  stackRemoval,
  stackSplit,
} from './component-calls.mjs';
import { fieldCall, slotField } from './function-fields.mjs';
import { unreadField } from './field-ports.mjs';
import { publicCall } from './public-calls.mjs';
import { fileTypes } from '../lua-types/file-types.mjs';

import {
  aliasReturn,
  entityReturns,
  returnDeclarations,
  returnedBinding,
  tableReturn,
  unknownTypeName,
} from './return-types.mjs';
import { positionLocals, SPAWNED, createSpawnWriter, parentAssignment } from './spawn-prefab.mjs';
import {
  alwaysReturns,
  localFunctionNodes,
  luaFunctionName,
  luaFunctionNames,
  luaParameterNames,
  parseLuaSource,
  returnsValue,
} from './lua-source.mjs';
import { prefabFunctionNames, uniqueIdentifier } from './stickhead-signatures.mjs';
import { scaffoldState } from './state-analysis.mjs';
import {
  inferBinding,
  isInstance,
  isPrefabInstance,
  ownCall,
  provenBy,
  queryCall,
  componentAccess,
  declareComponents,
  declaresComponent,
  declareLists,
  entityChoice,
  entityRead,
  asInstance,
  typeImports,
  valueCode,
  valueKind,
  PREFAB_MODULES,
  portedComponents,
} from './scaffold-types.mjs';
import { OWNER } from './owner-entity.mjs';
import { bindLua, componentOf, groupOf, isLocalSelf, listenerOf, memberOf, variableOf } from './lua-bindings.mjs';
import { ENTITY_TYPE, isBoolean, isEntity, mayBeNil, nodeKind, nodeType, typeChunk } from './node-types.mjs';
import { apiHints } from './lua-api-types.mjs';
import { listInsert, listRemove } from './list-calls.mjs';
import { bindPrefabCallback, instanceMembers, prefabCallbacks, saveFlag } from './prefab-callbacks.mjs';
import { profileCallback } from './event-types.mjs';
import { typeComponents } from './prefab-types.mjs';
import { createLocalTypes } from './local-types.mjs';
import { componentModule, componentType } from './ts-components.mjs';
import {
  draftLoop,
  markNonEntityLocals,
  markVectorLocals,
  renderDraftCondition,
  renderDraftStatement,
} from './scaffold-js-draft.mjs';
import { graphMemory, graphOf, graphStatement } from './graph-calls.mjs';
import { isGlobal, jsName } from './scaffold-js-syntax.mjs';
import { createStateDrafter } from './state-draft.mjs';
import { UNIT_IMPORT, isSquaredDistance, returnsLength, squaredWorldLength, unitHints } from './unit-hints.mjs';

/** Whether a block ends by leaving the code after its `if`, as TS sees it. */
function alwaysLeaves(statements) {
  const last = statements.at(-1);
  return (
    ['ReturnStatement', 'BreakStatement'].includes(last?.type) ||
    (last?.type === 'IfStatement' &&
      last.clauses.at(-1).type === 'ElseClause' &&
      last.clauses.every(clause => alwaysLeaves(clause.body)))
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

/** luaComment with `...` for the statements of `functions`, which the scaffold writes as code. */
function outerComment(source, { loc, range }, functions) {
  let text = '';
  let at = range[0];
  for (const { body } of functions.filter(fn => fn.body.length)) {
    text += `${source.slice(at, body[0].range[0])}...`;
    at = body.at(-1).range[1];
  }
  text += source.slice(at, range[1]);
  return luaComment(text, { loc, range: [0, text.length] });
}

/**
 * The anonymous functions a statement assigns, returns or passes to the call it makes, with the field or local that
 * names them, if any. A function inside a table or an inner call stays in the Lua of the statement's hole.
 */
function inlineFunctions(statement) {
  const values =
    statement.type === 'CallStatement'
      ? [statement.expression]
      : statement.type === 'ReturnStatement'
        ? statement.arguments
        : (statement.init ?? []);
  return values.flatMap((value, index) => {
    if (value.type === 'FunctionDeclaration') {
      const target = statement.variables?.[index];
      return [{ fn: value, name: target?.identifier?.name ?? target?.name }];
    }
    return value.type === 'CallExpression'
      ? value.arguments.filter(argument => argument.type === 'FunctionDeclaration').map(fn => ({ fn }))
      : [];
  });
}

/** The statement with each inline function replaced by the name of its TS constant. */
function nameFunctions(statement, names) {
  const named = node =>
    names.has(node)
      ? {
          type: 'Identifier',
          name: names.get(node).name,
          isLocal: true,
          inlined: true,
          parameters: node.parameters.length,
          returns: names.get(node).returns,
          types: names.get(node).types,
          loc: node.loc,
          range: node.range,
        }
      : node;
  const value = node =>
    node.type === 'CallExpression' ? { ...node, arguments: node.arguments.map(named) } : named(node);
  switch (statement.type) {
    case 'CallStatement':
      return { ...statement, expression: value(statement.expression) };
    case 'ReturnStatement':
      return { ...statement, arguments: statement.arguments.map(value) };
    default:
      return { ...statement, init: statement.init.map(value) };
  }
}

/** How drafts write the Lua `self` (and a state scaffold's names) inside a function that has these parameters. */
function shadowSelf(self, parameters) {
  if (self === null || typeof self !== 'object') {
    return parameters.has('self') ? 'self' : self;
  }
  const keep = (map, nameOf) => map && new Map([...map].filter(([key]) => !parameters.has(nameOf(key))));
  return {
    ...self,
    self: shadowSelf(self.self ?? null, parameters),
    names: keep(self.names, key => key),
    members: keep(self.members, key => key.split('.')[0]),
  };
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
  { schema = 'stickheads', typeImports, signatures, unexecuted = [], stateHints, stateDrafts, luaRoot } = {},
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
  const scope = parameterScope(nodes[index].parameters, parameterNames);
  const data = nodes[index].parameters[1];
  const { instance, payload } = signatures ? profileCallback(signatures, exportName, nodes[index]) : {};
  typeChunk(chunk, file, source, luaRoot);
  const listeners = bindLua(chunk);
  const callbacks = instance ? prefabCallbacks(chunk, file, listeners, luaRoot) : new Map();
  if (instance) {
    const callback = callbacks.get(nodes[index]);
    if (
      callback &&
      (callback.slot === 'ListenForEvent' || payload?.kind === 'persist') &&
      (instance === 'PrefabInstance' || instance === callback.instance?.type)
    ) {
      const known = instance === callback.instance?.type;
      if (known) {
        typeComponents([callback]);
      }
      bindPrefabCallback(scope, nodes[index].parameters, {
        ...callback,
        instance: known ? callback.instance : { type: instance },
      });
    }
  }
  if (payload?.kind === 'event' && scope.has(data.name)) {
    scope.set(data.name, { name: parameterNames[1], ...payload });
  }
  // The profile's signature is the type of this function's own entity.
  const { instance: inferred } = callbacks.get(nodes[index]) ?? {};
  const members = inferred?.type === instance ? inferred?.members : instance && instanceMembers(instance);
  callbacks.set(nodes[index], { instance: members && { type: instance, members } });
  const signature = `import type { ${exportName} as LuaSignature } from './${schema}.schema';`;
  return emitFunctionScaffold(source, file, nodes[index], exportName, parameterNames, signature, {
    unexecuted,
    jsDraft: stateDrafts,
    stateHints: scaffoldState(source, file, chunk, { stateHints, stateDrafts, luaRoot, callbacks }),
    scope,
  });
}

/**
 * Lua sources `--scaffold <file>#<selector>` reads by name or position: stategraphs, brains, behaviours, components, widgets, screens,
 * and EntityScript's own entityscript.lua / entityreplica.lua.
 */
const SOURCE_SCAFFOLD_FILE =
  /^(?:(?:stategraphs|brains|behaviours|components|widgets|screens)\/(?:[\w-]+\/)*[\w-]+|stategraph|brain|behaviourtree|entityscript|entityreplica|physics|standardcomponents|prefabutil|componentutil|worldtiledefs|worldsettingsutil|crafting_sorting|craftingmenuprofile|recipes_filter|input|skinsutils|playerprofile|screens\/playerhud|screens\/redux\/lobbyscreen|actions|componentactions|characterutil)\.lua$/;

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
      'Expected --scaffold <SG, brain, behaviour, component, widget, screen, EntityScript or replay.sources file>.lua#<name or @line:column>',
    );
  }
  return { file, selector };
}

/**
 * The TS parameters of a Lua function. Only their types are unknown, so with `generic` each has a type parameter of its
 * own (`attacker: AttackerTypeUnknown`) that the port constrains or replaces in one place. Its uses in `body` constrain
 * it already when they make it an entity, and settle it as a `string`, `number` or `Vector3` (see scaffold-types.mjs).
 * `entityType` names the type of an entity, which is otherwise the methods called on it. A constructor cannot declare any, and `self` is the
 * component, so those stay `unknown`. `scope` maps the Lua names the body starts with to their bindings.
 */
export function parameterList(
  parameters,
  names,
  body,
  { generic = true, entityType, ported, prefabCallback, selfType = 'unknown' } = {},
) {
  const scope = parameterScope(parameters, names, generic ? body : undefined, { entityType, ported });
  if (prefabCallback) {
    bindPrefabCallback(scope, parameters, prefabCallback);
    const lua = parameters[0]?.name;
    const inst = declareLists(scope.get(lua), parameters[0], body);
    if (inst) {
      const isHolder = node => node.type === 'Identifier' && node.name === lua;
      scope.set(lua, declareComponents(inst, body, isHolder, ported));
    }
  }
  const used = new Set(names);
  const types = [];
  const list = names.map((name, i) => {
    if (parameters[i].type === 'VarargLiteral') {
      return `...${name}: unknown[]`;
    }
    if (!generic || (name === 'self' && !prefabCallback)) {
      return `${name}: ${name === 'self' ? selfType : 'unknown'}`;
    }
    const binding = scope.get(parameters[i].name) ?? {};
    const { kind, type: known } = binding;
    if (kind && (kind !== 'entity' || entityType)) {
      return `${name}: ${known}`;
    }
    const type = unknownTypeName(name, used);
    binding.typeName = type;
    types.push(known ? `${type} extends ${known}` : type);
    return `${name}: ${type}`;
  });
  return { typeParameters: types.length ? `<${types.join(', ')}>` : '', list, scope };
}

/** The type of each parameter in `list`: `unknown` for one with a type parameter of its own that takes anything. */
export function parameterTypes(typeParameters, list) {
  const open = new Set(typeParameters.slice(1, -1).split(', '));
  return list.map(text => {
    const type = text.slice(text.indexOf(': ') + 2);
    return open.has(type) ? 'unknown' : type;
  });
}

/** The names a function's body starts with: Lua parameter → binding, typed by its uses when `body` is given. */
function parameterScope(parameters, names, body, options) {
  return new Map(
    names.flatMap((name, i) => {
      const { type, name: lua } = parameters[i];
      return type === 'Identifier'
        ? [[lua, body && name !== 'self' ? inferBinding(parameters[i], name, body, options) : { name }]]
        : [];
    }),
  );
}

/**
 * The TS signature of an SG, brain, behaviour or component function: its Lua parameters as `unknown` or type parameters
 * (`generic`), with `self` first for a method, returning `returns` when it returns a value and `void` otherwise.
 */
export function sourceFunctionSignature(
  node,
  name = 'LuaSignature',
  { file, generic = false, returns = 'unknown' } = {},
) {
  const hasReceiver = node.identifier?.indexer === ':';
  const parameters = hasReceiver ? [{ type: 'Identifier', name: 'self' }, ...node.parameters] : node.parameters;
  const { loc } = node;
  const [{ exportName, parameterNames }] = prefabFunctionNames(
    [{ name, parameters: luaParameterNames({ parameters }), startLine: loc.start.line, startColumn: loc.start.column }],
    [['LuaSignature']],
  );
  const componentTypes = new Map();
  const { typeParameters, list, scope } = parameterList(parameters, parameterNames, node.body, {
    generic,
    entityType: OWNER.type,
    ported: file && portedComponents(file, componentTypes, new Set([exportName])),
  });
  return {
    scope,
    componentTypes,
    parameters,
    exportName,
    parameterNames,
    signature: `type LuaSignature = ${typeParameters}(${list.join(', ')}) => ${returnsValue(node.body) ? returns : 'void'};`,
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
  typeChunk(chunk, file, source, luaRoot);
  bindLua(chunk);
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
  const parameterTypes = new Set(
    node.parameters.map(parameter => unknownTypeName(parameter.name ?? 'args', new Set())),
  );
  const ownReturn = unknownTypeName(name, parameterTypes);
  const { parameters, exportName, parameterNames, signature, scope, componentTypes } = sourceFunctionSignature(
    node,
    name,
    {
      file,
      generic: true,
      returns: ownReturn,
    },
  );
  return emitFunctionScaffold(source, file, { ...node, parameters }, exportName, parameterNames, signature, {
    unexecuted: unexecuted.filter(region => region.file === file),
    jsDraft: true,
    stateHints: scaffoldState(source, file, chunk, { stateHints, stateDrafts, luaRoot }),
    extension,
    scope,
    signatureTypes: componentTypes,
    luaRoot,
    ownReturn,
  });
}

function emitFunctionScaffold(
  source,
  file,
  node,
  exportName,
  parameterNames,
  declaredSignature,
  { unexecuted, jsDraft, extension, stateHints, scope, signatureTypes = [], luaRoot, ownReturn },
) {
  const { parameters, loc } = node;
  const occupiedNames = new Set([exportName, ...parameterNames]);
  let todo = 'TODO';
  while (occupiedNames.has(todo)) {
    todo = '_' + todo;
  }
  const hooks = extension?.(todo, stateHints);
  const { header, statements, hasTodo, componentTypes } = scaffoldFunctionBody(source, node, {
    todo,
    file,
    taken: new Set([exportName]),
    returnType: 'ReturnType<LuaSignature>',
    takesReturns: ownReturn !== undefined,
    unexecuted,
    jsDraft,
    stateHints,
    renderReturn: hooks?.renderReturn,
    entityType: OWNER.type,
    scope,
    luaRoot,
  });
  // The entity that a function on its own returns is not followed.
  const returns = ownReturn && tableReturn(fileTypes(file, source, luaRoot).returns(node), ownReturn);
  const named = returns?.open ? returnDeclarations(new Map([[node, returns]]), [declaredSignature]) : '';
  const typed = returns
    ? declaredSignature.replace(`=> ${ownReturn};`, () => `=> ${returns.type};`)
    : declaredSignature;
  const signature = named ? `${named}\n${typed}` : typed;
  const helper = hasTodo || hooks?.hasTodo ? todoHelper(todo, file) : '';
  const preamble = hooks?.preamble() ?? '';
  const args = parameterNames.map((name, index) => (parameters[index].type === 'VarargLiteral' ? '...' + name : name));
  const unused = parameterNames.length ? `void [${parameterNames.join(', ')}];\n` : '';
  const imports = typeImports(
    `${preamble}\n${signature}\n${statements}`,
    file.startsWith('components/') ? './entityEvents' : '../../componets/src/entityEvents',
    [...PREFAB_MODULES, ...signatureTypes, ...componentTypes],
  );
  return `// Scaffold from ${file}:${loc.start.line}.${header.length ? '\n' + header.join('\n') : ''}
${imports ? `${imports}\n` : ''}${preamble}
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
 * `header` notes the `unexecuted` regions; with `regionsInPlace` it does not, and the statements of a function that never
 * ran start with the note, as a scaffold of a whole file has one header for all. `moved` maps statements ported elsewhere to the note that replaces them.
 * `prepared` maps whole-component constructor statements to their translation or draft note. With `jsDraft`, `self`
 * is how the drafts write the Lua `self` (see scaffold-js-syntax.mjs createJsDrafter): 'this' in a class body, null where it has none.
 * `scope` maps the Lua names the body starts with to their bindings (`{ name }` and what scaffold-types.mjs infers),
 * which need no hole (see `hole`). `methods` maps the methods of the class the body is in to their parameters' bindings.
 * `entityType` is that of parameterList; `luaRoot` is the Lua scripts folder, which names the class of a component.
 * `file` is the Lua file and `taken` the names its scaffold declares: holes for a component name its class, unless taken,
 * and `componentTypes` maps the classes they name to the modules to import them from. `constants` are the strings the
 * module declares (module-constants.mjs).
 * `callbackOf(fn)` gives what a prefab file knows of a callback (prefab-callbacks.mjs). `entityFunctions`, the
 * functions of a prefab file that make an entity, writes CreateEntity() and their calls as code (create-entity.mjs). `enclosing` is set for a function
 * written inside the body of another: the `omitted` locals of that one's drafts.
 * `returnOf(call, receiver)` gives the return type of a function of the scaffold that a call calls (return-types.mjs), and
 * `returned` the TS type the code gives each value this one returns that is not a literal, where it is an entity, else
 * undefined (entityReturns). `takesReturns` says that `returnType` comes from the type table, so it accepts each known one.
 * `ownSelf` is the TS name of an instance of the scaffolded class, whose own methods are `methods` and whose list fields are
 * `ownFields` (ownListFields).
 * `renderReturn(statement)` may write a return statement itself (an SG builder's `return EventHandler(...)`).
 */
const LITERALS = new Set(['NilLiteral', 'BooleanLiteral', 'NumericLiteral', 'StringLiteral']);

export function scaffoldFunctionBody(
  source,
  node,
  {
    todo,
    returnType,
    unexecuted = [],
    regionsInPlace = false,
    moved = new Map(),
    prepared,
    jsDraft = false,
    self = 'self',
    renderReturn,
    stateHints,
    scope = new Map(),
    methods = new Map(),
    ownFields = new Map(),
    ownSelf = 'this',
    entityType,
    constants = new Map(),
    luaRoot,
    file,
    taken: declaredNames = new Set(),
    callbackOf = () => undefined,
    functionNames = new Map(),
    entityFunctions,
    returnOf = () => undefined,
    takesReturns = false,
    callsFunctions = false,
    enclosing,
    ownComponent,
  },
) {
  const { body, loc, parameters } = node;
  // Whether the Lua `self` here is an instance of the scaffolded class, which returnOf knows as `this`.
  // A listener's `self` is an object that holds the name (see `captured`).
  const selfName = self?.self ?? self;
  const isOwn = selfName !== null && selfName === ownSelf;
  const receiver = isOwn ? 'this' : self;
  const componentTypes = new Map();
  const ported = entityType && portedComponents(file, componentTypes, declaredNames, ownComponent);
  for (const { name } of parameters.slice(1)) {
    const binding = scope.get(name);
    if (binding && !binding.isOwner) {
      binding.guest = true;
    }
  }
  const returned = [];
  /** The TS type the code gives a returned entity: of a local or of a call of a function of the scaffold. */
  const returnedEntity = value => {
    const result = value.type === 'CallExpression' ? returnOf(value, receiver) : undefined;
    const binding = result ? !result.open && result.binding : asInstance(conditionBinding(value));
    return binding?.kind === 'entity' ? binding.type?.replace(/ \| undefined$/, '') : undefined;
  };
  const drafts = stateHints?.strict
    ? createStateDrafter(stateHints, node, enclosing?.omitted, name => {
        const known = bindingOf(name);
        return known?.kind === 'entity' && known.optional === true && !proven.has(known);
      })
    : { renderDraftCondition, draftLoop, renderDraftStatement };
  // These follow the functions inside `node` too.
  if (jsDraft && !enclosing) {
    markNonEntityLocals(source, node);
    markVectorLocals(node, nodeKind);
  }
  let hasTodo = false;
  let hasUnits = false;
  // The Lua source of a hole, followed by the DST lengths it writes (see unit-hints.mjs) and the lua-api-map form of
  // the shared registrations it makes (see lua-api-types.mjs).
  const commented = (luaNode, functions = []) => {
    const hints = unitHints(source, luaNode);
    return [
      outerComment(source, luaNode, functions),
      ...hints,
      ...apiHints(luaNode),
      // The `// State:` lines say so too.
      ...(stateHints?.hints(luaNode, functions) ?? (jsDraft ? settingNotes(luaNode, luaRoot, source) : [])),
    ].join('\n');
  };
  // The Lua names the code at this point can use: parameters, loop variables and the locals written as code. Any other
  // Lua `local` is declared by its hole only, so from there on it hides a name instead of adding one.
  let names = scope;
  // The names declared by Lua `local` statements written as a `let`, with the TS name.
  const lets = new Map();
  // Every TS name declared so far in this block and around it: a `let` of the same name would hide it from the start of
  // the block, or declare it twice.
  let taken = new Set([
    todo,
    ...[...scope.values(), ...constants.values()].map(({ name, graph }) =>
      graph && name.startsWith(`${graph}.`) ? graph : name,
    ),
  ]);
  // The bindings TS has narrowed to a value here.
  let proven = new Set();
  // The components it has narrowed to undefined here, which stay so for TS after an AddComponent.
  let missing = new Set();
  const inBlock = (bindings, write) => {
    const outer = { names, proven, taken, missing };
    names = new Map([...names, ...bindings]);
    taken = new Set([...taken, ...bindings.map(([, { name }]) => name)]);
    proven = new Set(proven);
    missing = new Set(missing);
    const text = write();
    ({ names, proven, taken, missing } = outer);
    return text;
  };
  // A nested Lua listener may close over the registering entity. Its module-level
  // scaffold can still refer to that exact entity through the callback parameter.
  const sourceId = enclosing ? undefined : listenerOf(node)?.source;
  const first = parameters[0];
  const sender = scope.get(first?.name);
  const captured = reference =>
    sourceId !== undefined && variableOf(reference) === sourceId && names.get(first.name) === sender
      ? sender
      : undefined;
  if (sourceId !== undefined && sender) {
    self = { self, identifier: reference => captured(reference)?.name };
  }
  const visible = node =>
    node.type === 'Identifier'
      ? (captured(node) ?? names.get(node.name) ?? constants.get(variableOf(node)))
      : undefined;
  const bindingOf = node => {
    const binding = visible(node);
    return binding?.absent ? undefined : binding;
  };
  const read = binding => (binding.optional && !proven.has(binding) ? `${binding.name}!` : binding.name);
  const prove = (condition, truth) => {
    const absent = provenBy(condition, truth, bindingOf, false);
    provenBy(condition, truth, bindingOf).forEach(binding => proven.add(binding));
    // Resolve the guarded record paths in order, so each parent is known before its children.
    const member = side => (side.type === 'MemberExpression' ? side : undefined);
    for (const side of provenBy(condition, truth, member)) {
      const binding = conditionBinding(side);
      if (binding?.kind === 'record') {
        proven.add(binding);
      }
    }
    const componentBinding = side => (componentAccess(side) ? conditionBinding(side) : undefined);
    provenBy(condition, truth, componentBinding, false).forEach(({ name }) => missing.add(name));
    // Lua uses a name it knows to be nil only after assigning it, in a hole TS cannot see: the name needs a hole too.
    for (const [lua, binding] of names) {
      if (absent.includes(binding)) {
        names.set(lua, { absent: binding });
      }
    }
  };
  const hide = statement => {
    const declared =
      statement.type === 'LocalStatement'
        ? statement.variables
        : statement.type === 'FunctionDeclaration' && statement.isLocal
          ? [statement.identifier]
          : [];
    if (!lets.has(statement.variables?.[0])) {
      declared.forEach(({ name }) => names.delete(name));
    }
  };
  const constantOf = node => constantValue(node, jsDraft ? luaRoot : undefined, source);
  /** A number or string constant. A boolean one is a value only: TS narrows what a literal condition decides. */
  const scalarConstant = node => {
    // stategraph.ts has the length of a frame.
    if (file?.startsWith('stategraphs/') && isGlobal(node, 'FRAMES')) {
      componentTypes.set('FRAMES', './stategraph');
      return { name: 'FRAMES', kind: 'number', type: 'number' };
    }
    const found = constantOf(node);
    return found?.kind === 'number' || found?.kind === 'string' ? found : undefined;
  };
  // A guard narrows a record only through the same parent binding, even if a local shadows the name.
  const records = new WeakMap();
  let readsGlobalExport = false;
  /** An argument of a map query that is code: a literal, a coordinate or a number in scope. */
  const mapArgument = node => {
    if (['NumericLiteral', 'BooleanLiteral'].includes(node.type)) {
      return node.raw;
    }
    const binding = node.type === 'Identifier' ? bindingOf(node) : undefined;
    return (binding?.coordinate || binding?.kind === 'number') && !binding.optional ? read(binding) : undefined;
  };
  const mapVector = node => {
    const binding = node.type === 'Identifier' ? bindingOf(node) : undefined;
    return binding?.kind === 'vector' && !binding.optional ? read(binding) : undefined;
  };
  const conditionBinding = node => {
    if (node.type === 'CallExpression') {
      const query = mapQuery(node, mapArgument, mapVector);
      if (query) {
        readsGlobalExport = true;
        return { name: query.code, kind: query.type, type: query.type };
      }
      return entityRead(node, conditionBinding, read);
    }
    if (node.type === 'LogicalExpression') {
      return entityChoice(node, conditionBinding, read);
    }
    if (node.type === 'UnaryExpression' && node.operator === '#') {
      const list = conditionBinding(node.argument);
      return ['list', 'string'].includes(list?.kind)
        ? { name: `${read(list)}.length`, kind: 'number', type: 'number' }
        : undefined;
    }
    const constant = scalarConstant(node);
    if (constant) {
      return constant;
    }
    const state = worldStateRead(node);
    if (state) {
      readsGlobalExport ||= state.code !== undefined;
      return state.code && { name: state.code, kind: state.type, type: state.type };
    }
    if (node.type !== 'MemberExpression' || node.indexer !== '.') {
      return bindingOf(node);
    }
    const access = componentAccess(node);
    const entity = access && conditionBinding(access.holder);
    if (entity && declaresComponent(entity, access.component)) {
      return {
        name: `${read(entity)}.components.${access.component}`,
        component: access.component,
        holder: entity,
        optional: true,
      };
    }
    const own =
      isOwn && node.base.type === 'Identifier' && node.base.name === 'self' && !isLocalSelf(node.base)
        ? ownFields.get(node.identifier.name)
        : undefined;
    if (own) {
      return { name: `${selfName}.${node.identifier.name}`, ...own };
    }
    const base = conditionBinding(node.base);
    if (node.identifier.name === 'prefab' && isInstance(base)) {
      return { name: `${read(base)}.prefab`, kind: 'string' };
    }
    const memory = graphMemory(node, conditionBinding);
    if (memory) {
      return memory;
    }
    const graph = graphOf(node, conditionBinding);
    if (graph) {
      return { name: graph, type: 'StateGraphInstance' };
    }
    if (node.identifier.name === 'sg' && isInstance(base)) {
      return { name: `${read(base)}.sg`, type: 'PrefabInstance["sg"]', optional: true };
    }
    if (node.identifier.name === 'bufferedaction' && isPrefabInstance(base)) {
      return { name: `${read(base)}.bufferedaction`, type: 'BufferedAction | undefined', optional: true };
    }
    const field = base?.fields?.get(node.identifier.name) ?? slotField(base, node.identifier.name);
    if (field && (!base.optional || proven.has(base))) {
      const name = `${base.name}.${node.identifier.name}`;
      if (field.kind === 'record') {
        if (!records.has(base)) {
          records.set(base, new Map());
        }
        const children = records.get(base);
        if (!children.has(name)) {
          children.set(name, { name, ...field, slot: base.slot });
        }
        return children.get(name);
      }
      return field.saveFlag ? { name, ...field, slot: base.slot } : { name, ...field };
    }
    const member = componentField(node, entityContext);
    return member?.nullable ? undefined : member;
  };
  /**
   * `field = value` for a plain value field (an unported prefab's own field, or a save record's): nil, a literal of the
   * field's kind, or a value of its kind, where an optional value only goes to an optional field.
   */
  const plainFieldWrite = (field, value) => {
    if (value.type === 'NilLiteral') {
      return field.optional ? { code: `${field.name} = undefined;` } : undefined;
    }
    const literal =
      (field.kind === 'string' && value.type === 'StringLiteral' && stringValue(value) !== undefined
        ? JSON.stringify(stringValue(value))
        : undefined) ?? (field.kind === 'boolean' && value.type === 'BooleanLiteral' ? String(value.value) : undefined);
    if (literal) {
      return { code: `${field.name} = ${literal};` };
    }
    const known = bindingOf(value) ?? conditionBinding(value);
    if (known?.kind === field.kind && (!known.optional || field.optional)) {
      return { code: `${field.name} = ${read(known)};` };
    }
    if (field.kind === 'number' && !known) {
      // A probe in place of the hole: a value with a hole leaves the whole write to the statement's own hole.
      let missed = false;
      const probe = () => {
        missed = true;
        return '';
      };
      const result = valueCode(value, valueBinding, read, probe);
      return !missed && (result.literal || result.named) ? { code: `${field.name} = ${result.code};` } : undefined;
    }
    return undefined;
  };
  /** The binding of an operand: a name in scope, a read of a known entity, a list's length, `DEGREES` or `GetTime()`. */
  const valueBinding = node => {
    const global = angleConstant(node) ?? clockCall(node);
    if (global) {
      readsGlobalExport = true;
      return { name: global, kind: 'number', type: 'number' };
    }
    return ['CallExpression', 'UnaryExpression'].includes(node.type)
      ? conditionBinding(node)
      : (scalarConstant(node) ?? bindingOf(node) ?? conditionField(node));
  };
  /** A component's field as a value in scope, where the null that TS empties it with is Lua's nil. */
  const conditionField = node => {
    const member = componentField(node, entityContext);
    return member?.nullable ? { name: `${member.name} ?? undefined`, type: 'unknown', optional: true } : member;
  };
  /** The code of a component's field that TS empties with null, or undefined. */
  const nullableField = node => {
    const member = node.type === 'MemberExpression' ? componentField(node, entityContext) : undefined;
    return member?.nullable ? member.name : undefined;
  };
  /** A numbered hole, or the name in scope when `node` is one. */
  const hole = (line, type = 'void', node = undefined) => {
    const known = node && conditionBinding(node);
    if (known) {
      return known.name;
    }
    hasTodo = true;
    return `${todo}<${type}>(${line})`;
  };
  /** A number as code (see numberCode); `within` is the comparison it is in, whose DST lengths keep their holes. */
  hole.number = (node, within = node) => {
    if (unitHints(source, within).length) {
      return { code: hole(node.loc.start.line, 'number'), open: true };
    }
    const field = node.type === 'MemberExpression' && conditionBinding(node);
    return field?.kind === 'number' && !field.optional
      ? { code: field.name, named: true }
      : valueCode(node, valueBinding, read, hole);
  };
  /** What a squared distance is compared with, in world units: a calculation of the Lua's literals and constants. */
  hole.limit = (node, distance) => {
    const isSquared = isSquaredDistance(distance) || drafts.unitOf?.(distance) === 'world²';
    const code =
      isSquared && node.value !== 0
        ? squaredWorldLength(node, side => dstNumber(side, entityContext.lengthOf))
        : undefined;
    if (code !== undefined) {
      componentTypes.set('dstUnitsToWorld', UNITS_MODULE);
    }
    return code;
  };
  hole.nullable = nullableField;
  hole.constant = scalarConstant;
  hole.kind = node => conditionBinding(node)?.kind;
  hole.literals = node => conditionBinding(node)?.literals;
  /** The type of the hole for `x.components.sanity`, when no known type of `x` declares it: `Sanity | undefined`. */
  hole.component = node => {
    const access = componentAccess(node);
    const found = access && !conditionBinding(node) && componentType(access.component);
    if (!found || declaredNames.has(found.className)) {
      return undefined;
    }
    componentTypes.set(found.className, componentModule(found.path, file));
    // The class the scaffold of the component itself declares has no type parameters.
    const isOwn = file === `components/${access.component}.lua`;
    const args = found.typeArguments.length && !isOwn ? `<${found.typeArguments.join(', ')}>` : '';
    return `${found.className}${args} | undefined`;
  };
  /** The type of the hole for a value that the type table knows to be an entity, without its nil. */
  hole.entity = node => (isEntity(node) ? OWNER.type : undefined);
  /** A call of a function that the prefab gives its entity (fieldCall). */
  const ownFieldCall = node =>
    fieldCall(node, {
      bindingOf: conditionBinding,
      read,
      hole,
      argument: (arg, type) => knownArgument(arg, type, entityContext),
    });
  /** One that gives only true, false or nil, as the condition it is. */
  const ownFieldQuery = node => {
    const found = ownFieldCall(node);
    return /^boolean( \| undefined)?$/.test(found?.returns) ? found.code : undefined;
  };
  hole.query = node =>
    queryCall(node, conditionBinding, read) ?? componentQuery(node, entityContext) ?? ownFieldQuery(node);
  hole.test = node => {
    const binding = conditionBinding(node);
    if (binding?.isMemory) {
      return undefined;
    }
    // Lua's "" and 0 are true, so a string or number is tested for nil.
    return ['entity', 'event', 'persist', 'record', 'boolean'].includes(binding?.kind)
      ? binding.name
      : binding?.kind || binding?.component || binding?.type
        ? `${binding.name} !== undefined`
        : nullableField(node)
          ? `${nullableField(node)} !== null`
          : hole.query(node);
  };
  hole.assuming = (condition, truth, write) =>
    inBlock([], () => {
      prove(condition, truth);
      return write();
    });

  /** The parameter that gives the function that makes an entity its world, or undefined. */
  const ownWorld = () => {
    if (enclosing) {
      const outer = tsNames().has('world') ? undefined : enclosing.ownWorld();
      if (outer) {
        return outer;
      }
    }
    return entityFunctions?.world(node);
  };
  const entityContext = {
    bindingOf: conditionBinding,
    read,
    hole,
    isMissing: name => missing.has(name),
    constantOf,
    lengthOf: node => constantValue(node, jsDraft ? luaRoot : undefined, source, true),
    world: ownWorld,
    entityWorld: () => entityWorld(),
    /** The components the Lua gives the entity: a port declares them on its instance. */
    addedComponents: luaComponents(source, luaRoot),
  };
  /** The world of an entity in scope that has one, for a function that makes another. */
  const entityWorld = () => {
    const known = [...names.values()].find(
      binding => !binding.absent && isInstance(binding) && !binding.optional && !binding.unbound,
    );
    return known && `${read(known)}.worldServices`;
  };
  const tsNames = () => new Set([...taken, ...[...names.values()].map(binding => (binding.absent ?? binding).name)]);
  const spawns = createSpawnWriter(node, {
    bindingOf: conditionBinding,
    read,
    hole,
    entities: () => [...names.values()].filter(binding => !binding.absent),
    luaRoot,
  });

  const inside = unexecuted.filter(
    region => region.startLine >= loc.start.line && region.endLine <= loc.end.line && region.kind !== 'function',
  );
  const unreached = unexecuted.find(region => region.kind === 'function' && region.startLine === loc.start.line);
  const unreachedNote = `${UNREACHED}: every line below comes from the Lua source alone.`;
  const regionNotes = [...(unreached ? [unreachedNote] : []), ...inside.map(regionNote)];
  const header = regionsInPlace ? [] : regionNotes;
  const marked = (node, regionKind = 'branch') => {
    const region = inside.find(({ kind, startLine }) => kind === regionKind && startLine === node.loc.start.line);
    return region ? `${regionNote(region)}\n` : '';
  };
  const render = (statements, bindings = [], after = () => '', condition = undefined) =>
    inBlock(bindings, () => {
      if (condition) {
        prove(condition, true);
      }
      const lines = statements.map((statement, index) => {
        const text = renderStatement(statement, statements.slice(index + 1));
        proveAfter(statement);
        hide(statement);
        return text;
      });
      // TS reports a `let` that only the holes after it read.
      for (const [index, statement] of statements.entries()) {
        const declared = (statement.variables ?? []).map(variable => lets.get(variable)).filter(Boolean);
        if (!declared.length) {
          continue;
        }
        const code = lines
          .slice(index + 1)
          .join('\n')
          .replace(/^\s*\/\/.*$/gm, '')
          // The `x:` of `let { x: x2 } =` is a field.
          .replace(/^\s*let \{.*\} = /gm, pattern => pattern.replace(/[xyz]: /g, ''))
          // A string and a property may have the same name.
          .replace(/"(?:[^"\\\n]|\\.)*"|'\w+'/g, '""')
          .replace(/(?<!\.)\.\w+/g, '');
        const unread = declared.filter(name => {
          const escaped = name.replaceAll('$', '\\$');
          const read = code.replace(new RegExp(`^\\s*(?:(?:let )?${escaped} = |void \\[${escaped}\\];)`, 'gm'), '');
          // A function, a loop or a block inside this one may have a variable of the same name, which then hides this one.
          const isHidden = new RegExp(
            `[(,]\\s*${escaped}: |for \\(let [^=;]*(?<![\\w$])${escaped}(?![\\w$])[^=;]* of |let \\{[^}]*(?<![\\w$])${escaped}(?![\\w$])`,
          ).test(read);
          return isHidden || !read.split(/[^\w$]+/).includes(name);
        });
        if (unread.length) {
          lines[index] += `\nvoid [${unread.join(', ')}];`;
        }
        // A JS `while` condition after the block does not see them.
        declared.forEach(name => names.delete(name));
      }
      return [...lines, after()].filter(Boolean).join('\n');
    });
  // After `if x == nil then return end`, x has a value.
  const proveAfter = statement => {
    for (const { condition, body: branch } of statement.type === 'IfStatement' ? statement.clauses : []) {
      if (!condition || !alwaysLeaves(branch)) {
        return;
      }
      prove(condition, false);
    }
  };
  /** The functions that locals of this body hold: variable → `{ name, parameters }`. */
  const localFunctions = new Map();
  /** The return types of localFunctions; a function without a result has none. */
  const localReturns = new Map();
  /** The TS name of the function an argument is, unless an event does not give it all of its parameters. */
  const functionName = (node, accepted = 2) => {
    if (node.inlined) {
      return node.parameters > accepted ? undefined : node.name;
    }
    const field = node.type === 'MemberExpression' ? conditionBinding(node) : undefined;
    if (field?.isFunction) {
      return field.parameters > accepted ? undefined : read(field);
    }
    const id = variableOf(node) ?? memberOf(node);
    const found = id === undefined ? undefined : (localFunctions.get(id) ?? functionNames.get(id));
    return found?.parameters <= accepted ? found.name : undefined;
  };
  /** functionName of a listener. One whose first parameter may be nil does not take the entity that a listener gets. */
  const listenerName = (node, accepted) => {
    const field = node.type === 'MemberExpression' ? conditionBinding(node) : undefined;
    return / \| undefined$/.test(field?.signature?.types[0]) ? undefined : functionName(node, accepted);
  };
  /**
   * A call statement of a function of the file as code, with a hole for each argument that is not known. `never` fits
   * a parameter whose type is open in the function's own signature.
   */
  const localCall = call => {
    const id = call.type === 'CallExpression' ? (variableOf(call.base) ?? memberOf(call.base)) : undefined;
    const found = id === undefined ? undefined : (localFunctions.get(id) ?? functionNames.get(id));
    const { arguments: args = [] } = call;
    if (!found?.types || found.takesWorld || args.length > found.types.length || found.types.length === 0) {
      return found?.types?.length === 0 && !args.length ? { code: `${found.name}();` } : undefined;
    }
    if (args.some(({ type }) => ['VarargLiteral', 'FunctionDeclaration'].includes(type))) {
      return undefined;
    }
    let open = false;
    const written = found.types.map((type, index) => {
      const arg = args[index] ?? { type: 'NilLiteral', loc: call.loc };
      const binding = bindingOf(arg);
      const known =
        type === 'Inst'
          ? binding?.type === 'Inst' && !binding.optional
            ? binding.name
            : undefined
          : knownArgument(arg, type === 'unknown' ? undefined : type, entityContext);
      open ||= known === undefined;
      return known ?? hole(arg.loc.start.line, /TypeUnknown\b/.test(type) ? 'never' : type);
    });
    return { code: `${found.name}(${written.join(', ')});`, open };
  };
  /** The TS name of a function that a component calls as `callback` (componentMember), when its parameters and result fit. */
  const callbackName = (node, { parameters, types: passed, returns, strict }) => {
    const name = functionName(node, parameters);
    const own = node.inlined
      ? node.types
      : (localFunctions.get(variableOf(node)) ?? functionNames.get(variableOf(node) ?? memberOf(node)))?.types;
    const isOptional = type => / \| undefined$/.test(type);
    // Even a LuaFn takes no function that expects nil where the component has a value, but one of the very type passed that
    // other calls leave out (lua-types declaredParameter) takes that value too.
    const fits = (type, index) =>
      type === 'unknown' ||
      type === passed[index] ||
      type === `${passed[index]} | undefined` ||
      (!strict && (!isOptional(type) || isOptional(passed[index]) || passed[index] === 'unknown'));
    if (!own?.every(fits)) {
      return undefined;
    }
    if (name === undefined || returns.some(type => ['void', 'unknown', 'any'].includes(type))) {
      return name;
    }
    const call = { type: 'CallExpression', base: node, arguments: [], loc: node.loc, range: node.range };
    const result = node.inlined ? node.returns : (localReturns.get(variableOf(node)) ?? returnOf(call, receiver));
    const types = result && !result.open ? result.type.split(' | ') : [undefined];
    return types.every(type => returns.includes(type)) ? name : undefined;
  };
  /** Whether a call written as code reads the world of an entity, and whether an entity is made without one. */
  let needsWorld = false;
  let madeBare = false;
  /** The services of the `world` parameter that the code uses. */
  const services = new Set();
  /** A call that adds or removes a component, with its imports. */
  const lifecycleCall = call => {
    const found = componentLifecycle(call, entityContext, file, declaredNames);
    found?.imports.forEach(([name, module]) => componentTypes.set(name, module));
    needsWorld ||= !!found?.needsWorld;
    found?.services?.forEach(service => services.add(service));
    return found;
  };
  /** A call or field whose code and TS type are known (conditionBinding), or a boolean query (queryCall), as a binding. */
  const knownRead = value => {
    if (value.type !== 'CallExpression' && value.type !== 'MemberExpression') {
      return undefined;
    }
    const known = asInstance(conditionBinding(value));
    if (known) {
      return known.isMemory ? undefined : known;
    }
    const own = ownFieldCall(value);
    if (own) {
      const isOptional = / \| undefined$/.test(own.returns);
      return own.returns === 'boolean' || own.returns === 'boolean | undefined'
        ? { name: own.code, kind: 'boolean', type: own.returns, optional: isOptional }
        : undefined;
    }
    const query = hole.query(value);
    if (query) {
      return { name: query, kind: 'boolean', type: 'boolean' };
    }
    const returned = componentValue(value, entityContext);
    return returned && { name: returned.code, kind: returned.kind, type: returned.type, optional: returned.optional };
  };
  /** Whether a value is true or false and never nil, so that it is also what a condition makes of it. */
  const isTruth = value => {
    if (value.type === 'LogicalExpression') {
      return isTruth(value.left) && isTruth(value.right);
    }
    if (value.type === 'UnaryExpression' && value.operator === 'not') {
      return true;
    }
    if (value.type === 'BinaryExpression') {
      return ['==', '~=', '<', '<=', '>', '>='].includes(value.operator);
    }
    if (value.type === 'BooleanLiteral') {
      return true;
    }
    const known = value.type === 'Identifier' ? bindingOf(value) : knownRead(value);
    return known ? known.kind === 'boolean' && !known.optional : isBoolean(value) && !mayBeNil(value);
  };
  /** `local isplant = inst:HasTag("plant") and not diseased`: written as a condition is, with a hole for each unknown part. */
  const truthLocal = statement => {
    const [target] = statement.variables ?? [];
    const [value] = statement.init ?? [];
    if (
      statement.type !== 'LocalStatement' ||
      statement.variables.length !== 1 ||
      statement.init.length !== 1 ||
      value.type === 'BooleanLiteral' ||
      taken.has(target.name) ||
      jsName(target.name) !== target.name ||
      !isTruth(value)
    ) {
      return undefined;
    }
    const code = drafts.renderDraftCondition(value, hole, self);
    if (
      new RegExp(`(?<![\\w$.])${target.name.replaceAll('$', '\\$')}(?![\\w$])`).test(code.replace(/^\/\/.*$/gm, ''))
    ) {
      return undefined;
    }
    taken.add(target.name);
    lets.set(target, target.name);
    names.set(target.name, { name: target.name, kind: 'boolean', type: 'boolean' });
    return {
      code: code.includes('\n') ? `let ${target.name} = (\n${code}\n);` : `let ${target.name} = ${code};`,
      open: code.includes(`${todo}<`),
      draftsParts: true,
    };
  };
  /** The literal a local starts with, as code. A nil, or no value at all, is an empty string. */
  const literalCode = value => {
    if (!value || value.type === 'NilLiteral') {
      return '';
    }
    const text = value.type === 'StringLiteral' ? stringValue(value) : undefined;
    return value.type === 'BooleanLiteral'
      ? String(value.value)
      : value.type === 'NumericLiteral' && Number.isFinite(value.value)
        ? String(value.value)
        : text === undefined
          ? undefined
          : JSON.stringify(text);
  };
  const LITERAL_KINDS = { BooleanLiteral: 'boolean', NumericLiteral: 'number', StringLiteral: 'string' };
  /** `x` of `y ~= nil and x or nil` and of `y and x`, which is nil without it. */
  const guardedValue = value => {
    if (value.type !== 'LogicalExpression') {
      return value;
    }
    if (value.operator === 'or') {
      return value.right.type === 'NilLiteral' ? guardedValue(value.left) : value;
    }
    return guardedValue(value.right);
  };
  /** The locals whose name in TS is another, as an outer block has theirs. */
  const renamed = new Map();
  let namesRenamed = false;
  /**
   * The declaration of a local that knownStatement has no code for, so that the code after it can name it whatever its
   * value is: a literal, or a hole of the type that its value or its uses tell, `unknown` without one. Several names
   * take a tuple. A length has no kind here, as only the port knows its unit.
   */
  const declaredLocal = (statement, rest) => {
    const { variables, init } = statement;
    if (variables.every(({ name }) => name === '_')) {
      return undefined;
    }
    // `inst` again in `local inst = inst`, or a name that an outer block has, which TS would read before it is declared.
    const inUse = new Set(taken);
    init.forEach(value => value.type === 'Identifier' && inUse.add(bindingOf(value)?.name ?? jsName(value.name)));
    const written = variables.map(({ name }) => (name === '_' ? undefined : uniqueIdentifier(jsName(name), inUse)));
    const copied = variables.length === 1 && init[0]?.type === 'Identifier' ? bindingOf(init[0]) : undefined;
    const isLength = unitHints(source, statement).length > 0;
    const bindings = variables.map((variable, index) => {
      const name = written[index];
      const value = init[index];
      if (copied) {
        return { ...copied, name, optional: copied.optional && !proven.has(copied) };
      }
      const component = value && variables.length === 1 ? hole.component(guardedValue(value)) : undefined;
      if (component) {
        return { name, type: component, optional: true };
      }
      const atoms = nodeType(variable)?.atoms.filter(atom => atom !== 'nil');
      const isItemEntity = atoms?.length === 1 && atoms[0] === 'ItemEntity';
      const found = inferBinding(variable, variable.name, rest, {
        entityType: isItemEntity ? 'ItemEntity' : 'PrefabInstance',
        ported,
      });
      const kind = LITERAL_KINDS[value?.type];
      const binding =
        kind && !found.type
          ? { ...found, kind, type: kind }
          : found.kind === 'number' && kind
            ? { ...found, kind }
            : found;
      const isNil = value ? value.type === 'NilLiteral' : init.at(-1)?.type !== 'CallExpression';
      // Only a value that is never false may be tested for nil alone, which a binding with a type is.
      const last = init.at(-1);
      const typed = binding.type
        ? undefined
        : (localType(variable, value ?? (isNil ? undefined : last), rest, value ? 0 : index - init.length + 1) ??
          (init.length === 1 &&
          last.type === 'CallExpression' &&
          (methodName(last) === 'Get' || namesPoint(variables)) &&
          variables.length > 1
            ? { type: 'number', imports: [] }
            : undefined));
      if (typed) {
        typed.imports.forEach(([imported, module]) => componentTypes.set(imported, module));
        const optional = isNil || / \| undefined$/.test(typed.type);
        const type = isNil && !/ \| undefined$/.test(typed.type) ? `${typed.type} | undefined` : typed.type;
        return /\b(?:boolean|false|true)\b/.test(typed.type.replace(/\{.*\}|<.*>/g, ''))
          ? { ...binding, name, declared: type }
          : { ...binding, name, kind: typed.kind, type, optional };
      }
      return isNil && binding.type && !binding.optional
        ? { ...binding, name, optional: true, type: `${binding.type} | undefined` }
        : { ...binding, name };
    });
    const types = bindings.map(
      ({ type, declared }) => type ?? declared ?? (copied ? `typeof ${copied.name}` : 'unknown'),
    );
    const line = statement.loc.start.line;
    const literals = variables.map((_, index) => literalCode(init[index]));
    const isLiteral = !literals.includes(undefined) && !isLength && init.at(-1)?.type !== 'CallExpression';
    let code;
    if (copied) {
      code = `let ${written[0]} = ${copied.name};`;
    } else if (isLiteral) {
      code = bindings
        .map(({ name }, index) => name && `let ${name}: ${types[index]}${literals[index] && ` = ${literals[index]}`};`)
        .filter(Boolean)
        .join('\n');
    } else if (variables.length === 1) {
      code = `let ${written[0]} = ${hole(line, types[0])};`;
    } else {
      code = `let [${written.map(name => name ?? '').join(', ')}] = ${hole(line, `[${types.join(', ')}]`)};`;
    }
    bindings.forEach((binding, index) => {
      if (binding.name) {
        taken.add(binding.name);
        lets.set(variables[index], binding.name);
        names.set(variables[index].name, {
          ...(isLength ? { name: binding.name } : binding),
          declared: types[index],
        });
        if (binding.name !== jsName(variables[index].name)) {
          renamed.set(variableOf(variables[index]), binding.name);
        }
      }
    });
    if (renamed.size && !namesRenamed) {
      // The drafts name it as the code does.
      namesRenamed = true;
      const outer = self !== null && typeof self === 'object' ? self : { self };
      self = {
        ...outer,
        identifier: reference => outer.identifier?.(reference) ?? renamed.get(variableOf(reference)),
      };
    }
    return {
      code,
      open: !isLiteral && !copied,
      renames: variables.map(({ name }, index) => [jsName(name), written[index]]),
    };
  };
  const localType = createLocalTypes(file, declaredNames, constantOf);
  /** An assignment to a local of declaredLocal, which TS has to see to know what the local may hold after it. */
  const assignedLocal = statement => {
    const [target] = statement.variables;
    const [value] = statement.init;
    const seen = statement.variables.length === 1 && target.type === 'Identifier' ? visible(target) : undefined;
    const binding = seen?.absent ?? seen;
    if (!binding?.declared || statement.init.length !== 1) {
      return undefined;
    }
    const isNil = value.type === 'NilLiteral';
    const literal = isNil ? 'undefined' : LITERAL_KINDS[value.type] === binding.kind ? literalCode(value) : undefined;
    const isOpen = literal === undefined || (isNil && !binding.optional && binding.declared !== 'unknown');
    names.set(target.name, binding);
    proven.delete(binding);
    return {
      code: `${binding.name} = ${isOpen ? hole(value.loc.start.line, binding.declared) : literal};`,
      open: isOpen,
    };
  };
  /**
   * A statement whose form is known, with holes for its unknown operands only: a known read (knownRead) in a new local or
   * returned, a number or vector assigned to a name or to a new local, a known value returned and a call of the class's own method. Undefined for any other, and for one with DST
   * lengths, which the port converts, other than a speed of locomotor.
   */
  const knownStatement = (statement, rest) => {
    const speed = speedAssignment(statement, entityContext) ?? motorCall(statement, entityContext);
    if (speed) {
      speed.imports.forEach(([name, module]) => componentTypes.set(name, module));
      return { code: speed.code, converted: true };
    }
    if (unitHints(source, statement).length) {
      return truthLocal(statement);
    }
    const graphCode =
      graphStatement(statement, entityContext, functionName) ??
      persistsAssignment(statement, entityContext) ??
      (statement.type === 'CallStatement' ? pushCall(statement.expression, entityContext) : undefined);
    if (graphCode) {
      return graphCode;
    }
    if (statement.type === 'CallStatement') {
      const entityCode =
        parentAssignment(statement.expression, entityContext) ??
        entityCall(statement.expression, entityContext) ??
        listenCall(statement.expression, entityContext, listenerName) ??
        componentCall(statement.expression, entityContext, callbackName) ??
        stackRemoval(statement.expression, entityContext, callbackName) ??
        listInsert(statement.expression, entityContext);
      if (entityCode) {
        return entityCode;
      }
      const removed = listRemove(statement.expression, entityContext, false);
      if (removed) {
        return { ...removed, code: `${removed.code};` };
      }
      const lifecycle = lifecycleCall(statement.expression);
      if (lifecycle) {
        return { ...lifecycle, code: lifecycle.statement ?? `${lifecycle.code};` };
      }
      const called = publicCall(statement.expression, entityContext, file, declaredNames);
      if (called) {
        componentTypes.set(called.name, called.module);
        needsWorld ||= called.needsWorld;
        return called;
      }
      const placed = spawns.place(statement);
      if (placed) {
        return placed;
      }
      const own = ownFieldCall(statement.expression);
      if (own) {
        return { code: `${own.code};`, open: own.open };
      }
      const local = callsFunctions ? localCall(statement.expression) : undefined;
      if (local) {
        return local;
      }
      const call = isOwn ? ownCall(statement.expression, selfName, methods, bindingOf, read, hole) : undefined;
      return call && { ...call, code: `${call.code};` };
    }
    if (statement.type === 'ReturnStatement' && statement.arguments.length === 1 && returnType !== 'never') {
      const [value] = statement.arguments;
      const made = takesReturns ? entityFunctions?.call(value, tsNames(), entityContext) : undefined;
      if (made) {
        return { code: `return ${made.code};` };
      }
      const binding = bindingOf(value);
      if (binding && (binding.kind || binding.typeName || takesReturns)) {
        return { code: `return ${binding.name};` };
      }
      const removed = takesReturns && returnType !== 'void' ? listRemove(value, entityContext, true) : undefined;
      if (removed) {
        return { ...removed, code: `return ${removed.code} as ${returnType};` };
      }
      const known = takesReturns ? knownRead(value) : undefined;
      // The uses of a field may tell that it can be nil where the type table gives the function no nil: the port says.
      if (known && !(known.optional && ['boolean', 'number', 'string'].includes(returnType))) {
        return { code: `return ${known.name};` };
      }
      const kind = valueKind(value, valueBinding);
      if ((kind !== 'number' && kind !== 'vector') || returnsLength(node, value)) {
        return undefined;
      }
      const result = valueCode(value, valueBinding, read, hole, kind);
      return result.named || result.literal ? { ...result, code: `return ${result.code};` } : undefined;
    }
    if (statement.type === 'LocalStatement') {
      const isFree = name => !taken.has(name) && jsName(name) === name;
      const position = positionLocals(statement, { bindingOf: conditionBinding, read, hole, isFree });
      if (position) {
        position.names.forEach((binding, index) => {
          taken.add(binding.name);
          lets.set(statement.variables[index], binding.name);
          names.set(binding.name, binding);
        });
        return { code: position.code };
      }
    }
    if (statement.variables?.length !== 1 || statement.init?.length !== 1) {
      return undefined;
    }
    const [target] = statement.variables;
    const [value] = statement.init;
    const field =
      statement.type === 'AssignmentStatement' && target.type === 'MemberExpression'
        ? conditionBinding(target)
        : undefined;
    const saved = saveFlag(field, value, bindingOf, read);
    if (saved) {
      return { code: saved };
    }
    if (field?.isFunction) {
      const assigned = value.type === 'NilLiteral' ? 'undefined' : functionName(value, field.parameters);
      const note = field.isSlot || assigned === 'undefined' ? undefined : unreadField(target.identifier.name, luaRoot);
      return assigned && { code: `${field.name} = ${assigned};`, note };
    }
    const plain = field?.writable ? plainFieldWrite(field, value) : undefined;
    if (plain) {
      return plain;
    }
    if (field?.isOwner && !field.hasSetter && bindingOf(value)?.isOwner) {
      return { code: `${field.name} = ${bindingOf(value).name};` };
    }
    const isEmpty = value.type === 'TableConstructorExpression' && !value.fields.length;
    if (field?.kind === 'list' && (isEmpty || value.type === 'NilLiteral')) {
      const code = `${field.name} = ${isEmpty ? '[]' : 'undefined'};`;
      // A write that runs a property setter is a draft, or a hole alone with the stricter state drafts.
      return field.hasSetter
        ? { code: `${hole(statement.loc.start.line)};`, note: stateHints?.strict ? undefined : `// JS draft: ${code}` }
        : { code };
    }
    const component =
      statement.type === 'AssignmentStatement'
        ? componentAssignment(target, value, entityContext, callbackName)
        : undefined;
    if (component) {
      return component;
    }
    const isSpawned =
      target.type === 'Identifier'
        ? (visible(target)?.absent ?? visible(target))?.type === SPAWNED.type
        : conditionBinding(target)?.type === SPAWNED.type;
    if (statement.type === 'AssignmentStatement' && isSpawned) {
      const spawned = value.type === 'NilLiteral' ? { code: 'undefined' } : spawns.write(statement, target, value);
      if (!spawned?.code) {
        return undefined;
      }
      if (target.type === 'MemberExpression') {
        return { ...spawned, code: `${conditionBinding(target).name} = ${spawned.code};` };
      }
      const local = visible(target);
      const binding = local.absent ?? local;
      names.set(target.name, binding);
      proven.delete(binding);
      return { ...spawned, code: `${binding.name} = ${spawned.code};` };
    }
    const split =
      statement.type === 'AssignmentStatement' && target.type === 'Identifier'
        ? stackSplit(value, entityContext, callbackName)
        : undefined;
    // `inst = inst.components.stackable:Get()`: the name goes on with the split item, of the same prefab.
    const reused = split && visible(target);
    if (reused && !reused.absent && !reused.optional && ['PrefabInstance', split.binding.type].includes(reused.type)) {
      return { code: `${reused.name} = ${split.code};`, open: split.open };
    }
    const opaque = [
      'NilLiteral',
      'StringLiteral',
      'BooleanLiteral',
      'TableConstructorExpression',
      'FunctionDeclaration',
    ].includes(value.type);
    // `pos - other` without a known kind is of the type of the name it is calculated from.
    const isArithmetic =
      ['BinaryExpression', 'UnaryExpression'].includes(value.type) && nodeKind(value) === 'arithmetic';
    const line = value.loc.start.line;
    if (statement.type === 'LocalStatement') {
      const { name } = target;
      const isList = value.type === 'TableConstructorExpression' && nodeKind(target) === 'list';
      if ((opaque && !isList) || taken.has(name) || jsName(name) !== name) {
        return undefined;
      }
      const add = (known, written) => {
        taken.add(name);
        lets.set(target, name);
        names.set(name, known);
        return { ...written, code: `let ${name} = ${written.code};` };
      };
      const instanceOf = variable => callbackOf(variable)?.instance;
      const created =
        entityFunctions &&
        (createdEntity(node, target, value, instanceOf, hole, () => ownWorld() ?? entityWorld()) ??
          entityFunctions.local(target, value, instanceOf, tsNames(), entityContext));
      if (created) {
        madeBare ||= !!created.bare;
        const made = add({ ...created.binding, name }, { code: created.code });
        return created.bind ? { ...made, code: `${made.code}\n${created.bind(name)}` } : made;
      }
      const spawned = spawns.write(statement, target, value);
      if (spawned) {
        return spawned.statement ? { code: spawned.statement } : add({ ...SPAWNED, name }, spawned);
      }
      const split = stackSplit(value, entityContext, callbackName);
      if (split) {
        return add({ ...split.binding, name }, split);
      }
      const lifecycle = lifecycleCall(value);
      if (lifecycle?.binding) {
        return { ...add({ ...lifecycle.binding, name }, lifecycle) };
      }
      const result = returnOf(value, receiver);
      if (result && !result.open) {
        const held = returnedBinding(result, target, callbackOf(target)?.instance);
        return add({ ...held, name }, { open: true, code: hole(line, held.type) });
      }
      const known = knownRead(value);
      if (known) {
        return add({ ...known, name }, { code: known.name });
      }
      const truth = truthLocal(statement);
      if (truth) {
        return truth;
      }
      const binding = inferBinding(target, name, rest, { entityType, ported });
      const { kind } = binding;
      const removed = listRemove(value, entityContext, true);
      if (removed) {
        // What the code after it does with the element says its type.
        const cast = binding.type ? ` as ${binding.type}` : '';
        return add(binding, { ...removed, code: removed.code + cast });
      }
      if (kind === 'list') {
        return isEmpty
          ? { ...add({ ...binding, optional: false }, {}), code: `let ${name}: unknown[] = [];` }
          : add(binding, { open: true, code: hole(line, binding.type) });
      }
      if (kind === 'number' || kind === 'vector') {
        const written = valueCode(value, valueBinding, read, hole, kind);
        // Arithmetic is never nil, whatever the code after it tests.
        return written.hole && value.type !== 'BinaryExpression'
          ? add(binding, { open: true, code: hole(line, binding.type) })
          : add({ ...binding, optional: false }, written);
      }
      if (result) {
        return add({ ...returnedBinding(result, target), name }, { open: true, code: hole(line, result.type) });
      }
      const typed = isArithmetic ? [...names.values()].find(isTypedLike(value)) : undefined;
      return typed
        ? add({ name, group: typed.group, typeName: typed.typeName }, { open: true, code: hole(line, typed.typeName) })
        : undefined;
    }
    const seen = visible(target);
    const binding = seen?.absent ?? seen;
    const held = binding?.type ?? binding?.typeName;
    const removed = held ? listRemove(value, entityContext, true) : undefined;
    if (removed) {
      names.set(target.name, binding);
      if (binding.optional) {
        proven.delete(binding);
      }
      return { ...removed, code: `${binding.name} = ${removed.code} as ${held};` };
    }
    if (binding?.kind === 'list' && (isEmpty || !opaque)) {
      names.set(target.name, binding);
      proven.add(binding);
      return isEmpty
        ? { code: `${binding.name} = [];` }
        : { open: true, code: `${binding.name} = ${hole(line, 'unknown[]')};` };
    }
    const isValue = binding?.kind === 'number' || binding?.kind === 'vector';
    if (!binding || opaque || !(isValue || (isArithmetic && isTypedLike(value)(binding)))) {
      return undefined;
    }
    const written = isValue
      ? valueCode(value, valueBinding, read, hole, binding.kind)
      : { open: true, code: hole(line, binding.typeName) };
    names.set(target.name, binding);
    proven.add(binding);
    return { ...written, code: `${binding.name} = ${written.code};` };
  };
  /** Whether a binding without a kind has a type parameter and holds the same kind of value as `value`. */
  const isTypedLike = value => known => !known.kind && known.typeName !== undefined && known.group === groupOf(value);
  /** `// combat: the component in components/combat.lua, the only class with GetAttacked.` */
  const componentNote = variable => {
    const found = jsDraft && variable.type === 'Identifier' ? componentOf(variable, luaRoot) : undefined;
    return found && variable.name !== 'self'
      ? `// ${variable.name}: the component in ${found.file}, the only class with ${found.method}.`
      : '';
  };
  /**
   * A Lua function inside this body as an arrow constant with its own statements. It closes over the names known here,
   * but runs later: what the code before it proved non-nil is tested again.
   */
  const renderFunction = (fn, luaName) => {
    const { start } = fn.loc;
    const used = new Set([...taken, ...[...names.values()].map(binding => (binding.absent ?? binding).name)]);
    const name = uniqueIdentifier(luaName ?? `callback_L${start.line}C${start.column + 1}`, used);
    taken.add(name);
    const own = new Set([todo]);
    const parameterNames = luaParameterNames(fn).map(lua => uniqueIdentifier(lua === '...' ? 'args' : lua, own));
    const {
      typeParameters,
      list,
      scope: inner,
    } = parameterList(fn.parameters, parameterNames, fn.body, {
      entityType,
      ported,
      prefabCallback: callbackOf(fn),
    });
    const ownReturn = unknownTypeName(
      name,
      new Set(parameterNames.map(parameter => unknownTypeName(parameter, new Set()))),
    );
    const result = scaffoldFunctionBody(source, fn, {
      todo,
      returnType: ownReturn,
      takesReturns: true,
      returnOf,
      unexecuted,
      moved,
      jsDraft,
      self: shadowSelf(self, new Set(luaParameterNames(fn))),
      stateHints,
      // The function runs after the fn that creates an entity has returned.
      scope: new Map([
        ...[...names]
          .filter(([, binding]) => !binding.absent)
          .map(([lua, binding]) => [lua, binding.unbound ? { ...binding, unbound: false } : binding]),
        ...inner,
      ]),
      methods,
      ownFields,
      ownSelf: luaParameterNames(fn).includes('self') ? undefined : ownSelf,
      entityType,
      luaRoot,
      file,
      constants,
      taken: declaredNames,
      callbackOf,
      functionNames: new Map([...functionNames, ...localFunctions]),
      entityFunctions,
      enclosing: { omitted: drafts.omitted, ownWorld },
      ownComponent,
    });
    if (entityFunctions?.takesWorld(fn)) {
      list.unshift('world: PrefabWorld');
    }
    hasTodo ||= result.hasTodo;
    needsWorld ||= result.needsWorld;
    madeBare ||= result.madeBare;
    result.services.forEach(service => services.add(service));
    hasUnits ||= result.header.some(note => note.includes(UNIT_IMPORT));
    result.componentTypes.forEach((module, className) => componentTypes.set(className, module));
    const notes = result.header.filter(note => note.startsWith(UNREACHED));
    const unused = parameterNames.length ? [`void [${parameterNames.join(', ')}];`] : [];
    const [entity] = entityReturns(new Map([[ownReturn, result.returned]]), entityType, [ownReturn]);
    const returns = aliasReturn(
      fn,
      tableReturn(fileTypes(file, source, luaRoot).returns(fn), ownReturn, entityType && entity),
      call => (call.base.type === 'Identifier' && localReturns.get(variableOf(call.base))) || returnOf(call, receiver),
    );
    const code = [...notes, ...unused, result.statements]
      .filter(Boolean)
      .join('\n')
      .replaceAll(`<${ownReturn}>(`, () => `<${returns.type}>(`);
    const declaration = returnsValue(fn.body) && returns.open ? `type ${ownReturn} = ${returns.definition};\n` : '';
    return {
      name,
      returns: returnsValue(fn.body) ? returns : undefined,
      types: parameterTypes(typeParameters, list),
      code: `${declaration}const ${name} = ${typeParameters}(${list.join(', ')}): ${returnsValue(fn.body) ? returns.type : 'void'} => {\n${code}\n};\nvoid [${name}];`,
    };
  };
  const renderStatement = (luaStatement, rest) => {
    let statement = luaStatement;
    if (moved.has(statement)) {
      return `// Lua ${lineLabel(statement)}: ${moved.get(statement)}`;
    }
    const taken = spawns.takenBy(statement);
    if (taken) {
      return `${luaComment(source, statement)}\n// Ported: the ${taken.part} takes (Lua ${taken.line}).`;
    }
    if (spawns.placedBy(statement) !== undefined) {
      return `${luaComment(source, statement)}\n// Ported: the position SpawnPrefab takes (Lua ${spawns.placedBy(statement)}).`;
    }
    if (statement.type === 'IfStatement') {
      const branch = (clause, index) => {
        if (clause.type === 'ElseClause') {
          return `} else {\n${marked(clause)}${render(clause.body)}`;
        }
        const keyword = index === 0 ? 'if' : '} else if';
        const condition = clause.condition;
        const comment = commented(condition);
        const test = jsDraft
          ? drafts.renderDraftCondition(condition, hole, self)
          : hole(condition.loc.start.line, 'boolean');
        return `${keyword} (\n${comment}\n${test}\n) {\n${marked(clause)}${render(clause.body, [], undefined, condition)}`;
      };
      // Each branch runs only when the conditions before it are false.
      const branches = inBlock([], () =>
        statement.clauses.map((clause, index) => {
          const text = branch(clause, index);
          if (clause.condition) {
            prove(clause.condition, false);
          }
          return text;
        }),
      );
      return `${branches.join('\n')}\n}`;
    }
    const written = statement.type === 'ReturnStatement' ? renderReturn?.(statement) : undefined;
    const [value] = statement.type === 'ReturnStatement' ? statement.arguments : [];
    if (value && !LITERALS.has(value.type)) {
      returned.push(written === undefined ? returnedEntity(value) : undefined);
    }
    if (written !== undefined) {
      return written;
    }
    const luaNames = statement.variables ?? (statement.variable ? [statement.variable] : []);
    const isLoop = statement.type === 'ForGenericStatement';
    // The counter of an `ipairs` is a number, whatever it is passed to.
    const counts = isLoop && statement.iterators[0].base?.name === 'ipairs';
    // An element the type table declares as one entity type, such as FindEntities' PrefabInstance, is not the prefab's.
    const declaredEntity = variable => {
      const atoms = nodeType(variable)?.atoms;
      return atoms?.length === 1 && atoms[0] !== 'EntityScript' && ENTITY_TYPE.test(atoms[0]) ? atoms[0] : undefined;
    };
    const elements = luaNames.map((variable, index) =>
      isLoop && !(counts && index === 0)
        ? inferBinding(variable, variable.name, statement.body, {
            entityType: declaredEntity(variable) ?? entityType,
            ported,
          })
        : { kind: 'number', type: 'number' },
    );
    const loop = jsDraft
      ? drafts.draftLoop(
          statement,
          todo,
          hole,
          self,
          condition => `${commented(condition)}\n${drafts.renderDraftCondition(condition, hole, self)}`,
          elements.map(({ type }) => type),
        )
      : undefined;
    if (loop) {
      // An `until` is written after the body it ends, whose locals it sees.
      const body = render(
        statement.body,
        luaNames.map(({ name }, index) => [name, { ...elements[index], name: loop.variables[index] }]),
        typeof loop.closing === 'function' ? loop.closing : undefined,
        statement.type === 'WhileStatement' ? statement.condition : undefined,
      );
      return [
        ...(loop.header ? [commented(loop.header)] : []),
        loop.opening,
        `${marked(statement, 'loop')}${loop.unused ?? ''}`,
        ...luaNames.map(componentNote),
        body,
        typeof loop.closing === 'function' ? '' : loop.closing,
      ]
        .filter(Boolean)
        .join('\n');
    }
    const line = statement.loc.start.line;
    const initializer = prepared?.get(statement);
    if (initializer?.code) {
      return `${commented(statement)}\n${initializer.code}`;
    }
    if (jsDraft && statement.type === 'FunctionDeclaration' && statement.isLocal) {
      return `${commented(statement, [statement])}\n${renderFunction(statement, statement.identifier.name).code}`;
    }
    const inline = jsDraft ? inlineFunctions(statement) : [];
    const made = new Set();
    let comment = commented(
      statement,
      inline.map(({ fn }) => fn),
    );
    if (inline.length) {
      const constants = new Map(inline.map(({ fn, name }) => [fn, renderFunction(fn, name)]));
      comment += `\n${[...constants.values()].map(({ code }) => code).join('\n')}`;
      constants.forEach(({ name }) => made.add(name));
      if (statement.type === 'LocalStatement') {
        statement.init.forEach((fn, index) => {
          const variable = statement.variables[index] && variableOf(statement.variables[index]);
          if (constants.has(fn) && variable !== undefined) {
            localFunctions.set(variable, {
              name: constants.get(fn).name,
              parameters: fn.parameters.length,
              types: constants.get(fn).types,
            });
            localReturns.set(variable, constants.get(fn).returns);
          }
        });
      }
      if (statement.type === 'LocalStatement' && statement.init.every(value => constants.has(value))) {
        return comment;
      }
      statement = nameFunctions(statement, constants);
    }
    const known = !jsDraft
      ? undefined
      : (knownStatement(statement, rest) ??
        (initializer
          ? undefined
          : statement.type === 'LocalStatement'
            ? declaredLocal(statement, rest)
            : statement.type === 'AssignmentStatement'
              ? assignedLocal(statement)
              : undefined));
    if (known) {
      // The draft also records which locals it could not follow.
      const silent = Object.assign(() => '', hole, { number: () => ({ code: '' }) });
      const draft = drafts.renderDraftStatement(statement, silent, returnType, self) ?? '';
      drafts.declare?.(statement);
      const notes = known.open ? draft.split('\n').filter(text => text.startsWith('// ')) : [];
      // A constant that the code uses needs no `void`.
      const used =
        statement === luaStatement
          ? comment
          : comment.replace(/^void \[([\w$]+)\];\n?/gm, (text, name) =>
              made.has(name) && known.code.includes(name) ? '' : text,
            );
      const shown = known.converted ? used.replace(/^\/\/ Units: .*\n?/gm, '') : used;
      // The draft of the whole statement says what those of its parts do.
      const declares = /^(\/\/ JS draft: (?:let|const) )([\w$]+)/;
      const renames = new Map(known.renames);
      const shownNotes = notes.map(text =>
        text.replace(declares, (_, start, name) => start + (renames.get(name) ?? name)),
      );
      const isDrafted = known.draftsParts && notes.some(text => text.startsWith('// JS draft: '));
      const code = isDrafted ? known.code.replace(/^\/\/ JS draft: .*\n/gm, '') : known.code;
      return [shown.trimEnd(), ...shownNotes, ...(known.note ? [known.note] : []), code].join('\n');
    }
    if (initializer) {
      return `${comment}\n${initializer.draft}${hole(line)};`;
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

  const statements = [...parameters.map(componentNote), render(body)].filter(Boolean).join('\n');
  const fallsThrough = returnsValue(body) && !alwaysReturns(body);
  const fallthrough = fallsThrough
    ? `\n// Lua ${loc.end.line}: fill the fallthrough return.\nreturn ${hole(loc.end.line, returnType)};`
    : '';
  if (
    hasUnits ||
    /^\s*\/\/ Units: /m.test(statements) ||
    (stateHints?.strict && statements.includes('dstUnitsToWorld('))
  ) {
    header.push(`// Lengths and speeds marked "Units" are in DST units; convert them with ${UNIT_IMPORT}`);
  }
  if (/^[^/\n]*\.AnimState\.AnimDone\(\)/m.test(statements)) {
    header.push('// AnimDone() is false until the prefab binds a logical clock with inst.AnimState.BindPlayback.');
  }
  if (statements.includes('.entityParent = ')) {
    header.push(
      '// entityParent ties the lifetime and the save of a child to its parent. It does not move the child with it: attach',
      "// the child's display as packages/prefab/docs/lua-api-map.md says for entity:SetParent.",
    );
  }
  if (readsGlobalExport || statements.includes('SpawnPrefab(')) {
    globalExportsIn(statements).forEach(([name, path]) => componentTypes.set(name, componentModule(path, file)));
  }
  return {
    header,
    statements: `${regionsInPlace && unreached ? `${unreachedNote}\n` : ''}${statements}${fallthrough}`,
    hasTodo,
    componentTypes,
    returned,
    needsWorld,
    madeBare,
    services,
  };
}

const UNREACHED = '// No recorded scenario runs this function';

/** Whether names are the coordinates of one point: `px, py, pz`, `x, _, z`. */
const namesPoint = variables => {
  const names = variables.map(({ name }) => name);
  const [prefix] = names.filter(name => name !== '_').map(name => name.slice(0, -1));
  return names.every((name, index) => name === '_' || name === prefix + 'xyz'[index]);
};

const methodName = call =>
  call?.type === 'CallExpression' && call.base.indexer === ':' ? call.base.identifier.name : undefined;

/** `12` or `12-15`: the Lua lines a node spans. */
export function lineLabel({ loc: { start, end } }) {
  return start.line === end.line ? `${start.line}` : `${start.line}-${end.line}`;
}
