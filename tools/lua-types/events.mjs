// Where the data of each DST event comes from: every PushEvent with the fields it gives and whether each may be nil, the
// entity it is pushed on, and the listeners (ListenForEvent, a stategraph's EventHandler) with the fields they read.
// What reaches one prefab is what its own files, components and stategraphs push on it plus what any code pushes on
// an entity it was handed; eventReport compares that with the EntityEventData declaration.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { eventDeclaration } from '../lua-extractor/event-types.mjs';
import { parseLua, stringValue } from '../lua-extractor/lua-eval.mjs';
import { luaText, walkLua } from '../lua-extractor/lua-source.mjs';

import { fileTypes } from './file-types.mjs';
import { typeText } from './types.mjs';

const PUSH = new Set(['PushEvent', 'PushEventImmediate']);
/** How deep a listener's data is followed into the local functions it is passed to. */
const MAX_CALL_DEPTH = 3;

/** Every `.lua` file below `root`, as a path relative to it. */
export function luaFiles(root) {
  return readdirSync(root, { recursive: true })
    .filter(file => file.endsWith('.lua'))
    .map(file => file.split('\\').join('/'))
    .sort();
}

/** What code a file is: a component, a prefab file, a stategraph, a brain, or any other module. */
export function fileOwner(file) {
  const match = /^(components|prefabs|stategraphs|brains)\/(.+)\.lua$/.exec(file);
  const kind = { components: 'component', prefabs: 'prefab', stategraphs: 'stategraph', brains: 'brain' }[match?.[1]];
  return kind ? { kind, name: match[2] } : { kind: 'module', name: file.replace(/\.lua$/, '') };
}

const isNamed = (node, name) => node?.type === 'Identifier' && node.name === name;
const methodName = call =>
  call.base.type === 'MemberExpression' && call.base.indexer === ':' ? call.base.identifier.name : undefined;
const callArguments = call =>
  call.type === 'StringCallExpression'
    ? [call.argument]
    : call.type === 'TableCallExpression'
      ? [call.arguments]
      : call.arguments;
const rootOf = node => (node.type === 'MemberExpression' ? rootOf(node.base) : node);

/** The parent of every node and the innermost function around it. */
function parents(chunk) {
  const parent = new Map();
  const within = new Map();
  walkLua(chunk, (node, fn, up) => {
    parent.set(node, up);
    within.set(node, fn);
  });
  return { parent, within };
}

/** The LocalStatement in `fn` (or the chunk) that declares `name` before `node`, with the value it starts with. */
function localDeclaration(name, node, context) {
  for (let fn = context.within.get(node); ; fn = context.within.get(fn)) {
    const scope = fn ?? context.chunk;
    if (fn?.parameters.some(parameter => isNamed(parameter, name))) {
      return { parameter: fn.parameters.findIndex(parameter => isNamed(parameter, name)), fn };
    }
    let found;
    walkLua(scope, (statement, owner) => {
      if (
        statement.type === 'LocalStatement' &&
        (owner ?? undefined) === (fn ?? undefined) &&
        statement.range[0] < node.range[0]
      ) {
        const index = statement.variables.findIndex(variable => isNamed(variable, name));
        if (index >= 0) {
          found = { statement, init: statement.init[index], fn };
        }
      }
    });
    if (found || !fn) {
      return found;
    }
  }
}

/**
 * The entity a push or listen is on: `own` the file's own entity (`inst`, `self.inst`), `held` one it keeps or
 * spawned (`inst._parent`, `self.minion`, a local set from one), `world` TheWorld, `other` any entity it was handed.
 */
function receiverKind(node, context) {
  if (node.type === 'MemberExpression' && isNamed(node.base, 'self') && node.identifier.name === 'inst') {
    return 'own';
  }
  if (isNamed(node, 'inst')) {
    return 'own';
  }
  const root = rootOf(node);
  if (isNamed(root, 'TheWorld') || isNamed(root, 'world')) {
    return 'world';
  }
  if (node.type === 'MemberExpression') {
    return isNamed(root, 'inst') || isNamed(root, 'self') ? 'held' : 'other';
  }
  if (node.type === 'Identifier' && node.isLocal) {
    const declared = localDeclaration(node.name, node, context);
    // The first parameter of a callback that listens to another entity is that entity.
    if (declared?.parameter === 0 && context.sources.has(declared.fn)) {
      return context.sources.get(declared.fn);
    }
    const init = declared?.init;
    if (init?.type === 'MemberExpression' && ['inst', 'self'].some(name => isNamed(rootOf(init), name))) {
      return 'held';
    }
    if (init && /CallExpression$/.test(init.type) && /Spawn/.test(luaText(context.source, init.base))) {
      return 'held';
    }
  }
  return 'other';
}

/** Whether `condition` holds only when `text` is not nil: `x`, `x ~= nil`, or either inside an `and` chain. */
function provesValue(condition, text, source) {
  if (!condition) {
    return false;
  }
  if (condition.type === 'LogicalExpression' && condition.operator === 'and') {
    return provesValue(condition.left, text, source) || provesValue(condition.right, text, source);
  }
  if (condition.type === 'BinaryExpression' && condition.operator === '~=') {
    return (
      [condition.left, condition.right].some(side => side.type !== 'NilLiteral' && luaText(source, side) === text) &&
      [condition.left, condition.right].some(side => side.type === 'NilLiteral')
    );
  }
  return luaText(source, condition) === text;
}

/** Whether `text` is dereferenced (`text.x`, `text:x()`) within `node`, outside any function inside it. */
function dereferences(node, text, source) {
  let found = false;
  walkLua(node, (inner, fn) => {
    if (inner.type === 'MemberExpression' && fn === undefined && luaText(source, inner.base) === text) {
      found = true;
    }
  });
  return found;
}

/**
 * Whether the code proves a field value not nil where it is pushed: the branch it is in tests it (or the expression a
 * local was set from), an earlier `if not x then return end` leaves it, or a statement that always runs before it
 * dereferences it, which Lua would have failed on. The type table does not narrow fields such as `self.target`.
 */
function provenValue(value, push, context) {
  const texts = [luaText(context.source, value)];
  if (value.type === 'Identifier' && value.isLocal) {
    const init = localDeclaration(value.name, value, context)?.init;
    if (init) {
      texts.push(luaText(context.source, init));
    }
  }
  const fn = context.within.get(push);
  for (let node = push, up = context.parent.get(node); up && node !== fn; node = up, up = context.parent.get(up)) {
    if ((up.type === 'IfClause' || up.type === 'ElseifClause') && up.body.includes(node)) {
      if (texts.some(text => provesValue(up.condition, text, context.source))) {
        return true;
      }
    }
    const body = up.body ?? (up.type === 'Chunk' ? up.body : undefined);
    const index = Array.isArray(body) ? body.indexOf(node) : -1;
    for (const statement of index > 0 ? body.slice(0, index) : []) {
      const always = ['LocalStatement', 'AssignmentStatement', 'CallStatement'].includes(statement.type)
        ? statement
        : statement.type === 'IfStatement'
          ? statement.clauses[0].condition
          : undefined;
      if (always && texts.some(text => dereferences(always, text, context.source))) {
        return true;
      }
      // `if not x then return end`
      const [clause] = statement.type === 'IfStatement' ? statement.clauses : [];
      if (
        clause?.condition.type === 'UnaryExpression' &&
        clause.condition.operator === 'not' &&
        statement.clauses.length === 1 &&
        clause.body.at(-1)?.type === 'ReturnStatement' &&
        texts.some(text => luaText(context.source, clause.condition.argument) === text)
      ) {
        return true;
      }
    }
    if (up === fn) {
      break;
    }
  }
  return false;
}

/** The fields of an event's data: a table constructor, or a local one with the fields the function sets on it. */
function dataFields(node, context) {
  if (!node || node.type === 'NilLiteral') {
    return { kind: 'none' };
  }
  const fieldsOf = table =>
    new Map(
      table.fields
        .filter(field => field.type === 'TableKeyString' || stringValue(field.key) !== undefined)
        .map(field => [field.key.name ?? stringValue(field.key), { value: field.value, always: true }]),
    );
  if (node.type === 'TableConstructorExpression') {
    return { kind: 'table', fields: fieldsOf(node) };
  }
  if (node.type === 'Identifier' && node.isLocal) {
    const declared = localDeclaration(node.name, node, context);
    if (declared?.parameter !== undefined) {
      return { kind: 'forward' };
    }
    if (declared?.init?.type === 'TableConstructorExpression') {
      const fields = fieldsOf(declared.init);
      const block = context.parent.get(declared.statement);
      walkLua(declared.fn ?? context.chunk, (statement, owner) => {
        if (statement.type !== 'AssignmentStatement' || owner !== declared.fn || statement.range[0] > node.range[0]) {
          return;
        }
        statement.variables.forEach((variable, index) => {
          if (variable.type === 'MemberExpression' && isNamed(variable.base, node.name) && variable.indexer === '.') {
            // A field set beside the declaration is always there; one set under a condition only sometimes.
            const always = context.parent.get(statement) === block;
            const known = fields.get(variable.identifier.name);
            // `data.a, data.b = f()` leaves the later fields without a node of their own.
            const value = statement.init[index] ?? { type: 'Unknown', range: variable.range, loc: variable.loc };
            fields.set(variable.identifier.name, { value, always: always || !!known?.always });
          }
        });
      });
      return { kind: 'table', fields };
    }
  }
  return { kind: 'opaque', text: luaText(context.source, node) };
}

/** The function a listener names: inline, or a local or file-level function of that name. */
function handlerFunction(node, context) {
  if (node?.type === 'FunctionDeclaration') {
    return node;
  }
  if (node?.type !== 'Identifier' && node?.type !== 'MemberExpression') {
    return undefined;
  }
  const name = luaText(context.source, node);
  return context.functions.get(name);
}

/** The fields a listener reads of its data, following the data into the file's functions it is passed to. */
function dataReads(fn, index, context, depth = 0, seen = new Set()) {
  const reads = new Map();
  const passes = [];
  const name = fn?.parameters[index]?.name;
  if (!name || seen.has(fn)) {
    return { reads, guarded: false, passes };
  }
  seen.add(fn);
  let guarded = false;
  walkLua(fn.body ? { type: 'Chunk', body: fn.body } : fn, node => {
    if (node.type === 'MemberExpression' && isNamed(node.base, name) && node.indexer === '.') {
      const lines = reads.get(node.identifier.name) ?? [];
      reads.set(node.identifier.name, [...lines, node.loc.start.line]);
    }
    const isData = side => isNamed(side, name);
    if (
      (node.type === 'BinaryExpression' &&
        ['~=', '=='].includes(node.operator) &&
        [node.left, node.right].some(isData)) ||
      (node.type === 'LogicalExpression' && isData(node.left)) ||
      ((node.type === 'IfClause' || node.type === 'ElseifClause') && isData(node.condition))
    ) {
      guarded = true;
    }
    if (/CallExpression$/.test(node.type) && depth < MAX_CALL_DEPTH) {
      callArguments(node).forEach((argument, position) => {
        const callee = isData(argument) && handlerFunction(node.base, context);
        if (isData(argument) && !callee && /^CommonHandlers\./.test(luaText(context.source, node.base))) {
          passes.push({ callee: luaText(context.source, node.base), position });
        }
        if (callee) {
          const inner = dataReads(callee, position, context, depth + 1, seen);
          for (const [field, lines] of inner.reads) {
            reads.set(field, [...(reads.get(field) ?? []), ...lines]);
          }
          guarded ||= inner.guarded;
          passes.push(...inner.passes);
        }
      });
    }
  });
  return { reads, guarded, passes };
}

/** The CommonHandlers function (`CommonHandlers.OnAttacked`) a node of commonstates.lua is inside, if any. */
function commonHandler(node, context) {
  for (let up = context.parent.get(node); up; up = context.parent.get(up)) {
    if (up.type === 'AssignmentStatement') {
      const target = up.variables[0];
      if (target?.type === 'MemberExpression' && isNamed(target.base, 'CommonHandlers')) {
        return target.identifier.name;
      }
    }
  }
  return undefined;
}

/**
 * The events of one file: `pushes` (event, line, receiver kind and text, data), `listeners` (event, line, kind,
 * whether it listens on another entity, the fields it reads), and what a prefab file sets up: the prefabs it defines,
 * the components it adds, the stategraphs and brains it uses and the CommonHandlers a stategraph calls.
 */
export function scanEventFile(file, source) {
  const chunk = parseLua(source);
  const context = { file, source, chunk, ...parents(chunk), functions: new Map(), sources: new Map() };
  walkLua(chunk, node => {
    if (node.type === 'FunctionDeclaration' && node.identifier) {
      context.functions.set(luaText(source, node.identifier), node);
    }
    if (node.type === 'LocalStatement' || node.type === 'AssignmentStatement') {
      node.init.forEach((init, index) => {
        if (init?.type === 'FunctionDeclaration' && node.variables[index]) {
          context.functions.set(luaText(source, node.variables[index]), init);
        }
      });
    }
  });
  // The callbacks that listen to another entity, with the kind of that entity, before any push is classified.
  walkLua(chunk, node => {
    const args = /CallExpression$/.test(node.type) ? callArguments(node) : [];
    const fn = args.length > 2 && methodName(node) === 'ListenForEvent' && handlerFunction(args[1], context);
    if (fn) {
      // An entity the code listens to is one it keeps track of, whatever handed it over.
      context.sources.set(
        fn,
        isNamed(args[2], 'inst') ? 'own' : receiverKind(args[2], context) === 'world' ? 'world' : 'held',
      );
    }
  });
  // `CommonHandlers.TryElectrocuteOnAttacked = try_electrocute_onattacked` names the same function.
  walkLua(chunk, node => {
    if (node.type === 'AssignmentStatement') {
      node.init.forEach((init, index) => {
        const fn = init?.type === 'Identifier' && context.functions.get(init.name);
        if (fn && node.variables[index]) {
          context.functions.set(luaText(source, node.variables[index]), fn);
        }
      });
    }
  });
  const pushes = [];
  const listeners = [];
  const setup = {
    prefabs: new Set(),
    components: new Set(),
    stategraphs: new Set(),
    brains: new Set(),
    handlers: new Set(),
  };
  walkLua(chunk, node => {
    if (!/CallExpression$/.test(node.type)) {
      return;
    }
    const args = callArguments(node);
    const method = methodName(node);
    const first = stringValue(args[0]);
    if (PUSH.has(method) && first !== undefined) {
      const receiver = node.base.base;
      pushes.push({
        event: first,
        line: node.loc.start.line,
        receiver: receiverKind(receiver, context),
        receiverText: luaText(source, receiver),
        data: dataFields(args[1], context),
        node,
      });
      const { data } = pushes.at(-1);
      for (const field of data.fields?.values() ?? []) {
        field.proven = !['NilLiteral', 'Unknown'].includes(field.value.type) && provenValue(field.value, node, context);
      }
    } else if (method === 'ListenForEvent' && first !== undefined) {
      const fn = handlerFunction(args[1], context);
      listeners.push({
        event: first,
        line: node.loc.start.line,
        kind: 'ListenForEvent',
        holder: receiverKind(node.base.base, context),
        // A third argument listens to another entity's events.
        source: args[2] && !isNamed(args[2], 'inst') ? receiverKind(args[2], context) : undefined,
        handler: fn ? `${file}:${fn.loc.start.line}` : args[1] ? luaText(source, args[1]) : 'none',
        ...dataReads(fn, 1, context),
      });
    } else if (isNamed(node.base, 'EventHandler') && first !== undefined) {
      const fn = handlerFunction(args[1], context);
      listeners.push({
        event: first,
        line: node.loc.start.line,
        kind: 'EventHandler',
        holder: 'own',
        common: file === 'stategraphs/commonstates.lua' ? commonHandler(node, context) : undefined,
        handler: fn ? `${file}:${fn.loc.start.line}` : args[1] ? luaText(source, args[1]) : 'none',
        ...dataReads(fn, 1, context),
      });
    } else if (isNamed(node.base, 'Prefab') && first !== undefined) {
      setup.prefabs.add(first);
    } else if (method === 'AddComponent' && first !== undefined) {
      setup.components.add(first);
    } else if (method === 'SetStateGraph' && args[0]) {
      // `(extra_data and extra_data.sg) or "SGspider"`: every name the argument can be.
      walkLua(args[0], inner => stringValue(inner) !== undefined && setup.stategraphs.add(stringValue(inner)));
    } else if (isNamed(node.base, 'require') && first?.startsWith('brains/')) {
      setup.brains.add(first.slice('brains/'.length));
    } else if (node.base.type === 'MemberExpression' && isNamed(node.base.base, 'CommonHandlers')) {
      setup.handlers.add(node.base.identifier.name);
    }
  });
  // What a function of the file, by the name other files call it, reads of its parameter `position`.
  const readsOf = (name, position) => {
    const fn = context.functions.get(name);
    return fn && dataReads(fn, position, context);
  };
  return { file, source, pushes, listeners, setup, readsOf };
}

/** Scans every Lua file below `root` once. A file luaparse cannot read is listed in `scanEvents.skipped`. */
export function scanEvents(root) {
  const scans = [];
  scanEvents.skipped = [];
  for (const file of luaFiles(root)) {
    try {
      scans.push(scanEventFile(file, readFileSync(join(root, file), 'utf8')));
    } catch (error) {
      scanEvents.skipped.push(`${file}: ${error.message}`);
    }
  }
  return scans;
}

/**
 * What sets up `prefab`: its prefab files and the components, stategraphs, brains and common handlers they name.
 * Components a helper adds (MakeMediumBurnableCharacter's burnable) are not followed.
 */
export function prefabSetup(scans, prefab) {
  const files = scans.filter(scan => scan.setup.prefabs.has(prefab));
  const join = key => new Set(files.flatMap(scan => [...scan.setup[key]]));
  const stategraphs = join('stategraphs');
  const handlers = new Set(
    scans.filter(scan => stategraphs.has(fileOwner(scan.file).name)).flatMap(scan => [...scan.setup.handlers]),
  );
  return {
    prefab,
    files: new Set(files.map(scan => scan.file)),
    components: join('components'),
    stategraphs,
    brains: join('brains'),
    handlers,
  };
}

/** Whether code of `file` runs for the prefab's own entity. */
function ownFileOf(file, setup) {
  const owner = fileOwner(file);
  return (
    setup.files.has(file) ||
    (owner.kind === 'component' && setup.components.has(owner.name)) ||
    (owner.kind === 'stategraph' && setup.stategraphs.has(owner.name)) ||
    (owner.kind === 'brain' && setup.brains.has(owner.name))
  );
}

/**
 * Whether a push can land on the prefab: one on any entity it was handed does, one on the pushing code's own entity
 * when that code runs for the prefab, as does one in a shared module (commonstates.lua, a behaviour), which may.
 * One on an entity the code keeps, spawned or TheWorld does not.
 */
export function pushReaches(scan, push, setup) {
  if (!setup) {
    return push.receiver !== 'world';
  }
  if (push.receiver === 'other') {
    return true;
  }
  if (push.receiver !== 'own') {
    return false;
  }
  return (
    ownFileOf(scan.file, setup) ||
    fileOwner(scan.file).kind === 'module' ||
    scan.file === 'stategraphs/commonstates.lua'
  );
}

/** Whether a listener hears the prefab's own events. */
function listenerHears(scan, listener, setup) {
  if (listener.source !== undefined || listener.holder !== 'own') {
    return !setup;
  }
  if (!setup) {
    return true;
  }
  return listener.common ? setup.handlers.has(listener.common) : ownFileOf(scan.file, setup);
}

/** The type of a field's value as the type table settles it: `nil` for a nil literal, undefined where it gives none. */
function valueType(scan, value, sourceRoot) {
  if (value.type === 'Unknown') {
    return undefined;
  }
  if (value.type === 'NilLiteral') {
    return 'undefined';
  }
  if (value.type === 'BooleanLiteral') {
    return 'boolean';
  }
  if (value.type === 'NumericLiteral') {
    return 'number';
  }
  if (value.type === 'StringLiteral') {
    return 'string';
  }
  try {
    const type = fileTypes(scan.file, scan.source, sourceRoot).typeOf(value);
    return type ? typeText(type) : undefined;
  } catch {
    return undefined;
  }
}

/** A type the code proves not nil loses its undefined. */
const provenType = (text, proven) =>
  proven && text
    ? text
        .split(' | ')
        .filter(part => part !== 'undefined')
        .join(' | ') || 'unknown'
    : text;

const mayBeNil = text => text !== undefined && /(^|\| )undefined( \||$)/.test(text);
const untyped = text => text === undefined || text === 'unknown';

/**
 * The event's data as it reaches `setup` (prefabSetup; every entity when undefined), against EntityEventData:
 * `pushes` each push that reaches with its fields' types, `excluded` the ones that do not (on an entity the code
 * keeps, or TheWorld), `listeners` those that hear it with the fields they read, `fields` every field pushed, read or
 * declared, and `issues` where the declaration and the Lua disagree.
 */
export function eventReport(scans, event, { setup, sourceRoot } = {}) {
  const pushes = [];
  const excluded = [];
  for (const scan of scans) {
    for (const push of scan.pushes.filter(push => push.event === event)) {
      const at = `${scan.file}:${push.line}`;
      if (!pushReaches(scan, push, setup)) {
        excluded.push({ at, receiver: `${push.receiver} ${push.receiverText}` });
        continue;
      }
      const fields =
        push.data.kind === 'table'
          ? new Map(
              [...push.data.fields].map(([name, field]) => [
                name,
                { always: field.always, type: provenType(valueType(scan, field.value, sourceRoot), field.proven) },
              ]),
            )
          : undefined;
      pushes.push({
        at,
        receiver: `${push.receiver} ${push.receiverText}`,
        data: push.data.kind,
        text: push.data.text,
        fields,
      });
    }
  }
  const common = scans.find(scan => scan.file === 'stategraphs/commonstates.lua');
  const listeners = scans.flatMap(scan =>
    scan.listeners
      .filter(listener => listener.event === event && listenerHears(scan, listener, setup))
      .map(listener => {
        const reads = new Map(listener.reads);
        let { guarded } = listener;
        // A stategraph that hands the data to a CommonHandlers function reads what that function reads.
        for (const pass of listener.passes) {
          const inner = common?.readsOf(pass.callee, pass.position);
          for (const [field, lines] of inner?.reads ?? []) {
            reads.set(field, [...(reads.get(field) ?? []), ...lines.map(line => `commonstates.lua:${line}`)]);
          }
          guarded ||= !!inner?.guarded;
        }
        return { at: `${scan.file}:${listener.line}`, kind: listener.kind, handler: listener.handler, reads, guarded };
      }),
  );
  const declared = eventDeclaration(event);
  const tables = pushes.filter(push => push.fields);
  const names = new Set([
    ...tables.flatMap(push => [...push.fields.keys()]),
    ...listeners.flatMap(listener => [...listener.reads.keys()]),
    ...(declared?.fields?.keys() ?? []),
  ]);
  const fields = [...names].sort().map(name => {
    const given = tables.filter(push => push.fields.has(name));
    return {
      name,
      declared: declared?.fields?.get(name),
      given: given.map(push => ({ at: push.at, ...push.fields.get(name) })),
      missing: tables.filter(push => !push.fields.has(name) || !push.fields.get(name).always).map(push => push.at),
      nil: given
        .filter(push => mayBeNil(push.fields.get(name).type))
        .map(push => ({ at: push.at, type: push.fields.get(name).type })),
      untyped: given.filter(push => untyped(push.fields.get(name).type)).map(push => push.at),
      readBy: listeners.filter(listener => listener.reads.has(name)).map(listener => listener.at),
    };
  });
  const issues = [];
  const none = pushes.filter(push => push.data === 'none');
  if (declared && !declared.optional && none.length) {
    issues.push({
      kind: 'data-absent',
      detail: 'declared required, pushed without data',
      at: none.map(push => push.at),
    });
  }
  if (!declared && pushes.length) {
    issues.push({ kind: 'undeclared-event', detail: 'EntityEventData does not list it', at: [] });
  }
  for (const field of fields) {
    if (declared?.fields && field.declared && !field.declared.optional) {
      const absent = [...field.missing, ...field.nil.filter(nil => nil.type === 'undefined').map(nil => nil.at)];
      if (absent.length) {
        issues.push({
          kind: 'required-absent',
          field: field.name,
          detail: 'declared required, left out or nil',
          at: absent,
        });
      }
      const maybe = field.nil.filter(nil => nil.type !== 'undefined');
      if (maybe.length) {
        issues.push({
          kind: 'required-maybe-nil',
          field: field.name,
          detail: 'declared required, given a value that may be nil',
          at: maybe.map(nil => `${nil.at} (${nil.type})`),
        });
      }
    }
    if (declared?.fields && !field.declared && field.given.length) {
      issues.push({
        kind: 'undeclared-field',
        field: field.name,
        detail: 'pushed, not declared',
        at: field.given.map(given => given.at),
      });
    }
    if (declared?.fields && !field.declared && !field.given.length && field.readBy.length) {
      issues.push({
        kind: 'read-not-pushed',
        field: field.name,
        detail: 'read, neither pushed nor declared',
        at: field.readBy,
      });
    }
  }
  return { event, declared, pushes, excluded, listeners, fields, issues };
}
