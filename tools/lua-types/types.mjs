// Structural type sets for the static solver: a set of type atoms and, for a plain table, its shape. A type is
// immutable and canonical (sorted atoms, sorted fields, no counts), so merging the same evidence twice changes
// nothing and two types are equal when their keys are. Runtime samples (slots.mjs) count what they saw; fromSlot and
// toSlot convert between the two.
//
// A type is { atoms: string[], shape? } where shape is
//   { fields: { [name]: type }, optional: string[], items?: type, keys?: type, values?: type, wide?: true }.
// Atoms are those of the type table: number, string, boolean, false, nil, Vector3, EntityScript, unknown,
// function@<file>:<line>, class:<Name>, netvar:<constructor>, a declared TS type, and `{}` for a table with a shape.

const NEVER = Object.freeze({ atoms: Object.freeze([]) });

const sorted = values => [...new Set(values)].sort();

/** A type of the given atoms. */
export function typeOf(...atoms) {
  return { atoms: sorted(atoms) };
}

const never = () => NEVER;

/** A declared TS type as atoms: a plain union splits into its members, and its `undefined` is Lua nil. */
export function declaredType(text) {
  // Of a union with brackets only a last `undefined` splits off, unless it can be a function's result.
  const optional = text.includes('=>') ? undefined : /^(.+) \| undefined$/s.exec(text);
  const members = !/[<>(){}[\]]/.test(text) ? text.split(' | ') : optional ? [optional[1], 'undefined'] : [text];
  // The hook names an EntityScript instance EntityScript, as entityscript.lua's declared self is.
  const atomOf = member => (member === 'undefined' ? 'nil' : member === 'class:EntityScript' ? 'EntityScript' : member);
  return typeOf(...members.map(atomOf));
}

/** The type of a table constructor: its named fields, all present, and the unions of its items and of its other keys. */
export function tableOf(fields, items, keys, values) {
  const shape = { fields: { ...fields }, optional: [], ...(keys ? { keys, values } : {}) };
  if (items) {
    shape.items = items;
  }
  return normalize({ atoms: ['{}'], shape });
}

function normalize(type) {
  const atoms = sorted(type.atoms);
  if (!type.shape || !atoms.includes('{}')) {
    return { atoms };
  }
  const { fields, optional, items, keys, values, wide } = type.shape;
  const names = Object.keys(fields).sort();
  const shape = {
    fields: Object.fromEntries(names.map(name => [name, fields[name]])),
    optional: sorted(optional.filter(name => names.includes(name))),
  };
  for (const [part, value] of [
    ['items', items],
    ['keys', keys],
    ['values', values],
  ]) {
    if (value) {
      shape[part] = value;
    }
  }
  if (wide) {
    shape.wide = true;
  }
  return { atoms, shape };
}

/** The union of two types; either may be undefined. Idempotent, commutative and associative. */
export function union(a, b) {
  if (!a) {
    return b;
  }
  if (!b) {
    return a;
  }
  const atoms = [...a.atoms, ...b.atoms];
  if (!a.shape || !b.shape) {
    return normalize({ atoms, shape: a.shape ?? b.shape });
  }
  const names = new Set([...Object.keys(a.shape.fields), ...Object.keys(b.shape.fields)]);
  const fields = {};
  const optional = [];
  for (const name of names) {
    const [left, right] = [a.shape.fields[name], b.shape.fields[name]];
    fields[name] = union(left, right);
    // A field one table lacks, or either has as optional, is optional in the union.
    if (!left || !right || a.shape.optional.includes(name) || b.shape.optional.includes(name)) {
      optional.push(name);
    }
  }
  const shape = { fields, optional };
  for (const part of ['items', 'keys', 'values']) {
    const value = union(a.shape[part], b.shape[part]);
    if (value) {
      shape[part] = value;
    }
  }
  if (a.shape.wide || b.shape.wide) {
    shape.wide = true;
  }
  return normalize({ atoms, shape });
}

/** The type without the given atoms; a table keeps its shape while `{}` stays. */
export function without(type, ...atoms) {
  return type && normalize({ ...type, atoms: type.atoms.filter(atom => !atoms.includes(atom)) });
}

/** A canonical key: equal types have equal keys. */
function typeKey(type) {
  return type ? JSON.stringify(type) : '';
}

export const sameType = (a, b) => typeKey(a) === typeKey(b);

/** How deep tables nest in a type: 0 for none. */
export function typeDepth(type) {
  if (!type?.shape) {
    return 0;
  }
  const { fields, items, keys, values } = type.shape;
  return 1 + Math.max(0, ...[...Object.values(fields), items, keys, values].filter(Boolean).map(typeDepth));
}

/**
 * The type with tables nested deeper than `depth` replaced by the atom `table`, which a recursive structure
 * (`t = { next = t }`) reaches after finitely many steps.
 */
export function limitDepth(type, depth) {
  if (!type?.shape) {
    return type;
  }
  if (depth <= 0) {
    return normalize({ atoms: [...type.atoms.filter(atom => atom !== '{}'), 'table'] });
  }
  const limit = value => value && limitDepth(value, depth - 1);
  const { fields, optional, items, keys, values, wide } = type.shape;
  return normalize({
    atoms: type.atoms,
    shape: {
      fields: Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, limit(value)])),
      optional,
      items: limit(items),
      keys: limit(keys),
      values: limit(values),
      wide,
    },
  });
}

/** The state of a slot: pending without evidence, unknown when the evidence has no type, else known. */
export function typeStatus(type) {
  if (!type) {
    return 'pending';
  }
  return type.atoms.includes('unknown') ? 'unknown' : 'known';
}

const ORDER = ['number', 'string', 'boolean', 'Vector3', 'EntityScript'];
const rank = atom => (ORDER.includes(atom) ? ORDER.indexOf(atom) : ORDER.length);
const fieldName = key => (/^[A-Za-z_]\w*$/.test(key) ? key : JSON.stringify(key));

/** The type as the type table writes it, exactly as slots.mjs typeText writes the same samples. */
export function typeText(type) {
  if (!type) {
    return 'unknown';
  }
  const { atoms } = type;
  // A value of unknown type makes the union unknown, as in TS.
  if (atoms.includes('unknown')) {
    return 'unknown';
  }
  // The false of `a and b` is a boolean where the type has one, and an empty table an empty list where it has a list.
  const isList = atoms.some(atom => atom.endsWith(')[]'));
  const emptyTable = atom => atom === '{}' && isList && shapeText(type.shape) === '{}';
  const parts = atoms
    .filter(atom => atom !== 'nil' && !(atom === 'false' && atoms.includes('boolean')) && !emptyTable(atom))
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    .map(atom => (atom === '{}' ? shapeText(type.shape) : atom));
  if (atoms.includes('nil')) {
    parts.push('undefined');
  }
  // A list can be an atom (a declared `(unknown)[]`) and a table of items alike: one text for both.
  return parts.length ? [...new Set(parts)].join(' | ') : 'never';
}

function shapeText(shape) {
  if (!shape) {
    return '{}';
  }
  const members = Object.keys(shape.fields).map(
    key => `${fieldName(key)}${shape.optional.includes(key) ? '?' : ''}: ${typeText(shape.fields[key])}`,
  );
  if (shape.keys) {
    members.push(`[key: ${typeText(shape.keys)}]: ${typeText(shape.values)}`);
  }
  if (shape.items && !members.length) {
    return `(${typeText(shape.items)})[]`;
  }
  if (shape.items) {
    members.push(`[index: number]: ${typeText(shape.items)}`);
  }
  if (shape.wide) {
    members.push('...');
  }
  return members.length ? `{ ${members.join('; ')} }` : '{}';
}

/** The type of runtime samples (slots.mjs): a field some table lacked is optional. */
export function fromSlot(slot) {
  if (!slot) {
    return undefined;
  }
  const atoms = Object.keys(slot.atoms);
  if (!slot.shape) {
    return normalize({ atoms });
  }
  const { fields = {}, present = {}, count, items, keys, values, wide } = slot.shape;
  return normalize({
    atoms,
    shape: {
      fields: Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, fromSlot(field)])),
      optional: Object.keys(fields).filter(name => (present[name] ?? 0) < count),
      items: fromSlot(items),
      keys: fromSlot(keys),
      values: fromSlot(values),
      wide,
    },
  });
}

/** Samples of a type for slots.mjs: one sample of each atom, and of each table its shape describes. */
export function toSlot(type) {
  if (!type) {
    return undefined;
  }
  const slot = { count: 1, atoms: Object.fromEntries(type.atoms.map(atom => [atom, 1])) };
  if (type.shape) {
    const { fields, optional, items, keys, values, wide } = type.shape;
    // Two table samples: an optional field is in one of them.
    slot.shape = {
      count: 2,
      fields: Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, toSlot(field)])),
      present: Object.fromEntries(Object.keys(fields).map(name => [name, optional.includes(name) ? 1 : 2])),
      ...(items ? { items: toSlot(items) } : {}),
      ...(keys ? { keys: toSlot(keys) } : {}),
      ...(values ? { values: toSlot(values) } : {}),
      ...(wide ? { wide } : {}),
    };
  }
  return slot;
}
