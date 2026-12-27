// What a type table covers and where its evidence disagrees: how many functions of each group of files the profile's
// scenarios and the exploration ran, why explored calls failed, and declared types a sample does not fit.
import { ENTITY, members } from './type-explore.mjs';
import { mergeSlot } from '../lua-types/slots.mjs';

const GROUPS = ['prefab', 'stategraphs', 'brains', 'components', 'other'];

function groupOf(file, prefabFiles) {
  if (prefabFiles.includes(file)) {
    return 'prefab';
  }
  const [dir] = file.split('/');
  return dir === 'behaviours' ? 'brains' : GROUPS.includes(dir) ? dir : 'other';
}

/** Per group: the functions, those the scenarios called, and those only the exploration called. */
export function coverage(functions, prefabFiles) {
  const rows = Object.fromEntries(GROUPS.map(group => [group, { functions: 0, scenarios: 0, explored: 0 }]));
  for (const fn of functions) {
    const row = rows[groupOf(fn.file, prefabFiles)];
    row.functions++;
    const byScenario = fn.observations.some(({ scenario, calls }) => scenario !== 'auto' && calls);
    if (byScenario) {
      row.scenarios++;
    } else if (fn.calls) {
      row.explored++;
    }
  }
  return rows;
}

/** The error messages of failed explored calls, most frequent first, with the functions that hit each. */
export function explorationErrors(functions) {
  const errors = new Map();
  for (const fn of functions) {
    if (fn.explored && fn.explored !== 'ok') {
      const list = errors.get(fn.explored) ?? [];
      list.push(`${fn.file}:${fn.line} ${fn.name}`);
      errors.set(fn.explored, list);
    }
  }
  return [...errors]
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .map(([message, where]) => ({ message, count: where.length, where }));
}

const PRIMITIVES = new Set(['number', 'string', 'boolean']);

/** The kind of a declared member, or undefined when this check cannot tell (a named alias, a generic). */
function declaredKind(member) {
  const text = member.replace(/^readonly /, '').trim();
  if (['unknown', 'any', 'object'].includes(text)) {
    return 'any';
  }
  if (['undefined', 'void', 'null'].includes(text)) {
    return 'nil';
  }
  if (PRIMITIVES.has(text)) {
    return text;
  }
  if (/^'.*'$|^".*"$/.test(text)) {
    return 'string';
  }
  if (/^-?\d/.test(text)) {
    return 'number';
  }
  if (text === 'true' || text === 'false') {
    return 'boolean';
  }
  if (/^(?:Readonly)?Vector3$/.test(text)) {
    return 'Vector3';
  }
  if (text.includes('=>')) {
    return 'function';
  }
  if (text.startsWith('{') || text.endsWith('[]') || text.startsWith('EventData<')) {
    return 'table';
  }
  return ENTITY.test(text) ? 'entity' : undefined;
}

/** The kind of a sampled atom, or undefined for a class, component or engine object this check leaves alone. */
function atomKind(atom) {
  if (atom === 'nil' || PRIMITIVES.has(atom) || atom === 'Vector3') {
    return atom;
  }
  if (atom === 'EntityScript') {
    return 'entity';
  }
  if (atom.startsWith('function@')) {
    return 'function';
  }
  return atom === '{}' || atom === 'table' ? 'table' : undefined;
}

/** Whether `atom` can be a value of the declared type. Unknown kinds on either side fit. */
function fits(atom, declared) {
  const kind = atomKind(atom);
  if (!kind) {
    return true;
  }
  const kinds = members(declared).map(declaredKind);
  return kinds.some(declaredKindOf => !declaredKindOf || declaredKindOf === 'any' || declaredKindOf === kind);
}

/** A declared slot's samples, by source, merged over the scenarios. */
function samplesBySource(observations, field, index) {
  const sources = {};
  for (const observation of observations) {
    for (const [source, slot] of Object.entries(observation[field]?.[index] ?? {})) {
      sources[source] = mergeSlot(sources[source], slot);
    }
  }
  return sources;
}

/**
 * Declared parameters and returns that a sample does not fit, with the sources of each misfit: a `runtime` misfit
 * questions the declaration, a `scenario`, `stub` or `auto` one the fixture.
 */
export function conflicts(functions) {
  const found = [];
  for (const fn of functions) {
    const slots = [
      ...fn.params.map((param, i) => ({
        slot: param.name,
        declared: param.source === 'declaration' && param.type,
        field: 'params',
        i,
      })),
      ...(fn.returns ?? []).map((type, i) => ({
        slot: `return ${i + 1}`,
        declared: fn.sources.returns[i] === 'declaration' && type,
        field: 'returns',
        i,
      })),
    ];
    for (const { slot, declared, field, i } of slots) {
      if (!declared) {
        continue;
      }
      const misfits = {};
      for (const [source, samples] of Object.entries(samplesBySource(fn.observations, field, i))) {
        const atoms = Object.keys(samples.atoms).filter(atom => !fits(atom, declared));
        if (atoms.length) {
          misfits[source] = atoms;
        }
      }
      if (Object.keys(misfits).length) {
        found.push({ id: fn.id, name: fn.name, slot, declared, misfits });
      }
    }
  }
  return found;
}

/** The report of one profile's type table as text. */
export function reportText(prefab, functions, prefabFiles) {
  const lines = [`== ${prefab}`, 'coverage (functions: scenarios + explored / total)'];
  for (const [group, row] of Object.entries(coverage(functions, prefabFiles))) {
    if (row.functions) {
      const ran = row.scenarios + row.explored;
      const percent = ((100 * ran) / row.functions).toFixed(0);
      lines.push(`  ${group}: ${row.scenarios} + ${row.explored} / ${row.functions} (${percent}%)`);
    }
  }
  const errors = explorationErrors(functions);
  if (errors.length) {
    lines.push('exploration errors');
    for (const { message, count, where } of errors.slice(0, 10)) {
      lines.push(`  ${count} × ${message} (${where.slice(0, 3).join(', ')}${where.length > 3 ? ', …' : ''})`);
    }
  }
  const found = conflicts(functions);
  if (found.length) {
    lines.push('conflicts with declarations');
    for (const { id, name, slot, declared, misfits } of found) {
      const parts = Object.entries(misfits).map(([source, atoms]) => `${source}: ${atoms.join(' | ')}`);
      lines.push(`  ${id} ${name} ${slot}: ${declared} ← ${parts.join('; ')}`);
    }
  }
  return lines.join('\n') + '\n';
}
