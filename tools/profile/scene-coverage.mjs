import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import { unexecutedRegions } from '../lua-extractor/lua-source.mjs';
import { profileSnapshotFile } from './profiles.mjs';

/** Sorted line numbers as ranges, `1-5,8`. */
function toRanges(lines) {
  const ranges = [];
  for (const line of [...lines].sort((a, b) => a - b)) {
    const last = ranges.at(-1);
    if (last && line === last[1] + 1) {
      last[1] = line;
    } else {
      ranges.push([line, line]);
    }
  }
  return ranges.map(([start, end]) => (start === end ? `${start}` : `${start}-${end}`)).join(',');
}

/** The line numbers of such ranges. */
export function fromRanges(text) {
  const lines = new Set();
  for (const range of text.split(',').filter(Boolean)) {
    const [start, end = start] = range.split('-').map(Number);
    for (let line = start; line <= end; line++) {
      lines.add(line);
    }
  }
  return lines;
}

/**
 * What any of the scenes ran of each Lua file that entered a function, from their coverage (runtime/scene.lua): the lines
 * and the functions, by the line they start on, as ranges.
 */
export function mergeCoverage(scenes) {
  const files = new Map();
  for (const coverage of scenes) {
    for (const [file, { lines, entered }] of Object.entries(coverage)) {
      const sets = files.get(file) ?? { lines: new Set(), entered: new Set() };
      fromRanges(lines).forEach(line => sets.lines.add(line));
      // A file's own chunk is entered as line 0.
      fromRanges(entered).forEach(line => line && sets.entered.add(line));
      files.set(file, sets);
    }
  }
  return Object.fromEntries(
    [...files]
      .filter(([, { entered }]) => entered.size)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([file, { lines, entered }]) => [file, { lines: toRanges(lines), entered: toRanges(entered) }]),
  );
}

/** The checked-in scene coverage of the profile `prefab`: the `files` it covers, and the `regions` of one no scene ran. */
export async function readSceneCoverage(prefab) {
  const snapshot = JSON.parse(
    await readFile(profileSnapshotFile(prefab), 'utf8').catch(error => {
      throw error.code === 'ENOENT' ? new Error(`Unsupported prefab: ${prefab}`) : error;
    }),
  );
  const coverage = snapshot.sceneCoverage;
  if (!coverage) {
    throw new Error(`No scene recorded for ${prefab}. Add scenes to its profile and regenerate.`);
  }
  return {
    files: Object.keys(coverage),
    regions(file, source) {
      if (!Object.hasOwn(coverage, file)) {
        throw new Error(`No scene of ${prefab} runs a function of ${file}`);
      }
      const sha256 = createHash('sha256').update(source).digest('hex');
      if (snapshot.inputs.find(({ path }) => path === file)?.sha256 !== sha256) {
        throw new Error(
          `The scenes of ${prefab} were recorded from another ${file}; run pnpm extract:lua --prefab ${prefab}`,
        );
      }
      const { lines, entered } = coverage[file];
      return unexecutedRegions(source, fromRanges(lines), fromRanges(entered)).map(region => ({ file, ...region }));
    },
  };
}
