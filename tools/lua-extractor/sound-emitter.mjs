import { execFile } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { LuaEvaluator, parseLua, stringValue, UNKNOWN } from './lua-eval.mjs';
import { luaFunctionName, luaFunctionNames, luaText, walkLua } from './lua-source.mjs';

const eventMethods = new Set(['PlaySound', 'PlaySoundWithParams']);
const eventPath = /^([\w-]+)\/(.+)$/;
const run = promisify(execFile);

/** The member name of `value.field` or `value["field"]`. */
function member(node) {
  if (node?.type === 'MemberExpression') {
    return node.identifier.name;
  }
  if (node?.type === 'IndexExpression') {
    return stringValue(node.index);
  }
}

/** Per-file locations and lexical scopes shared by source discovery, sound fields and call arguments. */
function parseSource(source, file) {
  const chunk = parseLua(source);
  const names = luaFunctionNames(source, chunk);
  const parents = new Map();
  const functions = new Map();
  walkLua(chunk, (node, within, parent) => {
    parents.set(node, parent);
    if (node.type === 'FunctionDeclaration') {
      functions.set(node, within);
    }
  });
  const text = node => luaText(source, node);
  const location = (node, within) => ({
    file,
    line: node.loc.start.line,
    within: luaFunctionName(source, within, names),
  });
  function evaluation(domains) {
    const evaluator = new LuaEvaluator(source, chunk, { domains });
    const scopes = new Map([[undefined, evaluator.scope(chunk, new Map())]]);
    function scope(fn) {
      if (!scopes.has(fn)) {
        const outer = scope(functions.get(fn));
        const bound = evaluator.bind(
          fn,
          fn.parameters.map(() => [UNKNOWN]),
          outer,
        );
        scopes.set(fn, evaluator.scope(fn, bound));
      }
      return scopes.get(fn);
    }
    return (node, within) => evaluator.evaluate(node, scope(within));
  }
  function timeEvent(node) {
    for (let parent = parents.get(node); parent; parent = parents.get(parent)) {
      if (parent.type === 'CallExpression' && parent.base.name === 'TimeEvent' && parent.arguments[0]) {
        return text(parent.arguments[0]);
      }
    }
  }
  return { chunk, text, location, evaluation, timeEvent };
}

/** Literal prefab-module requires and the graphs installed by `inst:SetStateGraph(...)`. */
function sourceDependencies(parsed) {
  const evaluate = parsed.evaluation({});
  const dependencies = new Set();
  walkLua(parsed.chunk, (node, within) => {
    if (node.type === 'CallExpression' && node.base.indexer === ':' && member(node.base) === 'SetStateGraph') {
      for (const name of evaluate(node.arguments[0], within)) {
        if (typeof name === 'string' && /^[\w-]+$/.test(name)) {
          dependencies.add(`stategraphs/${name}.lua`);
        }
      }
    }
    if (!within && node.base?.type === 'Identifier' && node.base.name === 'require' && !node.base.isLocal) {
      const required = stringValue(node.argument ?? node.arguments?.[0]);
      if (/^prefabs\/(?:[\w-]+\/)*[\w-]+$/.test(required ?? '')) {
        dependencies.add(`${required}.lua`);
      }
    }
  });
  return dependencies;
}

/** Cross-file sound tables such as beefalo.lua's `inst.sounds = sounds`. */
function soundDomains(sources, prefab) {
  const domains = { 'inst.prefab': [prefab] };
  const tables = [];
  for (const parsed of sources) {
    const evaluate = parsed.evaluation(domains);
    walkLua(parsed.chunk, (node, within) => {
      if (node.type === 'AssignmentStatement') {
        node.variables.forEach((variable, index) => {
          if (member(variable) === 'sounds' && variable.base.type === 'Identifier' && variable.base.name === 'inst') {
            tables.push(...evaluate(node.init[index], within));
          }
        });
      }
    });
  }
  if (tables.length) {
    domains['inst.sounds'] = tables;
  }
  return domains;
}

function soundArgument(node, within, parsed, evaluate, isEvent = false) {
  const string = stringValue(node);
  if (string !== undefined) {
    return string;
  }
  if (node.type === 'NilLiteral') {
    return null;
  }
  if (node.type === 'BooleanLiteral' || node.type === 'NumericLiteral') {
    return node.value;
  }
  if (node.type === 'UnaryExpression' && node.operator === '-' && node.argument.type === 'NumericLiteral') {
    return -node.argument.value;
  }
  if (node.type === 'TableConstructorExpression' && node.fields.every(({ type }) => type === 'TableKeyString')) {
    return Object.fromEntries(
      node.fields.map(({ key, value }) => [key.name, soundArgument(value, within, parsed, evaluate)]),
    );
  }
  const candidates = [
    ...new Set(evaluate(node, within).filter(atom => typeof atom === 'string' && (!isEvent || eventPath.test(atom)))),
  ];
  return { expression: parsed.text(node), ...(candidates.length ? { candidates } : {}) };
}

/** Static calls are kept in source order, including callbacks and frames that a recording might never run. */
export function soundEmitterSchema(prefab, file, readSource, extraFiles = []) {
  const sources = new Map();
  function addSource(path) {
    if (sources.has(path)) {
      return;
    }
    const parsed = parseSource(readSource(path), path);
    sources.set(path, parsed);
    for (const dependency of sourceDependencies(parsed)) {
      addSource(dependency);
    }
  }
  for (const path of [file, ...extraFiles]) {
    addSource(path);
  }

  const domains = soundDomains(sources.values(), prefab);
  const emitters = [];
  const calls = [];
  const events = new Set();
  for (const parsed of sources.values()) {
    const evaluate = parsed.evaluation(domains);
    walkLua(parsed.chunk, (node, within) => {
      if (node.type !== 'CallExpression' || node.base.indexer !== ':') {
        return;
      }
      const method = member(node.base);
      const receiver = node.base.base;
      const owner = member(receiver);
      if (owner === 'entity' && method === 'AddSoundEmitter') {
        emitters.push({ target: parsed.text(receiver.base), ...parsed.location(node, within) });
      }
      if (owner !== 'SoundEmitter') {
        return;
      }
      const playsSound = eventMethods.has(method);
      const args = node.arguments.map((argument, index) =>
        soundArgument(argument, within, parsed, evaluate, playsSound && index === 0),
      );
      const time = parsed.timeEvent(node);
      calls.push({
        target: parsed.text(receiver.base),
        method,
        args,
        ...parsed.location(node, within),
        ...(time === undefined ? {} : { time }),
      });
      if (playsSound) {
        const path = args[0];
        const candidates = typeof path === 'string' ? [path] : path?.candidates;
        for (const event of Array.isArray(candidates) ? candidates : []) {
          if (eventPath.test(event)) {
            events.add(event);
          }
        }
      }
    });
  }
  return { prefab, sources: [...sources.keys()], emitters, calls, events: [...events].sort() };
}

export function readSoundEmitterSchema(sourceRoot, prefab, file, extraFiles) {
  return soundEmitterSchema(
    prefab,
    file,
    path => {
      if (!/^(?:[\w-]+\/)*[\w-]+\.lua$/.test(path)) {
        throw new Error(`Invalid Lua source path: ${path}`);
      }
      return readFileSync(resolve(sourceRoot, path), 'utf8');
    },
    extraFiles,
  );
}

/** Resolve each known Lua event against its named FMOD project, keeping unresolved paths visible. */
export async function resolveSoundEvents(soundRoot, events) {
  if (!existsSync(soundRoot) || !statSync(soundRoot).isDirectory()) {
    throw new Error(`Invalid DST sound directory: ${soundRoot}`);
  }
  const projects = new Map();
  for (const event of events) {
    const match = eventPath.exec(event);
    if (match) {
      const [, project, name] = match;
      const names = projects.get(project) ?? [];
      names.push(name);
      projects.set(project, names);
    }
  }
  const parser = fileURLToPath(new URL('../../packages/prefab/scripts/fev-events.py', import.meta.url));
  const found = new Map();
  for (const [project, names] of projects) {
    const file = resolve(soundRoot, `${project}.fev`);
    if (existsSync(file)) {
      let data;
      try {
        const { stdout } = await run('python3', [parser, file, ...names, '--json'], { encoding: 'utf8' });
        data = JSON.parse(stdout);
      } catch (error) {
        throw new Error(`Unable to read ${file}: ${error.message}`, { cause: error });
      }
      for (const [name, definition] of Object.entries(data)) {
        found.set(`${project}/${name}`, definition);
      }
    }
  }
  return {
    fmod: Object.fromEntries(events.filter(event => found.has(event)).map(event => [event, found.get(event)])),
    unresolvedEvents: events.filter(event => !found.has(event)),
  };
}
