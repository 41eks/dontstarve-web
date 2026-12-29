/**
 * What a Lua table is in TS: `list` (an array), `object` (a `Record` or an object with fields), `map` or `set`. A type
 * that the port declares answers first (`formOfTypes`). Without one the uses of the table in its file do: a table that
 * the file makes with `{}` is what its keys make of it, and one whose uses do not agree, or do not say, has no form.
 */
import { chunkOf, variableOf } from './lua-bindings.mjs';
import { walkLua } from './lua-source.mjs';
import { nodeKind, nodeType } from './node-types.mjs';
import { globalPath } from './constant-values.mjs';

const NIL = new Set(['undefined', 'null', 'nil']);
const DECLARED = [
  ['list', /\[\]$|^(?:Readonly)?Array</],
  ['map', /^(?:Readonly|Weak)?Map</],
  ['set', /^(?:Readonly|Weak)?Set</],
  ['object', /^Record</],
];

/** The form of the types a field is declared with, undefined unless they are one collection or nil. */
export function formOfTypes(types) {
  const forms = new Set(
    types?.filter(type => !NIL.has(type)).map(type => DECLARED.find(([, pattern]) => pattern.test(type))?.[0]),
  );
  return forms.size === 1 ? [...forms][0] : undefined;
}

const LIST_CALLS = new Set(['ipairs', 'unpack', 'table.insert', 'table.remove', 'table.sort', 'table.concat']);
const isEmpty = node => node?.type === 'TableConstructorExpression' && !node.fields.length;

/** What an index says of its table: `string`, `number`, `position` (a number that may count from 1) or `object`. */
function keyOf(index, positions) {
  if (index.type === 'NumericLiteral') {
    return index.value >= 1 && Number.isInteger(index.value) ? 'position' : 'number';
  }
  const atoms = nodeType(index)?.atoms.filter(atom => !NIL.has(atom)) ?? [];
  if (!atoms.length || atoms.includes('unknown')) {
    return positions.get(variableOf(index));
  }
  if (atoms.every(atom => atom === 'number')) {
    // A number says so only where the loop that counts it starts elsewhere than at 1.
    return positions.get(variableOf(index)) ?? 'position';
  }
  if (atoms.every(atom => atom === 'string' || /^["']/.test(atom))) {
    return 'string';
  }
  return atoms.some(atom => ['number', 'string', 'boolean', 'true', 'false'].includes(atom) || /^["']/.test(atom))
    ? 'mixed'
    : 'object';
}

/** The uses of every table of a file, by the slot that holds it: a local, a field's name, or what a table holds. */
function tableUses(chunk) {
  const parent = new Map();
  const find = slot => {
    let root = slot;
    while (parent.has(root)) {
      root = parent.get(root);
    }
    return root;
  };
  /** The slot of a reference. What a table holds under any key is one slot, `<table>[]`. */
  const slotOf = node => {
    if (node?.type === 'Identifier') {
      const variable = variableOf(node);
      return variable === undefined ? undefined : find(`${variable}`);
    }
    if (node?.type === 'MemberExpression' && node.indexer === '.') {
      return find(`.${node.identifier.name}`);
    }
    const base = node?.type === 'IndexExpression' ? slotOf(node.base) : undefined;
    return base === undefined ? undefined : find(`${base}[]`);
  };
  /** The references that a value may be: `a`, or either side of `a or {}`. */
  const sources = value =>
    value?.type === 'LogicalExpression' && value.operator === 'or'
      ? [...sources(value.left), ...sources(value.right)]
      : [value];
  const pairs = [];
  walkLua(chunk, node => {
    if (node.type === 'LocalStatement' || node.type === 'AssignmentStatement') {
      node.variables.forEach((target, index) =>
        sources(node.init[index]).forEach(value => pairs.push([target, value])),
      );
    } else if (node.type === 'ForGenericStatement' && node.variables.length > 1) {
      const [iterator] = node.iterators;
      if (iterator.type === 'CallExpression' && ['pairs', 'ipairs'].includes(globalPath(iterator.base))) {
        pairs.push([node.variables[1], { type: 'IndexExpression', base: iterator.arguments[0] }]);
      }
    }
  });
  // Joining two tables joins what they hold, so this repeats until nothing new is one.
  for (let changed = true; changed; ) {
    changed = false;
    for (const [target, value] of pairs) {
      const [a, b] = [slotOf(target), slotOf(value)];
      if (a !== undefined && b !== undefined && a !== b && !a.startsWith(b) && !b.startsWith(a)) {
        parent.set(b, a);
        changed = true;
      }
    }
  }

  const uses = new Map();
  const add = (node, use) => {
    const slot = slotOf(node);
    if (slot !== undefined) {
      uses.set(slot, (uses.get(slot) ?? new Set()).add(use));
    }
  };
  pairs.forEach(([target, value]) => isEmpty(value) && add(target, 'made'));
  const positions = new Map();
  walkLua(chunk, node => {
    if (node.type === 'ForNumericStatement') {
      const { start } = node;
      const counts = start.type === 'NumericLiteral' ? start.value >= 1 : start.type !== 'UnaryExpression';
      positions.set(variableOf(node.variable), counts ? 'position' : 'number');
    }
  });
  walkLua(chunk, node => {
    if (node.type === 'IndexExpression') {
      add(node.base, keyOf(node.index, positions) ?? 'open');
    } else if (node.type === 'MemberExpression') {
      // A table with methods is an object of some class.
      add(node.base, node.indexer === ':' ? 'mixed' : 'string');
    } else if (node.type === 'UnaryExpression' && node.operator === '#') {
      add(node.argument, 'list');
    } else if (node.type === 'CallExpression' && LIST_CALLS.has(globalPath(node.base))) {
      add(node.arguments[0], 'list');
    }
  });
  return { slotOf, uses };
}

const found = new WeakMap();

/** The form that the uses of a file give the table that a reference reads, when the file makes it with `{}`. */
export function formOfUses(node) {
  let root = node;
  while (['MemberExpression', 'IndexExpression'].includes(root?.type)) {
    root = root.base;
  }
  const chunk = root && chunkOf(root);
  if (!chunk) {
    return undefined;
  }
  if (!found.has(chunk)) {
    found.set(chunk, tableUses(chunk));
  }
  const { slotOf, uses } = found.get(chunk);
  const said = new Set(uses.get(slotOf(node)));
  if (!said.delete('made')) {
    return undefined;
  }
  if (said.has('list') || nodeKind(node) === 'list') {
    said.delete('list');
    said.delete('position');
    return said.size ? undefined : 'list';
  }
  // Beside a key below 1, the positions are keys too.
  if (said.has('number')) {
    said.delete('position');
  }
  const [key] = said;
  return said.size === 1 ? { string: 'object', number: 'object', object: 'map' }[key] : undefined;
}
