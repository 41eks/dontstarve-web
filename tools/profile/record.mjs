import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { LuaFactory } from 'wasmoon';

import { readBrainDeclarations } from './brain-declarations.mjs';
import { readBankClips } from './anim-bin.mjs';
import { findClipMethods, scanClipPlays } from './clip-scan.mjs';
import { fromRanges, mergeCoverage } from './scene-coverage.mjs';
import { declareGraphFunctions, replayUnexecuted } from './graph-functions.mjs';
import { parseLua, stringValue } from '../lua-extractor/lua-eval.mjs';
import { indexDeclarations } from '../lua-types/declarations.mjs';

import {
  localFunctionNodes,
  luaText,
  luaParameterNames,
  parseLuaSource,
  returnsValue,
  unexecutedRegions,
} from '../lua-extractor/lua-source.mjs';

const runtimeFiles = [
  'recorder.lua',
  'sandbox.lua',
  'stategraph-declarations.lua',
  'graph-environment.lua',
  'replay.lua',
  'replay-world.lua',
];
const sceneSource = readFileSync(new URL('runtime/scene.lua', import.meta.url), 'utf8');
const typesSource = readFileSync(new URL('runtime/types.lua', import.meta.url), 'utf8');
const runtime = runtimeFiles.map(file => readFileSync(new URL(`runtime/${file}`, import.meta.url), 'utf8'));
export const defaultScenarios = [
  { name: 'client', master: false, fullMoon: false, seed: 42 },
  { name: 'master', master: true, fullMoon: false, seed: 42 },
  { name: 'master-full-moon', master: true, fullMoon: true, seed: 43 },
];

function getSourceNodes(file, readSource, sourceNodes) {
  if (!sourceNodes.has(file)) {
    sourceNodes.set(file, parseLuaSource(readSource(file)));
  }
  return sourceNodes.get(file);
}

function describeFunction(node, file) {
  const { identifier, loc } = node;
  return {
    file,
    ...(identifier?.type === 'Identifier' ? { name: identifier.name } : {}),
    parameters: luaParameterNames(node),
    startLine: loc.start.line,
    endLine: loc.end.line,
    startColumn: loc.start.column,
    endColumn: loc.end.column,
  };
}

/**
 * The calls whose argument at `index` takes a local function, as a static use of that function: Prefab's fn,
 * DoTaskInTime's fn and prefabutil.lua MakePlacer's postinit_fn.
 */
function staticUseKind(node) {
  const { base } = node;
  if (base.type === 'Identifier' && !base.isLocal && (base.name === 'Prefab' || base.name === 'MakePlacer')) {
    return { kind: base.name, index: base.name === 'Prefab' ? 1 : 10 };
  }
  if (base.indexer === ':' && base.identifier?.name === 'DoTaskInTime') {
    return { kind: 'DoTaskInTime', index: 1 };
  }
  return undefined;
}

function staticFunctionUses(nodes) {
  const uses = new Map();
  for (const node of nodes) {
    if (node.type !== 'CallExpression') {
      continue;
    }
    const use = staticUseKind(node);
    const argument = use && node.arguments[use.index];
    if (argument?.type === 'Identifier' && argument.isLocal) {
      const { kind } = use;
      const { name } = argument;
      const references = uses.get(name) ?? [];
      references.push({ kind, line: node.loc.start.line });
      uses.set(name, references);
    }
  }
  return uses;
}

function listLocalFunctions(file, readSource, sourceNodes) {
  const nodes = getSourceNodes(file, readSource, sourceNodes);
  const topLevel = new Set(nodes.find(node => node.type === 'Chunk').body);
  const declarations = localFunctionNodes(nodes);
  const counts = new Map();
  for (const { identifier } of declarations) {
    counts.set(identifier.name, (counts.get(identifier.name) ?? 0) + 1);
  }
  const uses = staticFunctionUses(nodes);
  return declarations.map(node => {
    const { name } = node.identifier;
    // Leave shadowed names to the runtime identity or the unknown-type fallback.
    const references = counts.get(name) === 1 ? uses.get(name) : undefined;
    return {
      ...describeFunction(node, file),
      topLevel: topLevel.has(node),
      returnsValue: returnsValue(node.body),
      ...(references ? { staticUses: references } : {}),
    };
  });
}

function locateCallback(callback, readSource, sourceNodes, types) {
  const { file, startLine, endLine } = callback;
  const matches = getSourceNodes(file, readSource, sourceNodes).filter(
    node => node.type === 'FunctionDeclaration' && node.loc.start.line === startLine && node.loc.end.line === endLine,
  );
  if ((types || callback.kind === 'graphCallback' || callback.kind === 'luaFunction') && matches.length > 1) {
    // debug.getinfo only provides line numbers. Keep candidate columns when several functions share them.
    return { ...callback, columns: matches.map(match => match.loc.start.column).sort((a, b) => a - b) };
  }
  if (matches.length !== 1) {
    throw new Error(`Expected one callback declaration at ${file}:${startLine}-${endLine}, found ${matches.length}`);
  }
  return { ...callback, ...describeFunction(matches[0], file) };
}

/**
 * Read the original assignment without executing the unrelated action registrations. Keep its Lua line numbers.
 * `name` can also be a local function of actions.lua that an action calls (DoToolWork), which becomes a global.
 */
function replayAction(name, readSource, sourceNodes, index) {
  const file = 'actions.lua';
  const source = readSource(file);
  const chunk = getSourceNodes(file, readSource, sourceNodes).find(node => node.type === 'Chunk');
  const helper = chunk.body.find(
    node => node.type === 'FunctionDeclaration' && node.isLocal && node.identifier.name === name,
  );
  if (helper) {
    const text = index ? index.instrument(...helper.range) : luaText(source, helper);
    return '\n'.repeat(helper.loc.start.line - 1) + text.replace('local ', '');
  }
  const assignments = chunk.body.filter(
    node =>
      node.type === 'AssignmentStatement' &&
      node.variables.length === 1 &&
      luaText(source, node.variables[0]) === `ACTIONS.${name}.fn` &&
      node.init[0]?.type === 'FunctionDeclaration',
  );
  if (assignments.length !== 1) {
    throw new Error(`Expected one ACTIONS.${name}.fn in ${file}, found ${assignments.length}`);
  }
  return (
    '\n'.repeat(assignments[0].loc.start.line - 1) +
    (index ? index.instrument(...assignments[0].range) : luaText(source, assignments[0]))
  );
}

const mirroredArchives = fileURLToPath(new URL('../../public/dst/data/anim', import.meta.url));

/** An animation archive: of the DST installation `sourceRoot` was unpacked in, or else the copy mirrored here, if any. */
const sceneArchive = (sourceRoot, archive) =>
  [resolve(sourceRoot, '../../../anim', archive), resolve(mirroredArchives, archive)].find(existsSync);

/** Why scenes cannot be recorded here, for the `skip` of a test: CI has the Lua scripts, but only the mirrored archives. */
export function whyNoScenes(sourceRoot, scenes) {
  if (!sourceRoot) {
    return 'DST_LUA_ROOT is not set';
  }
  const archives = scenes.flatMap(({ animations }) => Object.values(animations).flat());
  const missing = [...new Set(archives)].filter(archive => !sceneArchive(sourceRoot, archive));
  return missing.length ? `no ${missing.join(', ')}` : false;
}

/** The frames and rate of each clip by bank. */
function sceneClips(sourceRoot, animations) {
  return Object.fromEntries(
    Object.entries(animations).map(([bank, archives]) => [
      bank,
      Object.fromEntries(
        archives.flatMap(archive =>
          [
            ...readBankClips(sceneArchive(sourceRoot, archive) ?? resolve(sourceRoot, '../../../anim', archive), bank),
          ].map(([name, { entries }]) => [name, { frames: entries[0].frames, rate: entries[0].frameRate }]),
        ),
      ),
    ]),
  );
}

/** An object's keys in order, at every depth: Lua hands its tables over in the order of their hashes. */
function sortKeys(value) {
  if (Array.isArray(value)) {
    return value.map(sortKeys);
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map(key => [key, sortKeys(value[key])]),
  );
}

/** Runs one scene of a profile (runtime/scene.lua): its entities, what happened to them, and their state after each step. */
async function recordScene(factory, sourceRoot, scene, readSource) {
  const lua = await factory.createEngine({ enableProxy: false, injectObjects: false, functionTimeout: 20000 });
  try {
    lua.global.set('readSource', readSource);
    lua.global.set('scene', scene);
    lua.global.set('sceneSource', sceneSource);
    lua.global.set('clips', sceneClips(sourceRoot, scene.animations));
    const recorded = lua.doStringSync(`
      local run = assert(load(sceneSource, "@scene.lua"))()
      local ok, result = xpcall(run, debug.traceback, scene, readSource, clips)
      return ok and result or { error = result }
    `);
    if (recorded.error) {
      throw new Error(recorded.error);
    }
    const { name, seed, entities, steps } = scene;
    const { operations, states } = sortKeys(recorded);
    return { recording: { name, seed, entities, steps, operations, states }, coverage: recorded.coverage };
  } catch (error) {
    throw new Error(`Scene ${scene.name}: ${error.message}`, { cause: error });
  } finally {
    lua.global.close();
  }
}

export async function recordPrefab(
  sourceRoot,
  file,
  prefab,
  {
    includeCallbackSource = false,
    scenarios = defaultScenarios,
    requires = [],
    stubs = {},
    stubSpec,
    globalModule,
    prefabFiles = [],
    clipDomains,
    replayAnimationSeconds = {},
    brainConstants = [],
    prefabConstants = [],
    stringTables = [],
    types = false,
    scenes = [],
  } = {},
) {
  const sources = new Map();
  const sourceNodes = new Map();
  const indexes = new Map();
  function declarationIndex(path) {
    if (!indexes.has(path)) {
      indexes.set(path, indexDeclarations(path, readSource(path), { sourceRoot }));
    }
    return indexes.get(path);
  }
  function readSource(path) {
    if (!/^(?:[\w-]+\/)*[\w-]+\.lua$/.test(path)) {
      throw new Error(`Invalid Lua source path: ${path}`);
    }
    if (!sources.has(path)) {
      sources.set(path, readFileSync(resolve(sourceRoot, path)));
    }
    return sources.get(path).toString('utf8');
  }

  /** The top-level `local NAME = <number>` of each name in a Lua file, such as a brain's follow distances. */
  function fileConstants(path, names) {
    const chunk = getSourceNodes(path, readSource, sourceNodes).find(node => node.type === 'Chunk');
    return Object.fromEntries(
      names.map(name => {
        const values = chunk.body.flatMap(node =>
          node.type === 'LocalStatement'
            ? node.variables.flatMap((variable, i) => (variable.name === name ? [node.init[i]] : []))
            : [],
        );
        // Named numeric fields, e.g. the four intervals passed together to Wander.
        if (values.length === 1 && values[0]?.type === 'TableConstructorExpression') {
          const fields = values[0].fields;
          if (fields.length && fields.every(f => f.type === 'TableKeyString' && f.value.type === 'NumericLiteral')) {
            return [name, Object.fromEntries(fields.map(f => [f.key.name, f.value.value]))];
          }
        }
        if (values.length !== 1 || values[0]?.type !== 'NumericLiteral') {
          throw new Error(`Expected one numeric ${name} in ${path}`);
        }
        return [name, values[0].value];
      }),
    );
  }

  /** strings.lua's STRINGS.<name> of each name: a table of lines, or of lines with their variants. */
  function stringTable(name) {
    const source = readSource('strings.lua');
    const start = new RegExp(`^\\s*(?:STRINGS\\.)?${name}\\s*=\\s*(?=\\{)`, 'm').exec(source);
    if (!start) {
      throw new Error(`strings.lua has no table ${name}`);
    }
    let depth = 0;
    // Each brace outside a string; the table ends with the one that closes its first.
    const tokens = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|--[^\n]*|[{}]/g;
    tokens.lastIndex = start.index + start[0].length;
    const open = tokens.lastIndex;
    do {
      const [token] = tokens.exec(source);
      depth += token === '{' ? 1 : token === '}' ? -1 : 0;
    } while (depth);
    const value = node => {
      if (node.type === 'TableConstructorExpression') {
        return node.fields.map(field => value(field.value));
      }
      const string = stringValue(node);
      if (string === undefined) {
        throw new Error(`Expected plain lines in strings.lua ${name}`);
      }
      return string;
    };
    return value(parseLua(`return ${source.slice(open, tokens.lastIndex)}`).body[0].arguments[0]);
  }

  const factory = new LuaFactory();
  const recordings = [];
  const stategraphDeclarations = [];
  // The prefab file's executed lines and entered functions (by linedefined), over every scenario.
  const executedLines = new Set();
  const enteredFunctions = new Set();
  // With `types`, each scenario's name and observations, grouped by declaration ID.
  const typeTables = [];
  for (const scenario of scenarios) {
    const lua = await factory.createEngine({ enableProxy: false, injectObjects: false, functionTimeout: 5000 });
    try {
      const loadedFiles = new Set();
      lua.global.set('readSource', path => {
        loadedFiles.add(path);
        return types ? declarationIndex(path).instrument() : readSource(path);
      });
      lua.global.set('prefabFile', file);
      lua.global.set('prefabId', prefab);
      lua.global.set('scenario', scenario);
      lua.global.set('recorderSource', runtime[0]);
      lua.global.set('sandboxSource', runtime[1]);
      lua.global.set('declarationSource', runtime[2]);
      lua.global.set('graphEnvironmentSource', runtime[3]);
      lua.global.set('replaySource', runtime[4]);
      lua.global.set('replayWorldSource', runtime[5]);
      lua.global.set('readReplayAction', name => {
        loadedFiles.add('actions.lua');
        return replayAction(name, readSource, sourceNodes, types && declarationIndex('actions.lua'));
      });
      lua.global.set('replayAnimationSeconds', replayAnimationSeconds);
      lua.global.set('extraRequires', requires);
      lua.global.set('extraStubs', stubs);
      lua.global.set('prefabFiles', prefabFiles);
      lua.global.set('typesSource', types ? typesSource : false);
      lua.global.set('stubSpec', stubSpec ?? false);
      lua.global.set('globalModule', globalModule ?? false);
      lua.global.set('runtimeFileList', [...runtimeFiles, 'types.lua']);
      const {
        result,
        lines,
        entered,
        types: typeTable,
        outcomes,
      } = lua.doStringSync(`
        local recorder = assert(load(recorderSource, "@recorder.lua"))(scenario)
        local record = assert(load(sandboxSource, "@sandbox.lua"))()
        local types
        if typesSource then
          local runtime = {}
          for _, file in ipairs(runtimeFileList) do runtime[file] = true end
          types = assert(load(typesSource, "@types.lua"))(recorder, runtime, scenario)
        end
        -- Coverage of the prefab file: a line hook for executed lines, a call hook for entered functions. A replay
        -- installs its own hook and calls this one with \`level\`, the event's frame, for the types only.
        local target, lines, entered = "@" .. prefabFile, {}, {}
        debug.sethook(function(event, line, level)
          if types then
            types.hook(event, (level or 2) + 1)
          end
          if level then
            return
          end
          local info = debug.getinfo(2, "S")
          if info == nil or info.source ~= target then
            return
          end
          if event == "line" then
            lines[line] = true
          else
            entered[info.linedefined] = true
          end
        end, types and "clr" or "cl")
        local ok, result = pcall(
          record, recorder, readSource, prefabFile, prefabId, scenario, extraRequires, extraStubs, prefabFiles, declarationSource,
          assert(load(graphEnvironmentSource, "@graph-environment.lua"))(), replaySource, replayAnimationSeconds,
          assert(load(replayWorldSource, "@replay-world.lua"))(), readReplayAction
        )
        debug.sethook()
        if not ok then
          error(result, 0)
        end
        local function keys(set)
          local out = {}
          for key in pairs(set) do
            out[#out + 1] = key
          end
          table.sort(out)
          return table.concat(out, ",")
        end
        return {
          result = result, lines = keys(lines), entered = keys(entered),
          types = types and types.functions, outcomes = types and types.outcomes()
        }
      `);
      if (typeTable) {
        typeTables.push({ scenario: scenario.name, functions: typeTable, ...(outcomes ? { outcomes } : {}) });
      }
      for (const line of lines.split(',').filter(Boolean)) {
        executedLines.add(Number(line));
      }
      for (const line of entered.split(',').filter(Boolean)) {
        enteredFunctions.add(Number(line));
      }
      const observed = JSON.parse(
        JSON.stringify(result, (key, value) => {
          // EntityScript bookkeeping keyed by the listening entity: a table address, different in every run.
          if (key === 'event_listeners') {
            return undefined;
          }
          if (value?.kind === 'callback' || value?.kind === 'graphCallback' || value?.kind === 'luaFunction') {
            if (runtimeFiles.includes(value.file)) {
              return { kind: 'engineFunction', file: value.file, startLine: value.startLine, endLine: value.endLine };
            }
            value = locateCallback(value, readSource, sourceNodes, types);
            if (includeCallbackSource && value.startColumn !== undefined) {
              const lines = readSource(value.file).split(/\r\n|\n\r|[\n\r]/);
              const slice = lines.slice(value.startLine - 1, value.endLine);
              slice[slice.length - 1] = slice.at(-1).slice(0, value.endColumn);
              slice[0] = slice[0].slice(value.startColumn);
              value = { ...value, sourceText: slice.join('\n') };
            }
          }
          if (value?.kind === 'call' && value.target === 'components.workable' && value.name === 'SetWorkLeft') {
            const { file, line } = value.source;
            const calls = getSourceNodes(file, readSource, sourceNodes).filter(
              node =>
                node.type === 'CallExpression' &&
                node.base.identifier?.name === 'SetWorkLeft' &&
                node.base.base?.identifier?.name === 'workable' &&
                node.loc.start.line === line,
            );
            const argument = calls[0]?.arguments[0];
            if (calls.length === 1 && argument?.type === 'NumericLiteral' && argument.value === value.args[0]) {
              value = { ...value, literalArgument: argument.raw };
            }
          }
          if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
            const keys = Object.keys(value).sort();
            if (
              key === 'args' ||
              key === 'returns' ||
              key === 'operations' ||
              (scenario.replay && ['coverage', 'executedLines', 'enteredFunctions', 'matches', 'tags'].includes(key)) ||
              key === 'assets' ||
              key === 'prefabDependencies' ||
              key === 'spawned' ||
              key === 'skins'
            ) {
              if (keys.length !== 0) {
                throw new Error(`Expected a Lua sequence for ${key}`);
              }
              return [];
            }
            return Object.fromEntries(keys.map(key => [key, value[key]]));
          }
          return value;
        }),
      );
      const { stategraphs, replay, ...trace } = observed;
      if (stategraphs?.length) {
        const graphs = stategraphs.map(graph => ({
          ...graph,
          events: Object.values(graph.events),
          actions: Object.values(graph.actions),
          states: Object.values(graph.states).map(state => ({
            ...state,
            events: Object.values(state.events),
            tags: Object.values(state.tags),
            timeline: Object.values(state.timeline),
          })),
        }));
        stategraphDeclarations.push({ scenario: scenario.name, graphs });
      }
      recordings.push({
        scenario,
        ...trace,
        ...(replay ? { replay: { ...replay, loadedFiles: [...loadedFiles].sort() } } : {}),
      });
    } catch (error) {
      throw new Error(`${prefab} (${scenario.name}): ${error.message}`, { cause: error });
    } finally {
      lua.global.close();
    }
  }
  const recordedScenes = [];
  for (const scene of scenes) {
    recordedScenes.push(await recordScene(factory, sourceRoot, scene, readSource));
  }
  const sceneRecords = recordedScenes.length
    ? {
        scenes: recordedScenes.map(({ recording }) => recording),
        sceneCoverage: mergeCoverage(recordedScenes.map(({ coverage }) => coverage)),
      }
    : {};
  // Without scenarios, what the scenes ran of the prefab file is its coverage.
  const own = !scenarios.length && sceneRecords.sceneCoverage?.[file];
  const unexecuted = own
    ? unexecutedRegions(readSource(file), fromRanges(own.lines), fromRanges(own.entered))
    : unexecutedRegions(readSource(file), executedLines, enteredFunctions);
  const clipPlays = recordedClipPlays(
    file,
    readSource,
    recordings,
    unexecuted,
    clipDomains?.(readSource(file)),
    prefabFiles,
  );
  let declarations;
  if (scenarios.some(scenario => scenario.declarations)) {
    const brainModules = new Set(
      recordings.flatMap(({ operations }) =>
        operations.flatMap(op =>
          op.target === 'inst' && op.name === 'SetBrain' && typeof op.args[0] === 'string' ? [op.args[0]] : [],
        ),
      ),
    );
    declarations = {
      stategraphs: stategraphDeclarations,
      brains: readBrainDeclarations(
        [...brainModules],
        readSource,
        requires.filter(name => name.startsWith('behaviours/')).map(name => name + '.lua'),
      ),
    };
    if (!Array.isArray(brainConstants)) {
      // { file: names }: the constants of each named brain file, for a prefab with several brains or shared helpers
      // (bee.lua's beebrain, killerbeebrain and beecommon).
      declarations.brainConstants = Object.fromEntries(
        Object.entries(brainConstants).map(([path, names]) => [path, fileConstants(path, names)]),
      );
    } else if (brainConstants.length) {
      const [module] = brainModules;
      if (brainModules.size !== 1) {
        throw new Error('Choose one brain module for the requested constants');
      }
      declarations.brainConstants = fileConstants(module, brainConstants);
    }
    // The functions the graphs and brains use, and the regions of them no replay ran.
    const getNodes = path => getSourceNodes(path, readSource, sourceNodes);
    const graphs = [
      ...new Map(stategraphDeclarations.flatMap(({ graphs }) => graphs).map(graph => [graph.file, graph])).values(),
    ];
    declarations.functions = declareGraphFunctions({
      graphs,
      brains: declarations.brains,
      prefabFile: file,
      readSource,
      getNodes,
    });
    if (recordings.some(({ replay }) => replay)) {
      declarations.unexecuted = replayUnexecuted(recordings, declarations.functions, readSource, getNodes);
    }
  }
  const tables = stringTables.length && Object.fromEntries(stringTables.map(name => [name, stringTable(name)]));
  // After every scan, so each file a scan read is an input.
  const inputs = [...sources.keys()].sort().map(path => ({
    path,
    sha256: createHash('sha256').update(sources.get(path)).digest('hex'),
  }));
  return {
    version: 1,
    prefab,
    file,
    inputs,
    localFunctions: listLocalFunctions(file, readSource, sourceNodes),
    ...(prefabConstants.length ? { prefabConstants: fileConstants(file, prefabConstants) } : {}),
    ...(tables ? { stringTables: tables } : {}),
    unexecuted,
    clipPlays,
    ...(declarations ? { declarations } : {}),
    recordings,
    ...sceneRecords,
    ...(types
      ? {
          typeTables,
          typeDeclarations: inputs.flatMap(({ path }) => declarationIndex(path).functions),
        }
      : {}),
  };
}

/**
 * `TheWorld.state.<key>` for each string state key the scenarios set, with every value they give it: a clip name built
 * from world state (SGmoondial's `anim.."_"..TheWorld.state.moonphase`) is enumerated over the recorded states.
 */
function scenarioDomains(recordings) {
  const domains = {};
  for (const { scenario } of recordings) {
    for (const [key, value] of Object.entries(scenario.state ?? {})) {
      if (typeof value === 'string') {
        const domain = (domains[`TheWorld.state.${key}`] ??= []);
        if (!domain.includes(value)) {
          domain.push(value);
        }
      }
    }
  }
  return domains;
}

/**
 * The prefab file's AnimState plays (scanClipPlays); those of each callback another file defines that a recording
 * registered, such as standardcomponents.lua's DefaultBurntStructureFn; those of each stategraph a recording set with
 * inst:SetStateGraph, from stategraphs/<name>.lua; and those of the profile's other prefab files. A play in the prefab file says whether any scenario ran its
 * line; the others have no coverage.
 */
function recordedClipPlays(file, readSource, recordings, unexecuted, clipDomains, prefabFiles) {
  // readSource lets a stategraph's CommonStates.Add* calls be expanded from stategraphs/commonstates.lua.
  const options = { domains: { ...scenarioDomains(recordings), ...clipDomains }, readSource };
  const notRun = line =>
    unexecuted.some(region => !region.indeterminate && line >= region.startLine && line <= region.endLine);
  const plays = scanClipPlays(readSource(file), file, undefined, options).map(play => ({
    ...play,
    ran: !notRun(play.line),
  }));
  // The prefab's own instance methods that play a clip (lunarthrall_plant.lua's inst:customPlayAnimation).
  const clipMethods = findClipMethods(readSource(file));
  const stategraphs = new Set();
  for (const { operations } of recordings) {
    for (const operation of operations) {
      if (operation.target === 'inst' && operation.name === 'SetStateGraph' && typeof operation.args[0] === 'string') {
        stategraphs.add(operation.args[0]);
      }
    }
  }
  for (const stategraph of [...stategraphs].sort()) {
    const path = `stategraphs/${stategraph}.lua`;
    plays.push(...scanClipPlays(readSource(path), path, undefined, { ...options, clipMethods }));
  }
  // A profile's other prefab files, whose constructors a recording runs through SpawnPrefab (a skin's fx_prefab).
  for (const path of prefabFiles) {
    plays.push(...scanClipPlays(readSource(path), path, undefined, options));
  }
  const callbacks = new Map();
  for (const { operations } of recordings) {
    for (const operation of operations) {
      for (const argument of operation.args) {
        if (argument?.kind === 'callback' && argument.file !== file) {
          callbacks.set(`${argument.file}:${argument.startLine}`, argument);
        }
      }
    }
  }
  for (const callback of [...callbacks.values()].sort((a, b) =>
    a.file === b.file ? a.startLine - b.startLine : a.file < b.file ? -1 : 1,
  )) {
    plays.push(...scanClipPlays(readSource(callback.file), callback.file, callback, options));
  }
  return plays;
}
