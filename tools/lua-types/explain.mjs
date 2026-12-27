// Why the static type table types a slot as it does: each parameter, local and return value of the functions of a DST
// script, with the facts behind its type (which function gave it, at which line, through a call, assignment, return or
// field write, as a value or a use's requirement) and the conflicts of its slots.
//
//   DST_LUA_ROOT=<scripts> node tools/lua-types/explain.mjs <file.lua> [function name] [--conflicts]
//
// `--conflicts` lists only the functions with conflicts, and only those.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadLuaConstants } from '../lua-extractor/lua-signatures.mjs';

import { indexDeclarations } from './declarations.mjs';
import { mergeTables } from './table.mjs';

/** The table of `file` (relative to `root`) with the evidence of each slot. */
function explainFile(root, file) {
  const source = readFileSync(join(root, file), 'utf8');
  const { functions } = indexDeclarations(file, source, { sourceRoot: root });
  return mergeTables(functions, [], { sourceRoot: root, solver: { explain: true } });
}

const factLine = ({ kind, type, from, via, line, version }) =>
  `${kind === 'constraint' ? 'requires' : 'value   '} ${type}  ← ${via} in ${from}${line ? ` line ${line}` : ''}` +
  (version !== undefined ? ` (assignment ${version})` : '');

/** The text of one function: its slots and their evidence, then its conflicts. */
export function explainText(fn, { conflictsOnly = false } = {}) {
  const lines = [`${fn.name ?? fn.id} (${fn.id})`];
  const slot = (label, type, source, facts = []) => {
    lines.push(`  ${label}: ${type}${source ? ` [${source}]` : ''}`);
    facts.forEach(fact => lines.push(`      ${factLine(fact)}`));
  };
  if (!conflictsOnly) {
    fn.params.forEach((param, i) => slot(`param ${param.name}`, param.type, param.source, fn.evidence?.params[i]));
    Object.entries(fn.locals).forEach(([key, type]) =>
      slot(`local ${key}`, type, fn.sources.locals[key], fn.evidence?.locals[key]),
    );
    (fn.returns ?? []).forEach((type, i) =>
      slot(`return ${i + 1}`, type, fn.sources.returns?.[i], fn.evidence?.returns[i]),
    );
  }
  for (const conflict of fn.conflicts ?? []) {
    const what =
      conflict.conflict === 'uses'
        ? 'its uses require different types'
        : `a use requires ${conflict.required}, it is given ${conflict.values}`;
    lines.push(`  conflict, ${conflict.slot}: ${what}`);
    conflict.facts.forEach(fact => lines.push(`      ${factLine(fact)}`));
  }
  return lines.join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const conflictsOnly = args.includes('--conflicts');
  const [file, name] = args.filter(arg => !arg.startsWith('--'));
  const root = process.env.DST_LUA_ROOT && resolve(process.env.DST_LUA_ROOT);
  if (!file || !root) {
    console.error('Usage: DST_LUA_ROOT=<scripts> explain.mjs <file.lua> [function name] [--conflicts]');
    process.exitCode = 2;
  } else {
    await loadLuaConstants(root);
    const table = explainFile(root, file).filter(
      fn => (!name || fn.name === name) && (!conflictsOnly || fn.conflicts?.length),
    );
    if (name && !table.length) {
      console.error(`No function ${name} in ${file}.`);
      process.exitCode = 1;
    }
    console.log(table.map(fn => explainText(fn, { conflictsOnly })).join('\n\n'));
  }
}
