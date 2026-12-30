// Records every profile with the type hook on and writes each prefab's type table: for every function in the original files,
// the types of its parameters, varargs, returns and locals, merged over the scenarios.
//
//   node tools/profile/types.mjs --out <dir> [--source-root <dir>] [prefab ...]
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { loadProfiles } from './profiles.mjs';
import { defaultScenarios, recordPrefab } from './record.mjs';
import { applyProfileSignatures } from '../lua-types/contracts.mjs';
import { explorationPlans, stubSpec } from './type-explore.mjs';
import { conflicts, coverage, explorationErrors, reportText } from './type-report.mjs';
import { globalModules } from '../lua-types/globals.mjs';
import { mergeTables } from '../lua-types/table.mjs';

function withSources(types, sources) {
  return types.map((type, i) => `${type} [${sources[i]}]`).join(', ');
}

function listing(functions) {
  const lines = [];
  let file;
  for (const fn of functions) {
    if (fn.file !== file) {
      file = fn.file;
      lines.push('', `== ${file}`);
    }
    const params = fn.params.map(({ name, type, source }) => `${name}: ${type} [${source}]`);
    if (fn.variadic) {
      params.push(fn.varargs.length ? `...: [${withSources(fn.varargs, fn.sources.varargs)}]` : '...: unknown');
    }
    const returns =
      fn.returns === null
        ? fn.calls
          ? '(never returned)'
          : '(not called)'
        : fn.returns.length
          ? withSources(fn.returns, fn.sources.returns)
          : 'void';
    lines.push(`${fn.line}:${fn.column}-${fn.last} ${fn.name} ×${fn.calls} (${params.join(', ')}) → ${returns}`);
    for (const [name, type] of Object.entries(fn.locals)) {
      lines.push(`    local ${name}: ${type} [${fn.sources.locals[name]}]`);
    }
  }
  return lines.join('\n').trimStart() + '\n';
}

/** The type table of `prefab`'s profile: its functions as mergeTables gives them. */
/**
 * The scenario exploration starts from, as its steps and replay leave the entity: the first master scenario that
 * loads the stategraphs and brains (`declarations`), so their functions can be called too, or else the first master.
 */
function explorationBase(scenarios) {
  const masters = scenarios.filter(scenario => scenario.master);
  return masters.find(scenario => scenario.declarations) ?? masters[0] ?? scenarios[0];
}

/**
 * The type table of `prefab`'s profile. With `explore`, a second run starts from the base scenario and calls each
 * function the profile's scenarios did not, with arguments from the first run's types (type-explore.mjs): its
 * observations are scenario `auto`, its call arguments source `auto`, and each explored function has `explored`.
 */
export async function recordTypes(sourceRoot, prefab, profile, signatures, { explore = false } = {}) {
  const options = {
    requires: profile.requires,
    stubs: profile.stubs,
    prefabFiles: profile.prefabFiles,
    clipDomains: profile.clipDomains,
    replayAnimationSeconds: profile.replayAnimationSeconds?.(),
    brainConstants: profile.brainConstants,
    prefabConstants: profile.prefabConstants,
    stringTables: profile.stringTables,
    types: true,
  };
  const scenarios = profile.scenarios ?? defaultScenarios;
  const snapshot = await recordPrefab(sourceRoot, profile.file, prefab, { ...options, scenarios });
  if (!signatures) {
    const config = (await loadProfiles())[prefab];
    if (config?.profile === profile) {
      signatures = config.signatures;
    }
  }
  if (signatures) {
    applyProfileSignatures(snapshot, profile.typeImports, signatures(snapshot));
  }
  const functions = mergeTables(snapshot.typeDeclarations, snapshot.typeTables, { sourceRoot });
  const base = explore && explorationBase(scenarios);
  const { plans, constructors } = base
    ? explorationPlans(functions, [profile.file, ...(profile.prefabFiles ?? [])])
    : { plans: [] };
  if (!plans.length) {
    return functions;
  }
  // A call that loops stops at perCall; the rest average far less, so the total grows with the plans.
  const exploration = { functions: plans, constructors, perCall: 20000, total: 2000 * plans.length };
  const auto = { ...base, name: 'auto', explore: exploration };
  const run = await recordPrefab(sourceRoot, profile.file, prefab, {
    ...options,
    scenarios: [auto],
    stubSpec,
    globalModule: name => globalModules(sourceRoot).get(name),
  });
  // Exploration can load files the scenarios did not, such as a module that defines a global it read.
  const known = new Set(snapshot.typeDeclarations.map(fn => fn.id));
  const declarations = [...snapshot.typeDeclarations, ...run.typeDeclarations.filter(fn => !known.has(fn.id))];
  return mergeTables(declarations, [...snapshot.typeTables, ...run.typeTables], { sourceRoot });
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string' },
      // Only the profile's scenarios: no exploration run.
      'scenarios-only': { type: 'boolean', default: false },
      'source-root': {
        type: 'string',
        default:
          process.env.DST_LUA_ROOT ?? '/data/copy/AssetArchive-Dev/data/DST/data/databundles/scripts_unpacked/scripts',
      },
    },
  });
  if (!values.out) {
    throw new Error('--out <dir> is required');
  }
  const profiles = await loadProfiles();
  const ids = positionals.length ? positionals : Object.keys(profiles);
  const out = resolve(values.out);
  await mkdir(out, { recursive: true });
  let failed = 0;
  const report = [];
  const summaries = {};
  for (const prefab of ids) {
    const profile = profiles[prefab]?.profile;
    if (!profile) {
      console.error(`${prefab}: no profile`);
      failed++;
      continue;
    }
    const started = performance.now();
    try {
      const functions = await recordTypes(values['source-root'], prefab, profile, profiles[prefab].signatures, {
        explore: !values['scenarios-only'],
      });
      const prefabFiles = [profile.file, ...(profile.prefabFiles ?? [])];
      report.push(reportText(prefab, functions, prefabFiles));
      summaries[prefab] = {
        coverage: coverage(functions, prefabFiles),
        explorationErrors: explorationErrors(functions),
        conflicts: conflicts(functions),
      };
      await writeFile(
        resolve(out, `${prefab}.types.json`),
        JSON.stringify({ prefab, file: profile.file, functions }, null, 2) + '\n',
      );
      await writeFile(resolve(out, `${prefab}.types.txt`), listing(functions));
      const files = new Set(functions.map(fn => fn.file)).size;
      const seconds = ((performance.now() - started) / 1000).toFixed(1);
      const called = functions.filter(fn => fn.calls).length;
      const own = summaries[prefab].coverage.prefab;
      console.log(
        `${prefab}: ${called}/${functions.length} functions called in ${files} files; prefab ${own.scenarios} + ${own.explored} explored / ${own.functions} (${seconds}s)`,
      );
    } catch (error) {
      console.error(`${prefab}: ${error.message}`);
      failed++;
    }
  }
  await writeFile(resolve(out, 'report.txt'), report.join('\n'));
  await writeFile(resolve(out, 'report.json'), JSON.stringify(summaries, null, 2) + '\n');
  if (failed) {
    process.exitCode = 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
