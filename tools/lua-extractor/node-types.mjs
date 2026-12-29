// The static type table's types of the expression nodes of a scaffolded file (lua-types/file-types.mjs `typeOf`), as
// the kinds the scaffolds tell apart.
import { fileTypes } from '../lua-types/file-types.mjs';

import { walkLua } from './lua-source.mjs';

const typesOf = new WeakMap();
/** The variable each value of an assignment goes to. */
const assignedTo = new WeakMap();

/** Make the nodes of `chunk`, the parsed `source` of `file` (below `root`), answer `nodeKind`. */
export function typeChunk(chunk, file, source, root) {
  if (file === undefined) {
    return;
  }
  const types = fileTypes(file, source, root);
  walkLua(chunk, node => {
    typesOf.set(node, types);
    if (node.type === 'AssignmentStatement' || node.type === 'LocalStatement') {
      node.init.forEach((value, i) => node.variables[i] && assignedTo.set(value, node.variables[i]));
    }
  });
}

// An entity, or a TS interface the project declares for one (`CombatInst`, `TrackedEntity`, `ItemHolder`).
export const ENTITY_TYPE = /^(EntityScript|PrefabInstance|\w*Entity|\w+Inst(ance)?|ItemHolder|Target)$/;

/** The kind of a type: `number`, `vector`, `string`, `entity`, `function`, `arithmetic` (a number or a vector) or `list`. */
function kindOfType(type) {
  // TS's null is Lua's nil too, such as CreatureInventory's GetEquippedItem(): ItemEntity | null.
  const atoms = type?.atoms.filter(atom => atom !== 'nil' && atom !== 'null');
  if (!atoms?.length || atoms.includes('unknown')) {
    return undefined;
  }
  const shape = type.shape;
  const noFields = !shape || !Object.keys(shape.fields).length;
  const isList = atom => /(?:\)|^\w+)\[\]$/.test(atom) || (atom === '{}' && shape?.items && noFields);
  // An empty table beside a list is an empty list (`self.list or {}`).
  const empty = atom => atom === '{}' && noFields && !shape?.items && !shape?.keys;
  if (atoms.some(isList) && atoms.every(atom => isList(atom) || empty(atom))) {
    return 'list';
  }
  if (atoms.every(atom => ENTITY_TYPE.test(atom))) {
    return 'entity';
  }
  // One of unknown source, or those the file defines (`function@<file>:<line>`).
  if (atoms.every(atom => /^function(?:@|$)/.test(atom))) {
    return 'function';
  }
  const kinds = new Set(atoms.map(atom => ({ number: 'number', Vector3: 'vector', string: 'string' })[atom]));
  if (kinds.has(undefined)) {
    return undefined;
  }
  if (kinds.size === 2 && kinds.has('number') && kinds.has('vector')) {
    return 'arithmetic';
  }
  return kinds.size === 1 ? [...kinds][0] : undefined;
}

/** The settled type (lua-types types.mjs) of what a node of a typed chunk gives, undefined where it has none. */
export function nodeType(node) {
  return typesOf.get(node)?.typeOf(node);
}

/** Whether the type table has nil among what a node of a typed chunk gives: a caller passes nil, or omits it. */
export function mayBeNil(node) {
  return Boolean(
    typesOf
      .get(node)
      ?.typeOf(node)
      ?.atoms.some(atom => atom === 'nil' || atom === 'null'),
  );
}

/** Whether the type table has only true and false, or nil, among what a node of a typed chunk gives. */
export function isBoolean(node) {
  const atoms = nodeType(node)?.atoms.filter(atom => atom !== 'nil' && atom !== 'null') ?? [];
  return atoms.length > 0 && atoms.every(atom => ['boolean', 'true', 'false'].includes(atom));
}

/** Whether the type table has only entities of no narrower type, or nil, among what a node of a typed chunk gives. */
export function isEntity(node) {
  const atoms = nodeType(node)?.atoms.filter(atom => atom !== 'nil' && atom !== 'null') ?? [];
  return atoms.length > 0 && atoms.every(atom => atom === 'EntityScript' || atom === 'PrefabInstance');
}

/** The kind of the value a node of a typed chunk gives, undefined where the type table has none of these. */
export function nodeKind(node) {
  const kind = kindOfType(typesOf.get(node)?.typeOf(node));
  // A value that says nothing itself is of the kind of the variable it is assigned to, which its uses tell:
  // `self.list = {}`, `self.list = data.list or self.list`.
  const target = assignedTo.get(node);
  return kind ?? (target && nodeKind(target));
}
