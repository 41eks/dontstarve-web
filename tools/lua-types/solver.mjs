// The static solver: it walks the functions of the declaration index (visitor.mjs) and keeps their facts (facts.mjs)
// until the types stop changing.
//
// A function is walked again only when a slot it read changed. A walk records what it read; when its facts change a
// slot, every function that read the slot is queued. Within one walk, the function's own parameters and locals are
// evaluated until they settle, so `local a = 1 local b = a` needs no second walk. The solve runs in three stages, each
// until the queue is empty: first a slot without evidence is pending and gives no fact; then a parameter or local
// without evidence reads what its uses require (uses.mjs, sent as constraints); then a slot still without
// evidence reads unknown. Each stage queues again the functions that read a slot without evidence. A guess read
// earlier would flow around a cycle (a function passing its parameter to itself, a field written from its own read)
// and outlive the evidence that came later; read in this order, the result does not depend on the order of the walks.
// A function walked more than MAX_WALKS times is an error that names it and the slot it last changed.
//
// A local is a slot per assignment (versions.mjs), and so is a parameter the function assigns: a read takes the
// versions that reach it. Uses flow back as constraints: what the uses of a parameter or local require (its usage
// type) is sent to the argument a call passes, to the value of the assignment whose version a read takes, and through
// a call's result to the value the callee returns. Constraints that disagree are a conflict, which narrows nothing.
import { declaredParameter } from './contracts.mjs';
import { createFacts } from './facts.mjs';
import { requires, typeByUses, typing } from './uses.mjs';

import {
  declaredType,
  fromSlot,
  limitDepth,
  sameType,
  tableOf,
  toSlot,
  typeOf,
  typeStatus,
  typeText,
  union,
  without,
} from './types.mjs';
import { evaluate, parseTarget, walkFunction } from './visitor.mjs';

const MAX_WALKS = 500;
/** How deep a table nests in a fact: a recursive structure stops there. */
const TYPE_DEPTH = 3;
/** How often a walk evaluates the function's own slots before it keeps what it has. */
const LOCAL_PASSES = 50;

/** Walks and time of the solves in this process. */
export const solverStats = { solves: 0, walks: 0, maxWalks: 0, ms: 0 };

/** A permutation of `items` for a seed, to check that the order of the walks does not matter. */
function shuffled(items, seed) {
  let state = seed;
  const next = () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/**
 * Solve the static flow of `declarations` (indexDeclarations, each with its compiled `flow`). `merged` maps a
 * declaration id to its runtime samples (`params`, `locals`, `returns`, keyed by source). Returns id →
 * { params: [slot], locals: Map(key → slot), returns: [slot], usage: { params: [type], locals: Map(key → type) } }
 * of static samples (slots.mjs) and what the uses require. `order`, a seed, walks the functions in another order
 * first; `maxWalks` bounds how often one function is walked. Each entry also has `conflicts`: uses of a slot that
 * disagree, and values a use of it cannot take, with the facts behind them; with `explain`, `evidence` gives the
 * facts behind each parameter, local and return value ({ kind, type, from, via, line, version? }).
 */
export function solveFlow(
  declarations,
  merged,
  { globalResult, componentResult, constantType, order, maxWalks = MAX_WALKS, explain = false, onSolved } = {},
) {
  const byId = new Map(declarations.map(fn => [fn.id, fn]));
  const methods = new Map();
  for (const fn of declarations) {
    const name = fn.owner && fn.name?.split(':')[1];
    if (name) {
      const key = `${fn.file}:${name}`;
      methods.set(key, methods.has(key) ? null : fn.id);
    }
  }
  const byLine = new Map();
  for (const fn of declarations) {
    const key = `${fn.file}:${fn.line}`;
    byLine.set(key, byLine.has(key) ? null : fn.id);
  }
  const keyed = new Set(declarations.flatMap(fn => (fn.flow?.keyed ?? []).map(field => field.join('.'))));
  const lists = new Set(
    declarations.flatMap(fn => (fn.flow?.lists ?? []).map(field => field.join('.'))).filter(key => !keyed.has(key)),
  );
  // The versions of each local, and of each parameter a function assigns (`#<index>`).
  const versionsOf = new Map(
    declarations.map(fn => {
      const versions = new Map();
      for (const { key, version } of fn.flow?.assigns ?? []) {
        versions.set(key, [...(versions.get(key) ?? []), version]);
      }
      return [fn.id, versions];
    }),
  );
  const allVersions = (id, key) => versionsOf.get(id)?.get(key) ?? [];
  const versionSlot = (id, key, version) => `v|${id}|${key}|${version}`;
  // Only what the hook sampled in Lua flows on: a scenario's or a stand-in's value is fixture data.
  const recorded = samples => fromSlot(samples?.runtime);

  /**
   * What a slot holds at a stage by its evidence and what its uses require (typeByUses). A slot given only values of
   * no known type waits for the usage stage, as one without evidence does: what its uses require replaces them there,
   * and a value other slots took from them before would outlast them. Before that stage nil stays nil.
   */
  function orUsage(evidence, required, stage) {
    if (stage < 1) {
      if (!evidence || evidence.atoms.every(atom => atom === 'unknown')) {
        return undefined;
      }
      if (evidence.atoms.every(atom => atom === 'nil')) {
        return evidence;
      }
    }
    return typeByUses(evidence, required);
  }

  /**
   * The slots a constraint on the value of `desc` narrows: the versions of a parameter or local its read takes, or a
   * field, which its writes take.
   */
  function narrowable(desc) {
    if (desc.field) {
      return [`f|${desc.field.join('.')}`];
    }
    if (desc.param && byId.has(desc.param[0])) {
      const [id, i] = desc.param;
      const assigned = allVersions(id, `#${i}`);
      // A read in a closure takes any version: what it requires, each must give.
      const versions = desc.versions ?? [0, ...assigned];
      return versions.map(version => (version === 0 ? `p|${id}|${i}` : versionSlot(id, `#${i}`, version)));
    }
    if (desc.local) {
      const [id, key] = desc.local;
      const versions = desc.versions ?? allVersions(id, key);
      return versions.map(version => versionSlot(id, key, version));
    }
    return [];
  }
  /**
   * What the uses of a slot require: its own uses, else what the constraints sent back to it agree on. Constraints
   * that disagree (a value passed to an entity and to a list) are a conflict, which narrows nothing; a conflict
   * stays one however the constraints change, so the solve still settles.
   */
  function agree(types) {
    if (!types.length) {
      return undefined;
    }
    // A value whose type the code tests (`type(x)`) is narrowed by none of its uses.
    if (types.some(type => type.atoms.includes('unknown'))) {
      return typeOf('unknown');
    }
    if (types.every(type => sameType(type, types[0]))) {
      return types[0];
    }
    // Tables required to have fields: a table with all of them, each required to agree.
    const isTable = type =>
      type.atoms.length === 1 && type.atoms[0] === '{}' && type.shape && !type.shape.items && !type.shape.keys;
    if (!types.every(isTable)) {
      // Kinds meet: a number or a vector (`a - b`) and a number (`a > 0`) is a number. An entity, class instance or
      // vector is a table too: what its fields must be adds nothing to it.
      const others = types.filter(type => !isTable(type));
      const met = others.reduce((a, b) => {
        if (sameType(a, b)) {
          return a;
        }
        const atoms = a.atoms.filter(atom => b.atoms.includes(atom));
        return atoms.length === b.atoms.length ? b : atoms.length === a.atoms.length ? a : typeOf(...atoms);
      });
      const fits = met.atoms.length && !met.atoms.includes('conflict');
      if (!fits || others.length === types.length) {
        return fits ? met : typeOf('conflict');
      }
      // Of what has fields: `dir.x` of a number or a vector is a vector.
      const holders = met.atoms.filter(atom => /^(EntityScript|PrefabInstance|Vector3|class:.+)$/.test(atom));
      return holders.length === 1
        ? holders.length === met.atoms.length
          ? met
          : typeOf(...holders)
        : typeOf('conflict');
    }
    const fields = {};
    for (const name of new Set(types.flatMap(type => Object.keys(type.shape.fields)))) {
      const field = agree(types.map(type => type.shape.fields[name]).filter(Boolean));
      if (field.atoms.includes('conflict')) {
        return field;
      }
      fields[name] = field;
    }
    return tableOf(fields);
  }
  const constraintOf = types => agree(types);

  /**
   * What a slot holds at the given versions (all without): a declaration, else the runtime samples and the facts
   * `lookup(target, kind)` gives, or what its uses require where those give no type; `isHeld` leaves out a table its
   * uses describe (readHeld in visitor.mjs).
   */
  function slotOf(lookup, kind, id, key, versions, stage, isHeld = false) {
    const fn = byId.get(id);
    if (!fn) {
      return undefined;
    }
    const narrowed = types => {
      const required = constraintOf(types);
      return isHeld && required?.shape ? undefined : required;
    };
    const require = target => narrowed(lookup(target, 'constraint'));
    if (kind === 'param') {
      const assigned = (versions ?? [0, ...allVersions(id, `#${key}`)]).filter(version => version > 0);
      // Each assignment holds what its values give, else what the uses of that version require.
      const later = assigned.map(version => {
        const target = versionSlot(id, `#${key}`, version);
        return orUsage(lookup(target, 'candidate'), require(target), stage);
      });
      if (versions && !versions.includes(0)) {
        return later.reduce(union, undefined);
      }
      const declared = declaredParameter(fn, key);
      const evidence = declared
        ? declaredType(declared)
        : orUsage(
            union(recorded(merged.get(id)?.params[key]), lookup(`p|${id}|${key}`, 'candidate')),
            require(`p|${id}|${key}`),
            stage,
          );
      return later.reduce(union, evidence);
    }
    if (kind === 'local') {
      const local = fn.locals.find(slot => slot.key === key);
      if (local?.declaredType) {
        return declaredType(local.declaredType);
      }
      const targets = (versions ?? allVersions(id, key)).map(version => versionSlot(id, key, version));
      const evidence = targets
        .map(target => lookup(target, 'candidate'))
        .reduce(union, recorded(merged.get(id)?.locals.get(key)));
      return orUsage(evidence, narrowed(targets.flatMap(target => lookup(target, 'constraint'))), stage);
    }
    const declared = fn.declaredReturns?.[key];
    if (declared) {
      return declaredType(declared);
    }
    // Past every return statement's values, and none ends in a call that could give more: nil.
    const returns = fn.flow?.returns ?? [];
    if (returns.length && returns.every(({ values, multi }) => !multi && values.length <= key)) {
      return declaredType('undefined');
    }
    return union(recorded(merged.get(id)?.returns[key]), lookup(`r|${id}|${key}`, 'candidate'));
  }

  /**
   * What a walk reads through: `lookup(target, kind)` gives the union of a slot's candidate facts, or the types of
   * its constraint facts. `stage`: 0 a slot without evidence is pending, 1 a parameter or local reads its usage type,
   * 2 unknown.
   */
  const contextOf = (lookup, stage, producer, onPending) => {
    // A slot still pending (slotOf) makes the walk wait for the next stage, as a slot without evidence does.
    const reader = isHeld => (kind, id, key, versions) => {
      const type = slotOf(lookup, kind, id, key, versions, stage, isHeld);
      if (type === undefined) {
        onPending?.();
      }
      return type;
    };
    return {
      settled: stage === 2,
      narrowable,
      constraint: target => constraintOf(lookup(target, 'constraint'), target),
      read: reader(false),
      readHeld: reader(true),
      field: key => lookup(`f|${key}`, 'candidate'),
      // What a field holds by its writes other than the one at `node` of the walking function.
      otherWrites: (key, node) => {
        lookup(`f|${key}`, 'candidate');
        return store
          .factsAbout(`f|${key}`)
          .filter(fact => fact.producer !== producer || fact.node !== node)
          .map(fact => fact.type)
          .reduce(union, undefined);
      },
      isList: key => lists.has(key),
      paramCount: id => byId.get(id)?.params.length ?? 0,
      method: (file, name) => methods.get(`${file}:${name}`) ?? undefined,
      functionAt: key => byLine.get(key) ?? undefined,
      globalResult,
      componentResult,
      constantType,
    };
  };

  const start = performance.now();
  const store = createFacts();
  // `target\0kind` → the functions whose last walk read it; function → what it read
  const readers = new Map();
  const readsOf = new Map();
  // The functions whose last walk read a slot without evidence.
  const pendingReaders = new Set();
  const walks = new Map();
  const queue = [];
  let head = 0;
  const queued = new Set();
  const enqueue = id => {
    if (!queued.has(id)) {
      queued.add(id);
      queue.push(id);
    }
  };
  let stage = 0;

  function walk(fn) {
    const reads = new Set();
    let readPending = false;
    // The function's own parameters and locals: the walk settles what it says of them itself.
    const prefixes = ['p', 'v'].map(kind => `${kind}|${fn.id}|`);
    const isOwn = target => prefixes.some(prefix => target.startsWith(prefix));
    // This walk's facts about them from its previous pass, by `target\0kind`.
    let own = new Map();
    const lookup = (target, kind) => {
      const key = `${target}\u0000${kind}`;
      reads.add(key);
      if (kind === 'constraint') {
        return isOwn(target)
          ? [...store.typesOf(target, kind, fn.id), ...(own.get(key) ?? [])]
          : store.typesOf(target, kind);
      }
      const type = isOwn(target)
        ? (own.get(key) ?? []).reduce(union, store.slotExcept(target, fn.id))
        : store.slot(target);
      readPending ||= !type;
      return type;
    };
    // As the solve does: first the slots settle with reads without evidence pending, then with later stages.
    const phases = Array.from({ length: stage + 1 }, (_, phase) =>
      contextOf(lookup, phase, fn.id, () => {
        readPending = true;
      }),
    );
    const sameTypes = (a = [], b = []) => a.length === b.length && a.every((type, i) => sameType(type, b[i]));
    let facts;
    for (let pass = 0, phase = 0; pass < LOCAL_PASSES * phases.length; pass++) {
      // Whether the walk read a slot without evidence is what its last pass read.
      readPending = false;
      facts = walkFunction(fn, phases[phase]).map(fact => ({ ...fact, type: limitDepth(fact.type, TYPE_DEPTH) }));
      const next = new Map();
      for (const { target, kind, type } of facts) {
        if (isOwn(target)) {
          const key = `${target}\u0000${kind}`;
          next.set(key, [...(next.get(key) ?? []), type]);
        }
      }
      const same = next.size === own.size && [...next].every(([key, types]) => sameTypes(own.get(key), types));
      own = next;
      if (same && phase === phases.length - 1) {
        break;
      }
      if (same) {
        phase++;
      }
    }
    const count = (walks.get(fn.id) ?? 0) + 1;
    walks.set(fn.id, count);
    for (const key of readsOf.get(fn.id) ?? []) {
      readers.get(key)?.delete(fn.id);
    }
    for (const key of reads) {
      if (!readers.has(key)) {
        readers.set(key, new Set());
      }
      readers.get(key).add(fn.id);
    }
    readsOf.set(fn.id, reads);
    if (readPending) {
      pendingReaders.add(fn.id);
    } else {
      pendingReaders.delete(fn.id);
    }
    const changed = [...store.replace(fn.id, facts)];
    if (count > maxWalks) {
      throw new Error(
        `The types of ${fn.id} did not settle after ${maxWalks} walks; it last changed ${changed.join(', ') || 'nothing'}.`,
      );
    }
    for (const key of changed) {
      for (const reader of readers.get(key) ?? []) {
        // A walk settles its own parameters and locals itself.
        if (!(reader === fn.id && isOwn(key.split('\u0000')[0]))) {
          enqueue(reader);
        }
      }
    }
  }

  const run = () => {
    while (head < queue.length) {
      const id = queue[head++];
      queued.delete(id);
      walk(byId.get(id));
    }
  };
  const first = order === undefined ? declarations : shuffled(declarations, order);
  first.forEach(fn => enqueue(fn.id));
  run();
  // What still reads a slot without evidence reads its usage type there, then unknown; what reads that is walked again.
  for (stage = 1; stage <= 2; stage++) {
    [...pendingReaders].forEach(enqueue);
    run();
  }
  // What any expression gives once the types settled (file-types.mjs `typeOf`).
  const settled = contextOf(
    (target, kind) => (kind === 'constraint' ? store.typesOf(target, kind) : store.slot(target)),
    2,
  );
  // A parameter, local or field is typed by its uses as the type table's slots are, but keeps what they say loosely: the
  // scaffolds tell a number or a vector from a value of no known type.
  onSolved?.(desc => {
    const type = desc ? evaluate(desc, settled) : undefined;
    // A parameter's own declaration, which no version is read at, is what the uses of its value on entry require.
    const reads = !desc
      ? []
      : desc.param && !desc.versions
        ? [`p|${desc.param[0]}|${desc.param[1]}`]
        : narrowable(desc);
    const required = reads.map(target => constraintOf(store.typesOf(target, 'constraint')));
    return required.length && required.every(requires)
      ? typeByUses(type, required.reduce(union), { loose: true })
      : type;
  });
  solverStats.solves++;
  solverStats.walks += [...walks.values()].reduce((sum, n) => sum + n, 0);
  solverStats.maxWalks = Math.max(solverStats.maxWalks, ...walks.values());
  solverStats.ms += performance.now() - start;

  const result = new Map();
  const entryOf = id => {
    if (!result.has(id)) {
      result.set(id, { params: [], locals: new Map(), returns: [], usage: { params: [], locals: new Map() } });
    }
    return result.get(id);
  };
  for (const [target, kind] of store.slots()) {
    if (kind !== 'candidate') {
      continue;
    }
    const [slotKind, id, key] = parseTarget(target);
    if (slotKind === 'param') {
      entryOf(id).params[key] = toSlot(store.slot(target));
    } else if (slotKind === 'result') {
      entryOf(id).returns[key] = toSlot(store.slot(target));
    }
  }
  const types = target => store.typesOf(target, 'constraint');
  for (const fn of declarations) {
    // What the uses of each parameter require, for a slot no other evidence types.
    fn.params.forEach((_, i) => {
      entryOf(fn.id).usage.params[i] = constraintOf(types(`p|${fn.id}|${i}`));
    });
    // A local is all its versions: each what its values give, or else what its uses require. Versions can differ:
    // `child = child.entity` is a table before and an entity after. Nil or an empty table in one version says nothing
    // where another has a value, so the uses add to those only where they are all the versions give, as slotOf reads it.
    for (const { key } of fn.locals) {
      const targets = allVersions(fn.id, key).map(version => versionSlot(fn.id, key, version));
      const parts = targets.map(target => {
        const values = store.slot(target);
        return values && typeStatus(values) === 'known' ? values : typeByUses(values, constraintOf(types(target)));
      });
      const given = parts.reduce(union, undefined);
      const type =
        given && typeStatus(given) === 'known' ? typeByUses(given, constraintOf(targets.flatMap(types))) : given;
      const byUses = type !== given || parts.every((part, i) => part !== store.slot(targets[i]));
      if (type && byUses) {
        entryOf(fn.id).usage.locals.set(key, type);
      } else if (type) {
        entryOf(fn.id).locals.set(key, toSlot(type));
      }
    }
  }
  // Where each type came from, and what does not fit: uses that disagree, and values a use cannot take.
  const PRIMITIVES = new Set(['number', 'string', 'boolean', 'Vector3', 'EntityScript']);
  const describeFact = fact => {
    const [via, n] = String(fact.node).split(':');
    const producer = byId.get(fact.producer);
    const line = producer?.flow?.[`${via}s`]?.[Number(n)]?.line;
    return {
      kind: fact.kind,
      type: typeText(fact.type),
      from: producer?.name ?? fact.producer,
      via,
      ...(line ? { line } : {}),
    };
  };
  const evidenceOf = target =>
    [...store.factsAbout(target, 'candidate'), ...store.factsAbout(target, 'constraint')].map(describeFact);
  function conflictsOf(target, slot) {
    const found = [];
    // A conflict sent from further down is reported where it starts.
    const required = store.factsAbout(target, 'constraint').filter(fact => !fact.type.atoms.includes('conflict'));
    if (agree(required.map(fact => fact.type))?.atoms.includes('conflict')) {
      found.push({ slot, conflict: 'uses', facts: required.map(describeFact) });
    }
    const constraint = constraintOf(types(target));
    const need = requires(constraint) ? typeText(constraint) : undefined;
    const values = store.slot(target);
    if (need && PRIMITIVES.has(need) && values && typeStatus(values) === 'known') {
      const wrong = values.atoms.filter(atom => PRIMITIVES.has(atom) && atom !== need);
      if (wrong.length) {
        const facts = store
          .factsAbout(target, 'candidate')
          .filter(fact => fact.type.atoms.some(atom => wrong.includes(atom)));
        found.push({
          slot,
          conflict: 'value',
          required: need,
          values: typeText(values),
          facts: facts.map(describeFact),
        });
      }
    }
    return found;
  }
  for (const fn of declarations) {
    const entry = entryOf(fn.id);
    const versioned = key => allVersions(fn.id, key).map(version => [versionSlot(fn.id, key, version), version]);
    const slots = [
      ...fn.params.flatMap(({ name }, i) => [
        [`p|${fn.id}|${i}`, `param ${name}`],
        ...versioned(`#${i}`).map(([target, version]) => [target, `param ${name} (assignment ${version})`]),
      ]),
      ...fn.locals.flatMap(({ key }) =>
        versioned(key).map(([target, version]) => [target, `local ${key} (assignment ${version})`]),
      ),
    ];
    entry.conflicts = slots.flatMap(([target, slot]) => conflictsOf(target, slot));
    if (explain) {
      entry.evidence = {
        params: fn.params.map((_, i) => [
          ...evidenceOf(`p|${fn.id}|${i}`),
          ...versioned(`#${i}`).flatMap(([target, version]) => evidenceOf(target).map(fact => ({ ...fact, version }))),
        ]),
        locals: Object.fromEntries(
          fn.locals.map(({ key }) => [
            key,
            versioned(key).flatMap(([target, version]) => evidenceOf(target).map(fact => ({ ...fact, version }))),
          ]),
        ),
        returns: entry.returns.map((_, i) => evidenceOf(`r|${fn.id}|${i}`)),
      };
    }
  }
  return result;
}
