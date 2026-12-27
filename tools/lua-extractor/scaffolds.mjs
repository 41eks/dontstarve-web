/**
 * The `--scaffold` generators, one per kind of Lua source, read from the Lua alone (no recorded profile):
 *
 * - a whole file (`<file>.lua`): FILE_SCAFFOLDS, one entry per folder it covers;
 * - one function, method or SG state of a file (`<file>.lua#<name or @line:column>`): SELECTOR_SCAFFOLDS.
 *
 * Each entry has the `matches` that decides whether it takes a value and the `emit` that writes the TS module. The
 * profile scaffolds of a prefab function (`--prefab <id> --scaffold <name>`, `--scaffold <pighead function>`) read a
 * snapshot as well and stay in pighead.mjs.
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { emitBrainScaffold, isBrainScaffold } from './brain-scaffold.mjs';
import { emitComponentScaffold, isComponentScaffold } from './component-scaffold.mjs';
import { emitGraphFileScaffold, isGraphScaffold } from './graph-file.mjs';
import { emitPrefabScaffold, isPrefabScaffold } from './prefab-scaffold.mjs';
import { emitGraphFunctionScaffold, emitStateScaffold, STATE_SELECTOR } from './state-scaffold.mjs';
import { emitSourceScaffold, parseSourceScaffold } from './stickhead-scaffold.mjs';

/** Whole-file scaffolds: `emit(source, file, options)`. */
export const FILE_SCAFFOLDS = [
  { kind: 'prefab', example: 'prefabs/<name>.lua', matches: isPrefabScaffold, emit: emitPrefabScaffold },
  { kind: 'component', example: 'components/<name>.lua', matches: isComponentScaffold, emit: emitComponentScaffold },
  { kind: 'stategraph', example: 'stategraphs/<name>.lua', matches: isGraphScaffold, emit: emitGraphFileScaffold },
  { kind: 'brain', example: 'brains/<name>.lua', matches: isBrainScaffold, emit: emitBrainScaffold },
];

/** Selector scaffolds: `emit(source, file, selector, unexecuted, options)`. The first that matches takes the selector. */
export const SELECTOR_SCAFFOLDS = [
  // `State:<name>` in an SG file: the State table, with each callback scaffolded in place.
  {
    kind: 'stategraph state',
    matches: (file, selector) => file.startsWith('stategraphs/') && STATE_SELECTOR.test(selector),
    emit: emitStateScaffold,
  },
  // Any other function of an SG file writes a returned EventHandler / TimeEvent (a CommonHandlers builder) as TS.
  { kind: 'stategraph function', matches: file => file.startsWith('stategraphs/'), emit: emitGraphFunctionScaffold },
  // A function or method of a brain, behaviour, component, widget or shared script.
  { kind: 'source function', matches: () => true, emit: emitSourceScaffold },
];

/** The whole-file scaffold that takes `value`, if any. */
export function fileScaffold(value) {
  return FILE_SCAFFOLDS.find(({ matches }) => matches(value));
}

/** `value` names a Lua file that no whole-file scaffold covers. */
export function unsupportedFileScaffold(value) {
  return /\.lua$/.test(value) && !value.includes('#') && !fileScaffold(value);
}

export function fileScaffoldError(value) {
  const kinds = FILE_SCAFFOLDS.map(({ example }) => example).join(', ');
  return new Error(
    `No whole-file scaffold for ${value}: use one of ${kinds}, or <file>.lua#<name or @line:column> for one function`,
  );
}

/** The TS module of a whole-file scaffold of `file`, read under `luaRoot`. */
export async function emitFileScaffold(file, options) {
  const scaffold = fileScaffold(file);
  if (!scaffold) {
    throw fileScaffoldError(file);
  }
  const source = await readFile(resolve(options.luaRoot, file), 'utf8');
  return scaffold.emit(source, file, options);
}

/**
 * Splits `<file>.lua#<selector>` (parseSourceScaffold) and picks its generator; undefined for a value without `#`.
 * `sources` are further modules a prefab's replays trace.
 */
export function selectorScaffold(value, sources = []) {
  const parsed = parseSourceScaffold(value, sources);
  if (!parsed) {
    return undefined;
  }
  const { file, selector } = parsed;
  const { emit } = SELECTOR_SCAFFOLDS.find(({ matches }) => matches(file, selector));
  return { file, selector, emit };
}
