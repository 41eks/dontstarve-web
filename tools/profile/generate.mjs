import { readFile, writeFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { format } from 'prettier';

import { emitStickHeadSignatures } from '../lua-extractor/stickhead-signatures.mjs';
import { profileSnapshotFile } from './profiles.mjs';
import { recordPrefab } from './record.mjs';
import { standardScenesProblem } from './standard-scenes.mjs';
import { stickHeadConfig } from './stickhead-config.mjs';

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

/** Runs the profile's Lua scenarios and emits or verifies its snapshot and generated schema. */
export async function generateProfile(sourceRoot, prefab, generated, { check, includeCallbackSource }) {
  const profile = generated?.profile ?? { file: 'prefabs/stickheads.lua' };
  const constant = `${prefab.toUpperCase()}_CONFIG`;
  const { file } = profile;
  const snapshot = await recordPrefab(sourceRoot, file, prefab, {
    scenarios: profile.scenarios,
    requires: profile.requires,
    stubs: profile.stubs,
    prefabFiles: profile.prefabFiles,
    clipDomains: profile.clipDomains,
    replayAnimationSeconds: profile.replayAnimationSeconds?.(),
    brainConstants: profile.brainConstants,
    prefabConstants: profile.prefabConstants,
    stringTables: profile.stringTables,
    scenes: profile.scenes,
    includeCallbackSource: includeCallbackSource,
  });
  const json = JSON.stringify(snapshot, null, 2) + '\n';
  if (includeCallbackSource) {
    process.stdout.write(json);
    return;
  }

  const problem = standardScenesProblem({ ...snapshot, prefab }, profile.standardSceneReferences);
  if (problem) {
    console.error(problem);
    process.exitCode = 1;
  }

  // A profile without a config has no port: its snapshot is all there is.
  if (generated && !generated.config) {
    if (!(await updateFile(profileSnapshotFile(prefab), json, check, prefab))) {
      console.log(
        `${check ? 'Verified' : 'Generated'} ${prefab}, without a schema (${snapshot.recordings.length} scenarios, ${snapshot.scenes?.length ?? 0} scenes${unexecutedSummary(snapshot)}).`,
      );
    }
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
      await updateFile(profileSnapshotFile(prefab), json, check, prefab),
      await updateFile(
        new URL(`../../packages/prefab/src/generated/${prefab}.schema.ts`, import.meta.url),
        schema,
        check,
        prefab,
      ),
      generated.catalog && (await syncCatalog(generated.catalog(config), check, prefab, generated.catalogSection)),
    ].some(Boolean);
    if (!stale) {
      console.log(
        `${check ? 'Verified' : 'Generated'} ${prefab} (${snapshot.recordings.length} scenarios, ${snapshot.localFunctions.length} signatures${unexecutedSummary(snapshot)}).`,
      );
    }
    return;
  }

  // Both existing variants call the same Lua constructor. Record each so variant-specific
  // changes can flow through the shared TS factory without copying a sibling's settings.
  const mermhead = await recordPrefab(sourceRoot, snapshot.file, 'mermhead');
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
    await updateFile(profileSnapshotFile(prefab), json, check, prefab),
    await updateFile(schemaFile, schema, check, prefab),
    // The save archive picker reads the shared building catalog. Its two art fields mirror
    // the declaration so fresh placement, save loading and archive selection agree.
    await syncCatalog(
      Object.fromEntries(
        Object.entries(declarations).map(([id, { archive, idleAnimation }]) => [id, { archive, idleAnimation }]),
      ),
      check,
      prefab,
    ),
  ].some(Boolean);
  if (!stale) {
    const counts = snapshot.recordings.map(({ scenario, operations }) => `${scenario.name} ${operations.length}`);
    console.log(
      `${check ? 'Verified' : 'Generated'} pighead (${counts.join(', ')}; ${snapshot.localFunctions.length} local function signatures${unexecutedSummary(snapshot)}).`,
    );
  }
}
