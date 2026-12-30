import { luaParameterNames, luaText, localFunctionNodes, parseLuaSource, returnsValue } from './lua-source.mjs';
import { createEntityFunctions } from './create-entity.mjs';
import { declareFunctionFields, declareListFields, declareValueFields, plainReturn } from './function-fields.mjs';
import { prefabCallbacks } from './prefab-callbacks.mjs';
import { prefabTypes as instanceTypes, nameUnions, typeComponents } from './prefab-types.mjs';
import { constantDeclarations, moduleConstants } from './module-constants.mjs';
import { PREFAB_MODULES, portedComponents, typeImports } from './scaffold-types.mjs';
import {
  aliasReturns,
  calledFunctions,
  entityReturns,
  parameterTypeNames,
  returnDeclarations,
  tableReturn,
  unknownTypeName,
} from './return-types.mjs';
import { fileTypes } from '../lua-types/file-types.mjs';
import { scaffoldState } from './state-analysis.mjs';
import { bindLua, memberOf, variableOf } from './lua-bindings.mjs';
import { typeChunk } from './node-types.mjs';
import {
  lineLabel,
  luaComment,
  parameterList,
  parameterTypes,
  scaffoldFunctionBody,
  todoHelper,
} from './stickhead-scaffold.mjs';
import { prefabFunctionNames } from './stickhead-signatures.mjs';

/** Prefab sources `--scaffold <file>` turns into one module scaffold without a recorded profile. */
const PREFAB_FILE = /^prefabs\/(?:[\w-]+\/)*[\w-]+\.lua$/;

export function isPrefabScaffold(value) {
  return PREFAB_FILE.test(value);
}

/** The type of an entity in a port of a prefab file. */
const ENTITY_TYPE = 'PrefabInstance';

/** `function(...)`, `cond and function(...) end` or `cond and function(...) end or nil`, with the guard. */
function guardedFunction(node) {
  if (node?.type === 'FunctionDeclaration') {
    return { fn: node };
  }
  if (node?.type === 'LogicalExpression' && node.operator === 'and' && node.right.type === 'FunctionDeclaration') {
    return { fn: node.right, guard: node.left };
  }
  if (node?.type === 'LogicalExpression' && node.operator === 'or' && node.right.type === 'NilLiteral') {
    const guarded = guardedFunction(node.left);
    return guarded?.guard ? guarded : undefined;
  }
  return undefined;
}

/** `f`, or `t_M` for a table member `t.M` / `t:M` (`local fns = {}` holds functions past the upvalue limit). */
function targetName(node) {
  if (node?.type === 'Identifier') {
    return { name: node.name, lua: node.name };
  }
  if (node?.type === 'MemberExpression' && node.base.type === 'Identifier') {
    const lua = `${node.base.name}${node.indexer}${node.identifier.name}`;
    return { name: `${node.base.name}_${node.identifier.name}`, lua, method: node.indexer === ':' };
  }
  return undefined;
}

/**
 * The module-level functions of a prefab file: `function f`, `function t.M` / `t:M`, and `f = function`, `local f =
 * function` or `t.M = function` (guarded or not), each with the statement that defines it.
 */
function topLevelFunctions(chunk) {
  const found = [];
  for (const statement of chunk.body) {
    if (statement.type === 'FunctionDeclaration' && !statement.isLocal) {
      const target = targetName(statement.identifier);
      if (target) {
        found.push({ ...target, statement, fn: statement });
      }
    } else if (
      (statement.type === 'AssignmentStatement' || statement.type === 'LocalStatement') &&
      statement.variables.length === 1 &&
      statement.init.length === 1
    ) {
      const target = targetName(statement.variables[0]);
      const guarded = guardedFunction(statement.init[0]);
      if (target && guarded) {
        found.push({ ...target, statement, fn: guarded.fn, guard: guarded.guard });
      }
    }
  }
  return found;
}

/**
 * A TS scaffold of a whole Lua prefab file, from the Lua source alone (no recorded profile): every `local function` at
 * any depth, and every module-level function (`function f`, `f = function`, `fns.M = function`, guarded ones too)
 * becomes a module function with its Lua name, as the prefab rules ask for callbacks. A function declared inside another
 * leaves a note where it was: it closes over the enclosing function's locals (a factory's `name` or `data`), which the
 * port passes as parameters or keeps as a closure where the Lua does. Bodies are numbered holes under their Lua source,
 * parameters are `unknown`, and every other top-level statement (assets, `prefabs` lists, requires, constants and the
 * final `return Prefab(...)`) is listed as Lua to port by hand.
 *
 * `graph` makes it the scaffold of an SG file instead (graph-file.mjs), whose functions take the graph's entity.
 */
export function emitPrefabScaffold(
  source,
  file,
  { stateHints, stateDrafts, luaRoot, unexecuted } = {},
  graph = undefined,
) {
  const nodes = parseLuaSource(source);
  const chunk = nodes.find(node => node.type === 'Chunk');
  typeChunk(chunk, file, source, luaRoot);
  const listeners = bindLua(chunk);
  const callbacks = prefabCallbacks(chunk, file, listeners, luaRoot);
  nameUnions(file, callbacks);
  declareFunctionFields(
    chunk,
    callbacks,
    fn => {
      const { parameterNames } = prefabFunctionNames([
        {
          name: 'field',
          parameters: luaParameterNames(fn),
          startLine: fn.loc.start.line,
          startColumn: fn.loc.start.column,
        },
      ])[0];
      const { scope } = parameterList(fn.parameters, parameterNames, fn.body, {
        entityType: ENTITY_TYPE,
        prefabCallback: callbacks.get(fn),
      });
      return fn.parameters.map((parameter, index) => {
        const { kind, type } = scope.get(parameter.name) ?? {};
        return { name: parameterNames[index], type: kind && type };
      });
    },
    fn => plainReturn(tableReturn(fileTypes(file, source, luaRoot).returns(fn), 'Open')),
  );
  const hints = scaffoldState(source, file, chunk, { stateHints, stateDrafts, luaRoot, callbacks });
  declareListFields(chunk, callbacks);
  declareValueFields(chunk, callbacks);
  graph?.entities(chunk, callbacks);
  let todo = 'TODO';
  while (new RegExp(`\\b${todo}\\b`).test(source)) {
    todo = '_' + todo;
  }
  let hasTodo = false;
  const header = new Set();

  const topLevel = new Set(chunk.body);
  // A function inside a callback of a graph stays where it is.
  const local = localFunctionNodes(nodes).filter(fn => !graph || topLevel.has(fn));
  const locals = local.map(fn => ({
    name: fn.identifier.name,
    lua: `local function ${fn.identifier.name}`,
    statement: fn,
    fn,
    nested: !topLevel.has(fn),
  }));
  const functions = [...locals, ...topLevelFunctions(chunk)].sort((a, b) => a.fn.range[0] - b.fn.range[0]);
  const names = prefabFunctionNames(
    functions.map(({ name, fn, nested, method }) => ({
      name,
      parameters: [...(method ? ['self'] : []), ...luaParameterNames(fn)],
      topLevel: !nested,
      startLine: fn.loc.start.line,
      startColumn: fn.loc.start.column,
    })),
    [[todo]],
  );
  const taken = new Set(names.map(({ exportName }) => exportName));
  typeComponents(callbacks.values(), taken);
  const componentTypes = new Map();
  const defined = new Set(functions.map(({ statement }) => statement));
  const moved = new Map(
    functions
      .map((entry, index) => [entry, names[index].exportName])
      .filter(([{ nested }]) => nested)
      .map(([{ statement, lua }, name]) => [
        statement,
        `${lua} is scaffolded as the module function ${name} below; it closes over the enclosing function's locals.`,
      ]),
  );

  // Only the callbacks written as code need their types.
  const written = new Map();
  const callbackOf = fn => {
    const callback = callbacks.get(fn);
    if (callback) {
      written.set(fn, callback);
    }
    return callback;
  };
  const constants = moduleConstants(chunk, new Set([...names.map(({ exportName }) => exportName), todo]));
  const usedTypes = parameterTypeNames(chunk);
  const returnNames = new Map(
    functions.map(({ fn }, index) => [fn, unknownTypeName(names[index].exportName, usedTypes)]),
  );
  const called = calledFunctions(chunk);
  const variables = functions.map(({ fn, guard, statement }) =>
    guard
      ? undefined
      : variableOf(
          statement === fn ? fn.isLocal && fn.identifier : statement.isLocal !== false && statement.variables[0],
        ),
  );
  const functionNames = new Map(
    functions
      .map(({ fn, statement, method }, index) => {
        const { exportName: name } = names[index];
        const id = variables[index] ?? memberOf(statement === fn ? fn.identifier : statement.variables?.[0]);
        return [id, { name, parameters: fn.parameters.length + (method ? 1 : 0), index }];
      })
      .filter(([id], index, all) => id !== undefined && all.filter(([other]) => other === id).length === 1),
  );
  let texts;
  let parts;
  let needsWorld = false;
  let madeBare = false;
  const services = new Set();
  const worldUsers = new Set();
  let knownUsers;
  const table = fileTypes(file, source, luaRoot);
  // An entity is named by what the code returns (entityReturns): its own type name stands for it until then.
  const returnTypes = aliasReturns(
    new Map(functions.map(({ fn }) => [fn, tableReturn(table.returns(fn), returnNames.get(fn), returnNames.get(fn))])),
    call => called.get(variableOf(call.base)),
  );
  const entities = new Map();
  const render = () => {
    knownUsers = worldUsers.size;
    needsWorld = false;
    madeBare = false;
    services.clear();
    written.clear();
    componentTypes.clear();
    header.clear();
    hasTodo = false;
    entities.clear();
    const returnOf = call => {
      const fn = call.type === 'CallExpression' ? called.get(variableOf(call.base)) : undefined;
      return fn && returnsValue(fn.body) ? returnTypes.get(fn) : undefined;
    };
    const signatures = functions.map(({ fn, method }, index) => {
      const parameters = method ? [{ type: 'Identifier', name: 'self' }, ...fn.parameters] : fn.parameters;
      return parameterList(parameters, names[index].parameterNames, fn.body, {
        entityType: ENTITY_TYPE,
        ported: portedComponents(file, componentTypes, taken),
        prefabCallback: callbackOf(fn),
      });
    });
    functionNames.forEach(entry => {
      const { typeParameters, list } = signatures[entry.index];
      entry.types = parameterTypes(typeParameters, list);
    });
    const entityFunctions = createEntityFunctions(
      chunk,
      functions.map(({ fn }, index) => ({
        variable: variables[index],
        fn,
        exportName: names[index].exportName,
        parameters: fn.parameters.flatMap(parameter =>
          parameter.type === 'Identifier' ? signatures[index].scope.get(parameter.name)?.type : [],
        ),
      })),
      worldUsers,
    );
    functionNames.forEach(entry => {
      entry.takesWorld = worldUsers.has(functions[entry.index].fn);
    });
    const shared = {
      stateHints: hints,
      unexecuted,
      regionsInPlace: true,
      todo,
      returnOf,
      moved,
      callbackOf,
      functionNames,
      entityFunctions,
      jsDraft: true,
      entityType: ENTITY_TYPE,
      luaRoot,
      file,
      taken,
      constants,
      callsFunctions: !!graph,
    };
    parts = graph?.render(source, chunk, shared, worldUsers);
    texts = functions.map(({ fn, lua, nested, guard, statement }, index) => {
      const { exportName, parameterNames } = names[index];
      const { typeParameters, list, scope } = signatures[index];
      const own = returnTypes.get(fn);
      const returns = returnsValue(fn.body) ? own.type : 'void';
      const result = scaffoldFunctionBody(source, fn, {
        ...shared,
        returnType: own.type,
        takesReturns: true,
        scope,
        renderReturn: parts?.renderReturn,
      });
      result.componentTypes.forEach((module, name) => componentTypes.set(name, module));
      // An open own type stays a name; a known one names the entity its returns give.
      if (!own.open && own.type.split(' | ').includes(returnNames.get(fn))) {
        entities.set(returnNames.get(fn), result.returned);
      }
      hasTodo ||= result.hasTodo;
      needsWorld ||= result.needsWorld;
      madeBare ||= result.madeBare;
      result.services.forEach(service => services.add(service));
      result.header.forEach(line => header.add(line));
      const docs = [`Lua ${lineLabel(statement)}: \`${lua}\`.`];
      if (nested) {
        docs.push("Declared inside another function: it closes over that function's locals.");
      }
      if (guard) {
        docs.push(`Defined only when \`${luaText(source, guard)}\`; otherwise nil.`);
      }
      if (worldUsers.has(fn)) {
        docs.push('`world` is TheWorld, a global in the Lua.');
        list.unshift('world: PrefabWorld');
      }
      const unused = parameterNames.length ? `void [${parameterNames.join(', ')}];\n` : '';
      return `/** ${docs.join(' ')} */\nexport function ${exportName}${typeParameters}(${list.join(', ')}): ${returns} {\n${unused}${result.statements}\n}`;
    });
    if (parts) {
      parts.finish(texts);
      parts.componentTypes.forEach((module, name) => componentTypes.set(name, module));
      // The graph's own import has it.
      componentTypes.delete('FRAMES');
      parts.header.forEach(line => header.add(line));
      hasTodo = new RegExp(`\\b${todo}<`).test([...texts, ...parts.texts].join('\n').replace(/^\s*\/\/.*$/gm, ''));
    }
  };
  render();
  // A call written before its function was found to take `world`.
  while (worldUsers.size > knownUsers) {
    render();
  }
  texts = entityReturns(entities, ENTITY_TYPE, texts);
  if (parts) {
    parts.texts = entityReturns(entities, ENTITY_TYPE, parts.texts);
  }
  const returnText = returnDeclarations(returnTypes, texts);

  const all = [...texts, ...(parts?.texts ?? [])];
  const declared = constantDeclarations(source, constants, all);
  const notes = chunk.body.filter(
    statement => !defined.has(statement) && !declared.ported.has(statement) && !parts?.ported.has(statement),
  );
  const types = instanceTypes(written);
  if (needsWorld && madeBare) {
    header.add(
      '// The helpers of standardcomponents.ts that add a component, and each addComponent below that has no `world`, read\n' +
        '// inst.worldServices: call inst.BindWorld(world) on each entity below that is made without a world.',
    );
  }
  const required = [...services].map(service => `'${service}'`).join(' | ');
  const worldType = worldUsers.size
    ? `/** TheWorld as the functions that make an entity get it. Narrow it to what the prefab reads when porting it. */
type PrefabWorld = PrefabWorldContext${required ? ` & Required<Pick<PrefabWorldContext, ${required}>>` : ''};`
    : '';
  const imports = typeImports(
    [worldType, types.text, returnText, parts?.declarations ?? '', ...all].join('\n'),
    '../../componets/src/entityEvents',
    [...new Map([...(graph ? PREFAB_MODULES : []), ...types.imports, ...componentTypes])],
  );
  const sections = [
    [`// Scaffold from ${file}.`, ...header].join('\n'),
    [imports, parts?.imports].filter(Boolean).join('\n'),
    parts?.declarations,
    worldType,
    types.text,
    returnText,
    ...(hasTodo ? [todoHelper(todo, file)] : []),
    notes.length
      ? `// Module-level Lua to port by hand:\n${notes.map(statement => luaComment(source, statement)).join('\n')}`
      : '',
    declared.text,
    ...all,
  ];
  return `${sections.filter(Boolean).join('\n\n')}\n`;
}
