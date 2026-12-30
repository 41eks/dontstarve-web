// A type table: the functions of the declaration index with the evidence for each slot merged. A declaration wins;
// otherwise the runtime samples and the static flow, and only without either a scenario's or stand-in's sample.
import { luaSignatures } from '../lua-extractor/lua-signatures.mjs';
import { solveFlow } from './solver.mjs';
import { declaredParameter } from './contracts.mjs';
import { COMPONENT_DEPTH, componentResult } from './component-results.mjs';
import { globalResult } from './globals.mjs';
import { fromSlot, typeText as textOf } from './types.mjs';
import { typeByUses } from './uses.mjs';
import { mergeSlot, typeText } from './slots.mjs';

/** Lua tables come back as objects, and a sequence as an array or an object keyed by index: either reads as a list. */
const list = value => (Array.isArray(value) ? value : Object.values(value ?? {}));

/** Keep source distributions separate even if two scenarios call the same function with the same value. */
function mergeSamples(into, samples) {
  into ??= {};
  for (const [source, slot] of Object.entries(samples)) {
    into[source] = mergeSlot(into[source], slot);
  }
  return into;
}

/**
 * The type of one slot. A declaration wins. Otherwise the Lua evidence: what the hook sampled in Lua (`runtime`) and
 * what the code passes, assigns or returns (`static`); a static type adds to the runtime one, and what the uses require
 * (`usage`) stands beside them where they give only nil, an empty table or no type. Only without any of these does a
 * scenario's or stand-in's sample give the type, labelled with that source.
 */
function summary(samples = {}, declaration, returned = 0, usage = undefined) {
  let { static: code, ...recordedSamples } = samples;
  const sources = Object.keys(recordedSamples);
  const all = sources.length ? Object.values(recordedSamples).reduce(mergeSlot, undefined) : undefined;
  if (declaration) {
    return { type: declaration, source: 'declaration', ...(all ? { observed: typeText(all) } : {}) };
  }
  const { runtime } = recordedSamples;
  const observed = all ? { observed: typeText(all) } : {};
  // Without a recording, what its uses require types a slot that the code does not (typeByUses).
  if (!runtime) {
    const given = fromSlot(code);
    const used = typeByUses(given, usage);
    if (used !== given) {
      return { type: textOf(used), source: 'usage', ...observed };
    }
  }
  if (!all && !code) {
    return { type: 'unknown', source: 'unknown' };
  }
  // What the code gives without evidence does not widen what the hook saw, nor stand for what a scenario recorded.
  if (all && !runtime && code && Object.keys(code.atoms).every(atom => atom === 'unknown')) {
    code = undefined;
  }
  if (runtime && code?.atoms.unknown) {
    const { unknown, ...atoms } = code.atoms;
    code = Object.keys(atoms).length ? { ...code, atoms, count: code.count - unknown } : undefined;
  }
  let selected;
  let source;
  if (runtime || code) {
    selected = mergeSlot(mergeSlot(undefined, runtime), code);
    const adds = code && Object.keys(code.atoms).some(atom => !runtime?.atoms[atom]);
    source = !runtime ? 'static' : adds ? 'runtime+static' : 'runtime';
    // The hook saw only nil or an empty table: the uses tell the rest, as the solver reads the slot.
    const given = fromSlot(selected);
    const used = runtime ? typeByUses(given, usage) : given;
    if (used !== given) {
      return { type: textOf(used), source: `${source}+usage`, ...observed };
    }
  } else {
    selected = all;
    source = sources.length === 1 ? sources[0] : 'mixed';
  }
  // A shorter return leaves later positions nil, regardless of observation order. Keep raw counts intact.
  const missing = all && returned > all.count && !selected.atoms.nil;
  const type = typeText(selected) + (missing ? ' | undefined' : '');
  return { type, source, ...(sources.length > 1 ? { observed: typeText(all) } : {}) };
}

/** The recorded samples of a slot with the static ones under `static`. */
const withStatic = (samples, code) => (code ? { ...samples, static: code } : samples);

// Wasmoon turns contiguous keys beginning at one into an array, including numeric string keys.
function arities(counts) {
  return Array.isArray(counts) ? Object.fromEntries(counts.map((count, i) => [i + 1, count])) : (counts ?? {});
}

/** Convert Lua sequences and debug names once, retaining the unmerged counts and shapes for inspection. */
function observation(scenario, entry, declaration) {
  const locals = Object.fromEntries(
    declaration.locals.flatMap(({ key, debugName }) =>
      Object.hasOwn(entry.locals, debugName) ? [[key, entry.locals[debugName]]] : [],
    ),
  );
  const stubReturns = Object.entries(entry.stubReturns ?? {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, call]) => ({ ...call, arities: arities(call.arities), returns: list(call.returns) }));
  return {
    scenario,
    calls: entry.calls,
    params: list(entry.params),
    ...(declaration.variadic ? { varargs: list(entry.varargs) } : {}),
    returned: entry.returned ?? 0,
    arities: arities(entry.arities),
    returns: list(entry.returns),
    locals,
    ...(stubReturns.length ? { stubReturns } : {}),
  };
}

/** What the solver asks of the other files of the DST scripts under `sourceRoot`; nothing without it. */
function otherFiles(sourceRoot, componentDepth) {
  return sourceRoot
    ? {
        globalResult: name => globalResult(sourceRoot, name, slotType),
        componentResult: (component, method, position) =>
          componentResult(sourceRoot, component, method, position, { depth: componentDepth, slotType }),
        // The constants are known once loadLuaConstants has run the scripts.
        constantType: path => luaSignatures(sourceRoot)?.constant(path)?.type,
      }
    : {};
}

/**
 * The type text of one slot by the code alone, as the table of mergeTables gives it, solved with only what it depends on:
 * a parameter without the results of its function, a result without the parameters it does not read. `slot` is
 * { kind: 'param' | 'local' | 'result', id, key } with the index of a parameter or result, or the key of a local.
 * Undefined for a result the function does not have.
 */
export function slotType(declarations, slot, { sourceRoot, componentDepth = COMPONENT_DEPTH } = {}) {
  const { kind, id, key } = slot;
  const fn = declarations.find(declaration => declaration.id === id);
  const declared =
    kind === 'param'
      ? declaredParameter(fn, key)
      : kind === 'local'
        ? fn.locals.find(local => local.key === key)?.declaredType
        : fn.declaredReturns?.[key];
  if (declared) {
    return declared;
  }
  const code = solveFlow(declarations, new Map(), { ...otherFiles(sourceRoot, componentDepth), only: slot }).get(id);
  if (kind === 'result') {
    return code?.returns[key] && summary(withStatic(undefined, code.returns[key])).type;
  }
  const [given, usage] =
    kind === 'param'
      ? [code?.params[key], code?.usage.params[key]]
      : [code?.locals.get(key), code?.usage.locals.get(key)];
  return summary(withStatic(undefined, given), undefined, 0, usage).type;
}

/** Merge observations into declarations. A missing slot has no evidence, unlike an observed Lua nil. */
/**
 * `sourceRoot`, the DST scripts, types calls of the globals other files define (globals.mjs) and of the components'
 * methods (component-results.mjs, `componentDepth` files deep); without it they have no evidence.
 */
export function mergeTables(declarations, tables, { sourceRoot, solver, componentDepth = COMPONENT_DEPTH } = {}) {
  const merged = new Map(
    declarations.map(declaration => [
      declaration.id,
      { declaration, observations: [], calls: 0, returned: 0, params: [], varargs: [], returns: [], locals: new Map() },
    ]),
  );
  const explored = new Map();
  for (const { scenario, functions, outcomes } of tables) {
    for (const [id, outcome] of Object.entries(outcomes ?? {})) {
      explored.set(id, outcome);
    }
    for (const [key, entry] of Object.entries(functions)) {
      const into = merged.get(key);
      if (!into) {
        throw new Error(`No declaration for recorded function ${key}`);
      }
      const sample = observation(scenario, entry, into.declaration);
      into.observations.push(sample);
      into.calls += sample.calls;
      into.returned += sample.returned;
      for (const field of ['params', 'varargs', 'returns']) {
        sample[field]?.forEach((samples, i) => {
          into[field][i] = mergeSamples(into[field][i], samples);
        });
      }
      for (const [name, samples] of Object.entries(sample.locals)) {
        into.locals.set(name, mergeSamples(into.locals.get(name), samples));
      }
    }
  }
  const flow = solveFlow(declarations, merged, { ...otherFiles(sourceRoot, componentDepth), ...solver });
  return [...merged.values()].map(entry => {
    const { params, locals, selfType: _selfType, declaredReturns = [], flow: _flow, ...fn } = entry.declaration;
    const code = flow.get(fn.id) ?? { params: [], locals: new Map(), returns: [] };
    const length = Math.max(entry.returns.length, declaredReturns.length, code.returns.length);
    const returns = Array.from({ length }, (_, i) =>
      summary(withStatic(entry.returns[i], code.returns[i]), declaredReturns[i], entry.returned),
    );
    const hasReturns = entry.returned || declaredReturns.length || code.returns.length;
    const varargs = entry.varargs.map(samples => summary(samples));
    const localTypes = locals.map(({ key, declaredType }) => [
      key,
      summary(withStatic(entry.locals.get(key), code.locals.get(key)), declaredType, 0, code.usage?.locals.get(key)),
    ]);
    return {
      ...fn,
      calls: entry.calls,
      params: params.map(({ name }, i) => ({
        name,
        ...summary(
          withStatic(entry.params[i], code.params[i]),
          declaredParameter(entry.declaration, i),
          0,
          code.usage?.params[i],
        ),
      })),
      ...(fn.variadic ? { varargs: varargs.map(slot => slot.type) } : {}),
      returns: hasReturns ? returns.map(slot => slot.type) : null,
      locals: Object.fromEntries(localTypes.map(([key, slot]) => [key, slot.type])),
      sources: {
        ...(fn.variadic ? { varargs: varargs.map(slot => slot.source) } : {}),
        returns: hasReturns ? returns.map(slot => slot.source) : null,
        locals: Object.fromEntries(localTypes.map(([key, slot]) => [key, slot.source])),
      },
      ...(code.conflicts?.length ? { conflicts: code.conflicts } : {}),
      ...(code.evidence ? { evidence: code.evidence } : {}),
      ...(explored.has(fn.id) ? { explored: explored.get(fn.id) } : {}),
      observations: entry.observations,
    };
  });
}
