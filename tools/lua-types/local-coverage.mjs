// How many Lua locals the scaffolds declare with a known type: the others are typed `unknown`, or not declared. The whole-file
// `--state-drafts` scaffold of every Lua file that has one is generated, and each name of a `local` statement in a
// function (`// Lua N: local x = …`) counts as declared where a TS variable declaration follows, or a ported call that
// needs no variable, and as unknown where the declaration says `unknown`. `pnpm locals:coverage` prints the counts by folder and by what the right-hand side is; `--check`
// fails when a folder has fewer typed or fewer declared locals than the baseline file, and `--write` records the
// counts there. The files are shared out over worker threads.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import ts from 'typescript';

import { parseLua } from '../lua-extractor/lua-eval.mjs';
import { loadLuaConstants } from '../lua-extractor/lua-signatures.mjs';
import { walkLua } from '../lua-extractor/lua-source.mjs';
import { emitFileScaffold, fileScaffold } from '../lua-extractor/scaffolds.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const BASELINE = 'tools/lua-types/local-coverage.json';
const FOLDERS = ['brains', 'components', 'prefabs', 'stategraphs'];
const MAX_WORKERS = 4;
/** Each worker keeps the TS declarations and type tables it has read. A GitHub runner has 16 GB for all of them. */
const WORKER_HEAP_MB = 2560;
/** The comment of a local, but not of one that holds a function the scaffold writes as a method. */
const LOCAL = /^\/\/ Lua (\d+)(?:-\d+)?: local (?!function\b|\w+ is scaffolded as )(\w+)/;

const EXPRESSIONS = {
  CallExpression: 'call',
  StringCallExpression: 'call',
  TableCallExpression: 'call',
  LogicalExpression: 'and/or',
  TableConstructorExpression: 'table',
  MemberExpression: 'field',
  IndexExpression: 'index',
  Identifier: 'variable',
  BinaryExpression: 'operator',
  UnaryExpression: 'operator',
  FunctionDeclaration: 'function',
  NilLiteral: 'nil',
};

/** What the right-hand side of a name of a `local` statement is: its last call gives the names past the values. */
function kindOf({ init }, position) {
  const value = init[Math.min(position, init.length - 1)];
  if (!value) {
    return 'nil';
  }
  const kind = EXPRESSIONS[value.type] ?? 'literal';
  return kind === 'call' && value.base.indexer === ':' ? 'method call' : kind;
}

const isUnknown = node => node?.kind === ts.SyntaxKind.UnknownKeyword;

/** Whether each name of a TS declaration is typed `unknown`: by its annotation, or by the hole that is its value. */
function unknownNames({ name, type, initializer }) {
  const hole =
    initializer && ts.isCallExpression(initializer) && initializer.expression.getText() === 'TODO'
      ? initializer.typeArguments?.[0]
      : undefined;
  const given = type ?? hole;
  if (!ts.isArrayBindingPattern(name)) {
    return [isUnknown(given)];
  }
  const members = given && ts.isTupleTypeNode(given) ? given.elements : [];
  return name.elements.map((element, i) => !ts.isOmittedExpression(element) && isUnknown(members[i]));
}

/** The locals of one scaffold, added to `totals`: { <kind>: { names, declared, unknown } }. */
export function countLocals(source, scaffold, totals = {}) {
  const statements = new Map();
  walkLua(parseLua(source), (node, within) => {
    if (node.type === 'LocalStatement' && within) {
      statements.set(`${node.loc.start.line}:${node.variables[0].name}`, node);
    }
  });
  // The statement a comment names, once for each time the scaffold writes it.
  const statementOf = comment => {
    const match = LOCAL.exec(comment);
    return match && statements.get(`${match[1]}:${match[2]}`);
  };
  const add = (statement, position, key) => {
    const total = (totals[kindOf(statement, position)] ??= { names: 0, declared: 0, unknown: 0 });
    total[key]++;
  };
  for (const line of scaffold.split('\n')) {
    const statement = statementOf(line.trim());
    statement?.variables.forEach((_, position) => add(statement, position, 'names'));
  }
  const file = ts.createSourceFile('scaffold.ts', scaffold, ts.ScriptTarget.Latest, true);
  const visit = node => {
    const isPorted = ts.isExpressionStatement(node) && !node.getText().includes('TODO<');
    if (ts.isVariableStatement(node) || isPorted) {
      const comments = ts.getLeadingCommentRanges(scaffold, node.getFullStart()) ?? [];
      const statement = comments.map(({ pos, end }) => statementOf(scaffold.slice(pos, end))).findLast(Boolean);
      const names = statement && !isPorted ? node.declarationList.declarations.flatMap(unknownNames) : [];
      // `local _, x = f()` declares `[, x]`: every name of the statement has its place there.
      statement?.variables.forEach((_, position) => {
        add(statement, position, 'declared');
        if (names[position]) {
          add(statement, position, 'unknown');
        }
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return totals;
}

function scaffoldFiles(luaRoot) {
  return FOLDERS.flatMap(folder =>
    readdirSync(join(luaRoot, folder), { recursive: true })
      .map(name => `${folder}/${name}`)
      .filter(name => name.endsWith('.lua') && fileScaffold(name)),
  ).sort();
}

/** The counts of one file, or why it has no scaffold. */
async function measureFile(file, luaRoot) {
  try {
    const scaffold = await emitFileScaffold(file, { stateDrafts: true, luaRoot });
    return { file, kinds: countLocals(readFileSync(join(luaRoot, file), 'utf8'), scaffold) };
  } catch (error) {
    return { file, error: error.message.split('\n')[0] };
  }
}

function merge(into, kinds) {
  for (const [kind, counts] of Object.entries(kinds)) {
    const total = (into[kind] ??= { names: 0, declared: 0, unknown: 0 });
    Object.keys(total).forEach(key => (total[key] += counts[key]));
  }
}

const sum = kinds => {
  const total = {};
  merge(total, Object.fromEntries(Object.values(kinds).map((counts, i) => [i, counts])));
  return Object.values(total).reduce(
    (a, b) => ({ names: a.names + b.names, declared: a.declared + b.declared, unknown: a.unknown + b.unknown }),
    { names: 0, declared: 0, unknown: 0 },
  );
};

/** `{ files, failed, folders, kinds }` over every Lua file with a whole-file scaffold. */
export async function measureLocalCoverage(luaRoot, workers = Math.min(MAX_WORKERS, availableParallelism())) {
  const files = scaffoldFiles(luaRoot);
  const results = [];
  let next = 0;
  await Promise.all(
    Array.from(
      { length: workers },
      () =>
        new Promise((done, fail) => {
          const worker = new Worker(fileURLToPath(import.meta.url), {
            workerData: { luaRoot },
            resourceLimits: { maxOldGenerationSizeMb: WORKER_HEAP_MB },
          });
          worker.on('error', fail);
          worker.on('exit', code => (code ? fail(new Error(`A worker exited with ${code}`)) : done()));
          worker.on('message', result => {
            if (result.file) {
              results.push(result);
            }
            worker.postMessage(files[next++]);
          });
        }),
    ),
  );
  const folders = {};
  const kinds = {};
  const failed = [];
  for (const { file, kinds: found, error } of results.sort((a, b) => (a.file < b.file ? -1 : 1))) {
    if (error) {
      failed.push(`${file}: ${error}`);
      continue;
    }
    merge((folders[file.split('/')[0]] ??= {}), found);
    merge(kinds, found);
  }
  return {
    files: files.length,
    failed,
    folders: Object.fromEntries(Object.entries(folders).map(([folder, found]) => [folder, sum(found)])),
    kinds: Object.fromEntries(Object.entries(kinds).sort(([, a], [, b]) => b.unknown - a.unknown)),
  };
}

/** The main measure: the locals declared with a type that is not `unknown`. */
const typedOf = ({ declared, unknown }) => declared - unknown;

const percent = (part, whole) => `${whole ? ((100 * part) / whole).toFixed(1) : '0.0'}%`;

function report({ files, failed, folders, kinds }) {
  console.log(`${files} Lua files, ${failed.length} failed`);
  failed.forEach(line => console.log(`  failed: ${line}`));
  const line = (label, { names, declared, unknown }) =>
    console.log(
      `${label.padEnd(12)} typed ${percent(typedOf({ declared, unknown }), names).padStart(6)} ` +
        `(${typedOf({ declared, unknown })} of ${names} locals); unknown ${unknown}, not declared ${names - declared}`,
    );
  line('all', sum(folders));
  Object.entries(folders).forEach(([folder, counts]) => line(folder, counts));
  console.log('By right-hand side:');
  Object.entries(kinds).forEach(([kind, counts]) => line(kind, counts));
}

/** The ways `current` is worse than `baseline`: a failed file, fewer typed or fewer declared locals in a folder. */
export function regressions(current, baseline) {
  const found = [];
  if (current.failed.length > baseline.failed) {
    found.push(`${current.failed.length} files fail to scaffold, baseline ${baseline.failed}`);
  }
  for (const [folder, before] of Object.entries(baseline.folders)) {
    const now = current.folders[folder] ?? sum({});
    if (typedOf(now) < typedOf(before)) {
      found.push(`${folder}: typed ${typedOf(now)} < baseline ${typedOf(before)}`);
    }
    if (now.declared < before.declared) {
      found.push(`${folder}: declared ${now.declared} < baseline ${before.declared}`);
    }
  }
  return found;
}

async function main() {
  const { values } = parseArgs({
    options: {
      check: { type: 'boolean', default: false },
      write: { type: 'boolean', default: false },
      'source-root': { type: 'string', default: process.env.DST_LUA_ROOT },
    },
  });
  const luaRoot = values['source-root'];
  if (!luaRoot || !existsSync(luaRoot)) {
    throw new Error('Pass --source-root <DST scripts directory> or set DST_LUA_ROOT');
  }
  const current = await measureLocalCoverage(resolve(luaRoot));
  report(current);
  const path = join(root, BASELINE);
  if (values.write) {
    writeFileSync(path, `${JSON.stringify({ ...current, failed: current.failed.length }, null, 2)}\n`);
    console.log(`wrote ${BASELINE}`);
  }
  if (values.check) {
    const found = regressions(current, JSON.parse(readFileSync(path, 'utf8')));
    found.forEach(line => console.error(`regression: ${line}`));
    if (found.length) {
      console.error(`Local coverage fell below ${BASELINE}; after an intended change, rerun with --write.`);
      process.exitCode = 1;
    }
  }
}

if (!isMainThread && workerData?.luaRoot) {
  await loadLuaConstants(workerData.luaRoot);
  parentPort.on('message', async file => {
    if (!file) {
      parentPort.close();
      return;
    }
    parentPort.postMessage(await measureFile(file, workerData.luaRoot));
  });
  parentPort.postMessage({});
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
