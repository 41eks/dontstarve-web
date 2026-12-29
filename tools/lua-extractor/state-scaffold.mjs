import ts from 'typescript';
import { isPortedSound } from './entity-calls.mjs';
import { PREFAB_MODULES, typeImports } from './scaffold-types.mjs';
import { entityFunction } from './public-calls.mjs';
import { scaffoldState } from './state-analysis.mjs';
import { parseLua, stringValue } from './lua-eval.mjs';
import { bindLua, memberOf, variableOf } from './lua-bindings.mjs';
import { typeChunk } from './node-types.mjs';
import { luaParameterNames, walkLua } from './lua-source.mjs';
import { draftExpression } from './scaffold-js-draft.mjs';
import { emitSourceScaffold, luaComment, scaffoldFunctionBody, todoHelper } from './stickhead-scaffold.mjs';
import { isTypedEvent } from './event-types.mjs';
import { eventDataType } from './lua-api-types.mjs';
import { UNIT_IMPORT } from './unit-hints.mjs';

/**
 * `State:<name>` or `State:@<line>`: the stategraph.lua `State{ ... }` table of an SG file, as one TS `State({ ... })`
 * in the form the ports in packages/stategraphs/src use. Callbacks receive the entity, as in stategraph.lua.
 */
export const STATE_SELECTOR = /^State:(?:@(\d+)|([\w-]+))$/;

/** The Lua callback fields of a State table, by the TS parameters StateDefinition gives them after `inst`. */
const CALLBACK_FIELDS = new Map([
  ['onenter', 'data'],
  ['onexit', 'nextState'],
  ['onupdate', 'dt'],
  ['ontimeout', undefined],
]);
const TIMELINE_FIELD = 'timeline';
const EVENTS_FIELD = 'events';

/** Every `State{ ... }` (or `State({ ... })`) table of a Lua source, in source order. */
export function stateTables(chunk) {
  const tables = [];
  walkLua(chunk, node => {
    const isState =
      (node.type === 'TableCallExpression' || node.type === 'CallExpression') && isGlobal(node.base, 'State');
    const table = node.type === 'TableCallExpression' ? node.arguments : node.arguments?.[0];
    if (isState && table?.type === 'TableConstructorExpression') {
      const name = table.fields.find(field => field.type === 'TableKeyString' && field.key.name === 'name');
      tables.push({ call: node, table, name: stringValue(name?.value) });
    }
  });
  return tables;
}

export function isGlobal(node, name) {
  return node?.type === 'Identifier' && node.name === name && !node.isLocal;
}

/** A timeline time made of numbers, FRAMES and + - * / only, so the draft compiles beside the FRAMES import. */
export function timeDraft(node) {
  if (node.type === 'NumericLiteral' && Number.isFinite(node.value)) {
    return String(node.value);
  }
  if (isGlobal(node, 'FRAMES')) {
    return 'FRAMES';
  }
  if (node.type === 'BinaryExpression' && ['+', '-', '*', '/'].includes(node.operator)) {
    const left = timeDraft(node.left);
    const right = timeDraft(node.right);
    return left !== undefined && right !== undefined ? `(${left} ${node.operator} ${right})` : undefined;
  }
  if (node.type === 'UnaryExpression' && node.operator === '-') {
    const argument = timeDraft(node.argument);
    return argument === undefined ? undefined : `-(${argument})`;
  }
  return undefined;
}

/** `CommonHandlers.X(...)`: a commonstates.lua builder the entry calls, or undefined. */
export function commonHandler(node) {
  return node.type === 'CallExpression' &&
    node.base.type === 'MemberExpression' &&
    node.base.indexer === '.' &&
    isGlobal(node.base.base, 'CommonHandlers')
    ? node.base.identifier.name
    : undefined;
}

/** A callback passed by reference (`PlayFootstep`, `fns.onenter`), which its own selector scaffolds. */
export function isReference(node) {
  return (
    (node?.type === 'Identifier' || (node?.type === 'MemberExpression' && node.indexer === '.')) &&
    draftExpression(node, null) !== undefined
  );
}

/** The Lua entity of a callback: the one that the graph drives. */
const ENTITY = Object.freeze({
  name: 'inst',
  kind: 'entity',
  type: 'PrefabInstance',
  optional: false,
  graph: 'inst.sg',
});

/**
 * The stategraph entries a scaffold writes as TS: TimeEvent / FrameEvent, EventHandler and the callbacks they hold,
 * with each callback over `inst` and its body scaffolded in place. `used` collects the stategraph.ts names the output
 * imports; holes are typed over the scaffold's `Inst` and `StateName`. A scaffold of the whole file gives `shared`,
 * what scaffoldFunctionBody knows of the file's functions, and `handlers`, how it writes a call of a CommonHandlers builder.
 */
export function graphEntries(
  source,
  { file, todo, regions = [], stateHints, luaRoot, types = '', instType = ENTITY.type, shared = {}, handlers },
) {
  const used = new Set();
  const componentTypes = new Map();
  const header = new Set();
  let hasTodo = false;
  const hole = (line, type) => {
    hasTodo = true;
    return `${todo}<${type}>(${line})`;
  };
  /** An entry's Lua source; an entry spanning lines keeps its first one, as its callback's statements follow. */
  const head = node => luaComment(source, node).split('\n')[0];

  /** A Lua callback as a TS arrow: `inst` first, then the Lua parameters after the entity under their Lua names. */
  const callback = (fn, extra = [], returnType = 'void') => {
    const [entity, ...rest] = luaParameterNames(fn);
    const names = [
      'inst',
      ...rest.slice(0, extra.length).map((luaName, index) => (luaName === 'inst' ? extra[index] : luaName)),
    ];
    const scope = {
      self: null,
      names: new Map(entity ? [[entity, 'inst']] : []),
    };
    const body = scaffoldFunctionBody(source, fn, {
      todo,
      ...shared,
      returnType,
      unexecuted: regions,
      jsDraft: true,
      self: scope,
      scope: new Map([
        ...(entity ? [[entity, { ...ENTITY, type: instType }]] : []),
        ...rest
          .slice(0, extra.length)
          .map((luaName, index) => [
            luaName,
            { name: names[index + 1], ...(extra[index] === 'dt' ? { kind: 'number', type: 'number' } : {}) },
          ]),
      ]),
      stateHints,
      luaRoot,
      file,
    });
    body.componentTypes.forEach((module, name) => componentTypes.set(name, module));
    hasTodo ||= body.hasTodo;
    const notes = body.header.filter(note => {
      if (note.includes(UNIT_IMPORT) || note.startsWith('// AnimDone()')) {
        header.add(note);
        return false;
      }
      return true;
    });
    const dropped = rest.slice(extra.length);
    const extraNote = dropped.length
      ? [`// Lua ${fn.loc.start.line}: StateDefinition passes no ${dropped.join(', ')}.`]
      : [];
    const parameters = names.length === 1 ? 'inst' : `(${names.join(', ')})`;
    // Lua comments and an inner callback's own inst do not count as uses of this callback's arguments.
    const unread = new Set(names);
    const code = ts.createSourceFile('callback.ts', body.statements, ts.ScriptTarget.Latest);
    function visit(node) {
      if (ts.isFunctionLike(node)) {
        return;
      }
      if (ts.isPropertyAccessExpression(node)) {
        visit(node.expression);
        return;
      }
      if (ts.isIdentifier(node)) {
        unread.delete(node.text);
      }
      ts.forEachChild(node, visit);
    }
    visit(code);
    const unused = unread.size ? `void [${[...unread].join(', ')}];` : '';
    return `${parameters} => {\n${[...notes, ...extraNote, unused, body.statements].filter(Boolean).join('\n')}\n}`;
  };

  /**
   * A referenced callback stays a TODO until its function is ported. `passed` is the type of the first of `extra`, which
   * a function that takes it, or a union with it, accepts.
   */
  const referenced = (fn, extra = [], returnType = 'void', passed = undefined) => {
    const known = shared.functionNames?.get(variableOf(fn) ?? memberOf(fn));
    if (known?.types?.[0] === instType && known.parameters <= extra.length + 1 && !known.takesWorld) {
      const taken = extra.slice(0, known.parameters - 1);
      if (
        known.types.slice(1).every((type, i) => type === 'unknown' || (i === 0 && type.split(' | ').includes(passed)))
      ) {
        const call = `${known.name}(${['inst', ...taken].join(', ')})`;
        const result = returnType === 'void' ? call : `${call} as ${returnType}`;
        return `${taken.length ? `(${['inst', ...taken].join(', ')})` : 'inst'} => ${result}`;
      }
    }
    const module = extra.length ? undefined : entityFunction(fn, file);
    if (module) {
      componentTypes.set(fn.name, module);
      return `inst => ${fn.name}(inst)`;
    }
    const names = ['inst', ...extra];
    const parameters = names.length === 1 ? 'inst' : `(${names.join(', ')})`;
    const call = `${draftExpression(fn, null)}(${['inst', ...extra].join(', ')})`;
    return `${parameters} => {
void [${names.join(', ')}];
// Lua ${fn.loc.start.line}: ${luaComment(source, fn)
      .split('\n')[0]
      .replace(/^\/\/ Lua \d+: /, '')}, which its own selector scaffolds
${stateHints?.strict ? '' : `// JS draft: ${call};\n`}${returnType === 'void' ? '' : 'return '}${hole(fn.loc.start.line, returnType)};
}`;
  };

  /** A `CommonHandlers.X(...)` entry: the call drafted, the builder's selector named, and a typed hole. */
  const builder = (entry, name, type) => {
    const call = handlers?.(entry, name);
    if (call) {
      return call;
    }
    used.add(type);
    const args = entry.arguments.map(arg => draftExpression(arg, null));
    const draft =
      !stateHints?.strict && args.every(arg => arg !== undefined)
        ? `// JS draft: CommonHandlers.${name}(${args.join(', ')})\n`
        : '';
    return `// CommonHandlers.${name}: scaffold it with 'stategraphs/commonstates.lua#CommonHandlers.${name}'.\n${draft}${hole(entry.loc.start.line, `${type}<Inst, StateName>`)}`;
  };

  /** A timeline entry's TS, without its trailing comma. */
  const timelineEntry = entry => {
    const comment = head(entry);
    const handler = commonHandler(entry);
    if (handler !== undefined) {
      return `${comment}\n${builder(entry, handler, 'TimelineEvent')}`;
    }
    if (entry.type === 'CallExpression' && entry.base.type === 'Identifier' && !entry.base.isLocal) {
      const [time, fn] = entry.arguments;
      const kind = entry.base.name;
      const frames = kind === 'FrameEvent' || kind === 'SoundFrameEvent';
      const drafted = time && timeDraft(time);
      const seconds = drafted === undefined ? undefined : frames ? `${drafted} * FRAMES` : drafted;
      if ((kind === 'TimeEvent' || kind === 'FrameEvent') && (fn?.type === 'FunctionDeclaration' || isReference(fn))) {
        used.add('TimeEvent');
        if (seconds?.includes('FRAMES')) {
          used.add('FRAMES');
        }
        const at = seconds ?? hole(time.loc.start.line, 'number');
        return `${comment}\nTimeEvent${types}(${at}, ${fn.type === 'FunctionDeclaration' ? callback(fn) : referenced(fn)})`;
      }
      if (kind === 'SoundTimeEvent' || kind === 'SoundFrameEvent') {
        const sound = stringValue(fn);
        if (seconds !== undefined && isPortedSound(sound)) {
          used.add('TimeEvent');
          if (seconds.includes('FRAMES')) {
            used.add('FRAMES');
          }
          return `${comment}\nTimeEvent${types}(${seconds}, inst => inst.SoundEmitter!.PlaySound(${JSON.stringify(sound)}))`;
        }
        const draft =
          !stateHints?.strict && seconds !== undefined && sound !== undefined
            ? `// JS draft: TimeEvent(${seconds}, inst => inst.SoundEmitter!.PlaySound(${JSON.stringify(sound)}))\n`
            : '';
        used.add('TimelineEvent');
        return `${comment}\n${draft}${hole(entry.loc.start.line, 'TimelineEvent<Inst, StateName>')}`;
      }
    }
    used.add('TimelineEvent');
    return `${comment}\n${hole(entry.loc.start.line, 'TimelineEvent<Inst, StateName>')}`;
  };

  /** An events entry's TS, without its trailing comma. */
  const eventEntry = entry => {
    const comment = head(entry);
    const handler = commonHandler(entry);
    if (handler !== undefined) {
      return `${comment}\n${builder(entry, handler, 'StateEvent')}`;
    }
    if (entry.type === 'CallExpression' && isGlobal(entry.base, 'EventHandler')) {
      const [event, fn] = entry.arguments;
      const eventName = event && stringValue(event);
      if (eventName !== undefined && (fn?.type === 'FunctionDeclaration' || isReference(fn))) {
        used.add('EventHandler');
        const arrow =
          fn.type === 'FunctionDeclaration'
            ? callback(fn, ['data'])
            : referenced(fn, ['data'], 'void', eventDataType(eventName));
        // With the first type arguments given, TS infers no event: without its name the data is unknown.
        const handled =
          arrow.startsWith('(') && isTypedEvent(eventName)
            ? types.replace(/>$/, `, ${JSON.stringify(eventName)}>`)
            : types;
        return `${comment}\nEventHandler${handled}(${JSON.stringify(eventName)}, ${arrow})`;
      }
    }
    used.add('StateEvent');
    return `${comment}\n${hole(entry.loc.start.line, 'StateEvent<Inst, StateName>')}`;
  };

  /** Whether an entry is one timelineEntry / eventEntry writes as a call rather than one hole. */
  const isEntry = node =>
    node?.type === 'CallExpression' &&
    (['TimeEvent', 'FrameEvent', 'EventHandler'].some(kind => isGlobal(node.base, kind)) ||
      commonHandler(node) !== undefined);

  /** The imports and placeholder types the entries need. */
  const preamble = (text, { stateNames } = {}) => {
    if (componentTypes.delete('FRAMES') && /\bFRAMES\b/.test(text.replace(/^\s*\/\/.*$/gm, ''))) {
      used.add('FRAMES');
    }
    const graphTypes = ['StateDefinition', 'StateEvent', 'TimelineEvent'].filter(type => used.has(type));
    const valueImports = ['EventHandler', 'FRAMES', 'State', 'TimeEvent'].filter(value => used.has(value));
    const imports = [...valueImports, ...graphTypes.map(type => `type ${type}`)].join(', ');
    const union = stateNames?.size ? [...stateNames].map(state => JSON.stringify(state)).join(' | ') : 'string';
    // The placeholders only matter where a hole is typed over them.
    const typed = /<Inst\b/.test(text);
    return `${[...header].join('\n')}
import { ${imports} } from './stategraph';
${typeImports(`${text}\n${typed ? 'PrefabInstance' : ''}`, '../../componets/src/entityEvents', [...PREFAB_MODULES, ...componentTypes])}
${
  typed
    ? `
/** The entity the graph drives (\`inst\`): replace with the class of its prefab. */
type Inst = PrefabInstance;
/** ${stateNames ? 'This state and the states it goes to' : 'The graph’s states'}: replace with the graph's state name union. */
type StateName = ${union};
`
    : ''
}`;
  };

  return {
    used,
    hole,
    head,
    callback,
    referenced,
    timelineEntry,
    eventEntry,
    isEntry,
    preamble,
    componentTypes,
    header,
    get hasTodo() {
      return hasTodo;
    },
  };
}

/**
 * A function scaffold for an SG file (emitSourceScaffold), where a builder such as commonstates.lua's
 * `CommonHandlers.OnNoSleepAnimOver` returns `EventHandler(...)` or `TimeEvent(...)`: that return is written as the TS
 * call with its callback over `inst` scaffolded in place, instead of one hole.
 */
export function emitGraphFunctionScaffold(
  source,
  file,
  selector,
  unexecuted = [],
  { stateHints, stateDrafts, luaRoot } = {},
) {
  let entries;
  let text = '';
  const output = emitSourceScaffold(source, file, selector, unexecuted, {
    stateHints,
    stateDrafts,
    extension: (todo, hints) => {
      entries = graphEntries(source, {
        file,
        todo,
        stateHints: hints,
        luaRoot,
        // Nothing around a returned entry says what its callback gets.
        types: '<Inst, StateName>',
        regions: unexecuted.filter(region => region.file === file),
      });
      return {
        renderReturn(statement) {
          const [value] = statement.arguments;
          if (statement.arguments.length !== 1 || !entries.isEntry(value)) {
            return undefined;
          }
          const kind = value.base.type === 'Identifier' ? value.base.name : undefined;
          const code =
            commonHandler(value) === undefined && kind === 'EventHandler'
              ? entries.eventEntry(value)
              : commonHandler(value) === undefined
                ? entries.timelineEntry(value)
                : undefined;
          if (code === undefined) {
            return undefined;
          }
          // The entry's head comment, then `return <call>;`.
          const [comment, ...rest] = code.split('\n');
          text += `${rest.join('\n')}\n`;
          return `${comment.replace(/^(\/\/ Lua [\d-]+: )/, '$1return ')}\nreturn ${rest.join('\n')};`;
        },
        get hasTodo() {
          return entries.hasTodo;
        },
        preamble: () => (entries.used.size ? entries.preamble(text) : ''),
      };
    },
  });
  return output;
}

/** The scaffold of one State table; `unexecuted` as for emitSourceScaffold. */
export function emitStateScaffold(source, file, selector, unexecuted = [], { stateHints, stateDrafts, luaRoot } = {}) {
  const [, line, stateName] = STATE_SELECTOR.exec(selector) ?? [];
  const chunk = parseLua(source);
  typeChunk(chunk, file, source, luaRoot);
  bindLua(chunk);
  const tables = stateTables(chunk);
  const matches = tables.filter(({ call, name }) => (line ? call.loc.start.line === Number(line) : name === stateName));
  if (matches.length !== 1) {
    const named = tables
      .filter(({ name }) => name !== undefined)
      .map(({ name }) => name)
      .join(', ');
    throw new Error(
      matches.length
        ? `Ambiguous ${file}#${selector}: use ${matches.map(({ call }) => `State:@${call.loc.start.line}`).join(', ')}`
        : `No State table ${file}#${selector}. States written as tables: ${named || 'none'}. CommonStates.Add* states ` +
          'have no table here: scaffold their commonstates.lua functions.',
    );
  }
  const [{ call, table, name }] = matches;
  const todo = 'TODO';
  const entries = graphEntries(source, {
    file,
    todo,
    stateHints: scaffoldState(source, file, chunk, { stateHints, stateDrafts, luaRoot }),
    regions: unexecuted.filter(region => region.file === file),
    luaRoot,
  });
  entries.used.add('State');
  const stateNames = new Set([...(name === undefined ? [] : [name]), ...namedStates(table)]);
  const fields = stateFields(source, { table, name }, entries);

  const label = name ?? `@${call.loc.start.line}`;
  const exportName =
    name !== undefined && /^[A-Za-z_]\w*$/.test(name) ? `${name}_state` : `state_L${call.loc.start.line}`;
  return `// Scaffold from ${file}:${call.loc.start.line} (State ${label}).
// Callbacks receive the entity and access its state graph through inst.sg.
${entries.preamble(`State<Inst, StateName>\n${fields.join('\n')}`, { stateNames })}
${entries.hasTodo ? todoHelper(todo, file) : ''}
export const ${exportName} = State<Inst, StateName>({
${fields.join('\n')}
});
`;
}

/** The names that the GoToState calls of a State table use, and those its onexit compares. */
export function namedStates(table) {
  const stateNames = new Set();
  walkLua(table, node => {
    if (
      node.type === 'CallExpression' &&
      node.base.type === 'MemberExpression' &&
      node.base.identifier.name === 'GoToState'
    ) {
      const target = node.arguments[0] && stringValue(node.arguments[0]);
      if (target !== undefined) {
        stateNames.add(target);
      }
    }
  });
  // onexit compares the state that comes next, which TS takes only from the union.
  for (const { key, value: fn } of table.fields.filter(({ type }) => type === 'TableKeyString')) {
    const next = key.name === 'onexit' && fn.type === 'FunctionDeclaration' ? fn.parameters[1]?.name : undefined;
    if (next !== undefined) {
      walkLua(fn.body, node => {
        const sides =
          node.type === 'BinaryExpression' && ['==', '~='].includes(node.operator) ? [node.left, node.right] : [];
        const compared = sides.some(side => side.name === next) && sides.map(stringValue).find(Boolean);
        if (compared) {
          stateNames.add(compared);
        }
      });
    }
  }
  return stateNames;
}

/** The fields of a `State({ ... })` call for a Lua State table, with `entries` (graphEntries). */
export function stateFields(source, { table, name }, entries) {
  const { used, hole, head, callback, referenced, timelineEntry, eventEntry } = entries;
  /** A field value this scaffold cannot write: its Lua source and a typed hole. */
  const field = (key, value, type, note = '') =>
    `// Lua ${luaRange(value)}: ${key} = …${note}\n${key}: ${hole(value.loc.start.line, type)},`;

  const list = (key, value, entry, type) => {
    if (value.type !== 'TableConstructorExpression' || !value.fields.every(item => item.type === 'TableValue')) {
      used.add(type);
      return field(key, value, `readonly ${type}<Inst, StateName>[]`);
    }
    return `${key}: [\n${value.fields.map(item => `${entry(item.value)},`).join('\n')}\n],`;
  };

  return table.fields.map((item, index) => {
    if (item.type !== 'TableKeyString') {
      return `// Lua ${luaRange(item)}: not a StateDefinition field.\n${commentOut(luaComment(source, item))}`;
    }
    const key = item.key.name;
    const value = item.value;
    // A Lua table constructor keeps the last value of a repeated key (SGworm_boss_head's eat sets onexit twice).
    const later = table.fields
      .slice(index + 1)
      .find(other => other.type === 'TableKeyString' && other.key.name === key);
    if (later) {
      return `// Lua ${luaRange(item)}: replaced by the ${key} at Lua ${later.loc.start.line}.\n${commentOut(luaComment(source, item))}`;
    }
    if (key === 'name') {
      return name === undefined ? field(key, value, 'StateName') : `name: ${JSON.stringify(name)},`;
    }
    if (key === 'tags') {
      const tags =
        value.type === 'TableConstructorExpression' && value.fields.every(tag => tag.type === 'TableValue')
          ? value.fields.map(tag => stringValue(tag.value))
          : undefined;
      return tags && tags.every(tag => tag !== undefined)
        ? `tags: ${JSON.stringify(tags)},`
        : field(key, value, 'readonly string[]');
    }
    if (CALLBACK_FIELDS.has(key)) {
      const extra = CALLBACK_FIELDS.get(key) ? [CALLBACK_FIELDS.get(key)] : [];
      if (value.type === 'FunctionDeclaration') {
        return `${head(item)}\n${key}: ${callback(value, extra)},`;
      }
      // `onenter = onenterfrozen`: an arrow that calls the function, which its own selector scaffolds.
      if (isReference(value)) {
        return `${head(item)}\n${key}: ${referenced(value, extra)},`;
      }
      used.add('StateDefinition');
      return field(key, value, `NonNullable<StateDefinition<Inst, StateName>['${key}']>`);
    }
    if (key === TIMELINE_FIELD) {
      return list(key, value, timelineEntry, 'TimelineEvent');
    }
    if (key === EVENTS_FIELD) {
      return list(key, value, eventEntry, 'StateEvent');
    }
    return `// Lua ${luaRange(item)}: ${key} has no StateDefinition field.\n${commentOut(luaComment(source, item))}`;
  });
}

export function luaRange({ loc: { start, end } }) {
  return start.line === end.line ? `${start.line}` : `${start.line}-${end.line}`;
}

/** A Lua comment block whose first line is its `// Lua n:` label: kept as plain source under the note above it. */
export function commentOut(comment) {
  return comment.replace(/^\/\/ Lua [\d-]+: /, '//   ');
}
