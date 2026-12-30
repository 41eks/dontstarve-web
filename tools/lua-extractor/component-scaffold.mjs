import { basename } from 'node:path';

import { parseLua } from './lua-eval.mjs';

import { luaParameterNames, luaText, returnsValue, walkLua } from './lua-source.mjs';
import { draftComponentConstructor } from './scaffold-js-draft.mjs';
import { constantDeclarations, moduleConstants } from './module-constants.mjs';
import {
  aliasReturns,
  calledFunctions,
  parameterTypeNames,
  returnDeclarations,
  tableReturn,
  unknownTypeName,
} from './return-types.mjs';
import { fileTypes } from '../lua-types/file-types.mjs';
import { ownListFields } from './list-fields.mjs';
import { isOwnInst, OWNER, ownsEntity } from './owner-entity.mjs';
import { declareComponents, PREFAB_MODULES, portedComponents, typeImports } from './scaffold-types.mjs';
import { scaffoldState } from './state-analysis.mjs';
import { bindLua, variableOf } from './lua-bindings.mjs';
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

/** Component sources `--scaffold <file>` turns into one class scaffold. */
const COMPONENT_FILE = /^components\/(?:[\w-]+\/)*[\w-]+\.lua$/;

export function isComponentScaffold(value) {
  return COMPONENT_FILE.test(value);
}

const isClassCall = node =>
  node?.type === 'CallExpression' && node.base.type === 'Identifier' && node.base.name === 'Class';

/** `Class(ctor)`, `Class(ctor, nil, props)` or `Class(Base, ctor)`: the constructor, base and property setters. */
function classParts(call) {
  const ctorIndex = call.arguments.findIndex(argument => argument.type === 'FunctionDeclaration');
  if (ctorIndex === -1) {
    throw new Error(`Class at line ${call.loc.start.line} has no constructor function`);
  }
  const base = ctorIndex > 0 && call.arguments[0].type === 'Identifier' ? call.arguments[0].name : undefined;
  const props = call.arguments[ctorIndex + 2];
  const plainClass = ctorIndex === 0 && (!props || props.type === 'NilLiteral');
  return { ctor: call.arguments[ctorIndex], base, props, plainClass };
}

/**
 * The function a constructor defines by `function(...)`, `cond and function(...) end` or `cond and function(...) end or
 * nil` (world managers guard master-only handlers with `_ismastersim`), with the guard that decides whether it exists.
 */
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

/** `self` (or the class name) followed by `:` / `.` and a method name. */
function memberName(node, owner) {
  return node?.type === 'MemberExpression' && node.base.type === 'Identifier' && node.base.name === owner
    ? node.identifier.name
    : undefined;
}

/**
 * The class whose instance a local function takes as its parameter `self`: the one that has it as a property setter or a
 * method, or whose own functions call it with their `self`. Without any of these it is the only class of the file.
 */
function selfOwner(fn, owners) {
  const index = fn.parameters.findIndex(({ type, name }) => type === 'Identifier' && name === 'self');
  if (index === -1) {
    return undefined;
  }
  const { name } = fn.identifier;
  const takesSelf = owner => {
    let found = owner.members.some(({ kind, target }) => kind === 'local alias' && target === name);
    const search = node => {
      if (node.type === 'CallExpression' && node.base.type === 'Identifier' && node.base.name === name) {
        found ||= node.arguments[index]?.type === 'Identifier' && node.arguments[index].name === 'self';
      }
    };
    [owner.ctor, ...owner.members.flatMap(member => member.fn ?? [])].forEach(code => walkLua(code, search));
    const setters = owner.props?.type === 'TableConstructorExpression' ? owner.props.fields : [];
    return found || setters.some(({ value }) => value.type === 'Identifier' && value.name === name);
  };
  const found = owners.filter(takesSelf);
  return found.length ? (found.length === 1 ? found[0] : undefined) : owners.length === 1 ? owners[0] : undefined;
}

/**
 * A TS scaffold of a whole Lua component: each `Class` becomes a class whose constructor, methods (`function X:M`,
 * `X.M = function`, and the constructor's own `function self:M` / `self.M = function`) and aliases (`X.A = X.B`) keep
 * their Lua bodies as numbered holes, the file's local and global functions become module functions, and every other
 * top-level statement (requires, constants, tables, loops) is listed as Lua to port by hand. The class `return`ed by the
 * file is exported. Parameters are `unknown`, but for the
 * `self` of a local function (selfOwner); a method returns the type the type table gives its returns
 * (return-types.mjs).
 */
export function emitComponentScaffold(source, file, options = {}) {
  return emitClassFileScaffold(source, file, options);
}

/**
 * The scaffold of a Lua file of `Class`es, which a component and a brain both are. `kind` adds what a file kind knows:
 * `bases` maps a Lua base class (`Class(Base, ctor)`) to its TS port, `noteOf(statement)` explains a module-level
 * statement left to port by hand, `imports` are import lines of the module, `eventModule` is where `EventData` is
 * imported from, and `exportFunctions` exports the module functions.
 *
 * A base in `bases` is `{ heritage(owner), instType(owner), preamble(owner), overrides }`: the class extends
 * `heritage(owner)`, the constructor's `inst` has type `instType(owner)`, `Base._ctor(self, ...)` becomes `super(...)`,
 * `preamble(owner)` goes before the class, and a method in `overrides` is `protected override`.
 */
export function emitClassFileScaffold(
  source,
  file,
  { stateHints, stateDrafts, luaRoot, unexecuted } = {},
  { bases = {}, noteOf = () => undefined, imports = [], eventModule, exportFunctions = false } = {},
) {
  const chunk = parseLua(source, { scope: Boolean(stateDrafts) });
  typeChunk(chunk, file, source, luaRoot);
  bindLua(chunk);
  const hints = scaffoldState(source, file, chunk, { stateHints, stateDrafts, luaRoot });
  let todo = 'TODO';
  while (new RegExp(`\\b${todo}\\b`).test(source)) {
    todo = '_' + todo;
  }
  let hasTodo = false;
  const fallbackName = basename(file, '.lua').replace(/(?:^|_)(\w)/g, (_, letter) => letter.toUpperCase());

  // Classes in source order, keyed by their Lua name.
  const classes = new Map();
  const addClass = (name, call, statement) => {
    classes.set(name, { name, statement, ...classParts(call), members: [], notes: [] });
  };
  let exported;
  for (const statement of chunk.body) {
    if (statement.type === 'LocalStatement' && isClassCall(statement.init[0]) && statement.variables.length === 1) {
      addClass(statement.variables[0].name, statement.init[0], statement);
    } else if (statement.type === 'ReturnStatement' && isClassCall(statement.arguments[0])) {
      addClass(fallbackName, statement.arguments[0], statement);
      exported = fallbackName;
    } else if (statement.type === 'ReturnStatement' && statement.arguments[0]?.type === 'Identifier') {
      exported = statement.arguments[0].name;
    }
  }
  if (!classes.size) {
    throw new Error(`${file} defines no Class`);
  }

  const localFunctions = [];
  const moduleNotes = [];
  for (const statement of chunk.body) {
    if (
      classes.has(statement.variables?.[0]?.name) &&
      classes.get(statement.variables[0].name).statement === statement
    ) {
      continue;
    }
    if (statement.type === 'ReturnStatement') {
      continue;
    }
    if (statement.type === 'FunctionDeclaration') {
      const owner = statement.identifier?.type === 'MemberExpression' && classes.get(statement.identifier.base.name);
      if (owner && !statement.identifier.base.base) {
        owner.members.push(
          methodMember(statement.identifier.identifier.name, statement, statement, statement.identifier.indexer),
        );
      } else if (statement.identifier?.type === 'Identifier') {
        localFunctions.push(statement);
      } else {
        moduleNotes.push(statement);
      }
      continue;
    }
    if (statement.type === 'AssignmentStatement' && statement.variables.length === 1) {
      const [target] = statement.variables;
      const owner =
        target.type === 'MemberExpression' && target.base.type === 'Identifier' && classes.get(target.base.name);
      const [value] = statement.init;
      if (owner) {
        const name = target.identifier.name;
        if (value.type === 'FunctionDeclaration') {
          owner.members.push(methodMember(name, statement, value, '.'));
        } else if (
          value.type === 'MemberExpression' &&
          value.base.type === 'Identifier' &&
          value.base.name === owner.name
        ) {
          owner.members.push({ kind: 'alias', name, statement, target: value.identifier.name });
        } else if (value.type === 'Identifier') {
          owner.members.push({ kind: 'local alias', name, statement, target: value.name });
        } else {
          owner.notes.push(statement);
        }
        continue;
      }
    }
    moduleNotes.push(statement);
  }

  // A function the constructor defines is an instance method that keeps its Lua parameters: it closes over `self`.
  const closureMember = (name, statement, fn, guard) => ({ kind: 'method', name, statement, fn, guard, closure: true });
  // Each constructor's own `function self:M` and `self.M = function` become methods, and its local functions become
  // private methods: they close over the constructor's locals, which the port keeps on the instance.
  for (const owner of classes.values()) {
    owner.moved = new Map();
    for (const statement of owner.ctor.body) {
      if (statement.type === 'FunctionDeclaration') {
        const name = memberName(statement.identifier, 'self');
        if (name !== undefined) {
          const indexer = statement.identifier.indexer;
          owner.members.push({ ...closureMember(name, statement, statement), moved: `self${indexer}${name}` });
        } else if (statement.isLocal && statement.identifier?.type === 'Identifier') {
          const { name: local } = statement.identifier;
          owner.members.push({
            ...closureMember(local, statement, statement),
            private: true,
            moved: `local function ${local}`,
          });
        }
      } else if (statement.type === 'AssignmentStatement' && statement.variables.length === 1) {
        const name = memberName(statement.variables[0], 'self');
        const guarded = guardedFunction(statement.init[0]);
        if (name !== undefined && guarded) {
          owner.members.push({ ...closureMember(name, statement, guarded.fn, guarded.guard), moved: `self.${name}` });
        }
      } else if (
        statement.type === 'LocalStatement' &&
        statement.variables.length === 1 &&
        statement.init.length === 1 &&
        guardedFunction(statement.init[0])
      ) {
        const { name: local } = statement.variables[0];
        const { fn, guard } = guardedFunction(statement.init[0]);
        owner.members.push({ ...closureMember(local, statement, fn, guard), private: true, moved: `local ${local}` });
      }
    }
    renameCollisions(owner.members);
    for (const { statement, moved, name } of owner.members) {
      if (moved) {
        owner.moved.set(statement, `${moved} is scaffolded as the method ${name} below.`);
      }
    }
  }

  const reserved = [...classes.keys(), todo].map(name => [name]);
  const functionNames = prefabFunctionNames(
    localFunctions.map(fn => ({
      name: fn.identifier.name,
      parameters: luaParameterNames(fn),
      topLevel: true,
      startLine: fn.loc.start.line,
      startColumn: fn.loc.start.column,
    })),
    reserved,
  );
  const localNames = new Map(localFunctions.map((fn, index) => [fn.identifier.name, functionNames[index].exportName]));

  // Parameter names safe in TS, the TS parameter list, and the call arguments that forward them.
  const signature = (parameters, body, options) => {
    const names = prefabFunctionNames(
      [{ name: 'fn', parameters: luaParameterNames({ parameters }), startLine: 0, startColumn: 0 }],
      [],
    )[0].parameterNames;
    return {
      names,
      ...parameterList(parameters, names, body, { entityType: OWNER.type, ported, ...options }),
      forward: names.map((name, i) => (parameters[i].type === 'VarargLiteral' ? `...${name}` : name)),
    };
  };
  // How the JS drafts of a body write the Lua `self`: a TS parameter named `self` keeps its name, and otherwise `self`
  // is `outer`: 'this' in an instance member, null (no draft) in a static method or module function.
  const selfIn = (parameters, outer) =>
    parameters.some(parameter => parameter.type === 'Identifier' && parameter.name === 'self') ? 'self' : outer;
  const header = new Set();
  // The class of another file, such as a replica's, hides the component class of the same name.
  const component = basename(file, '.lua').toLowerCase();
  const others = [...classes.keys()].filter(name => name.toLowerCase() !== component);
  const taken = new Set([...functionNames.map(({ exportName }) => exportName), ...others]);
  const constants = moduleConstants(chunk, new Set([...taken, ...classes.keys(), todo]));
  const componentTypes = new Map();
  // The class of the component itself is the one that the scaffold declares.
  const ownComponent = file.startsWith('components/') ? basename(file, '.lua') : undefined;
  const ported = portedComponents(file, componentTypes, taken, ownComponent);
  const usedTypes = new Set([...parameterTypeNames(chunk), ...classes.keys()]);
  const returnNames = new Map([
    ...localFunctions.map((fn, index) => [fn, unknownTypeName(functionNames[index].exportName, usedTypes)]),
    ...[...classes.values()].flatMap(({ members }) =>
      members.filter(({ fn }) => fn).map(({ fn, name }) => [fn, unknownTypeName(name, usedTypes)]),
    ),
  ]);
  const called = calledFunctions(chunk);
  // The local functions that a listener or another callback may name.
  const calledBack = new Map(
    localFunctions.map((fn, index) => {
      const { typeParameters, list } = signature(fn.parameters, fn.body, {
        selfType: selfOwner(fn, [...classes.values()])?.name,
      });
      const types = parameterTypes(typeParameters, list);
      return [variableOf(fn.identifier), { name: functionNames[index].exportName, parameters: types.length, types }];
    }),
  );
  // Nothing here follows which prefab a returned entity is of, so it has the type of any.
  const types = fileTypes(file, source, luaRoot);
  const memberOwner = new Map(
    [...classes.values()].flatMap(({ members }) => members.filter(({ fn }) => fn).map(({ fn }) => [fn, members])),
  );
  const returnTypes = aliasReturns(
    new Map([...returnNames].map(([fn, name]) => [fn, tableReturn(types.returns(fn), name, OWNER.type)])),
    ({ base }, fn) =>
      base.indexer === ':' && base.base.name === 'self'
        ? memberOwner.get(fn)?.find(member => member.name === base.identifier.name)?.fn
        : called.get(variableOf(base)),
  );
  /** The type after a function's `):`. */
  const returnsOf = fn => (returnsValue(fn.body) ? returnTypes.get(fn).type : 'void');
  const body = (
    fn,
    { moved, prepared, returnType, self = null, scope, methods, ownFunctions = new Map(), ownFields, ownSelf } = {},
  ) => {
    const own = returnTypes.get(fn);
    const result = scaffoldFunctionBody(source, fn, {
      stateHints: hints,
      unexecuted,
      regionsInPlace: true,
      todo,
      returnType: returnType ?? own.type,
      takesReturns: !returnType,
      returnOf(call, receiver) {
        const { base } = call;
        const method = base?.indexer === ':' && base.base.name === 'self' && receiver === 'this';
        const callee = method ? ownFunctions.get(base.identifier.name) : called.get(variableOf(base));
        return callee && returnsValue(callee.body) ? returnTypes.get(callee) : undefined;
      },
      moved,
      prepared,
      jsDraft: true,
      entityType: OWNER.type,
      ownComponent,
      self,
      scope,
      methods,
      ownFields,
      ownSelf,
      functionNames: calledBack,
      luaRoot,
      file,
      taken,
      constants,
    });
    result.componentTypes.forEach((module, name) => componentTypes.set(name, module));
    if (stateDrafts) {
      result.header.forEach(note => header.add(note));
    }
    hasTodo ||= result.hasTodo;
    return result.statements;
  };
  const unused = names => (names.length ? `void [${names.join(', ')}];\n` : '');
  const lua = node => `/** Lua ${lineLabel(node)}. */`;

  const ownerOf = new Map(localFunctions.map(fn => [fn, selfOwner(fn, [...classes.values()])]));
  /** What the code of a class and of the local functions that take an instance of it knows of its members. */
  const factsOf = owner => {
    // What `self:Method(...)` calls: the parameters of each public method, but for one with varargs.
    const ownMethods = new Map(
      owner.members
        .filter(({ fn, isStatic, private: hidden }) => fn && !isStatic && !hidden)
        .map(({ name, fn, explicitSelf }) => [name, fn, fn.parameters.slice(explicitSelf ? 1 : 0)])
        .filter(([, , parameters]) => parameters.every(({ type }) => type === 'Identifier'))
        .map(([name, fn, parameters]) => [name, [...signature(parameters, fn.body).scope.values()]]),
    );
    const ownFunctions = new Map(
      owner.members
        .filter(({ fn, isStatic, private: hidden }) => fn && !isStatic && !hidden)
        .map(({ name, fn }) => [name, fn]),
    );
    const memberNames = owner.members.map(member => member.name);
    const ownFields = ownListFields(
      chunk,
      owner.ctor,
      [
        owner.ctor,
        ...owner.members.flatMap(({ fn }) => fn ?? []),
        ...localFunctions.filter(fn => ownerOf.get(fn) === owner),
      ],
      ['constructor', '__proto__', ...memberNames],
    );
    if (!memberNames.includes('inst') && ownsEntity(chunk, owner.ctor, file, luaRoot)) {
      const inCtor = new Set();
      owner.ctor.body.forEach(statement => walkLua(statement, node => inCtor.add(node)));
      const isOwner = node =>
        isOwnInst(node) || (node.type === 'Identifier' && node.name === 'inst' && inCtor.has(node));
      ownFields.set('inst', declareComponents(OWNER, [chunk], isOwner, ported));
    }
    // Lua runs the property setter after an assignment, which code that only assigns the field would leave out.
    for (const { type, key } of owner.props?.type === 'TableConstructorExpression' ? owner.props.fields : []) {
      if (type === 'TableKeyString' && ownFields.has(key.name)) {
        ownFields.set(key.name, { ...ownFields.get(key.name), hasSetter: true });
      }
    }
    return { ownMethods, ownFunctions, ownFields, memberNames };
  };

  const writeFunctions = () =>
    localFunctions.map((fn, index) => {
      const owner = ownerOf.get(fn);
      const { typeParameters, list, names, scope } = signature(fn.parameters, fn.body, { selfType: owner?.name });
      const { ownMethods, ownFunctions, ownFields } = owner ? factsOf(owner) : {};
      const own = owner && { methods: ownMethods, ownFunctions, ownFields, ownSelf: 'self' };
      const returns = returnsOf(fn);
      return `${lua(fn)}\n${exportFunctions ? 'export ' : ''}function ${functionNames[index].exportName}${typeParameters}(${list.join(', ')}): ${returns} {\n${unused(names)}${body(fn, { self: selfIn(fn.parameters, null), scope, ...own })}\n}`;
    });

  const writeClasses = () =>
    [...classes.values()].map(owner => {
      const { ctor, base, props, plainClass } = owner;
      const ported = base === undefined ? undefined : bases[base];
      const docs = [`Lua ${lineLabel(owner.statement)}: ${file} \`${owner.name}\`.`];
      if (ported) {
        docs.push(`Extends \`${base}\` (\`Class(${base}, ...)\`), whose TS port it inherits.`);
      } else if (base) {
        docs.push(`Inherits \`${base}\` (\`Class(${base}, ...)\`): port the base class's members as well.`);
      }
      if (props) {
        const setters =
          props.type === 'TableConstructorExpression'
            ? props.fields
                .filter(field => field.type === 'TableKeyString')
                .map(field => `\`${field.key.name}\` → \`${luaText(source, field.value)}\``)
                .join(', ')
            : `\`${luaText(source, props)}\``;
        docs.push(
          `Property setters (Lua ${lineLabel(props)}): ${setters}. Lua runs the setter after each assignment of the`,
          "property (`fn(self, value, old)`), including the constructor's first one.",
        );
      }
      for (const note of owner.notes) {
        docs.push(`Lua ${lineLabel(note)}: \`${luaText(source, note).split('\n')[0].trim()}\` (port by hand).`);
      }
      const { ownMethods, ownFunctions, ownFields, memberNames } = factsOf(owner);
      const ctorParameters = signature(ctor.parameters.slice(1), ctor.body, { generic: false });
      if (ownFields.has('inst')) {
        const index = ctorParameters.names.indexOf('inst');
        ctorParameters.list[index] = `inst: ${ownFields.get('inst').type}`;
        ctorParameters.scope.set('inst', { ...ownFields.get('inst'), name: 'inst' });
      } else if (ported && ctorParameters.names.includes('inst')) {
        ctorParameters.list[ctorParameters.names.indexOf('inst')] = `inst: ${ported.instType(owner)}`;
      }
      // `Base._ctor(self, ...)`: the `super(...)` call that opens the constructor.
      const superCall = ported && baseConstructorCall(ctor, base);
      let superText = '';
      if (superCall) {
        const args = superCall.expression.arguments.slice(1).map(argument => {
          const index = ctor.parameters.findIndex(
            parameter => argument.type === 'Identifier' && parameter.name === argument.name,
          );
          return index > 0 ? ctorParameters.names[index - 1] : hole(superCall);
        });
        superText = `super(${args.join(', ')});\n`;
        owner.moved.set(superCall, `${luaText(source, superCall)} is the super call above.`);
      }
      const {
        fields,
        statements,
        self: ctorSelf,
      } = draftComponentConstructor(source, ctor, {
        plainClass,
        stateDrafts,
        memberNames: [...memberNames, ...ownFields.keys()],
      });
      const declarations = [
        ...[...fields].map(field => `declare ${field}?: unknown;`),
        ...[...ownFields].map(([field, { type, optional }]) => `declare ${field}${optional ? '?' : ''}: ${type};`),
      ].join('\n');
      const ctorText = `constructor(${ctorParameters.list.join(', ')}) {\n${superText || unused(ctorParameters.names)}${body(
        ctor,
        {
          moved: owner.moved,
          prepared: statements,
          returnType: 'never',
          self: selfIn(ctor.parameters.slice(1), ctorSelf),
          scope: ctorParameters.scope,
          methods: ownMethods,
          ownFunctions,
          ownFields,
        },
      )}\n}`;
      const methods = owner.members.map(entry => {
        if (entry.kind === 'alias' || entry.kind === 'local alias') {
          return aliasText(entry);
        }
        const { fn, name, isStatic, closure } = entry;
        const parameters = isStatic ? fn.parameters : fn.parameters.slice(entry.explicitSelf ? 1 : 0);
        const { typeParameters, list, names, scope } = signature(parameters, fn.body);
        const returns = returnsOf(fn);
        const prefix = entry.private
          ? 'private '
          : isStatic
            ? 'static '
            : ported?.overrides.has(name)
              ? 'protected override '
              : '';
        const note = entry.private ? " A constructor local function: it closes over the constructor's locals." : '';
        const guard = entry.guard ? ` Defined only when \`${luaText(source, entry.guard)}\`; otherwise nil.` : '';
        return `/** Lua ${lineLabel(entry.statement)}.${note}${guard} */\n${prefix}${name}${typeParameters}(${list.join(', ')}): ${returns} {\n${unused(names)}${body(
          fn,
          {
            self: selfIn(parameters, isStatic ? null : closure ? ctorSelf : 'this'),
            scope,
            methods: ownMethods,
            ownFunctions,
            ownFields,
          },
        )}\n}`;
      });

      function aliasText({ kind, name, statement, target }) {
        const comment = luaComment(source, statement);
        if (kind === 'alias') {
          const aliased = owner.members.find(other => other.name === target && other.fn);
          if (!aliased) {
            return `${comment}\n${name}(...args: unknown[]): unknown {\nvoid args;\nreturn ${hole(statement)};\n}`;
          }
          const parameters = aliased.isStatic
            ? aliased.fn.parameters
            : aliased.fn.parameters.slice(aliased.explicitSelf ? 1 : 0);
          const { typeParameters, list, forward } = signature(parameters, aliased.fn.body);
          const call = `${aliased.isStatic ? owner.name : 'this'}.${target}(${forward.join(', ')})`;
          const returns = returnsOf(aliased.fn);
          return `${comment}\n${aliased.isStatic ? 'static ' : ''}${name}${typeParameters}(${list.join(', ')}): ${returns} {\n${returns === 'void' ? call : `return ${call}`};\n}`;
        }
        const local = localFunctions.find(fn => fn.identifier.name === target);
        if (!local) {
          return `${comment}\n${name}(...args: unknown[]): unknown {\nvoid args;\nreturn ${hole(statement)};\n}`;
        }
        // A local function stored as a method takes the component as its first argument, unless that is a plain value.
        const first = [...signature(local.parameters, local.body).scope.values()][0];
        const isStatic = first?.type !== undefined && first.kind !== 'entity';
        const { typeParameters, list, forward } = signature(local.parameters.slice(isStatic ? 0 : 1), local.body);
        const returns = returnsOf(local);
        const call = `${localNames.get(target)}(${(isStatic ? forward : ['this', ...forward]).join(', ')})`;
        return `${comment}\n${isStatic ? 'static ' : ''}${name}${typeParameters}(${list.join(', ')}): ${returns} {\n${returns === 'void' ? call : `return ${call}`};\n}`;
      }

      const keyword = owner.name === exported ? 'export class' : 'class';
      const heritage = ported ? ` extends ${ported.heritage(owner)}` : '';
      const members = declarations ? [declarations, ctorText, ...methods] : [ctorText, ...methods];
      const preamble = ported?.preamble ? `${ported.preamble(owner)}\n\n` : '';
      return `${preamble}/**\n${docs.map(line => ` * ${line}`).join('\n')}\n */\n${keyword} ${owner.name}${heritage} {\n${members.join('\n\n')}\n}`;
    });

  function hole(statement) {
    hasTodo = true;
    return `${todo}<unknown>(${statement.loc.start.line})`;
  }

  const functions = writeFunctions();
  const classTexts = writeClasses();
  const returnText = returnDeclarations(returnTypes, [...functions, ...classTexts]);
  const declared = constantDeclarations(source, constants, [...functions, ...classTexts]);
  const byHand = moduleNotes.filter(statement => !declared.ported.has(statement));
  const noted = statement => {
    const note = noteOf(statement);
    return `${luaComment(source, statement)}${note ? ` → ${note}` : ''}`;
  };
  const notes = byHand.length ? `// Module-level Lua to port by hand:\n${byHand.map(noted).join('\n')}\n` : '';
  const sections = [
    `// Scaffold from ${file}.`,
    // A component's own class is the one the scaffold declares.
    typeImports([returnText, ...functions, ...classTexts].join('\n'), eventModule, [
      ...PREFAB_MODULES,
      ...[...componentTypes].filter(([name]) => ![...classes.values()].some(owner => owner.name === name)),
    ]),
    imports.join('\n'),
    ...header,
    ...(hasTodo ? [todoHelper(todo, file)] : []),
    notes,
    declared.text,
    returnText,
    ...functions,
    ...classTexts,
  ];
  return `${sections.filter(Boolean).join('\n\n')}\n`;
}

/** The constructor's `Base._ctor(self, ...)` statement. */
function baseConstructorCall(ctor, base) {
  return ctor.body.find(
    ({ type, expression }) =>
      type === 'CallStatement' &&
      expression.type === 'CallExpression' &&
      expression.base.type === 'MemberExpression' &&
      expression.base.indexer === '.' &&
      expression.base.identifier.name === '_ctor' &&
      expression.base.base.type === 'Identifier' &&
      expression.base.base.name === base &&
      expression.arguments[0]?.type === 'Identifier' &&
      expression.arguments[0].name === 'self',
  );
}

/**
 * A method from a Lua function: `function X:M` has an implicit `self`, `function X.M(self, ...)` and `X.M = function(self,
 * ...)` name it explicitly, and a dot function without a leading `self` is static.
 */
function methodMember(name, statement, fn, indexer) {
  if (indexer === ':') {
    return { kind: 'method', name, statement, fn };
  }
  const explicitSelf = fn.parameters[0]?.type === 'Identifier' && fn.parameters[0].name === 'self';
  return { kind: 'method', name, statement, fn, explicitSelf, isStatic: !explicitSelf };
}

/**
 * Gives each class member a distinct TS name. Lua keeps the last definition of a method, so an earlier one of the same
 * name, and a constructor local function sharing a method name, get the `_L<line>C<column>` suffix.
 */
function renameCollisions(members) {
  const lastPublic = new Map();
  for (const member of members) {
    if (!member.private) {
      lastPublic.set(member.name, member);
    }
  }
  const used = new Set(lastPublic.keys());
  for (const member of members) {
    if (lastPublic.get(member.name) === member) {
      continue;
    }
    if (!used.has(member.name)) {
      used.add(member.name);
      continue;
    }
    const { line, column } = member.statement.loc.start;
    let name = `${member.name}_L${line}C${column + 1}`;
    while (used.has(name)) {
      name = _ + name;
    }
    used.add(name);
    member.name = name;
  }
}
