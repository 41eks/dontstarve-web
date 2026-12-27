import {
  luaFunctionName,
  luaFunctionNames,
  luaParameterNames,
  luaText,
  unexecutedRegions,
  walkLua,
} from '../lua-extractor/lua-source.mjs';
import { sourceFunctionSignature } from '../lua-extractor/stickhead-scaffold.mjs';

/**
 * The functions a recorded stategraph and brain use, from their Lua source:
 *
 * - each graph callback (state onenter, onexit, onupdate, ontimeout, event, timeline and ActionHandler functions) and
 *   each function the SG file passes to a `CommonStates.*` / `CommonHandlers.*` builder are the graph roots;
 * - the brain's tree callbacks and `OnStart`, the `BrainCommon` functions its tree calls and every method of the
 *   behaviour classes the tree, or those functions, construct are the brain roots;
 * - a root that is a named function, and every function a listed function calls, is listed: a same-file local or
 *   global function, a method through `self` of its own class, or a prefab instance function (`inst.name = fn` in the
 *   prefab file) called on `inst`.
 *
 * Each entry keeps its source position, parameters, whether it is a method (implicit `self`), the graph or brain
 * references and the functions that call it, what it calls (listed functions, component methods, entity methods and any
 * other function), the --scaffold selector and the TS signature the scaffold uses.
 */
export function declareGraphFunctions({ graphs, brains, prefabFile, readSource, getNodes }) {
  const files = new Map();
  function fileIndex(file) {
    if (!files.has(file)) {
      const source = readSource(file);
      const nodes = getNodes(file);
      const chunk = nodes.find(node => node.type === 'Chunk');
      const names = luaFunctionNames(source, chunk);
      const functions = nodes.filter(node => node.type === 'FunctionDeclaration');
      const nameCounts = new Map();
      for (const node of functions) {
        const name = luaFunctionName(source, node, names);
        nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
      }
      files.set(file, { file, source, chunk, names, functions, nameCounts });
    }
    return files.get(file);
  }
  const nameOf = (index, node) => luaFunctionName(index.source, node, index.names);

  const entries = new Map();
  const key = (file, node) => `${file}:${node.loc.start.line}:${node.loc.start.column}`;
  function entry(index, node) {
    const id = key(index.file, node);
    if (!entries.has(id)) {
      const name = nameOf(index, node);
      const { loc } = node;
      const location = `@${loc.start.line}:${loc.start.column + 1}`;
      const selector = !name.startsWith('function@') && index.nameCounts.get(name) === 1 ? name : location;
      const { signature } = sourceFunctionSignature(node);
      entries.set(id, {
        node,
        index,
        record: {
          file: index.file,
          name,
          startLine: loc.start.line,
          startColumn: loc.start.column,
          endLine: loc.end.line,
          endColumn: loc.end.column,
          parameters: luaParameterNames(node),
          method: node.identifier?.indexer === ':',
          referencedBy: [],
          calledBy: [],
          calls: { functions: [], components: [], entity: [], other: [] },
          scaffold: `${index.file}#${selector}`,
          signature,
        },
      });
    }
    return entries.get(id);
  }
  const atPosition = (index, line, column) =>
    index.functions.find(node => node.loc.start.line === line && node.loc.start.column === column);
  const add = (list, value) => {
    if (!list.includes(value)) {
      list.push(value);
    }
  };

  /** Each name's local functions, and the first global function of each name, collected once for a file. */
  function functionsByName(index) {
    if (!index.byName) {
      const locals = new Map();
      const globals = new Map();
      const addLocal = (name, node) => locals.set(name, [...(locals.get(name) ?? []), node]);
      for (const node of index.functions) {
        if (node.isLocal && node.identifier?.type === 'Identifier') {
          addLocal(node.identifier.name, node);
        } else if (!node.isLocal && !globals.has(nameOf(index, node))) {
          globals.set(nameOf(index, node), node);
        }
      }
      walkLua(index.chunk, node => {
        if (node.type === 'LocalStatement') {
          node.variables.forEach((variable, i) => {
            if (node.init[i]?.type === 'FunctionDeclaration') {
              addLocal(variable.name, node.init[i]);
            }
          });
        }
      });
      index.byName = { locals, globals };
    }
    return index.byName;
  }

  /** The function `name` refers to in `index` at `position`: the nearest preceding local, else a global function. */
  function resolveName(index, name, position) {
    const { locals, globals } = functionsByName(index);
    const candidates = (locals.get(name) ?? []).filter(node => node.range[0] < position);
    if (candidates.length) {
      return candidates.sort((a, b) => b.range[0] - a.range[0])[0];
    }
    return globals.get(name);
  }

  // Prefab instance functions: inst.name = function or local function, assigned in the prefab file.
  const prefab = prefabFile && fileIndex(prefabFile);
  const instanceFunctions = new Map();
  if (prefab) {
    walkLua(prefab.chunk, node => {
      if (node.type !== 'AssignmentStatement') {
        return;
      }
      node.variables.forEach((variable, i) => {
        const init = node.init[i];
        if (
          variable.type !== 'MemberExpression' ||
          variable.base.type !== 'Identifier' ||
          variable.base.name !== 'inst'
        ) {
          return;
        }
        const target =
          init?.type === 'FunctionDeclaration'
            ? init
            : init?.type === 'Identifier'
              ? resolveName(prefab, init.name, init.range[0])
              : undefined;
        if (target) {
          instanceFunctions.set(variable.identifier.name, target);
        }
      });
    });
  }

  // Behaviour classes: `Name = Class(BehaviourNode, function(self, ...) ... end)` in behaviours/ files.
  const classes = new Map();
  function scanClasses(file) {
    const index = fileIndex(file);
    walkLua(index.chunk, node => {
      if (node.type !== 'AssignmentStatement') {
        return;
      }
      node.variables.forEach((variable, i) => {
        const init = node.init[i];
        if (variable.type === 'Identifier' && init?.type === 'CallExpression' && init.base.name === 'Class') {
          classes.set(variable.name, {
            index,
            constructor: init.arguments.find(arg => arg.type === 'FunctionDeclaration'),
          });
        }
      });
    });
  }
  function requires(file) {
    const found = [];
    walkLua(fileIndex(file).chunk, node => {
      const argument =
        node.type === 'CallExpression'
          ? node.arguments[0]
          : node.type === 'StringCallExpression'
            ? node.argument
            : undefined;
      if (node.base?.type === 'Identifier' && node.base.name === 'require' && argument?.type === 'StringLiteral') {
        const module = argument.raw.slice(1, -1);
        if (/^(?:behaviours|brains)\/[\w-]+$/.test(module)) {
          found.push(`${module}.lua`);
        }
      }
    });
    return found;
  }

  const queue = [];
  function list(index, node, reference) {
    const item = entry(index, node);
    if (reference.referencedBy) {
      add(item.record.referencedBy, reference.referencedBy);
    }
    if (reference.calledBy) {
      add(item.record.calledBy, reference.calledBy);
    }
    if (!item.queued) {
      item.queued = true;
      queue.push(item);
    }
    return item;
  }
  function listClass(name, reference) {
    const found = classes.get(name);
    if (!found) {
      return false;
    }
    const { index, constructor } = found;
    for (const node of index.functions) {
      const method = nameOf(index, node);
      if (node === constructor || method.startsWith(`${name}:`) || method.startsWith(`${name}.`)) {
        const item = list(index, node, reference);
        if (node === constructor) {
          item.record.name = `${name}._ctor`;
        }
      }
    }
    return true;
  }

  function scanCalls(item) {
    const { index, node, record } = item;
    const caller = `${record.file}:${record.startLine} ${record.name}`;
    const owner = /^\w+(?=[:.])/.exec(record.name)?.[0];
    walkLua(node, call => {
      if (
        call.type !== 'CallExpression' &&
        call.type !== 'StringCallExpression' &&
        call.type !== 'TableCallExpression'
      ) {
        return;
      }
      const { base } = call;
      // A same-file function passed by name to a call runs later through it: `inst:DoTaskInTime(0, _DoStopSoundLoop)`.
      for (const argument of call.type === 'CallExpression' ? call.arguments : []) {
        const target = argument.type === 'Identifier' ? resolveName(index, argument.name, call.range[0]) : undefined;
        if (target) {
          add(record.calls.functions, argument.name);
          list(index, target, { calledBy: caller });
        }
      }
      const text = luaText(index.source, base);
      const component = /\.components\.(\w+)[:.](\w+)$/.exec(text);
      if (component) {
        add(record.calls.components, `${component[1]}:${component[2]}`);
        return;
      }
      if (base.type === 'Identifier') {
        const target = resolveName(index, base.name, call.range[0]);
        if (target) {
          add(record.calls.functions, base.name);
          list(index, target, { calledBy: caller });
        } else if (listClass(base.name, { referencedBy: `constructed by ${caller}` })) {
          add(record.calls.functions, base.name);
        } else if (base.name !== 'require') {
          add(record.calls.other, base.name);
        }
        return;
      }
      if (base.type !== 'MemberExpression') {
        return;
      }
      const receiver = luaText(index.source, base.base);
      const member = base.identifier.name;
      if (receiver === 'self' && owner) {
        const target = index.functions.find(fn => nameOf(index, fn) === `${owner}:${member}`);
        if (target) {
          add(record.calls.functions, `${owner}:${member}`);
          list(index, target, { calledBy: caller });
          return;
        }
      }
      if (/^(?:self\.)?inst$/.test(receiver)) {
        const target = instanceFunctions.get(member);
        if (target) {
          add(record.calls.functions, `inst.${member}`);
          list(prefab, target, { calledBy: caller });
        } else {
          add(record.calls.entity, `${receiver}${base.indexer}${member}`);
        }
        return;
      }
      const target = index.functions.find(fn => !fn.isLocal && nameOf(index, fn) === text);
      if (target) {
        add(record.calls.functions, text);
        list(index, target, { calledBy: caller });
      } else if (!/^(?:self\.)?inst\./.test(receiver)) {
        add(record.calls.other, text);
      }
    });
  }

  for (const graph of graphs) {
    const label = graph.name;
    const root = (callback, reference) => {
      if (callback?.startColumn === undefined) {
        return;
      }
      const index = fileIndex(callback.file);
      const node = atPosition(index, callback.startLine, callback.startColumn);
      if (node) {
        list(index, node, { referencedBy: `${label} ${reference}` });
      }
    };
    for (const state of graph.states) {
      for (const field of ['onenter', 'onexit', 'onupdate', 'ontimeout']) {
        root(state[field], `${state.name}.${field}`);
      }
      for (const event of state.events) {
        root(event.callback, `${state.name} event ${event.name}`);
      }
      for (const event of state.timeline) {
        root(event.callback, `${state.name} timeline ${event.frame ?? `${event.seconds}s`}`);
      }
    }
    for (const event of graph.events) {
      root(event.callback, `event ${event.name}`);
    }
    for (const action of graph.actions) {
      root(action.chooseState, `ActionHandler ${action.action} state`);
      root(action.condition, `ActionHandler ${action.action} condition`);
    }
    // Functions the SG file passes to its CommonStates / CommonHandlers builders.
    const index = fileIndex(graph.file);
    walkLua(index.chunk, call => {
      if (call.type !== 'CallExpression' || !/^Common(?:States|Handlers)\./.test(luaText(index.source, call.base))) {
        return;
      }
      const builder = luaText(index.source, call.base);
      for (const argument of call.arguments) {
        walkLua(argument, (node, within, parent) => {
          if (node.type === 'FunctionDeclaration') {
            list(index, node, { referencedBy: `${label} argument of ${builder}` });
            return;
          }
          // A function passed by name, outside any function of the argument: `{ walkonenter = StartWalkSound }`.
          const passed =
            node.type === 'Identifier' &&
            within === undefined &&
            parent?.type !== 'MemberExpression' &&
            !(parent?.type === 'TableKeyString' && parent.key === node);
          const target = passed ? resolveName(index, node.name, node.range[0]) : undefined;
          if (target) {
            list(index, target, { referencedBy: `${label} argument of ${builder}` });
          }
        });
      }
    });
  }

  // The brain modules with a tree; the others are their behaviour and brain dependencies.
  for (const module of (brains?.modules ?? []).filter(({ trees }) => trees?.length)) {
    const index = fileIndex(module.file);
    const dependencies = module.dependencies ?? [];
    const callable = new Set([module.file, ...dependencies, ...(brains.globals ?? [])]);
    for (const dependency of dependencies) {
      for (const file of requires(dependency)) {
        callable.add(file);
      }
    }
    for (const file of callable) {
      if (file.startsWith('behaviours/')) {
        scanClasses(file);
      }
    }
    for (const callback of module.callbacks ?? []) {
      const node = atPosition(index, callback.startLine, callback.startColumn);
      if (node) {
        list(index, node, { referencedBy: `brain ${callback.name}` });
      }
    }
    const visit = (tree, path) => {
      if (!tree?.call) {
        return;
      }
      const [owner, member] = tree.call.split('.');
      if (member && callable.has(`brains/${owner.toLowerCase()}.lua`)) {
        const common = fileIndex(`brains/${owner.toLowerCase()}.lua`);
        let target = common.functions.find(fn => nameOf(common, fn) === tree.call);
        walkLua(common.chunk, node => {
          if (
            !target &&
            node.type === 'AssignmentStatement' &&
            luaText(common.source, node.variables[0]) === tree.call
          ) {
            const init = node.init[0];
            target =
              init?.type === 'FunctionDeclaration'
                ? init
                : init?.type === 'Identifier'
                  ? resolveName(common, init.name, init.range[0])
                  : undefined;
          }
        });
        if (target) {
          list(common, target, { referencedBy: `brain tree ${path} ${tree.call}` });
        }
      } else {
        listClass(tree.call, { referencedBy: `brain tree ${path} ${tree.call}` });
      }
      tree.arguments.forEach((argument, i) => {
        if (argument.callback?.startColumn !== undefined) {
          const node = atPosition(
            fileIndex(argument.callback.file),
            argument.callback.startLine,
            argument.callback.startColumn,
          );
          if (node) {
            list(fileIndex(argument.callback.file), node, {
              referencedBy: `brain tree ${path} ${tree.call} argument ${i + 1}`,
            });
          }
        }
        (argument.entries ?? []).forEach((child, j) => visit(child.value, `${path}.${j + 1}`));
        visit(argument, `${path}.${i + 1}`);
      });
    };
    for (const tree of module.trees ?? []) {
      visit(tree.root, '1');
    }
  }

  while (queue.length) {
    scanCalls(queue.shift());
  }
  return [...entries.values()]
    .map(({ record }) => record)
    .sort((a, b) => a.file.localeCompare(b.file) || a.startLine - b.startLine || a.startColumn - b.startColumn);
}

/**
 * The regions of the listed graph and brain functions that no replay ran, in the --unexecuted format, from the replays'
 * coverage of each file. Only regions inside a listed function count: commonstates.lua and braincommon.lua hold many
 * builders this prefab never uses.
 */
export function replayUnexecuted(recordings, functions, readSource, getNodes) {
  const coverage = new Map();
  for (const { replay } of recordings) {
    for (const { file, executedLines, enteredFunctions } of replay?.coverage ?? []) {
      const sets = coverage.get(file) ?? { lines: new Set(), entered: new Set() };
      executedLines.forEach(line => sets.lines.add(line));
      enteredFunctions.forEach(line => sets.entered.add(line));
      coverage.set(file, sets);
    }
  }
  const byFile = Map.groupBy(functions, ({ file }) => file);
  return [...byFile.keys()].sort().flatMap(file => {
    const scope = byFile.get(file);
    const covered = coverage.get(file) ?? { lines: new Set(), entered: new Set() };
    const lines = new Set(covered.lines);
    const entered = new Set(covered.entered);
    const inScope = ({ startLine, endLine }) => scope.some(fn => startLine >= fn.startLine && endLine <= fn.endLine);
    // A builder that declares a listed function (CommonStates.AddSleepStates around its states' onenter) ran when the
    // graph was required, before the replay hook: count it and its own lines as run so its callbacks are examined.
    for (const node of getNodes(file).filter(node => node.type === 'FunctionDeclaration')) {
      const { start, end } = node.loc;
      const encloses = scope.some(
        fn =>
          (fn.startLine > start.line || (fn.startLine === start.line && fn.startColumn > start.column)) &&
          fn.endLine <= end.line,
      );
      if (encloses && !inScope({ startLine: start.line, endLine: end.line })) {
        entered.add(start.line);
        for (let line = start.line; line <= end.line; line++) {
          if (!scope.some(fn => line > fn.startLine && line <= fn.endLine)) {
            lines.add(line);
          }
        }
      }
    }
    // Name each region by the listed function it is or lies in (`sink.onenter` rather than `onenter`).
    const innermost = ({ startLine, endLine }) =>
      scope
        .filter(fn => startLine >= fn.startLine && endLine <= fn.endLine)
        .sort((a, b) => b.startLine - a.startLine || a.endLine - b.endLine)[0];
    return unexecutedRegions(readSource(file), lines, entered)
      .filter(inScope)
      .map(region =>
        region.kind === 'function'
          ? { file, ...region, name: innermost(region).name }
          : { file, ...region, within: innermost(region).name },
      );
  });
}
