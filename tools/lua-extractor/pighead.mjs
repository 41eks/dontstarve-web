import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';

import { format } from 'prettier';

import { loadLuaConstants } from './lua-signatures.mjs';
import { analyzeState } from './state-analysis.mjs';
import { recordPrefab } from './record.mjs';
import { readSoundEmitterSchema, resolveSoundEvents } from './sound-emitter.mjs';
import { stickHeadConfig } from './stickhead-config.mjs';
import { commentOutFunctions } from './comment-out.mjs';
import { emitComponentScaffold, isComponentScaffold } from './component-scaffold.mjs';
import { emitPrefabScaffold, isPrefabScaffold } from './prefab-scaffold.mjs';
import { emitSourceScaffold, emitStickHeadScaffold, parseSourceScaffold } from './stickhead-scaffold.mjs';
import { emitGraphFunctionScaffold, emitStateScaffold, STATE_SELECTOR } from './state-scaffold.mjs';
import { emitStickHeadSignatures } from './stickhead-signatures.mjs';

const { values } = parseArgs({
  args: process.argv.slice(2).filter(arg => arg !== '--'),
  options: {
    'source-root': { type: 'string', default: process.env.DST_LUA_ROOT },
    check: { type: 'boolean' },
    'callback-source': { type: 'boolean' },
    declarations: { type: 'boolean' },
    replay: { type: 'boolean' },
    scaffold: { type: 'string' },
    'state-analysis': { type: 'string' },
    'state-hints': { type: 'boolean' },
    'state-drafts': { type: 'boolean' },
    unported: { type: 'string', multiple: true },
    unexecuted: { type: 'boolean' },
    prefab: { type: 'string' },
    'sound-emitter': { type: 'boolean' },
    'sound-source': { type: 'string', multiple: true },
    'sound-root': { type: 'string' },
  },
});

function* differences(previous, current, path) {
  if (isDeepStrictEqual(previous, current)) {
    return;
  }
  if (
    previous !== null &&
    typeof previous === 'object' &&
    current !== null &&
    typeof current === 'object' &&
    Array.isArray(previous) === Array.isArray(current)
  ) {
    for (const key of new Set([...Object.keys(previous), ...Object.keys(current)])) {
      const operation = current[key];
      const member = Array.isArray(current)
        ? `[${key}]${operation?.target && operation?.name ? ` (${operation.target}.${operation.name})` : ''}`
        : `.${key}`;
      yield* differences(previous[key], current[key], path + member);
    }
    return;
  }
  yield `${path}: ${JSON.stringify(previous) ?? '(missing)'} -> ${JSON.stringify(current) ?? '(missing)'}`;
}

/** Writes `output`, or with `check` reports whether `file` differs from it. Returns true when it was out of date. */
async function updateFile(file, output, check, prefab) {
  if (!check) {
    await writeFile(file, output);
    return false;
  }
  const previous = await readFile(file, 'utf8').catch(error => {
    if (error.code === 'ENOENT') {
      return '';
    }
    throw error;
  });
  if (previous === output) {
    return false;
  }

  console.error(`${file.pathname} is out of date`);
  if (file.pathname.endsWith('.json') && previous) {
    let count = 0;
    for (const change of differences(JSON.parse(previous), JSON.parse(output), prefab)) {
      console.error(`  ${change}`);
      if (++count === 10) {
        break;
      }
    }
  }
  process.exitCode = 1;
  return true;
}

/** How many functions and branches no scenario ran, for the generation summary. */
function unexecutedSummary({ unexecuted }) {
  const functions = unexecuted.filter(({ kind }) => kind === 'function').length;
  return `; Lua regions no scenario ran: ${functions} function(s), ${unexecuted.length - functions} branch or loop body(ies), listed by --unexecuted`;
}

/**
 * Profiles whose snapshot generates one schema module, packages/prefab/src/generated/<prefab>.schema.ts, keyed by
 * prefab: every `*-config.mjs` beside this file whose default export declares a prefab. A profile's default export is
 * `{ prefab, profile, config, signatures }`, with `catalog(config)` and `catalogSection` when the generated config also
 * keeps rows in definitions.json; its schema constant is `<PREFAB>_CONFIG`.
 */
const PROFILES = Object.fromEntries(
  await Promise.all(
    (await readdir(new URL('.', import.meta.url)))
      .filter(name => name.endsWith('-config.mjs'))
      .sort()
      .map(async name => (await import(new URL(name, import.meta.url))).default),
  ).then(profiles => profiles.filter(profile => profile?.prefab).map(profile => [profile.prefab, profile])),
);

/**
 * Keep the generated declarations and their catalog rows in definitions.json in sync, preserving its formatting.
 */
async function syncCatalog(rows, check, prefab, section = 'animatedBuildings') {
  const catalogFile = new URL('../../packages/prefab/src/definitions.json', import.meta.url);
  let catalogText = await readFile(catalogFile, 'utf8');
  const catalog = JSON.parse(catalogText);
  if (!Object.hasOwn(catalog, section)) {
    const declared = JSON.stringify(rows, null, 2).replaceAll('\n', '\n  ');
    const contents = catalogText.replace('{\n', () => `{\n  "${section}": ${declared},\n`);
    return updateFile(catalogFile, contents, check, prefab);
  }
  for (const [id, fields] of Object.entries(rows)) {
    const entry = catalog[section]?.[id];
    const next = { ...entry, ...fields };
    if (!isDeepStrictEqual(entry, next)) {
      const row = value => `    "${id}": ${JSON.stringify(value, null, 2).replaceAll('\n', '\n    ')}`;
      if (!entry) {
        const header = `  "${section}": {\n`;
        if (!catalogText.includes(header)) {
          throw new Error(`Could not find ${section} in definitions.json`);
        }
        catalogText = catalogText.replace(header, () => header + row(next) + ',\n');
        continue;
      }
      const previous = row(entry);
      if (!catalogText.includes(previous)) {
        throw new Error(`Couldn't find the building catalog row for ${id}`);
      }
      catalogText = catalogText.replace(previous, () => row(next));
    }
  }
  return updateFile(catalogFile, catalogText, check, prefab);
}

/** The checked-in snapshot of `prefab`, which must have been recorded from this `source`. */
async function checkedSnapshot(prefab, file, source) {
  const snapshot = JSON.parse(await readFile(new URL(`snapshots/${prefab}.json`, import.meta.url), 'utf8'));
  const sha256 = createHash('sha256').update(source).digest('hex');
  if (snapshot.inputs.find(({ path }) => path === file)?.sha256 !== sha256) {
    throw new Error(
      `snapshots/${prefab}.json was recorded from another ${file}; run pnpm extract:lua --prefab ${prefab}`,
    );
  }
  return snapshot;
}

/** The formatted scaffold, with the functions `--unported` names commented out whole (comment-out.mjs). */
async function printScaffold(text) {
  const formatted = await format(text, {
    parser: 'typescript',
    singleQuote: true,
    printWidth: 120,
    arrowParens: 'avoid',
  });
  const unported = (values.unported ?? [])
    .flatMap(names => names.split(','))
    .map(name => name.trim())
    .filter(Boolean);
  process.stdout.write(commentOutFunctions(formatted, unported));
}

async function main() {
  if (!values['source-root']) {
    throw new Error('Pass --source-root <DST scripts directory> or set DST_LUA_ROOT');
  }
  const scaffold = values.scaffold !== undefined;
  const printed = [
    values['callback-source'],
    values.declarations,
    values.replay,
    scaffold,
    values['state-analysis'] !== undefined,
    values.unexecuted,
    values['sound-emitter'],
  ].filter(Boolean).length;
  if (values['state-drafts'] && !scaffold) {
    throw new Error('--state-drafts requires --scaffold');
  }
  if (values['state-hints'] && !scaffold) {
    throw new Error('--state-hints requires --scaffold');
  }
  if (values.unported && !scaffold) {
    throw new Error('--unported names functions of a --scaffold');
  }
  if (printed + (values.check ? 1 : 0) > 1) {
    throw new Error(
      'Use only one of --check, --callback-source, --declarations, --replay, --scaffold, --state-analysis, --unexecuted and --sound-emitter',
    );
  }
  if (values['sound-emitter']) {
    const prefab = values.prefab;
    if (!prefab || !/^[a-z][a-z0-9_]*$/.test(prefab)) {
      throw new Error('Pass --prefab <prefab id> with --sound-emitter');
    }
    const profile = PROFILES[prefab]?.profile;
    const file =
      profile?.file ??
      (prefab === 'pighead' || prefab === 'mermhead' ? 'prefabs/stickheads.lua' : `prefabs/${prefab}.lua`);
    const sounds = readSoundEmitterSchema(values['source-root'], prefab, file, [
      ...(profile?.prefabFiles ?? []),
      ...(values['sound-source'] ?? []),
    ]);
    const fmod = values['sound-root'] ? await resolveSoundEvents(values['sound-root'], sounds.events) : {};
    process.stdout.write(
      await format(
        `// Generated by pnpm extract:lua --prefab ${prefab} --sound-emitter from ${file}.\nexport const ${prefab.toUpperCase()}_SOUND_EMITTER = ${JSON.stringify({ ...sounds, ...fmod })} as const;\n`,
        { parser: 'typescript', singleQuote: true, printWidth: 120, trailingComma: 'all' },
      ),
    );
    return;
  }
  if (values['sound-root'] !== undefined || values['sound-source'] !== undefined) {
    throw new Error('--sound-root and --sound-source require --sound-emitter');
  }
  if (values['state-analysis'] !== undefined || values['state-hints'] || values['state-drafts']) {
    await loadLuaConstants(values['source-root']);
  }
  if (values['state-analysis'] !== undefined) {
    const file = values['state-analysis'];
    if (!/^(?:[\w-]+\/)*[\w-]+\.lua$/.test(file)) {
      throw new Error('Expected --state-analysis <relative file>.lua');
    }
    const source = await readFile(resolve(values['source-root'], file), 'utf8');
    const { sites } = analyzeState(source, file, undefined, values['source-root']);
    process.stdout.write(JSON.stringify({ file, sites }, null, 2) + '\n');
    return;
  }
  const stateOptions = {
    stateHints: values['state-hints'],
    stateDrafts: values['state-drafts'],
    luaRoot: values['source-root'],
  };
  if (values.prefab !== undefined && values.prefab !== 'pighead' && !Object.hasOwn(PROFILES, values.prefab)) {
    throw new Error(`Unsupported prefab: ${values.prefab}`);
  }
  if ((values.declarations || values.replay) && !values.prefab) {
    throw new Error(`Pass --prefab <prefab id> with ${values.replay ? '--replay' : '--declarations'}`);
  }
  if (scaffold && (isComponentScaffold(values.scaffold) || isPrefabScaffold(values.scaffold))) {
    // A whole component (one class scaffold) or a whole prefab file (its module functions), from the Lua source alone.
    const file = values.scaffold;
    const source = await readFile(resolve(values['source-root'], file), 'utf8');
    const emit = isComponentScaffold(file) ? emitComponentScaffold : emitPrefabScaffold;
    await printScaffold(emit(source, file, stateOptions));
    return;
  }
  const replaySources = Object.hasOwn(PROFILES, values.prefab ?? '')
    ? [
        PROFILES[values.prefab].profile.file,
        ...PROFILES[values.prefab].profile.scenarios.flatMap(scenario => scenario.replay?.sources ?? []),
      ]
    : [];
  const sourceScaffold = scaffold ? parseSourceScaffold(values.scaffold, replaySources) : undefined;
  if (sourceScaffold) {
    const { file, selector } = sourceScaffold;
    const source = await readFile(resolve(values['source-root'], file), 'utf8');
    // With --prefab, mark the regions of the function that prefab's replays did not run.
    let replayRegions = [];
    if (values.prefab && Object.hasOwn(PROFILES, values.prefab)) {
      const prefabFile = PROFILES[values.prefab].profile.file;
      const prefabSource = await readFile(resolve(values['source-root'], prefabFile), 'utf8');
      replayRegions = (await checkedSnapshot(values.prefab, prefabFile, prefabSource)).declarations?.unexecuted ?? [];
    }
    // `State:<name>` in an SG file: the State table, with each callback scaffolded in place.
    // Any other function of an SG file writes a returned EventHandler / TimeEvent (a CommonHandlers builder) as TS.
    const emit = !file.startsWith('stategraphs/')
      ? emitSourceScaffold
      : STATE_SELECTOR.test(selector)
        ? emitStateScaffold
        : emitGraphFunctionScaffold;
    await printScaffold(emit(source, file, selector, replayRegions, stateOptions));
    return;
  }
  // Generation and --check cover every snapshot unless --prefab names one: the profiles share the recorder and
  // sandbox runtime, so a change made for one prefab can move another's snapshot. The printing modes take one prefab.
  const prefabs = values.prefab ? [values.prefab] : printed ? ['pighead'] : ['pighead', ...Object.keys(PROFILES)];
  for (const prefab of prefabs) {
    try {
      await extract(prefab, scaffold);
    } catch (error) {
      console.error(prefabs.length > 1 ? `${prefab}: ${error.message}` : error.message);
      process.exitCode = 1;
    }
  }
}

async function extract(prefab, scaffold) {
  const generated = PROFILES[prefab];
  const profile = generated?.profile ?? { file: 'prefabs/stickheads.lua' };
  const constant = `${prefab.toUpperCase()}_CONFIG`;
  const { file } = profile;
  if (scaffold || values.unexecuted || values.declarations || values.replay) {
    const source = await readFile(resolve(values['source-root'], file), 'utf8');
    const snapshot = await checkedSnapshot(prefab, file, source);
    const { unexecuted, declarations, recordings } = snapshot;
    if (values.replay) {
      const replays = recordings.flatMap(({ scenario, replay }) => (replay ? [{ scenario, ...replay }] : []));
      if (!replays.length) {
        throw new Error(`No replay recorded for ${prefab}. Add replay steps to a profile scenario and regenerate.`);
      }
      process.stdout.write(JSON.stringify(replays, null, 2) + '\n');
      return;
    }
    if (values.declarations) {
      if (!declarations) {
        throw new Error(
          `No declarations recorded for ${prefab}. Enable declarations in a profile scenario and regenerate.`,
        );
      }
      process.stdout.write(JSON.stringify(declarations, null, 2) + '\n');
      return;
    }
    if (values.unexecuted) {
      // The prefab file's regions no scenario ran, then the graph and brain functions' regions no replay ran.
      for (const region of [...unexecuted, ...(declarations?.unexecuted ?? [])]) {
        const { kind, clause, name, within, startLine, endLine, indeterminate, text } = region;
        const what = kind === 'function' ? `function ${name}` : `${kind === 'branch' ? clause : 'loop'} in ${within}`;
        const lines = startLine === endLine ? startLine : `${startLine}-${endLine}`;
        console.log(`${region.file ?? file}:${lines} ${what}${indeterminate ? ' (indeterminate)' : ''}: ${text}`);
      }
      return;
    }
    const output = emitStickHeadScaffold(source, file, values.scaffold, {
      stateHints: values['state-hints'],
      stateDrafts: values['state-drafts'],
      luaRoot: values['source-root'],
      ...(generated ? { schema: prefab, typeImports: profile.typeImports } : {}),
      signatures: generated && values['state-drafts'] ? generated.signatures(snapshot) : undefined,
      unexecuted,
    });
    await printScaffold(output);
    return;
  }
  const snapshot = await recordPrefab(values['source-root'], file, prefab, {
    scenarios: profile.scenarios,
    requires: profile.requires,
    stubs: profile.stubs,
    prefabFiles: profile.prefabFiles,
    clipDomains: profile.clipDomains,
    replayAnimationSeconds: profile.replayAnimationSeconds?.(),
    brainConstants: profile.brainConstants,
    prefabConstants: profile.prefabConstants,
    includeCallbackSource: values['callback-source'],
  });
  const json = JSON.stringify(snapshot, null, 2) + '\n';
  if (values['callback-source']) {
    process.stdout.write(json);
    return;
  }

  if (generated) {
    const config = generated.config(snapshot);
    const schema = await format(
      `// Generated by pnpm extract:lua --prefab ${prefab} from ${file}.
${generated.signatures(snapshot)}

export const ${constant} = ${JSON.stringify(config, null, 2)} as const;
`,
      { parser: 'typescript', singleQuote: true, printWidth: 120, trailingComma: 'all' },
    );
    const stale = [
      await updateFile(new URL(`snapshots/${prefab}.json`, import.meta.url), json, values.check, prefab),
      await updateFile(
        new URL(`../../packages/prefab/src/generated/${prefab}.schema.ts`, import.meta.url),
        schema,
        values.check,
        prefab,
      ),
      generated.catalog &&
        (await syncCatalog(generated.catalog(config), values.check, prefab, generated.catalogSection)),
    ].some(Boolean);
    if (!stale) {
      console.log(
        `${values.check ? 'Verified' : 'Generated'} ${prefab} (${snapshot.recordings.length} scenarios, ${snapshot.localFunctions.length} signatures${unexecutedSummary(snapshot)}).`,
      );
    }
    return;
  }

  // Both existing variants call the same Lua constructor. Record each so variant-specific
  // changes can flow through the shared TS factory without copying a sibling's settings.
  const mermhead = await recordPrefab(values['source-root'], snapshot.file, 'mermhead');
  const declarations = { pighead: stickHeadConfig(snapshot), mermhead: stickHeadConfig(mermhead) };
  const signatures = emitStickHeadSignatures([snapshot, mermhead]);
  const schemaFile = new URL('../../packages/prefab/src/generated/stickheads.schema.ts', import.meta.url);
  const schema = await format(
    `// Generated by pnpm extract:lua from ${snapshot.file}.
${signatures}

export const STICK_HEAD_CONFIG = ${JSON.stringify(declarations, null, 2)} as const;
`,
    { parser: 'typescript', singleQuote: true, printWidth: 120, trailingComma: 'all' },
  );

  const stale = [
    await updateFile(new URL('snapshots/pighead.json', import.meta.url), json, values.check, prefab),
    await updateFile(schemaFile, schema, values.check, prefab),
    // The save archive picker reads the shared building catalog. Its two art fields mirror
    // the declaration so fresh placement, save loading and archive selection agree.
    await syncCatalog(
      Object.fromEntries(
        Object.entries(declarations).map(([id, { archive, idleAnimation }]) => [id, { archive, idleAnimation }]),
      ),
      values.check,
      prefab,
    ),
  ].some(Boolean);
  if (!stale) {
    const counts = snapshot.recordings.map(({ scenario, operations }) => `${scenario.name} ${operations.length}`);
    console.log(
      `${values.check ? 'Verified' : 'Generated'} pighead (${counts.join(', ')}; ${snapshot.localFunctions.length} local function signatures${unexecutedSummary(snapshot)}).`,
    );
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
