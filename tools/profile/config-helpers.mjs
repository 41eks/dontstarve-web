// Shared readers for the per-prefab configs: each config keeps its scenarios, the fields its TS port reads and the
// assumptions that port relies on, and takes the recording queries and the Lua preset checks from here.
import { readBankClips } from './anim-bin.mjs';
import { clipCatalog } from './clip-scan.mjs';
import { PREFAB_PERSIST_SLOTS } from '../lua-extractor/lua-api-types.mjs';

/**
 * The recorded operations on `target.name`. By default these are the recorded entity's calls; `entity` and `kind`
 * select another entity (0 for globals) or kind ('write', 'return'), and null matches any. `line` limits them to one
 * source line.
 */
export function ops(recording, target, name, { kind = 'call', entity = recording.entity, line } = {}) {
  return recording.operations.filter(
    op =>
      (entity === null || op.entity === entity) &&
      (kind === null || op.kind === kind) &&
      op.target === target &&
      op.name === name &&
      (line === undefined || op.source.line === line),
  );
}

/** The one operation `ops` matches; throws when there is none or several. */
export function one(recording, target, name, options = {}) {
  const matched = ops(recording, target, name, options);
  if (matched.length !== 1) {
    const entity = options.entity ?? recording.entity;
    const on = entity === recording.entity ? '' : ` on entity ${entity}`;
    throw new Error(`Expected one ${target}.${name}${on} in ${recording.scenario.name}, found ${matched.length}`);
  }
  return matched[0];
}

/** The arguments of the one operation `ops` matches. */
export const args = (recording, target, name, options) => one(recording, target, name, options).args;

/** The value of the one matching write, such as `inst.scrapbook_facing` or `components.hauntable.cooldown`. */
export const written = (recording, target, name, options) =>
  args(recording, target, name, { ...options, kind: 'write' })[0];

/** The first argument of each operation, such as the tag of each AddTag. */
export const firstArgs = operations => operations.map(op => op.args[0]);

/** The tags the recorded entity adds, optionally only those added from `file` (the prefab file, not a helper's). */
export const tags = (recording, file) =>
  firstArgs(ops(recording, 'inst', 'AddTag').filter(op => file === undefined || op.source.file === file));

/** The ANIM asset paths the prefab declares, such as `anim/atrium_rubble.zip`. */
export const animAssets = recording => recording.assets.filter(asset => asset.type === 'ANIM').map(asset => asset.path);

/** An archive path below `anim/`, as the generated configs and definitions.json name it. */
export const archiveName = path => path.slice('anim/'.length);

/** The facings Transform's last face mode on the entity needs: 1 without one. */
export function facings(recording, entity = recording.entity) {
  const modes = { SetNoFaced: 1, SetTwoFaced: 2, SetFourFaced: 4, SetSixFaced: 6, SetEightFaced: 8 };
  const change = recording.operations.findLast(
    op => op.entity === entity && op.target === 'Transform' && Object.hasOwn(modes, op.name),
  );
  return change ? modes[change.name] : 1;
}

/** The clips of `bank` in the mirrored archive `path` (below public/dst/data, such as `anim/moondial.zip`). */
export const bankClips = (path, bank) => readBankClips(new URL(`../../public/dst/data/${path}`, import.meta.url), bank);

/** clipCatalog of the snapshot's clip plays against `bank` in the archive `path`. */
export const snapshotClips = (snapshot, path, bank, clipFacings) =>
  clipCatalog({ plays: snapshot.clipPlays, bankClips: bankClips(path, bank), facings: clipFacings });

/** Each clip's length in seconds, which must be the same across its facings. */
export function clipSeconds(clips, prefab) {
  return Object.fromEntries(
    [...clips].map(([name, { entries }]) => {
      const lengths = new Set(entries.map(({ frames, frameRate }) => frames / frameRate));
      const [seconds] = lengths;
      if (lengths.size !== 1 || !(seconds > 0) || !Number.isFinite(seconds)) {
        throw new Error(`Expected one positive duration for ${prefab}'s ${name}`);
      }
      return [name, seconds];
    }),
  );
}

/** The workable's action and work count, which must be HAMMER and a positive integer. */
export function hammerWorkable(recording, prefab) {
  const [workAction] = args(recording, 'components.workable', 'SetWorkAction');
  const [workLeft] = args(recording, 'components.workable', 'SetWorkLeft');
  if (workAction?.name !== 'ACTIONS.HAMMER' || !Number.isSafeInteger(workLeft) || workLeft <= 0) {
    throw new Error(`Expected ${prefab} HAMMER work configuration`);
  }
  return { action: workAction.name.slice('ACTIONS.'.length), workLeft };
}

/**
 * standardcomponents.lua's propagator presets: the fixed fields, and [low, span] of each value drawn as low +
 * math.random() * span. The TS presets draw their own values, so the configs check the draws and keep the preset name.
 */
const PROPAGATOR_PRESETS = {
  small: { damagerange: 2, ranges: { flashpoint: [5, 5], propagaterange: [3, 2], heatoutput: [3, 2] } },
  medium: { damagerange: 3, ranges: { flashpoint: [15, 10], propagaterange: [5, 2], heatoutput: [5, 3.5] } },
  large: { damagerange: 3, ranges: { flashpoint: [45, 10], propagaterange: [6, 2], heatoutput: [6, 3.5] } },
};

/**
 * Checks that each recording's propagator fits Make<preset>Propagator and that the seeds drew differently, and returns
 * `preset`. `which` picks the write when a later Make*Propagator replaces an earlier one (-1 for the last).
 */
export function propagator(recordings, preset, which = 0) {
  const { damagerange, ranges } = PROPAGATOR_PRESETS[preset];
  const draws = recordings.map(recording => {
    const read = name => ops(recording, 'components.propagator', name, { kind: 'write' }).at(which)?.args[0];
    const fixed = ['acceptsheat', 'decayrate', 'damagerange', 'damages'].map(read);
    const draw = Object.entries(ranges).map(([name, [low, span]]) => {
      const value = read(name);
      if (!Number.isFinite(value) || value < low || value > low + span) {
        throw new Error(`Unexpected ${preset} propagator ${name} in ${recording.scenario.name}`);
      }
      return value;
    });
    if (JSON.stringify(fixed) !== JSON.stringify([true, 0.5, damagerange, true])) {
      throw new Error(`Unexpected ${preset} propagator configuration in ${recording.scenario.name}`);
    }
    return JSON.stringify(draw);
  });
  if (new Set(draws).size < 2) {
    throw new Error(`Expected distinct ${preset} propagator draws`);
  }
  return preset;
}

/** The Prefab constructor's static contract, returning the prefab's instance type. */
export const prefabContract = (instance, contracts = []) =>
  new Map([['Prefab', { parameters: [], returnType: instance }], ...contracts]);

/** inst.OnSave / inst.OnLoad and the other persistence writes, each taking the instance and its save data. */
export const persistRegistrations = (instance, names = PREFAB_PERSIST_SLOTS) =>
  names.map(name => ({
    target: 'inst',
    name,
    kind: 'write',
    parameters: [instance, 'EntityPersistData'],
    returnType: 'void',
  }));

/** workable's SetOnWorkCallback(inst, worker, workleft, numworks) and SetOnFinishCallback(inst, worker). */
export const workableRegistrations = instance => [
  {
    target: 'components.workable',
    name: 'SetOnWorkCallback',
    kind: 'call',
    parameters: [
      instance,
      `Parameters<WorkableOnWorkFn<${instance}>>[1]`,
      `Parameters<WorkableOnWorkFn<${instance}>>[2]`,
      `Parameters<WorkableOnWorkFn<${instance}>>[3]`,
    ],
    returnType: 'void',
  },
  {
    target: 'components.workable',
    name: 'SetOnFinishCallback',
    kind: 'call',
    parameters: [instance, `Parameters<WorkableOnFinishFn<${instance}>>[1]`],
    returnType: 'void',
  },
];
