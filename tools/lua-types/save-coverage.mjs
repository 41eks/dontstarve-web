// How much of the prefabs' save callbacks their scaffolds write as code. For every prefab file that sets
// `inst.OnSave`, `inst.OnLoad` or `inst.OnPreLoad`, the whole-file `--state-drafts` scaffold is generated, and each Lua
// statement (`// Lua N:`) of the callbacks counts as code (no TODO), draft (a TODO with a `// JS draft:`) or hole.
// `pnpm save:coverage` prints the counts; `--check` fails when code falls or holes grow against the baseline file,
// and `--write` records the counts there.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { format } from 'prettier';

import { loadLuaConstants } from '../lua-extractor/lua-signatures.mjs';
import { emitFileScaffold } from '../lua-extractor/scaffolds.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const BASELINE = 'tools/lua-types/save-coverage.json';
const CALLBACK = /\.On(?:Save|Load|PreLoad)\s*=/;
const KINDS = ['OnSave', 'OnLoad', 'OnPreLoad'];

/** The callback kind of a scaffold function's name: onsave, OnSave, common_onload, onpreload… */
const kindOf = name =>
  /on_?preload$/i.test(name)
    ? 'OnPreLoad'
    : /on_?save$/i.test(name)
      ? 'OnSave'
      : /on_?load$/i.test(name)
        ? 'OnLoad'
        : undefined;

/** The coverage of one formatted scaffold, added to `totals`. */
export function countCoverage(text, totals = emptyTotals()) {
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const kind = kindOf(/^export function (\w+)/.exec(lines[i])?.[1] ?? '');
    if (!kind) {
      continue;
    }
    let end = i + 1;
    while (end < lines.length && lines[end] !== '}') {
      end++;
    }
    const body = lines.slice(i + 1, end);
    const starts = body.flatMap((line, j) => (/^\s*\/\/ Lua \d+/.test(line) ? [j] : []));
    const total = totals[kind];
    total.functions++;
    let holes = 0;
    starts.forEach((start, k) => {
      const part = body.slice(start, starts[k + 1] ?? body.length);
      total.statements++;
      if (!part.some(line => !/^\s*\/\//.test(line) && /TODO</.test(line))) {
        total.code++;
      } else {
        holes++;
        total[part.some(line => /\/\/ JS draft:/.test(line)) ? 'draft' : 'hole']++;
      }
    });
    if (starts.length && !holes) {
      total.complete++;
    }
    i = end;
  }
  return totals;
}

const emptyTotals = () =>
  Object.fromEntries(
    KINDS.map(kind => [kind, { functions: 0, complete: 0, statements: 0, code: 0, draft: 0, hole: 0 }]),
  );

function prefabFiles(luaRoot) {
  const found = [];
  const visit = folder => {
    for (const entry of readdirSync(join(luaRoot, folder), { withFileTypes: true })) {
      const path = `${folder}/${entry.name}`;
      if (entry.isDirectory()) {
        visit(path);
      } else if (entry.name.endsWith('.lua') && CALLBACK.test(readFileSync(join(luaRoot, path), 'utf8'))) {
        found.push(path);
      }
    }
  };
  visit('prefabs');
  return found.sort();
}

/** `{ files, failed, totals }` over every prefab file with a save callback. */
export async function measureSaveCoverage(luaRoot) {
  await loadLuaConstants(luaRoot);
  const totals = emptyTotals();
  const files = prefabFiles(luaRoot);
  const failed = [];
  for (const file of files) {
    try {
      const text = await emitFileScaffold(file, { stateDrafts: true, luaRoot });
      countCoverage(
        await format(text, { parser: 'typescript', singleQuote: true, printWidth: 120, arrowParens: 'avoid' }),
        totals,
      );
    } catch (error) {
      failed.push(`${file}: ${error.message.split('\n')[0]}`);
    }
  }
  return { files: files.length, failed, totals };
}

const percent = (part, whole) => `${whole ? Math.round((100 * part) / whole) : 0}%`;

function report({ files, failed, totals }) {
  console.log(`${files} prefab files, ${failed.length} failed`);
  for (const line of failed) {
    console.log(`  failed: ${line}`);
  }
  for (const [kind, t] of Object.entries(totals)) {
    console.log(
      `${kind}: ${t.functions} functions (${t.complete} complete); ${t.statements} statements: ` +
        `code ${t.code} (${percent(t.code, t.statements)}), draft ${t.draft} (${percent(t.draft, t.statements)}), ` +
        `hole ${t.hole} (${percent(t.hole, t.statements)})`,
    );
  }
}

/** The ways `current` is worse than `baseline`: a failed file, less code or more holes in a kind. */
export function regressions(current, baseline) {
  const found = [];
  if (current.failed.length > baseline.failed) {
    found.push(`${current.failed.length} files fail to scaffold, baseline ${baseline.failed}`);
  }
  for (const kind of KINDS) {
    const now = current.totals[kind];
    const before = baseline.totals[kind];
    if (now.code < before.code) {
      found.push(`${kind}: code ${now.code} < baseline ${before.code}`);
    }
    if (now.hole > before.hole) {
      found.push(`${kind}: holes ${now.hole} > baseline ${before.hole}`);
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
  const current = await measureSaveCoverage(luaRoot);
  report(current);
  const path = join(root, BASELINE);
  if (values.write) {
    writeFileSync(
      path,
      JSON.stringify({ files: current.files, failed: current.failed.length, totals: current.totals }, null, 2) + '\n',
    );
    console.log(`wrote ${BASELINE}`);
  }
  if (values.check) {
    const found = regressions(current, JSON.parse(readFileSync(path, 'utf8')));
    for (const line of found) {
      console.error(`regression: ${line}`);
    }
    if (found.length) {
      console.error(`Save callback coverage fell below ${BASELINE}; after an intended change, rerun with --write.`);
      process.exitCode = 1;
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
