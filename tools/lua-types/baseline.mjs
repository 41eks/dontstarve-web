// Reproducible baselines of the type table and the scaffolds that read it, to compare a change of the solver against.
//
//   node tools/lua-types/baseline.mjs write <dir> [--types] [--scaffolds] [--order <seed>]
//   node tools/lua-types/baseline.mjs compare <base dir> <new dir> [--list <n>]
//
// `write` records, for the DST scripts under DST_LUA_ROOT:
//   meta.json          the commit and a hash of the Lua and TS inputs, so two baselines say whether they are comparable
//   types/<file>.json  every function of components/, brains/, stategraphs/ and prefabs/ with the static type of each
//                      parameter, local and return, and its source
//   stats.json         counts of known, unknown and nil-only slots and of conflicts (explain.mjs), the time each part
//                      took, and the solver's walks
//
// `--order <seed>` walks each file's units in another order first: the types must not change.
//   scaffolds/<name>   the whole-file scaffold of each component, brain, stategraph and profiled prefab, and the
//                      function scaffolds of each profile, formatted (`ERROR: …` where one fails)
// `compare` lists what changed between two baselines: the counts, each slot whose type changed, and each scaffold
// return type, by kind of change (open → known, known → open, known → other known).
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseLua } from '../lua-extractor/lua-eval.mjs';
import { loadLuaConstants } from '../lua-extractor/lua-signatures.mjs';
import { returnsValue, walkLua } from '../lua-extractor/lua-source.mjs';

import { indexDeclarations } from './declarations.mjs';
import { solverStats } from './solver.mjs';
import { mergeTables } from './table.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const TYPE_DIRS = ['components', 'brains', 'stategraphs', 'prefabs'];
const SCAFFOLD_DIRS = ['components', 'brains', 'stategraphs'];
const safeName = name => name.replace(/[/#:]/g, '_');

/** The DST scripts a baseline reads, sorted. */
function luaFiles(root, dirs) {
  return dirs.flatMap(dir =>
    readdirSync(join(root, dir))
      .filter(file => file.endsWith('.lua'))
      .sort()
      .map(file => `${dir}/${file}`),
  );
}

/** A hash of every file below `dir` whose name `keep` accepts. */
function treeHash(dir, keep) {
  const hash = createHash('sha256');
  const visit = path => {
    for (const entry of readdirSync(path, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = join(path, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') {
          visit(full);
        }
      } else if (keep(entry.name)) {
        hash.update(relative(dir, full)).update(readFileSync(full));
      }
    }
  };
  visit(dir);
  return hash.digest('hex');
}

function meta(root) {
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  return {
    commit: git('rev-parse', 'HEAD'),
    dirty: git('status', '--porcelain', '--', 'tools', 'packages') !== '',
    lua: treeHash(root, name => name.endsWith('.lua')),
    ts: treeHash(join(repo, 'packages'), name => name.endsWith('.ts')),
  };
}

/** The type of a slot, its source, and whether it counts as known, unknown or nil only. */
const status = type => (type === 'undefined' ? 'nil' : /\bunknown\b/.test(type) ? 'unknown' : 'known');

/** The static type table of each file, and its counts. Functions are keyed by their declaration id. */
function writeTypes(root, out, order) {
  const counts = {
    functions: 0,
    returning: 0,
    returns: { known: 0, unknown: 0, nil: 0 },
    params: { known: 0, unknown: 0, nil: 0 },
    locals: { known: 0, unknown: 0, nil: 0 },
    conflicts: { uses: 0, value: 0 },
  };
  for (const file of luaFiles(root, TYPE_DIRS)) {
    const source = readFileSync(join(root, file), 'utf8');
    const returning = new Set();
    walkLua(parseLua(source), node => {
      if (node.type === 'FunctionDeclaration' && returnsValue(node.body)) {
        returning.add(`${node.loc.start.line}:${node.loc.start.column}`);
      }
    });
    const table = mergeTables(indexDeclarations(file, source, { sourceRoot: root }).functions, [], {
      sourceRoot: root,
      solver: { order },
    });
    const functions = table.map(fn => {
      counts.functions++;
      const params = fn.params.filter(({ name }) => name !== 'self');
      params.forEach(({ type }) => counts.params[status(type)]++);
      Object.values(fn.locals).forEach(type => counts.locals[status(type)]++);
      // Only a function whose own returns give a value counts; its first value stands for it.
      if (returning.has(`${fn.line}:${fn.column}`)) {
        counts.returning++;
        counts.returns[status(fn.returns?.[0] ?? 'undefined')]++;
      }
      (fn.conflicts ?? []).forEach(({ conflict }) => counts.conflicts[conflict]++);
      return {
        id: fn.id,
        name: fn.name,
        ...(fn.conflicts?.length
          ? {
              conflicts: fn.conflicts.map(({ slot, conflict, required, values }) => [slot, conflict, required, values]),
            }
          : {}),
        params: fn.params.map(({ name, type, source }) => [name, type, source]),
        returns: fn.returns && fn.returns.map((type, i) => [type, fn.sources.returns[i]]),
        locals: Object.fromEntries(
          Object.entries(fn.locals).map(([key, type]) => [key, [type, fn.sources.locals[key]]]),
        ),
      };
    });
    const path = join(out, 'types', `${safeName(file)}.json`);
    writeFileSync(path, `${JSON.stringify(functions, null, 1)}\n`);
  }
  return counts;
}

/** The scaffolds of the corpus, formatted as the repository formats TS. */
async function writeScaffolds(root, out) {
  const { format } = await import('prettier');
  const { emitFileScaffold, fileScaffold } = await import('../lua-extractor/scaffolds.mjs');
  const { emitStickHeadScaffold } = await import('../lua-extractor/stickhead-scaffold.mjs');
  const { prefabFunctionNames } = await import('../lua-extractor/stickhead-signatures.mjs');
  const { loadProfiles, profileSnapshotFile } = await import('../profile/profiles.mjs');
  const options = { stateHints: true, stateDrafts: true, luaRoot: root };
  const prettier = JSON.parse(readFileSync(join(repo, '.prettierrc.json'), 'utf8'));
  let written = 0;
  let failed = 0;
  const run = async (name, emit) => {
    let text;
    try {
      text = await format(await emit(), { ...prettier, parser: 'typescript' });
    } catch (error) {
      failed++;
      text = `ERROR: ${error.message}\n`;
    }
    written++;
    writeFileSync(join(out, 'scaffolds', safeName(name)), text);
  };
  const profiles = await loadProfiles();
  const files = [
    ...luaFiles(root, SCAFFOLD_DIRS),
    ...new Set(Object.values(profiles).map(({ profile }) => profile.file)),
  ];
  for (const file of files.filter(file => fileScaffold(file)).sort()) {
    await run(file, () => emitFileScaffold(file, options));
  }
  for (const [prefab, generated] of Object.entries(profiles).sort()) {
    const { profile } = generated;
    if (!generated.config) {
      continue; // No schema to type its functions with.
    }
    const source = readFileSync(resolve(root, profile.file), 'utf8');
    const snapshot = JSON.parse(readFileSync(profileSnapshotFile(prefab), 'utf8'));
    for (const { exportName } of prefabFunctionNames(snapshot.localFunctions, profile.typeImports)) {
      await run(`prefab-${prefab}#${exportName}`, () =>
        emitStickHeadScaffold(source, profile.file, exportName, {
          ...options,
          schema: prefab,
          typeImports: profile.typeImports,
          signatures: generated.signatures(snapshot),
          unexecuted: snapshot.unexecuted,
        }),
      );
    }
  }
  return { written, failed };
}

async function write(out, { types, scaffolds, order }) {
  const root = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);
  if (!root) {
    throw new Error('Set DST_LUA_ROOT to the DST scripts.');
  }
  await loadLuaConstants(root);
  const stats = {};
  if (types) {
    mkdirSync(join(out, 'types'), { recursive: true });
    const start = performance.now();
    stats.types = writeTypes(root, out, order);
    stats.types.seconds = Math.round((performance.now() - start) / 100) / 10;
    stats.types.solver = { ...solverStats, ms: Math.round(solverStats.ms) };
  }
  if (scaffolds) {
    mkdirSync(join(out, 'scaffolds'), { recursive: true });
    const start = performance.now();
    stats.scaffolds = await writeScaffolds(root, out);
    stats.scaffolds.seconds = Math.round((performance.now() - start) / 100) / 10;
  }
  writeFileSync(join(out, 'meta.json'), `${JSON.stringify(meta(root), null, 2)}\n`);
  stats.maxRssMb = Math.round(process.resourceUsage().maxRSS / 1024);
  writeFileSync(join(out, 'stats.json'), `${JSON.stringify(stats, null, 2)}\n`);
  console.log(JSON.stringify(stats, null, 2));
}

/** The return type each function of a scaffold declares: module functions, class members, closures and signatures. */
export function scaffoldReturns(text) {
  const found = new Map();
  const open = new Map();
  for (const [, name, definition] of text.matchAll(/^\s*(?:export )?type ([A-Za-z_0-9]+TypeUnknown) = (.*);$/gm)) {
    open.set(name, definition);
  }
  const add = (name, type) => {
    let key = name;
    for (let i = 2; found.has(key); i++) {
      key = `${name}#${i}`;
    }
    found.set(key, type.trim());
  };
  const patterns = [
    /^export (?:async )?function ([A-Za-z_0-9$]+)[^\n]*?\): ([^{\n]+) \{$/gm,
    /^ {2}(?:static |private |async )*([A-Za-z_0-9$]+)(?:<[^\n]*?>)?\([^\n]*\): ([^{\n]+) \{$/gm,
    /const ([A-Za-z_0-9$]+) = [^\n]*?\): ([^\n]+?) => \{$/gm,
    /^type (LuaSignature) = [^\n]*=> ([^\n;]+);$/gm,
  ];
  for (const pattern of patterns) {
    for (const [, name, type] of text.matchAll(pattern)) {
      add(name, type);
    }
  }
  return { found, open };
}

const isOpen = type => /^[A-Za-z_0-9]*TypeUnknown$/.test(type);
const returnKind = type => (type === 'void' ? 'void' : isOpen(type) ? 'open' : 'known');

/** What changed between two baselines, by kind: [{ kind, where, name, before, after }]. */
export function compareBaselines(base, next) {
  const changes = [];
  const typesDir = dir => join(dir, 'types');
  if (existsSync(typesDir(base)) && existsSync(typesDir(next))) {
    for (const file of readdirSync(typesDir(next)).sort()) {
      const before = new Map(readJson(join(typesDir(base), file), []).map(fn => [fn.id, fn]));
      for (const fn of readJson(join(typesDir(next), file), [])) {
        const old = before.get(fn.id);
        if (!old) {
          changes.push({ kind: 'function added', where: file, name: fn.name });
          continue;
        }
        const slot = (label, a, b) => {
          if (a?.[0] !== b?.[0]) {
            changes.push({
              kind: `${slotKind(a?.[0])} → ${slotKind(b?.[0])}`,
              where: file,
              name: `${fn.name} ${label}`,
              before: a?.[0],
              after: b?.[0],
            });
          }
        };
        fn.params.forEach((param, i) => slot(`param ${param[0]}`, old.params[i]?.slice(1), param.slice(1)));
        (fn.returns ?? []).forEach((value, i) => slot(`return ${i + 1}`, old.returns?.[i], value));
        Object.entries(fn.locals).forEach(([key, value]) => slot(`local ${key}`, old.locals[key], value));
        // A conflict is a slot and its kind; what it found may change with it.
        const conflictKey = ([slotName, conflict]) => `${slotName}: ${conflict}`;
        const oldConflicts = new Set((old.conflicts ?? []).map(conflictKey));
        const newConflicts = new Set((fn.conflicts ?? []).map(conflictKey));
        for (const key of newConflicts.difference(oldConflicts)) {
          changes.push({ kind: 'conflict added', where: file, name: `${fn.name} ${key}` });
        }
        for (const key of oldConflicts.difference(newConflicts)) {
          changes.push({ kind: 'conflict removed', where: file, name: `${fn.name} ${key}` });
        }
      }
    }
  }
  const scaffoldDir = dir => join(dir, 'scaffolds');
  if (existsSync(scaffoldDir(base)) && existsSync(scaffoldDir(next))) {
    for (const file of readdirSync(scaffoldDir(next)).sort()) {
      const a = readText(join(scaffoldDir(base), file));
      const b = readText(join(scaffoldDir(next), file));
      if (a === b) {
        continue;
      }
      const before = scaffoldReturns(a ?? '');
      const after = scaffoldReturns(b);
      let typed = false;
      for (const [name, type] of after.found) {
        const old = before.found.get(name);
        const definition = isOpen(type) ? after.open.get(type) : undefined;
        if (old === undefined || (old === type && before.open.get(old) === definition)) {
          continue;
        }
        typed = true;
        changes.push({
          kind: `scaffold ${returnKind(old)} → ${returnKind(type)}`,
          where: file,
          name,
          before: isOpen(old) ? `${old} = ${before.open.get(old)}` : old,
          after: isOpen(type) ? `${type} = ${definition}` : type,
        });
      }
      if (!typed) {
        changes.push({ kind: 'scaffold body', where: file });
      }
    }
  }
  return changes;
}

function slotKind(type) {
  return type === undefined ? 'none' : status(type);
}

function readJson(path, fallback) {
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : fallback;
}

function readText(path) {
  return existsSync(path) ? readFileSync(path, 'utf8') : undefined;
}

function compare(base, next, list) {
  const [a, b] = [readJson(join(base, 'meta.json'), {}), readJson(join(next, 'meta.json'), {})];
  for (const input of ['lua', 'ts']) {
    if (a[input] !== b[input]) {
      console.log(`Note: the ${input} inputs differ between the baselines.`);
    }
  }
  console.log(`base ${a.commit?.slice(0, 8)}${a.dirty ? '+' : ''} → new ${b.commit?.slice(0, 8)}${b.dirty ? '+' : ''}`);
  const [statsA, statsB] = [readJson(join(base, 'stats.json'), {}), readJson(join(next, 'stats.json'), {})];
  console.log(JSON.stringify({ base: statsA, new: statsB }, null, 2));
  const changes = compareBaselines(base, next);
  const byKind = new Map();
  for (const change of changes) {
    byKind.set(change.kind, [...(byKind.get(change.kind) ?? []), change]);
  }
  for (const [kind, group] of [...byKind].sort((x, y) => y[1].length - x[1].length)) {
    console.log(`\n${group.length} ${kind}`);
    for (const { where, name, before, after } of group.slice(0, list)) {
      console.log(
        `  ${where} ${name ?? ''}${before !== undefined || after !== undefined ? `: ${before} → ${after}` : ''}`,
      );
    }
  }
  return changes.length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2);
  const flags = new Set(args.filter(arg => arg.startsWith('--')));
  const paths = args.filter(arg => !arg.startsWith('--') && !/^\d+$/.test(arg));
  if (command === 'write' && paths.length === 1) {
    const all = !flags.has('--types') && !flags.has('--scaffolds');
    const orderAt = args.indexOf('--order');
    await write(resolve(paths[0]), {
      types: all || flags.has('--types'),
      scaffolds: all || flags.has('--scaffolds'),
      order: orderAt >= 0 ? Number(args[orderAt + 1]) : undefined,
    });
  } else if (command === 'compare' && paths.length === 2) {
    const listAt = args.indexOf('--list');
    const changed = compare(resolve(paths[0]), resolve(paths[1]), listAt >= 0 ? Number(args[listAt + 1]) : 10);
    process.exitCode = changed ? 1 : 0;
  } else {
    console.error(
      'Usage: baseline.mjs write <dir> [--types] [--scaffolds] [--order <seed>] | compare <base dir> <new dir> [--list <n>]',
    );
    process.exitCode = 2;
  }
}
