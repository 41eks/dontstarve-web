// A slot holds the samples of one value: how many, the count of each type atom, and a plain table's shape.

export function mergeSlot(into, slot) {
  if (!slot) {
    return into;
  }
  into ??= { count: 0, atoms: {} };
  into.count += slot.count;
  for (const [atom, count] of Object.entries(slot.atoms)) {
    into.atoms[atom] = (into.atoms[atom] ?? 0) + count;
  }
  if (slot.shape) {
    const shape = (into.shape ??= { count: 0, fields: Object.create(null), present: Object.create(null) });
    shape.count += slot.shape.count;
    shape.wide ||= slot.shape.wide;
    for (const [key, field] of Object.entries(slot.shape.fields ?? {})) {
      shape.fields[key] = mergeSlot(shape.fields[key], field);
      shape.present[key] = (shape.present[key] ?? 0) + slot.shape.present[key];
    }
    for (const part of ['items', 'keys', 'values']) {
      if (slot.shape[part]) {
        shape[part] = mergeSlot(shape[part], slot.shape[part]);
      }
    }
  }
  return into;
}

const ORDER = ['number', 'string', 'boolean', 'Vector3', 'EntityScript'];
const rank = atom => (ORDER.includes(atom) ? ORDER.indexOf(atom) : ORDER.length);
const fieldName = key => (/^[A-Za-z_]\w*$/.test(key) ? key : JSON.stringify(key));

/** The slot as a TypeScript-like type: `T | undefined` when nil was seen, a plain table by its fields and items. */
export function typeText(slot) {
  if (!slot) {
    return 'unknown';
  }
  const atoms = Object.keys(slot.atoms);
  // A value of unknown type makes the union unknown, as in TS.
  if (atoms.includes('unknown')) {
    return 'unknown';
  }
  // The false of `a and b` is a boolean where the slot has one, and an empty table an empty list where it has a list.
  const isList = atoms.some(atom => atom.endsWith(')[]'));
  const emptyTable = atom => atom === '{}' && isList && shapeText(slot.shape) === '{}';
  const parts = atoms
    .filter(atom => atom !== 'nil' && !(atom === 'false' && atoms.includes('boolean')) && !emptyTable(atom))
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    .map(atom => (atom === '{}' ? shapeText(slot.shape) : atom));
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
  const members = Object.keys(shape.fields)
    .sort()
    .map(key => `${fieldName(key)}${shape.present[key] < shape.count ? '?' : ''}: ${typeText(shape.fields[key])}`);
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
