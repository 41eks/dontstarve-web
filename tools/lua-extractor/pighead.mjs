import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { format } from 'prettier';

import { loadLuaConstants } from './lua-signatures.mjs';
import { analyzeState } from './state-analysis.mjs';
import { loadProfiles, profileSnapshotFile } from '../profile/profiles.mjs';
import { readSoundEmitterSchema, resolveSoundEvents } from './sound-emitter.mjs';
import { readSceneCoverage } from '../profile/scene-coverage.mjs';
import { commentOutFunctions } from './comment-out.mjs';
import {
  emitFileScaffold,
  fileScaffold,
  fileScaffoldError,
  selectorScaffold,
  unsupportedFileScaffold,
} from './scaffolds.mjs';
import { emitStickHeadScaffold } from './stickhead-scaffold.mjs';

const { values } = parseArgs({
  args: process.argv.slice(2).filter(arg => arg !== '--'),
  options: {
    'source-root': { type: 'string', default: process.env.DST_LUA_ROOT },
    check: { type: 'boolean' },
    'callback-source': { type: 'boolean' },
    declarations: { type: 'boolean' },
    replay: { type: 'boolean' },
    scene: { type: 'string' },
    scaffold: { type: 'string' },
    'state-analysis': { type: 'string' },
    'state-hints': { type: 'boolean' },
    'state-drafts': { type: 'boolean' },
    unported: { type: 'string', multiple: true },
    typecheck: { type: 'boolean' },
    unexecuted: { type: 'boolean' },
    prefab: { type: 'string' },
    'sound-emitter': { type: 'boolean' },
    'sound-source': { type: 'string', multiple: true },
    'sound-root': { type: 'string' },
  },
});

/** The checked-in snapshot of `prefab`, which must have been recorded from this `source`. */
async function checkedSnapshot(prefab, file, source) {
  const snapshot = JSON.parse(await readFile(profileSnapshotFile(prefab), 'utf8'));
  const sha256 = createHash('sha256').update(source).digest('hex');
  if (snapshot.inputs.find(({ path }) => path === file)?.sha256 !== sha256) {
    throw new Error(
      `tools/profile/snapshots/${prefab}.json was recorded from another ${file}; run pnpm extract:lua --prefab ${prefab}`,
    );
  }
  return snapshot;
}

/**
 * The formatted scaffold of the Lua `file`, with the functions `--unported` names commented out whole (comment-out.mjs).
 * `--typecheck` notes the errors of each JS draft below it and adds its report on stderr, so that stdout stays the module.
 */
async function printScaffold(text, file) {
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
  const module = commentOutFunctions(formatted, unported);
  if (!values.typecheck) {
    process.stdout.write(module);
    return;
  }
  const { annotateScaffold, typecheckReport, typecheckScaffold } = await import('./scaffold-typecheck.mjs');
  const checked = annotateScaffold(module, typecheckScaffold(module, file));
  process.stdout.write(checked.text);
  const report = typecheckReport(checked.result);
  process.stderr.write(report.text);
  process.exitCode = report.ok ? process.exitCode : 1;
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
  if (values.typecheck && !scaffold) {
    throw new Error('--typecheck requires --scaffold');
  }
  if (values.scene !== undefined && (!scaffold || values.prefab)) {
    throw new Error(
      '--scene <profile> marks what its scenes did not run in a --scaffold <file>.lua; it takes no --prefab',
    );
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
    const profile = (await loadProfiles())[prefab]?.profile;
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
  if (values['state-analysis'] !== undefined || values.scaffold !== undefined) {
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
  const scene = values.scene === undefined ? undefined : await readSceneCoverage(values.scene);
  /** The regions of `file` no scene of --scene ran. */
  const sceneRegions = async file =>
    scene ? scene.regions(file, await readFile(resolve(values['source-root'], file), 'utf8')) : [];
  const profiles = values.prefab || !scaffold ? await loadProfiles() : {};
  if (values.prefab !== undefined && values.prefab !== 'pighead' && !Object.hasOwn(profiles, values.prefab)) {
    throw new Error(`Unsupported prefab: ${values.prefab}`);
  }
  if ((values.declarations || values.replay) && !values.prefab) {
    throw new Error(`Pass --prefab <prefab id> with ${values.replay ? '--replay' : '--declarations'}`);
  }
  if (scaffold && fileScaffold(values.scaffold)) {
    // A whole prefab, component, SG or brain file (scaffolds.mjs), from the Lua source alone.
    await printScaffold(
      await emitFileScaffold(values.scaffold, { ...stateOptions, unexecuted: await sceneRegions(values.scaffold) }),
      values.scaffold,
    );
    return;
  }
  if (scaffold && unsupportedFileScaffold(values.scaffold)) {
    throw fileScaffoldError(values.scaffold);
  }
  const replaySources = Object.hasOwn(profiles, values.prefab ?? '')
    ? [
        profiles[values.prefab].profile.file,
        ...profiles[values.prefab].profile.scenarios.flatMap(scenario => scenario.replay?.sources ?? []),
      ]
    : (scene?.files ?? []);
  const sourceScaffold = scaffold ? selectorScaffold(values.scaffold, replaySources) : undefined;
  if (scene && !sourceScaffold) {
    throw new Error(
      '--scene marks a scaffold of a Lua file: --scaffold <file>.lua or <file>.lua#<name or @line:column>',
    );
  }
  if (sourceScaffold) {
    const { file, selector, emit } = sourceScaffold;
    const source = await readFile(resolve(values['source-root'], file), 'utf8');
    // With --prefab, mark the regions of the function that prefab's replays did not run.
    let replayRegions = await sceneRegions(file);
    if (values.prefab && Object.hasOwn(profiles, values.prefab)) {
      const prefabFile = profiles[values.prefab].profile.file;
      const prefabSource = await readFile(resolve(values['source-root'], prefabFile), 'utf8');
      replayRegions = (await checkedSnapshot(values.prefab, prefabFile, prefabSource)).declarations?.unexecuted ?? [];
    }
    await printScaffold(emit(source, file, selector, replayRegions, stateOptions), file);
    return;
  }
  // Generation and --check cover every snapshot unless --prefab names one: the profiles share the recorder and
  // sandbox runtime, so a change made for one prefab can move another's snapshot. The printing modes take one prefab.
  const prefabs = values.prefab ? [values.prefab] : printed ? ['pighead'] : ['pighead', ...Object.keys(profiles)];
  for (const prefab of prefabs) {
    try {
      await extract(prefab, scaffold, profiles[prefab]);
    } catch (error) {
      console.error(prefabs.length > 1 ? `${prefab}: ${error.message}` : error.message);
      process.exitCode = 1;
    }
  }
}

async function extract(prefab, scaffold, generated) {
  const profile = generated?.profile ?? { file: 'prefabs/stickheads.lua' };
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
    if (generated && !generated.config) {
      throw new Error(
        `${prefab} has no schema to type a scaffold with; use --scene ${prefab} --scaffold '${file}#${values.scaffold}'`,
      );
    }
    const output = emitStickHeadScaffold(source, file, values.scaffold, {
      stateHints: values['state-hints'],
      stateDrafts: values['state-drafts'],
      luaRoot: values['source-root'],
      ...(generated ? { schema: prefab, typeImports: profile.typeImports } : {}),
      signatures: generated && values['state-drafts'] ? generated.signatures(snapshot) : undefined,
      unexecuted,
    });
    await printScaffold(output, file);
    return;
  }
  const { generateProfile } = await import('../profile/generate.mjs');
  await generateProfile(values['source-root'], prefab, generated, {
    check: values.check,
    includeCallbackSource: values['callback-source'],
  });
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
