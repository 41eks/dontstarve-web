/**
 * `--scaffold stategraphs/SGpig.lua`: a whole SG file as one TS module. Its functions are those of emitPrefabScaffold,
 * which take the graph's entity as `Context`. Its tables of states, events and action handlers, the CommonStates calls that
 * add to them and the returned `StateGraph(...)` are code as in the ports of packages/stategraphs/src.
 */
import ts from 'typescript';

import { builtStates, luaBuilder, portedBuilder } from './common-states.mjs';
import { knownArgument } from './entity-calls.mjs';
import { stringValue } from './lua-eval.mjs';
import { walkLua } from './lua-source.mjs';
import { emitPrefabScaffold } from './prefab-scaffold.mjs';
import { jsName } from './scaffold-js-syntax.mjs';
import {
  commentOut,
  commonHandler,
  graphEntries,
  isGlobal,
  isReference,
  luaRange,
  namedStates,
  stateFields,
  stateTables,
  timeDraft,
} from './state-scaffold.mjs';
import { luaComment } from './stickhead-scaffold.mjs';
import { memberOf, variableOf } from './type-solver.mjs';

const GRAPH_FILE = /^stategraphs\/[\w-]+\.lua$/;
export const isGraphScaffold = value => GRAPH_FILE.test(value);

/** The tables of a graph: the Lua constructors of their entries and the TS type of one. */
const ROLES = {
  states: { calls: ['State'], type: 'StateDefinition' },
  events: { calls: ['EventHandler'], type: 'StateEvent' },
  actionhandlers: { calls: ['ActionHandler'], type: 'StateActionHandler' },
  timeline: { calls: ['TimeEvent', 'FrameEvent', 'SoundTimeEvent', 'SoundFrameEvent'], type: 'TimelineEvent' },
};
/** The builders whose TS port needs a locomotor. */
const LOCOMOTION = /\.(?:OnLocomote|AddWalkStates|AddRunStates|AddIdle|AddSimpleActionState)$/;
const SLEEP_EX = /\.(?:OnSleepEx|OnWakeEx|AddSleepExStates)$/;

const isCall = node => ['CallExpression', 'TableCallExpression', 'StringCallExpression'].includes(node?.type);
const argumentsOf = node => (Array.isArray(node.arguments) ? node.arguments : [node.arguments ?? node.argument]);

/** `CommonStates.AddIdle` for a call of that builder. */
function builderName(node) {
  const { base } = node ?? {};
  return isCall(node) &&
    base.type === 'MemberExpression' &&
    base.indexer === '.' &&
    ['CommonStates', 'CommonHandlers'].some(name => isGlobal(base.base, name))
    ? `${base.base.name}.${base.identifier.name}`
    : undefined;
}

function roleOfItem(node) {
  const [role] =
    Object.entries(ROLES).find(([, { calls }]) => isCall(node) && calls.some(name => isGlobal(node.base, name))) ?? [];
  return role ?? (commonHandler(node) === undefined ? undefined : 'events');
}

/** The local functions and functions of tables of the file: variable or member → node, without those written twice. */
function namedFunctions(chunk) {
  const found = new Map();
  const twice = new Set();
  const add = (target, fn) => {
    const id = variableOf(target) ?? memberOf(target);
    if (id === undefined) {
      return;
    }
    if (found.has(id)) {
      twice.add(id);
    }
    found.set(id, fn);
  };
  walkLua(chunk, node => {
    if (node.type === 'FunctionDeclaration' && node.identifier) {
      add(node.identifier, node);
    }
    if (node.type === 'LocalStatement' || node.type === 'AssignmentStatement') {
      node.variables.forEach((target, index) => {
        const value = node.init[index];
        if (value?.type === 'FunctionDeclaration') {
          add(target, value);
        } else if (node.type === 'AssignmentStatement' && variableOf(target) !== undefined) {
          twice.add(variableOf(target));
        }
      });
    }
  });
  twice.forEach(id => found.delete(id));
  return found;
}

/** The callbacks that a graph calls with its entity: those of its states, events, action handlers and timelines. */
function graphCallbacks(chunk) {
  const found = [];
  const states = new Set(stateTables(chunk).map(({ table }) => table));
  walkLua(chunk, node => {
    if (isCall(node)) {
      const args = argumentsOf(node);
      if (['TimeEvent', 'FrameEvent', 'EventHandler'].some(name => isGlobal(node.base, name))) {
        found.push(args[1]);
      } else if (isGlobal(node.base, 'ActionHandler')) {
        found.push(args[1], args[2]);
      }
    }
    if (states.has(node)) {
      for (const { key, value } of node.fields) {
        if (['onenter', 'onexit', 'onupdate', 'ontimeout'].includes(key?.name)) {
          found.push(value);
        }
      }
    }
  });
  return found.filter(Boolean);
}

/**
 * Marks the functions of the file whose first parameter is the graph's entity: the graph calls them with it, or a
 * function that has it passes it, and no call in the file passes anything else.
 */
function markEntities(chunk, callbacks) {
  const functions = namedFunctions(chunk);
  const functionOf = node =>
    node?.type === 'FunctionDeclaration' ? node : functions.get(variableOf(node) ?? memberOf(node));
  const reassigned = new Set();
  const calls = [];
  walkLua(chunk, node => {
    if (node.type === 'AssignmentStatement') {
      node.variables.forEach(target => reassigned.add(variableOf(target)));
    }
    if (node.type === 'CallExpression') {
      calls.push(node);
    }
  });
  const entities = new Set();
  const marked = new Set();
  const mark = fn => {
    const [first] = fn?.parameters ?? [];
    if (first?.type !== 'Identifier' || marked.has(fn) || reassigned.has(variableOf(first))) {
      return;
    }
    marked.add(fn);
    entities.add(variableOf(first));
  };
  graphCallbacks(chunk).forEach(node => mark(functionOf(node)));
  const isEntity = node => node?.type === 'Identifier' && entities.has(variableOf(node));
  for (let size = -1; size !== marked.size; ) {
    size = marked.size;
    for (const { base, arguments: args } of calls) {
      if (isEntity(args[0])) {
        mark(functionOf(base));
      }
      const method = base.type === 'MemberExpression' && base.indexer === ':' ? base.identifier.name : undefined;
      if (['DoTaskInTime', 'DoPeriodicTask'].includes(method) && isEntity(base.base)) {
        mark(functionOf(args[1]));
      }
    }
  }
  // A function that another entity is passed to as well may read that one's graph.
  const shared = new Set();
  for (const { base, arguments: args } of calls) {
    const fn = functionOf(base);
    if (marked.has(fn) && !isEntity(args[0])) {
      shared.add(fn);
    }
  }
  for (const fn of marked) {
    const known = callbacks.get(fn);
    if (!known?.instance) {
      callbacks.set(fn, {
        slot: known?.slot,
        instance: { type: shared.has(fn) ? 'PrefabInstance' : 'Context', members: undefined },
        graph: !shared.has(fn),
      });
    }
  }
}

/** The strings that a function gives as a result, `return cond and "a" or "b"`. */
function returnedStrings(fn) {
  const found = [];
  const add = node => {
    if (node?.type === 'LogicalExpression') {
      add(node.left);
      add(node.right);
    } else {
      found.push(stringValue(node));
    }
  };
  walkLua(fn.body, node => {
    if (node.type === 'ReturnStatement') {
      add(node.arguments[0]);
    }
  });
  return found.filter(Boolean);
}

/** What a whole SG file adds to the functions that emitPrefabScaffold writes. */
function graphModule(file, luaRoot) {
  const render = (source, chunk, shared) => {
    const { todo, functionNames } = shared;
    const builders = new Set();
    const ported = new Set();
    const texts = [];
    const tables = new Map();
    const values = new Set();
    const last = chunk.body.at(-1);
    const graphCall =
      last?.type === 'ReturnStatement' && last.arguments.length === 1 && isGlobal(last.arguments[0].base, 'StateGraph')
        ? last.arguments[0]
        : undefined;
    const [title, ...parts] = graphCall ? argumentsOf(graphCall) : [];
    const [statesPart, eventsPart, defaultState, actionsPart] = parts;
    const rolesByVariable = new Map(
      [
        [statesPart, 'states'],
        [eventsPart, 'events'],
        [actionsPart, 'actionhandlers'],
      ].flatMap(([node, role]) => (node && variableOf(node) !== undefined ? [[variableOf(node), role]] : [])),
    );

    const call = (name, args) => {
      builders.add(name);
      values.add(name.split('.')[0]);
      const { typeArguments } = portedBuilder(name);
      return `${name}<${typeArguments.join(', ')}>(${args.join(', ')})`;
    };
    const unporteds = name =>
      `// ${name} has no TS port: scaffold it with 'stategraphs/commonstates.lua#${name}' and add it to commonstates.ts.`;

    /** The arguments of a ported builder: `{ args, notes }`. A parameter that TS names otherwise takes no Lua value. */
    const builderArguments = (name, given, line) => {
      const { parameters } = portedBuilder(name);
      const lua = luaBuilder(name, luaRoot)?.parameters;
      const notes = [];
      const matches = index =>
        parameters[index] &&
        (!lua || parameters[index].name === lua[index] || lua[index]?.startsWith(`${parameters[index].name}_`));
      given.forEach((node, index) => {
        if (
          node.type !== 'NilLiteral' &&
          (!matches(index) || parameters[index].type.kind === ts.SyntaxKind.UndefinedKeyword)
        ) {
          notes.push(
            `// Not ported: ${name} of commonstates.ts takes no ${lua?.[index] ?? `argument ${index + 1}`}.\n${commentOut(luaComment(source, node))}`,
          );
        }
      });
      const args = parameters.map(({ type, optional }, index) => {
        const node = matches(index) ? given[index] : undefined;
        const isNil = !node || node.type === 'NilLiteral' || type.kind === ts.SyntaxKind.UndefinedKeyword;
        return isNil && optional ? undefined : builderValue(type, isNil ? undefined : node, { name, notes, line });
      });
      while (args.length && args.at(-1) === undefined) {
        args.pop();
      }
      return { args: args.map(arg => arg ?? 'undefined'), notes };
    };
    const typeText = type => {
      const text = type.getText();
      return ['Name', 'N'].includes(text)
        ? 'StateName'
        : /^(?:string|number|boolean|string\[\])$/.test(text)
          ? text
          : 'never';
    };
    /** One value for a parameter of a builder, or a hole of its type. */
    const builderValue = (type, node, context) => {
      const line = node?.loc.start.line ?? context.line;
      const text = type.getText();
      if (ts.isTypeLiteralNode(type)) {
        if (node && node.type !== 'TableConstructorExpression') {
          return entries.hole(line, 'never');
        }
        return builderTable(type, node, context);
      }
      if (text.startsWith('Timeline<')) {
        if (!node) {
          return '[]';
        }
        const table = tables.get(variableOf(node));
        if (table?.role === 'timeline') {
          return table.name;
        }
        return node.type === 'TableConstructorExpression' &&
          node.fields.every(({ type: kind }) => kind === 'TableValue')
          ? list(node, 'timeline')
          : entries.hole(line, 'never');
      }
      if (text.startsWith('StateDefinition<')) {
        const table = node && tables.get(variableOf(node));
        return table?.role === 'states' ? table.name : entries.hole(line, 'never');
      }
      if (ts.isFunctionTypeNode(type)) {
        const known = node && functionNames.get(variableOf(node) ?? memberOf(node));
        const fits = known?.types.length === 1 && known.types[0] === 'Context' && !known.takesWorld;
        return fits ? known.name : entries.hole(line, 'never');
      }
      if (!node) {
        return entries.hole(line, typeText(type));
      }
      const string = stringValue(node);
      if (string !== undefined && ['string', 'Name', 'N'].includes(text)) {
        return JSON.stringify(string);
      }
      const isFlag = text === 'boolean' || [ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword].includes(type.kind);
      if (node.type === 'BooleanLiteral' && isFlag) {
        return String(node.value);
      }
      const time = text === 'number' ? timeDraft(node) : undefined;
      if (time !== undefined) {
        return time;
      }
      const strings =
        text === 'string[]' && node.type === 'TableConstructorExpression'
          ? node.fields.map(({ type: kind, value }) => (kind === 'TableValue' ? stringValue(value) : undefined))
          : [undefined];
      return strings.includes(undefined)
        ? entries.hole(line, isFlag ? 'boolean' : typeText(type))
        : JSON.stringify(strings);
    };
    const builderTable = (type, node, context) => {
      const members = new Map(type.members.filter(ts.isPropertySignature).map(member => [member.name.text, member]));
      const written = [];
      const seen = new Set();
      for (const field of node?.fields ?? []) {
        const key = field.type === 'TableKeyString' ? field.key.name : undefined;
        const member = members.get(key);
        if (field.value.type === 'NilLiteral') {
          continue;
        }
        if (!member || seen.has(key)) {
          context.notes.push(
            `// Not ported: ${context.name} of commonstates.ts takes no ${key ?? 'such field'}.\n${commentOut(luaComment(source, field))}`,
          );
          continue;
        }
        seen.add(key);
        written.push(`// Lua ${luaRange(field)}: ${key}\n${key}: ${builderValue(member.type, field.value, context)},`);
      }
      for (const [key, member] of members) {
        if (!member.questionToken && !seen.has(key)) {
          written.push(`// The Lua gives no ${key}.\n${key}: ${builderValue(member.type, undefined, context)},`);
        }
      }
      return written.length ? `{\n${written.join('\n')}\n}` : '{}';
    };

    const entries = graphEntries(source, {
      file,
      todo,
      stateHints: shared.stateHints,
      luaRoot,
      types: '<Context, StateName>',
      contextType: 'Context',
      shared,
      handlers(entry, name) {
        const full = `CommonHandlers.${name}`;
        if (!portedBuilder(full)) {
          return undefined;
        }
        const { args, notes } = builderArguments(full, entry.arguments, entry.loc.start.line);
        return [...notes, call(full, args)].join('\n');
      },
    });
    const { used, hole, head } = entries;

    /** `ActionHandler(ACTIONS.CHOP, "chop", condition)`. */
    const actionEntry = node => {
      const [action, destination, condition] = node.arguments;
      const isAction = action?.type === 'MemberExpression' && isGlobal(action.base, 'ACTIONS');
      const result = 'StateName | undefined';
      const callback = (fn, extra, type) =>
        fn.type === 'FunctionDeclaration'
          ? entries.callback(fn, extra, type)
          : isReference(fn)
            ? entries.referenced(fn, extra, type)
            : `() => ${hole(fn.loc.start.line, type)}`;
      const written = [
        isAction ? JSON.stringify(action.identifier.name) : hole(node.loc.start.line, 'string'),
        destination === undefined || destination.type === 'NilLiteral'
          ? '() => undefined'
          : stringValue(destination) !== undefined
            ? JSON.stringify(stringValue(destination))
            : callback(destination, ['action'], result),
        ...(condition && condition.type !== 'NilLiteral' ? [callback(condition, [], 'boolean')] : []),
      ];
      used.add('ActionHandler');
      // A Lua function that ends without a return gives nil.
      const fallthrough = new RegExp(
        `(// Lua \\d+): fill the fallthrough return\\.\\nreturn ${todo}<StateName \\| undefined>\\(\\d+\\);`,
        'g',
      );
      // `return "chop"` names a state, which graphStates lists.
      const named = new RegExp(
        `(// Lua [\\d-]+: return (nil|"\\w+"))\\n(?://.*\\n)*return ${todo}<StateName \\| undefined>\\(\\d+\\);`,
        'g',
      );
      return `${head(node)}\nActionHandler<Context, StateName>(${written.join(', ')})`
        .replace(fallthrough, '$1: nil.\nreturn undefined;')
        .replace(named, (_, comment, value) => `${comment}\nreturn ${value === 'nil' ? 'undefined' : value};`);
    };
    const entryOf = (node, role) => {
      const kind = roleOfItem(node);
      if (kind === role || (role === 'timeline' && commonHandler(node) !== undefined)) {
        if (role === 'states') {
          const table = argumentsOf(node)[0];
          if (table?.type === 'TableConstructorExpression') {
            const name = stringValue(table.fields.find(({ key }) => key?.name === 'name')?.value);
            used.add('State');
            return `// Lua ${luaRange(node)}: State ${name === undefined ? '' : JSON.stringify(name)}\nState<Context, StateName>({\n${stateFields(source, { table, name }, entries).join('\n')}\n})`;
          }
        } else if (role === 'actionhandlers' && node.type === 'CallExpression') {
          return actionEntry(node);
        } else if (role === 'events') {
          return entries.eventEntry(node);
        } else if (role === 'timeline') {
          return entries.timelineEntry(node);
        }
      }
      const { type } = ROLES[role];
      used.add(type);
      return `${luaComment(source, node)}\n${hole(node.loc.start.line, `${type}<Context, StateName>`)}`;
    };
    const list = (table, role) =>
      table.fields.length ? `[\n${table.fields.map(({ value }) => `${entryOf(value, role)},`).join('\n')}\n]` : '[]';

    const declared = new Set([...shared.taken, ...[...shared.constants.values()].map(({ name }) => name)]);
    for (const statement of chunk.body) {
      const [target, ...others] = statement.variables ?? [];
      const value = statement.init?.[0];
      if (statement.type === 'LocalStatement' && !others.length && value?.type === 'TableConstructorExpression') {
        const isList = value.fields.every(({ type }) => type === 'TableValue');
        const role =
          rolesByVariable.get(variableOf(target)) ?? value.fields.map(field => roleOfItem(field.value)).find(Boolean);
        const { name } = target;
        if (isList && role && jsName(name) === name && !declared.has(name)) {
          declared.add(name);
          const { type } = ROLES[role];
          used.add(type);
          tables.set(variableOf(target), { name, role });
          texts.push(
            `/** Lua ${luaRange(statement)}: \`local ${name}\`. */\nexport const ${name}: ${type}<Context, StateName>[] = ${list(value, role)};`,
          );
          ported.add(statement);
        }
        continue;
      }
      const node = statement.type === 'CallStatement' ? statement.expression : undefined;
      const name = builderName(node);
      if (name?.startsWith('CommonStates.')) {
        ported.add(statement);
        if (portedBuilder(name)) {
          const { args, notes } = builderArguments(name, argumentsOf(node), node.loc.start.line);
          texts.push([head(statement), ...notes, `${call(name, args)};`].join('\n'));
        } else {
          texts.push(`${luaComment(source, statement)}\n${unporteds(name)}\n${hole(node.loc.start.line, 'void')};`);
        }
        continue;
      }
      const isInsert =
        node?.type === 'CallExpression' &&
        node.arguments.length === 2 &&
        node.base.type === 'MemberExpression' &&
        isGlobal(node.base.base, 'table') &&
        node.base.identifier.name === 'insert';
      const table = isInsert ? tables.get(variableOf(node.arguments[0])) : undefined;
      if (table) {
        ported.add(statement);
        texts.push(`${table.name}.push(\n${entryOf(node.arguments[1], table.role)},\n);`);
      }
    }

    if (graphCall) {
      ported.add(last);
      const part = (node, role) => {
        const table = node && tables.get(variableOf(node));
        const isList =
          node?.type === 'TableConstructorExpression' && node.fields.every(({ type }) => type === 'TableValue');
        if (table?.role === role) {
          return table.name;
        }
        if (!node || node.type === 'NilLiteral' || isNilLocal(chunk, node)) {
          return '[]';
        }
        if (isList) {
          return list(node, role);
        }
        used.add(ROLES[role].type);
        return hole(node.loc.start.line, `${ROLES[role].type}<Context, StateName>[]`);
      };
      const words = (stringValue(title) ?? /SG([\w-]+)\.lua$/.exec(file)?.[1] ?? 'New')
        .split(/[^A-Za-z0-9]+/)
        .filter(Boolean);
      const name = `${words.map(word => word[0].toUpperCase() + word.slice(1)).join('')}StateGraph`.replace(
        /^(?=\d)/,
        '_',
      );
      const eventsText = part(eventsPart, 'events');
      const start = stringValue(defaultState);
      const listening =
        eventsText === '[]'
          ? ''
          : `for (const event of ${eventsText}) {\nsg.listenForEvent(event.name, data => event.fn(sg, data));\n}\n`;
      values.add('GameTimeScheduler');
      used.add('StateGraphInstance');
      texts.push(`/** Lua ${luaRange(last)}: \`return StateGraph(...)\`, whose default state inst:SetStateGraph enters. */
export function ${name}(inst: Context, scheduler?: GameTimeScheduler): StateGraphInstance<Context, StateName> {
const sg = new StateGraphInstance<Context, StateName>(inst, ${part(statesPart, 'states')}, ${part(actionsPart, 'actionhandlers')}, scheduler);
${listening}sg.goToState(${start === undefined ? hole(last.loc.start.line, 'StateName') : JSON.stringify(start)});
return sg;
}`);
    }

    const result = {
      texts,
      ported,
      componentTypes: entries.componentTypes,
      header: entries.header,
      /** A function that returns an entry, `return EventHandler("x", function ... end)`. */
      renderReturn(statement) {
        const [value] = statement.arguments;
        if (statement.arguments.length !== 1 || !entries.isEntry(value) || commonHandler(value) !== undefined) {
          return undefined;
        }
        const code = isGlobal(value.base, 'EventHandler') ? entries.eventEntry(value) : entries.timelineEntry(value);
        const [comment, ...rest] = code.split('\n');
        return `${comment.replace(/^(\/\/ Lua [\d-]+: )/, '$1return ')}\nreturn ${rest.join('\n')};`;
      },
      /** The imports and types, once the functions of the file are written too. */
      finish(functions) {
        const code = [...functions, ...texts].join('\n').replace(/^\s*\/\/.*$/gm, '');
        const uses = name => new RegExp(`\\b${name}\\b`).test(code);
        const needsTypes = uses('Context') || uses('StateName');
        const types = [
          'StateActionHandler',
          'StateDefinition',
          'StateEvent',
          'TimelineEvent',
          'DefaultStateGraphSpec',
        ].filter(uses);
        const classes = ['ActionHandler', 'EventHandler', 'State', 'StateGraphInstance', 'TimeEvent'].filter(name =>
          new RegExp(`(?<!type )\\b${name}(?:<Context, StateName>)?\\(`).test(code),
        );
        const graph = needsTypes && !classes.includes('StateGraphInstance') ? ['type StateGraphInstance'] : [];
        const common = [...values].filter(name => name.startsWith('Common')).sort();
        result.imports = [
          needsTypes || classes.length || types.length || uses('FRAMES')
            ? `import { ${[...classes, ...(uses('FRAMES') ? ['FRAMES'] : []), ...graph, ...types.map(name => `type ${name}`)].join(', ')} } from './stategraph';`
            : '',
          common.length ? `import { ${[...common, 'type CommonStatesInst'].join(', ')} } from './commonstates';` : '',
          values.has('GameTimeScheduler')
            ? "import type { GameTimeScheduler } from '../../componets/src/gameTimeScheduler';"
            : '',
        ]
          .filter(Boolean)
          .join('\n');
        result.declarations = needsTypes ? declarations(common.length > 0) : '';
      },
    };
    const declarations = hasBuilders => {
      const names = graphStates(chunk, { luaRoot, defaultState });
      const used = [...builders];
      const parts = ['PrefabInstance', ...(hasBuilders ? ['CommonStatesInst'] : []), 'GraphHost'];
      const memory = used.some(name => SLEEP_EX.test(name))
        ? ' & { readonly mem: { sleeping?: boolean }; readonly statemem: { continuesleeping?: boolean; exitingSleep?: boolean } }'
        : '';
      const locomotor = used.some(name => LOCOMOTION.test(name))
        ? "readonly components: { locomotor: NonNullable<PrefabInstance['components']['locomotor']> };\n"
        : '';
      return `/** The entity the graph drives: replace with the class of its prefab, which declares the graph as its \`sg\`. */
export type Context = ${parts.join(' & ')};
interface GraphHost {
readonly sg: StateGraphInstance<Context, StateName>${memory};
${locomotor}}
/** The states that the file names, with those that its CommonStates builders add. */
export type StateName = ${names.length ? names.map(name => JSON.stringify(name)).join(' | ') : 'string'};`;
    };
    return result;
  };
  return { entities: markEntities, render };
}

/** Whether a name is a local of the file that holds nil, `local actionhandlers = nil`. */
function isNilLocal(chunk, node) {
  const id = variableOf(node);
  return (
    id !== undefined &&
    chunk.body.some(
      ({ type, variables, init }) =>
        type === 'LocalStatement' &&
        variables.some(
          (target, index) => variableOf(target) === id && (init[index]?.type ?? 'NilLiteral') === 'NilLiteral',
        ),
    )
  );
}

/** Every state that the file names. */
function graphStates(chunk, { luaRoot, defaultState }) {
  const names = new Set();
  const add = name => name && names.add(name);
  const functions = namedFunctions(chunk);
  for (const { table, name } of stateTables(chunk)) {
    add(name);
    namedStates(table).forEach(add);
  }
  walkLua(chunk, node => {
    if (!isCall(node)) {
      return;
    }
    const args = argumentsOf(node);
    const builder = builderName(node);
    if (builder) {
      builtStates(builder, args, luaRoot).forEach(add);
    } else if (isGlobal(node.base, 'ActionHandler')) {
      add(stringValue(args[1]));
      const fn = args[1]?.type === 'FunctionDeclaration' ? args[1] : functions.get(variableOf(args[1] ?? {}));
      if (fn) {
        returnedStrings(fn).forEach(add);
      }
    } else if (node.base.type === 'MemberExpression' && node.base.identifier.name === 'GoToState') {
      add(stringValue(args[0]));
    }
  });
  add(stringValue(defaultState));
  return [...names];
}

/** The scaffold of a whole SG file. */
export function emitGraphFileScaffold(source, file, options = {}) {
  return emitPrefabScaffold(source, file, options, graphModule(file, options.luaRoot));
}
